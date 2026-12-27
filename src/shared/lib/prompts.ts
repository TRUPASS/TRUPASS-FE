import { useSyncExternalStore } from 'react';
import { session } from '@/shared/auth/session';

/** 검색 문장 세 개의 이름: 항공 · 숙소 · 체험 */
export type PromptKey = 'flight' | 'stay' | 'exp';
export type Prompts = Partial<Record<PromptKey, string>>;
/** 적은 문장과, 문장마다 적은 사람(userId). 로그인하기 전에 적은 문장에는 적은 사람이 없다 */
interface Saved {
  texts: Prompts;
  owners: Partial<Record<PromptKey, number>>;
}

// 적은 문장은 sessionStorage 에 담아 다음 화면(로그인 · 검색 중 · 결과)으로 넘긴다.
// 누가 적었는지도 저장소에 둔다: 만료된 뒤 새로고침해도, 다시 로그인한 사람이 같은 사람인지 가릴 수 있어야 한다.
// 둘을 한 값으로 적는다: 따로 적다가 하나만 저장되면 앞 사람의 문장이 다음에 로그인한 사람의 것이 된다
const KEY = 'tp.prompts.v2';
/** 예전 버전이 문장만 적어 둔 곳. 누가 적었는지 알 수 없어 쓰지 않고 지운다 */
const OLD_KEY = 'tp.prompts';
let cache: Saved | null = null;
const listeners = new Set<() => void>();

function load(): Saved {
  try {
    sessionStorage.removeItem(OLD_KEY);
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { texts: saved?.texts ?? {}, owners: saved?.owners ?? {} };
  } catch {
    return { texts: {}, owners: {} };
  }
}

function save(next: Saved) {
  cache = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장소를 쓸 수 없는 환경: 이 탭 안에서만 유지한다
  }
}

function read(): Saved {
  if (cache) return cache;
  cache = load();
  // 새로고침하거나 탭이 잠들어 있던 사이에 로그아웃했거나 다른 사람이 로그인했을 수 있다
  settle(cache);
  return cache;
}

/**
 * 지금 로그인 상태에서 남겨도 되는 문장만 남긴다. 지운 문장이 있으면 true.
 * - 직접 로그아웃했거나 탈퇴했으면(다른 탭에서 한 것 포함): 로그인한 사람이 적은 문장을 지운다
 * - 만료되거나 폐기됐으면: 남긴다. 같은 사람이 다시 로그인하면 이어 쓴다
 * - 로그인했으면: 다른 사람이 적은 문장을 지운다. 로그인하기 전에 적은 문장은 남기고, 이제 이 사람의 것으로 적어 둔다
 */
function settle({ texts, owners }: Saved): boolean {
  const userId = session.get()?.user.userId;
  const signedOut = userId === undefined && session.lastEnd() === 'signed-out';
  const kept: Saved = { texts: {}, owners: {} };
  let removed = false;
  let claimed = false;
  for (const key of Object.keys(texts) as PromptKey[]) {
    const owner = owners[key];
    if (owner !== undefined && (signedOut || (userId !== undefined && owner !== userId))) {
      removed = true;
      continue;
    }
    kept.texts[key] = texts[key];
    kept.owners[key] = owner ?? userId;
    if (owner === undefined && userId !== undefined) claimed = true;
  }
  if (removed || claimed) save(kept);
  return removed;
}

const notifyAll = () => listeners.forEach((notify) => notify());
const readTexts = () => read().texts;

export const prompts = {
  get: readTexts,
  put(key: PromptKey, value: string) {
    const { texts, owners } = read();
    // 고치지 않은 문장도 [검색]을 누르면 다시 담는다: 그때는 적은 사람을 바꾸지 않는다 (앞 사람의 문장이 다음 사람의 것이 되지 않게)
    const owner = texts[key] === value ? owners[key] : session.get()?.user.userId;
    save({ texts: { ...texts, [key]: value }, owners: { ...owners, [key]: owner } });
    notifyAll();
  },
  /** 적어 둔 문장이 하나라도 있는가 */
  any(): boolean {
    return Object.values(readTexts()).some(Boolean);
  },
  /** 로그인 상태가 바뀌었다: 남기면 안 되는 문장을 지우고(settle), 떠 있는 입력 칸(Ask)도 비우게 알린다 */
  sync() {
    if (settle(read())) notifyAll();
  },
};

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** 적어 둔 문장들. 바뀌면 다시 그린다. */
export function usePrompts(): Prompts {
  return useSyncExternalStore(subscribe, readTexts, readTexts);
}

/**
 * 화면에 보여 줄 문장 하나. 앞 화면에서 실제로 적은 문장이 있으면 그 문장, 없으면 시안의 예시 문장(fallback)이다.
 * 세 칸 가운데 일부만 적었다면 비운 칸은 "적지 않았습니다"가 되고 empty 가 참이다.
 */
export function usePromptText(key: PromptKey, fallback: string): { text: string; empty: boolean } {
  const saved = usePrompts();
  if (!Object.values(saved).some(Boolean)) return { text: fallback, empty: false };
  const value = saved[key];
  return value ? { text: value, empty: false } : { text: '적지 않았습니다', empty: true };
}
