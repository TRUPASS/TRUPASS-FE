import { env } from '@/shared/lib/env';
import { AccountChangedError } from './accountChanged';
import { parseTokens, readFailure } from './payload';
import { accessExpired, session, sessionFrom, type Session, type SessionEnd } from './session';

// 토큰 없이 부르는 경로 (백엔드 SecurityConfig 의 열린 경로 가운데 FE 가 부르는 것)
// 공유받은 일정과 메일에서 멈추기는 로그인해 있어도 붙이지 않는다: 만료된 토큰을 붙이면 열린 경로여도 401 이 난다
const OPEN_PATH =
  /\/auth\/(google|refresh|logout)$|\/shared-trips\/[^/]+$|\/auto-payments\/cancel-by-token$/;
/** POST /auth/refresh 가 세션 만료(미사용 만료 · 절대 만료)를 알리는 에러 코드. 다시 로그인해야 한다 */
const SESSION_EXPIRED = 'AUTH401_4';

function apiOrigin(): string {
  try {
    return new URL(env.apiBaseUrl).origin;
  } catch {
    return '';
  }
}

/** 백엔드로 가는 요청인데 열린 경로가 아니면 토큰을 붙인다. 다른 곳으로 가는 요청에는 토큰을 싣지 않는다. */
function needsToken(url: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === apiOrigin() && !OPEN_PATH.test(u.pathname);
  } catch {
    return false;
  }
}

function withToken(request: Request, accessToken: string | undefined): Request {
  if (!accessToken) return request;
  const headers = new Headers(request.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  return new Request(request, { headers });
}

/**
 * API 클라이언트가 쓰는 fetch. 로그인 상태면 access token 을 붙이고, 만료됐으면 새 토큰 쌍을 받아 한 번만 다시 보낸다.
 * - 보내기 전: 만료 시각이 지났으면 먼저 바꾼다 (401 을 한 번 덜 받는다)
 * - 401 을 받으면: 토큰을 바꾼 뒤 같은 요청을 한 번 더 보낸다. 바꾸지 못하면(다시 로그인해야 함) 401 응답을 그대로 돌려준다
 * - 바꾼 토큰이 다른 사람의 것이면 바꾸지 못한 것으로 본다 (앞 사람의 요청을 다음 사람 이름으로 보내지 않는다)
 * - 저장해 둔 만료 시각을 이미 넘겼으면 토큰을 바꾸러 가지 않고 만료로 끝낸다 (요청은 로그인하지 않은 것으로 나간다)
 * - 요청에 signal 이 있으면 토큰을 기다리는 것도 그때까지다. 재발급은 멈추지 않고 두어, 받은 토큰을 다음 요청이 쓴다
 * - startedBy: 이 요청을 시작한 사람(userId). 실을 토큰이 그 사람의 것이 아니면 보내지 않고 AccountChangedError 를 던진다(authFetchAs)
 */
export async function authFetch(request: Request, startedBy?: number): Promise<Response> {
  // 호출하는 때의 fetch 를 써야 테스트의 MSW 가 가로챌 수 있다
  const send = (r: Request) => globalThis.fetch(r);
  let current = needsToken(request.url) ? session.live() : null;
  if (startedBy !== undefined && current?.user.userId !== startedBy)
    throw new AccountChangedError();
  if (!current) return send(request);

  const again = request.clone(); // 401 이면 다시 보낼 사본 (본문은 한 번만 읽을 수 있다)
  // 바꾼 토큰이 요청을 시작한 사람의 것이 아니면(그사이 다른 탭에서 다른 계정으로 로그인) 이 요청에는 쓰지 않는다
  const owner = current.user.userId;
  const mine = (s: Session | null) => (s?.user.userId === owner ? s : null);
  if (accessExpired(current)) {
    current = mine(await within(request.signal, refreshSession(current.refreshToken)));
    if (startedBy !== undefined && session.reload()?.user.userId !== startedBy) {
      throw new AccountChangedError();
    }
  }
  const first = await send(withToken(request, current?.accessToken));
  if (first.status !== 401 || !current) return first;

  const next = mine(await within(request.signal, refreshSession(current.refreshToken)));
  if (!next) {
    // 다른 계정으로 바뀌어서 다시 보내지 못한 것이면 그렇게 알린다. 세션이 끝났거나 토큰을 바꾸지 못했으면 401 을 그대로 돌려준다
    const now = session.reload()?.user.userId;
    if (startedBy !== undefined && now !== undefined && now !== startedBy) {
      throw new AccountChangedError();
    }
    return first;
  }
  return send(withToken(again, next.accessToken));
}

/** work 를 signal 이 끊길 때까지만 기다린다. 끊기면 그 까닭으로 던지고, work 는 그대로 둔다 */
function within<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason as Error);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * 요청을 시작한 사람에게 묶은 fetch. 개인 정보를 보내거나 계정을 바꾸는 요청(회원 정보 저장 · 탈퇴 · 여행자)에 쓴다.
 * 부르는 쪽이 보내기 직전에 로그인한 사람을 확인해도, 다른 탭이 저장소를 바꾼 뒤 storage 이벤트가 오기 전이면 앞 사람으로 보인다.
 * 그래서 실제로 토큰을 고르는 여기서 한 번 더 본다: 앞 사람의 내용이 다음 사람의 토큰으로 나가지 않는다.
 */
export const authFetchAs = (userId: number) => (request: Request) => authFetch(request, userId);

let inflight: Promise<Session | null> | null = null;

/**
 * refresh token 으로 새 토큰 쌍을 받아 로그인 상태를 바꾼다. 바꾸지 못하면 null.
 * refresh token 은 한 번만 쓸 수 있고, 이미 쓴 것을 다시 보내면 백엔드가 그 사람의 토큰을 모두 폐기한다. 그래서
 * - 같은 탭에서 동시에 부르면 한 번만 바꾸고 결과를 나눠 쓴다
 * - 다른 탭과는 Web Locks 로 차례를 맞추고, 차례가 오면 저장소를 다시 읽어 이미 바뀌었으면 그 토큰을 쓴다
 * - 응답을 기다리는 사이 로그아웃하거나 다시 로그인했으면 받은 결과로 세션을 저장하거나 지우지 않는다
 * - 401 이면 로그인 상태를 끝내고 이유를 남긴다: AUTH401_4 는 만료(expired), 그 밖의 401 은 폐기(revoked).
 *   서버에 닿지 못했거나 5xx 면 로그인 상태는 그대로 두고 이번 요청만 실패시킨다
 */
export function refreshSession(used: string): Promise<Session | null> {
  inflight ??= inTurn(() => rotate(used)).finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * 진행 중인 토큰 재발급이 끝난 뒤에 work 를 한다. 같은 탭의 재발급은 끝날 때까지 기다리고, 다른 탭과는 Web Locks 로 차례를 맞춘다.
 * 로그아웃이 쓴다: 백엔드는 로그아웃으로 폐기된 refresh token 으로 재발급이 오면 탈취로 보고 그 사람의 다른 기기 세션까지 모두 폐기한다.
 * 재발급이 서버에 먼저 닿게 한 뒤 로그아웃을 보내면, 로그아웃이 그 재발급이 받은 새 토큰까지 세션 단위로 폐기한다.
 * 기다리는 것은 각각 10초까지다: 재발급 응답이 오지 않아도 로그아웃(서버 폐기)은 보낸다.
 * 차례를 쥐고 있는 것도 10초까지다: 폐기 응답이 오지 않아도 다른 탭과 다음 로그인의 재발급이 멈추지 않게 한다.
 */
export function afterRefresh<T>(work: () => Promise<T>): Promise<T> {
  const waited = inflight
    ? Promise.race([inflight.catch(() => null), delay(AFTER_REFRESH_LIMIT_MS)])
    : Promise.resolve(null);
  return waited.then(() => inTurnWithin(work, AFTER_REFRESH_LIMIT_MS));
}

const delay = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

/** 재발급을 기다리는 한도. 넘기면 기다리지 않고 work 를 한다 (재발급이 끝나지 않아도 로그아웃은 보내야 한다) */
const AFTER_REFRESH_LIMIT_MS = 10_000;

/** 차례(Web Locks)를 limitMs 까지만 기다리고, 얻은 차례도 limitMs 까지만 쥔다. 기다리다 넘기면 차례 없이 한다 */
function inTurnWithin<T>(work: () => Promise<T>, limitMs: number): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return work();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limitMs);
  return new Promise<T>((resolve, reject) => {
    locks
      .request('tp.auth.refresh', { signal: controller.signal }, () => {
        clearTimeout(timer);
        return Promise.race([work().then(resolve, reject), delay(limitMs)]);
      })
      .catch((error: unknown) => {
        clearTimeout(timer);
        if (controller.signal.aborted) work().then(resolve, reject);
        else reject(error);
      });
  });
}

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return work();
  return new Promise<T>((resolve, reject) => {
    locks.request('tp.auth.refresh', () => work().then(resolve, reject)).catch(reject);
  });
}

async function rotate(used: string): Promise<Session | null> {
  const current = session.reload();
  if (!current) return null;
  if (current.refreshToken !== used && !accessExpired(current)) return current; // 다른 탭이 이미 바꿨다

  let response: Response;
  try {
    response = await globalThis.fetch(`${env.apiBaseUrl.replace(/\/+$/, '')}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
  } catch {
    return null; // 서버에 닿지 못했다. 로그인 상태는 그대로 두고 이번 요청만 실패시킨다
  }
  const end = response.status === 401 ? await endReason(response) : null;
  // 응답을 기다리는 사이 로그아웃했거나 다시 로그인했으면(다른 계정 포함) 지금 세션을 덮거나 지우지 않는다
  if (replacedSince(current)) return sameUserNow(current);
  if (end) {
    session.end(end); // refresh token 이 만료됐거나 폐기됐다: 다시 로그인해야 한다
    return null;
  }
  if (!response.ok) return null;
  const tokens = parseTokens(
    ((await response.json().catch(() => null)) as { result?: unknown } | null)?.result,
  );
  if (!tokens) return null;
  if (replacedSince(current)) return sameUserNow(current);
  // 같은 세션이다. 응답을 기다리는 사이 회원 정보 저장 등으로 사용자 정보가 바뀌었을 수 있으니 지금 값을 쓴다
  const next = {
    ...sessionFrom(tokens, session.get()?.user ?? current.user),
    signedInAt: current.signedInAt,
  };
  session.set(next);
  return next;
}

/** 거절(401)의 에러 코드로 로그인 상태가 끝난 이유를 가른다. 코드를 읽지 못해도 401 이면 폐기로 본다 */
async function endReason(response: Response): Promise<SessionEnd> {
  const { code } = readFailure(await response.json().catch(() => null));
  return code === SESSION_EXPIRED ? 'expired' : 'revoked';
}

// 아래 두 확인은 메모리 값이 아니라 저장소를 다시 읽어서 한다. 다른 탭이 저장소를 바꾼 뒤 storage 이벤트가 오기 전일 수 있다

/** 갱신을 시작할 때의 세션이 지금은 없거나 다른 것으로 바뀌었는가 (로그아웃, 다시 로그인) */
function replacedSince(started: Session): boolean {
  return session.reload()?.refreshToken !== started.refreshToken;
}

/** 바뀐 세션이 같은 사람의 쓸 수 있는 세션이면 그것을 쓴다. 로그아웃했거나 다른 사람이면 null */
function sameUserNow(started: Session): Session | null {
  const now = session.reload();
  return now && now.user.userId === started.user.userId && !accessExpired(now) ? now : null;
}
