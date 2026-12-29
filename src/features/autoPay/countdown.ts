import { useSyncExternalStore } from 'react';
import type { AutoPaymentState, ServerClock, MyAutoPayment } from '@/shared/api/autoPayment';
import { checkoutGone } from '@/shared/api/queries/checkouts';

/**
 * 결제 예정 시각까지 남은 시간(ms). 응답에 적힌 서버의 시각에서 응답을 받은 뒤 흐른 시간을 뺀다.
 * 기기의 시각은 틀릴 수 있어 쓰지 않는다. 받은 때(receivedAt)를 응답과 함께 두므로 캐시에서 꺼낸 값도 처음부터 다시 세지 않는다.
 */
export function msLeft(scheduledAt: string, { serverTime, receivedAt }: ServerClock): number {
  const passed = Math.max(0, performance.now() - receivedAt);
  return Date.parse(scheduledAt) - Date.parse(serverTime) - passed;
}

function everyTick(onTick: () => void) {
  const timer = window.setInterval(onTick, 250);
  return () => window.clearInterval(timer);
}

/** 남은 시간(초). 0 밑으로 내려가지 않는다. 예정 시각이 없거나 응답을 받기 전이면 null */
export const useSecondsLeft = (
  scheduledAt: string | null | undefined,
  clock: ServerClock | undefined,
): number | null =>
  useSyncExternalStore(everyTick, () =>
    !scheduledAt || !clock ? null : Math.max(0, Math.ceil(msLeft(scheduledAt, clock) / 1000)),
  );

const two = (n: number) => String(n).padStart(2, '0');

/** 남은 시간: "2분 05초" */
export const clockLeft = (seconds: number) =>
  `${Math.floor(seconds / 60)}분 ${two(seconds % 60)}초`;

/** 준비하는 동안과 0초가 된 뒤 */
const SOON_MS = 2000;
/** 남은 시간을 세는 동안 */
const COUNTING_MS = 10_000;

/** 상태를 다시 읽는 간격 (백엔드 문서의 3번). 끝났거나 켜지 않은 검색이면 그만 읽는다. 0초가 되는 때에는 기다리지 않고 읽는다 */
export function autoPayPoll(state: AutoPaymentState | undefined, error: Error | null) {
  if (checkoutGone(error)) return false;
  if (!state) return SOON_MS;
  const auto = state.autoPayment;
  switch (auto?.status) {
    case 'PREPARING':
      return SOON_MS;
    case 'SCHEDULED': {
      const left = auto.scheduledAt === null ? 0 : msLeft(auto.scheduledAt, state);
      return left > 0 ? Math.min(COUNTING_MS, left + 100) : SOON_MS;
    }
    // 결제가 시작되면 결제 진행 화면이 주문을 읽는다. 여기서는 끝났는지만 본다
    case 'PAYING':
    case 'UNKNOWN':
      return COUNTING_MS;
    default:
      return false;
  }
}

/** 끝나지 않은 자동 결제가 있는 동안에만 내 자동 결제를 다시 읽는다 */
export const whilePending = (mine: MyAutoPayment | undefined) =>
  mine?.pending ? COUNTING_MS : false;
