import { ApiError } from '@/shared/api/client';
import { AccountChangedError } from '@/shared/auth/accountChanged';

/** 멈추지 못했거나 멈췄는지 모를 때의 문장. 멈췄다는 말은 서버가 준 상태를 보고만 한다 */
export function stopFailureText(error: Error): string {
  if (error instanceof AccountChangedError) return error.message;
  if (error instanceof ApiError && error.serverMessage) return error.serverMessage;
  return '응답을 받지 못해 자동 결제가 멈췄는지 알 수 없습니다. 상태를 다시 확인하고 있습니다. 계속 켜져 있으면 다시 눌러 주세요.';
}

/** 결제가 이미 시작돼 멈추지 못했다 */
export const stoppedTooLate = (error: unknown) =>
  error instanceof ApiError && error.code === 'AUTOPAY409_2';

/** 멈추려 했지만 늦어서 결제 진행 화면으로 넘어온 이동 상태(history state). 그 화면이 멈추지 못했다고 알린다 */
export const STOP_TOO_LATE = { stopTooLate: true } as const;

export const wasTooLate = (state: unknown) =>
  typeof state === 'object' && state !== null && 'stopTooLate' in state;
