import { useSyncExternalStore } from 'react';

/** 로그인한 사람 (백엔드 GET /users/me 의 결과) */
export interface SessionUser {
  userId: number;
  email: string;
  /** Google 계정의 이름. 없을 수 있다 */
  name: string | null;
  /** Google 계정의 프로필 사진 주소. 없을 수 있다 */
  pictureUrl: string | null;
  /** 회원 정보 입력에서 정한 닉네임. 입력 전이거나 예전에 저장한 값에는 없다 */
  nickname?: string | null;
  /**
   * 회원 정보 입력을 마쳤는가. false 면 회원 정보 입력(/signup)으로 보낸다.
   * 예전 백엔드 응답 · 예전에 저장한 값에는 없다(모른다). 화면을 막을지는 이 탭에서 서버로 확인한 값으로만 정한다(session.confirmed)
   */
  profileCompleted?: boolean;
}

/** 로그인 상태: 백엔드가 준 토큰 쌍과 사용자 */
export interface Session {
  accessToken: string;
  /** access token 이 만료되는 때 (Unix 시각, ms) */
  accessExpiresAt: number;
  /** 한 번 쓰면 바뀐다 (POST /auth/refresh) */
  refreshToken: string;
  refreshExpiresAt: number;
  /** 세션이 끝나는 때(절대 만료). 토큰을 바꿔도 미뤄지지 않는다. 예전 백엔드의 응답과 예전에 저장한 값에는 없다 */
  sessionExpiresAt?: number;
  /** 로그인한 때. 토큰을 바꿔도 그대로다. 같은 사람이 다시 로그인한 것을 가려낼 때 쓴다. 예전에 저장한 값에는 없다 */
  signedInAt?: number;
  user: SessionUser;
}

/**
 * 로그인 상태가 끝난 이유.
 * - expired: 세션 만료 (refresh token 을 오래 쓰지 않았거나 세션 절대 만료가 지났다)
 * - revoked: 토큰이 폐기됐거나 서버가 모르는 토큰이다
 * - signed-out: 직접 로그아웃했다 (다른 탭의 로그아웃 포함)
 */
export type SessionEnd = 'expired' | 'revoked' | 'signed-out';

// 탭을 닫았다 열어도 로그인이 이어지도록 localStorage 에 둔다. 다른 탭에서 바뀌면 storage 이벤트로 따라간다.
const KEY = 'tp.auth';
// 끝난 이유는 따로 적어 둔다. 다른 탭은 로그인 상태가 지워진 것만 보므로(storage 이벤트) 왜 지워졌는지를 여기서 읽는다
const END_KEY = 'tp.auth.end';
/** 만료 30초 전부터 만료된 것으로 본다 (시계 차이와 요청이 가는 시간) */
const SKEW_MS = 30_000;
/**
 * 저장해 둔 만료 시각을 이만큼 넘겨야 서버에 묻지 않고 만료로 본다. 그 전에는 서버의 답을 따른다
 * (기기 시계가 조금 틀리거나 바뀌어도 멀쩡한 세션을 끊지 않게)
 */
const END_GRACE_MS = 60_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 저장해 둔 값이 지금 형식과 맞는지 본다. 맞지 않으면(예전 형식, 손상) 없는 것으로 본다. */
export function parseSessionUser(v: unknown): SessionUser | null {
  if (!isRecord(v) || !isTime(v.userId) || !isText(v.email)) return null;
  return {
    userId: v.userId,
    email: v.email,
    name: isText(v.name) ? v.name : null,
    pictureUrl: isText(v.pictureUrl) ? v.pictureUrl : null,
    ...(isText(v.nickname) ? { nickname: v.nickname } : {}),
    ...(typeof v.profileCompleted === 'boolean' ? { profileCompleted: v.profileCompleted } : {}),
  };
}

function parseSession(v: unknown): Session | null {
  if (!isRecord(v)) return null;
  const user = parseSessionUser(v.user);
  if (!user || !isText(v.accessToken) || !isText(v.refreshToken)) return null;
  if (!isTime(v.accessExpiresAt) || !isTime(v.refreshExpiresAt)) return null;
  return {
    accessToken: v.accessToken,
    accessExpiresAt: v.accessExpiresAt,
    refreshToken: v.refreshToken,
    refreshExpiresAt: v.refreshExpiresAt,
    // 예전에 저장한 값에는 없다. 없으면 refresh token 만료만 본다
    ...(isTime(v.sessionExpiresAt) ? { sessionExpiresAt: v.sessionExpiresAt } : {}),
    ...(isTime(v.signedInAt) ? { signedInAt: v.signedInAt } : {}),
    user,
  };
}

const isEnd = (v: unknown): v is SessionEnd =>
  v === 'expired' || v === 'revoked' || v === 'signed-out';

function readEnd(): SessionEnd | null {
  try {
    const stored = localStorage.getItem(END_KEY);
    return isEnd(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeEnd(reason: SessionEnd | null) {
  try {
    if (reason) localStorage.setItem(END_KEY, reason);
    else localStorage.removeItem(END_KEY);
  } catch {
    // 저장소를 쓸 수 없으면 다른 탭에는 이유가 전해지지 않는다 (그 탭은 로그아웃으로 본다)
  }
}

/** 저장소에서 읽은 결과. expired: 저장된 값이 만료 시각을 넘겨서 방금 지웠다 */
interface Loaded {
  stored: Session | null;
  expired: boolean;
}

/** 저장소의 로그인 상태를 읽는다. 형식이 틀린 값과 만료 시각을 넘긴 값은 지우고 없는 것으로 본다 */
function load(): Loaded {
  try {
    const raw = localStorage.getItem(KEY);
    const stored = raw ? parseSession(JSON.parse(raw)) : null;
    if (stored && !sessionOver(stored)) return { stored, expired: false };
    // 이유를 먼저 적고 지운다: 다른 탭은 지워진 것을 볼 때 이유를 읽는다
    if (stored) writeEnd('expired');
    if (raw) localStorage.removeItem(KEY);
    return { stored: null, expired: stored !== null };
  } catch {
    return { stored: null, expired: false };
  }
}

/**
 * 저장소에 쓰지 못해 로그인 상태가 이 탭의 메모리에만 있다. 그때 저장소에 있던 값(raw)을 적어 둔다:
 * 나중에 읽은 값이 그것과 다르면 다른 탭이 쓴 것이라 저장소를 따른다.
 */
let memoryOnly: { raw: string | null } | null = null;

function rawStored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function save(next: Session | null) {
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
    memoryOnly = null;
  } catch {
    // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등): 이 탭에서만 로그인이 유지된다
    memoryOnly = next ? { raw: rawStored() } : null;
  }
}

let cache: Session | null | undefined;
/**
 * 이 탭에서 로그인 상태가 끝난 이유 가운데 아직 화면에 알리지 않은 것. 메모리에만 둔다:
 * 새로고침하거나 새로 연 탭은 이미 끝난 세션을 다시 알리지 않는다.
 */
let ended: SessionEnd | null = null;
/** 이 탭이 본 마지막으로 끝난 이유. 화면에 알린 뒤에도 둔다. 저장소에 적힌 이유를 읽지 못할 때 쓴다 */
let last: SessionEnd | null = null;
/** 끝난 이유를 적는다. 로그인했으면 null */
function note(reason: SessionEnd | null) {
  ended = reason;
  last = reason;
}
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/**
 * 이 탭에서 서버 응답(로그인 · GET /users/me · 회원 정보 저장)으로 받은 사용자의 회원 정보 입력 여부.
 * 메모리에만 둔다: 저장소에 남은 값은 낡았을 수 있다(다른 기기에서 입력을 마쳤을 수 있다).
 */
let confirmed: { userId: number; profileCompleted: boolean | undefined } | null = null;

/** 서버 응답으로 받은 사용자다 */
interface Write {
  confirmed?: boolean;
}

/** 저장소에서 읽은 값으로 메모리 값을 바꾼다. 로그인 상태였다가 없어졌으면 끝난 이유도 함께 정한다 */
function adopt({ stored, expired }: Loaded) {
  const had = cache != null;
  cache = stored;
  memoryOnly = null; // 이제 저장소에서 읽은 값이다
  if (stored) note(null);
  else if (expired) note('expired');
  // 다른 탭이 끝냈다: 그 탭이 적어 둔 이유를 따른다. 적힌 것이 없으면 로그아웃으로 본다 (만료 안내를 띄우지 않는다)
  else if (had) note(readEnd() ?? 'signed-out');
}

export const session = {
  /** 지금 로그인 상태 */
  get(): Session | null {
    if (cache === undefined) adopt(load());
    return cache ?? null;
  },
  /**
   * 지금 쓸 수 있는 로그인 상태. 저장해 둔 만료 시각(refresh token 만료 · 세션 절대 만료)을 넘겼으면
   * 서버에 묻지 않고 만료로 끝낸다.
   */
  live(now = Date.now()): Session | null {
    const current = session.get();
    if (!current || !sessionOver(current, now)) return current;
    // 메모리의 값이 낡았을 수 있다: 다른 탭이 그사이 다시 로그인했거나 토큰을 바꿨어도 storage 이벤트는 늦게 온다.
    // 저장소를 다시 읽어, 거기 있는 것이 여전히 그 만료된 세션일 때만 끝낸다 (다른 탭의 새 로그인을 지우지 않는다)
    const latest = session.reload();
    if (latest && !sessionOver(latest, now)) return latest;
    if (latest) session.end('expired');
    else if (ended !== 'expired' && readEnd() === null) {
      // 저장소에 아무것도 없고 끝난 이유도 적혀 있지 않다(저장소를 못 쓰는 환경 등): 이 탭이 본 대로 만료다
      note('expired');
      notify();
    }
    return null;
  },
  /**
   * 저장소에서 다시 읽는다. 다른 탭이 토큰을 바꿨을 수 있을 때 쓴다.
   * 저장소에 쓰지 못한 로그인은 메모리 값이 전부라 그대로 둔다 (비어 있는 저장소를 로그아웃으로 보지 않는다).
   * 그 뒤 다른 탭이 저장소를 바꿨으면 저장소를 따른다 (다른 탭의 로그인을 이 탭이 지우지 않게 한다)
   */
  reload(): Session | null {
    const before = session.get();
    if (memoryOnly && rawStored() === memoryOnly.raw) return before;
    const next = load();
    if (
      next.stored?.refreshToken !== before?.refreshToken ||
      next.stored?.user.userId !== before?.user.userId
    ) {
      adopt(next);
      notify();
    }
    return cache ?? null;
  },
  /** confirmed: 서버 응답으로 받은 사용자다(로그인, GET /users/me, 회원 정보 저장) */
  set(next: Session, { confirmed: fromServer = false }: Write = {}) {
    cache = next;
    note(null);
    if (fromServer) {
      confirmed = { userId: next.user.userId, profileCompleted: next.user.profileCompleted };
    }
    writeEnd(null);
    save(next);
    notify();
  },
  /**
   * 로그인한 사람의 정보만 바꾼다 (로그아웃했거나 다른 사람이면 아무것도 하지 않는다).
   * 토큰은 저장소의 최신 값을 그대로 둔다: 다른 탭이 토큰을 바꾸거나 다시 로그인한 뒤 storage 이벤트가 오기 전이면 메모리 값은 낡았다.
   * 낡은 토큰을 다시 적으면 다음 재발급에서 이미 쓴 토큰으로 보여 그 사람의 세션이 모두 폐기된다.
   */
  setUser(user: SessionUser, write: Write = {}) {
    const current = session.reload();
    if (current?.user.userId === user.userId) session.set({ ...current, user }, write);
  },
  /**
   * 지금 사용자의 회원 정보 입력 여부를 이 탭에서 서버로 확인했는가. 저장소에 남아 있던 값(앱을 막 열었을 때)은 낡았을 수 있어 false 다.
   * 낡은 값으로 화면을 막지 않을 때 쓴다(회원 정보 입력 전이면 회원 화면을 막는 DesignLayout)
   */
  confirmed(): boolean {
    const current = session.get();
    return (
      current !== null &&
      confirmed !== null &&
      confirmed.userId === current.user.userId &&
      confirmed.profileCompleted === current.user.profileCompleted
    );
  },
  /**
   * 로그인 상태를 끝낸다. 이유는 저장소에도 적어 다른 탭이 같은 이유로 따라오게 한다.
   * 이미 로그인 상태가 아니면 아무것도 하지 않는다 (먼저 정해진 이유를 덮지 않는다).
   */
  end(reason: SessionEnd) {
    if (!session.get()) return;
    cache = null;
    note(reason);
    writeEnd(reason); // 로그인 상태를 지우기 전에 적는다: 다른 탭은 지워진 것을 볼 때 이유를 읽는다
    save(null);
    notify();
  },
  /** 끝난 이유 가운데 아직 화면에 알리지 않은 것. 없으면 null */
  ended(): SessionEnd | null {
    session.get();
    return ended;
  },
  /**
   * 마지막으로 끝난 이유. 이미 알린 것과, 이 탭을 닫아 둔 사이에 다른 탭에서 끝난 것도 들어 있다. 다시 로그인하면 사라진다.
   * 저장소에 적힌 이유를 먼저 본다(저장소를 못 쓰면 이 탭이 본 이유)
   */
  lastEnd(): SessionEnd | null {
    session.get();
    return readEnd() ?? last;
  },
  /** 끝난 이유를 화면에 알렸다. 같은 안내를 다시 띄우지 않는다 */
  noticed() {
    if (ended === null) return;
    ended = null;
    notify();
  },
  /** 끝난 이유를 남기지 않고 처음 상태로 되돌린다 (테스트 정리) */
  clear() {
    cache = null;
    note(null);
    confirmed = null;
    writeEnd(null);
    save(null);
    notify();
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    adopt(load());
    notify();
  });
}

/** access token 이 곧 만료되거나 이미 만료됐는가 */
export function accessExpired(s: Session, now = Date.now()): boolean {
  return s.accessExpiresAt - SKEW_MS <= now;
}

/**
 * 저장해 둔 만료 시각으로 보아 세션이 이미 끝났는가. refresh token 만료와 세션 절대 만료 가운데 이른 쪽을 본다.
 * 만료 시각은 응답을 받은 때의 기기 시계로 정한 것이라 서버보다 이르지 않다. 그래도 시계가 바뀌었을 수 있어
 * 여유(END_GRACE_MS)를 넘겼을 때만 그렇다고 본다. 그 전에는 서버에 물어 답(AUTH401_4)을 따른다.
 */
export function sessionOver(s: Session, now = Date.now()): boolean {
  return Math.min(s.refreshExpiresAt, s.sessionExpiresAt ?? Infinity) + END_GRACE_MS <= now;
}

/** 백엔드가 준 유효 시간(초)으로 만료 시각을 정해 로그인 상태를 만든다. 토큰을 바꾼 것이면 로그인한 때는 부르는 쪽이 이어 준다 */
export function sessionFrom(
  tokens: {
    accessToken: string;
    accessTokenExpiresIn: number;
    refreshToken: string;
    refreshTokenExpiresIn: number;
    /** 세션 절대 만료까지 남은 시간(초). 예전 백엔드는 주지 않는다 */
    sessionExpiresIn?: number;
  },
  user: SessionUser,
  now = Date.now(),
): Session {
  return {
    accessToken: tokens.accessToken,
    accessExpiresAt: now + tokens.accessTokenExpiresIn * 1000,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: now + tokens.refreshTokenExpiresIn * 1000,
    ...(tokens.sessionExpiresIn === undefined
      ? {}
      : { sessionExpiresAt: now + tokens.sessionExpiresIn * 1000 }),
    signedInAt: now,
    user,
  };
}

/** 지금 로그인 상태. 로그인 · 로그아웃 · 토큰 교체 때 다시 그린다 */
export function useSession(): Session | null {
  return useSyncExternalStore(session.subscribe, session.get, () => null);
}

/** 로그인 상태가 끝난 이유 (아직 화면에 알리지 않은 것). 끝나거나 알리고 나면 다시 그린다 */
export function useSessionEnd(): SessionEnd | null {
  return useSyncExternalStore(session.subscribe, session.ended, () => null);
}
