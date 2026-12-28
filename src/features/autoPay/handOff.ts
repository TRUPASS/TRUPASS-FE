import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { still } from '@/shared/lib/capture';

/** 검색 중 화면에서 막 끝난 검색의 결과로 넘어온 이동 상태(history state). 결과 화면이 한 번 쓰고 지운다 */
export const SEARCH_DONE = { searchDone: true } as const;

const justDone = (state: unknown) =>
  typeof state === 'object' && state !== null && 'searchDone' in state;

/** 넘어가기 전에 기다리는 시간(초) */
export const HAND_OFF_SECONDS = 10;

/** 손을 뗀 뒤 click 을 기다리는 시간(ms). 터치의 click 은 손을 떼고 조금 뒤에 오고, 누른 채 벗어나면 오지 않기도 한다 */
const CLICK_WAIT_MS = 500;

/**
 * 검색 중 화면에서 막 넘어왔고 자동 결제가 기다리고 있으면(active) 10초 뒤 to 로 넘긴다. 넘어갈 때까지 남은 초를 준다. 넘기지 않으면 null.
 * - 화면을 누르거나 스크롤하거나 키를 누르면 그만둔다. 결과를 보고 있는 사람을 데려가지 않는다.
 * - 누르면 바로 그만두지만 null 은 click 이 온 뒤에 준다. 누르는 동안 문장을 지우면 줄이 낮아지며 버튼과 그 아래가 움직여, click 이 누른 것이 아닌 곳으로 간다.
 * - 뒤로 가기 · 새로고침 · 메일 링크로 열었을 때는 넘기지 않는다: 이동 상태로 구분하고 바로 지운다.
 */
export function useHandOff(active: boolean, to: string): number | null {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const marked = justDone(state);
  // on: 넘기려고 센다 · pressed: 눌러서 그만뒀고 아직 click 이 오지 않았다 · off: 넘기지 않는다
  const [step, setStep] = useState<'on' | 'pressed' | 'off'>(marked && !still ? 'on' : 'off');
  const [left, setLeft] = useState(HAND_OFF_SECONDS);

  useEffect(() => {
    if (!marked) return;
    void navigate(pathname + search, { replace: true, state: null, preventScrollReset: true });
  }, [marked, navigate, pathname, search]);

  const shown = step !== 'off';
  useEffect(() => {
    if (!shown) return;
    let wait = 0;
    const stay = () => setStep('off');
    const press = () => {
      window.clearTimeout(wait);
      setStep('pressed');
    };
    const release = () => {
      window.clearTimeout(wait);
      wait = window.setTimeout(stay, CLICK_WAIT_MS);
    };
    // 화면이 바뀌며 저절로 움직인 스크롤은 세지 않는다
    const from = window.scrollY;
    const onScroll = () => {
      if (Math.abs(window.scrollY - from) > 4) stay();
    };
    const acts = Object.entries({
      pointerdown: press,
      pointerup: release,
      click: stay,
      // 누른 것이 스크롤 · 끌기 · 메뉴로 바뀌었다. click 은 오지 않는다
      pointercancel: stay,
      contextmenu: stay,
      wheel: stay,
      keydown: stay,
    });
    for (const [act, run] of acts)
      window.addEventListener(act, run, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(wait);
      for (const [act, run] of acts) window.removeEventListener(act, run, { capture: true });
      window.removeEventListener('scroll', onScroll);
    };
  }, [shown]);

  const going = step === 'on' && active;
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

  return shown && active ? left : null;
}
