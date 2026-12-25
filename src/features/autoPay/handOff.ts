import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { still } from '@/shared/lib/capture';

/** 검색 중 화면에서 막 끝난 검색의 결과로 넘어온 이동 상태(history state). 결과 화면이 한 번 쓰고 지운다 */
export const SEARCH_DONE = { searchDone: true } as const;

const justDone = (state: unknown) =>
  typeof state === 'object' && state !== null && 'searchDone' in state;

/** 넘어가기 전에 기다리는 시간(초) */
export const HAND_OFF_SECONDS = 10;

/**
 * 검색 중 화면에서 막 넘어왔고 자동 결제가 기다리고 있으면(active) 10초 뒤 to 로 넘긴다. 넘어갈 때까지 남은 초를 준다. 넘기지 않으면 null.
 * - 화면을 누르거나 스크롤하거나 키를 누르면 그만둔다. 결과를 보고 있는 사람을 데려가지 않는다.
 * - 뒤로 가기 · 새로고침 · 메일 링크로 열었을 때는 넘기지 않는다: 이동 상태로 구분하고 바로 지운다.
 */
export function useHandOff(active: boolean, to: string): number | null {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const marked = justDone(state);
  const [armed, setArmed] = useState(marked && !still);
  const [left, setLeft] = useState(HAND_OFF_SECONDS);

  useEffect(() => {
    if (!marked) return;
    void navigate(pathname + search, { replace: true, state: null, preventScrollReset: true });
  }, [marked, navigate, pathname, search]);

  useEffect(() => {
    if (!armed) return;
    const stay = () => setArmed(false);
    // 화면이 바뀌며 저절로 움직인 스크롤은 세지 않는다
    const from = window.scrollY;
    const onScroll = () => {
      if (Math.abs(window.scrollY - from) > 4) stay();
    };
    const acts = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const;
    for (const act of acts) window.addEventListener(act, stay, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      for (const act of acts) window.removeEventListener(act, stay, { capture: true });
      window.removeEventListener('scroll', onScroll);
    };
  }, [armed]);

  const going = armed && active;
  useEffect(() => {
    if (!going) return;
    // 보여 주는 초가 밀려도 넘어가는 때는 밀리지 않게 따로 잰다
    const until = performance.now() + HAND_OFF_SECONDS * 1000;
    const tick = window.setInterval(
      () => setLeft(Math.max(1, Math.ceil((until - performance.now()) / 1000))),
      250,
    );
    const go = window.setTimeout(() => void navigate(to), HAND_OFF_SECONDS * 1000);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(go);
    };
  }, [going, navigate, to]);

  return going ? left : null;
}
