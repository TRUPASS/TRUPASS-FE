import { ApiError } from '@/shared/api/client';
import { AccountChangedError } from '@/shared/auth/accountChanged';

/** 결제사에서 카드를 지우지 못해 끝내지 못했다. 서버는 패스키를 지우기 전에 멈춘다 */
const CARD_NOT_DELETED =
  '등록한 카드를 지우지 못해 초기화를 끝내지 못했습니다. 패스키는 그대로 남아 있습니다. 잠시 뒤 다시 눌러 주세요.';

/** 백엔드 에러 코드별 문장. 백엔드 message 와 같은 문구다 */
const BY_CODE: Record<string, string> = {
  PASSKEY403_1: '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.',
  PASSKEY403_7: '보안을 위해 다시 로그인한 뒤 패스키를 초기화해 주세요.',
  PASSKEY404_2: '진행 중인 패스키 초기화 요청이 없습니다. 다시 요청해 주세요.',
  PASSKEY409_3: '아직 패스키를 초기화할 수 없습니다. 안내한 시각 뒤에 다시 시도해 주세요.',
  PASSKEY429_1: '초기화 요청이 많습니다. 하루 뒤에 다시 시도해 주세요.',
  PASSKEY503_2: '지금은 본인 확인 기능을 사용할 수 없습니다.',
  PASSKEY503_3: '지금은 패스키 초기화를 할 수 없습니다.',
  PASSKEY503_4: '안내 메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
};

export type ResetAction = 'request' | 'cancel' | 'complete';

/** 응답을 받지 못했다. 서버가 처리했을 수도 있으므로 됐다고도 안 됐다고도 적지 않는다 */
const UNKNOWN: Record<ResetAction, string> = {
  request: '초기화를 요청했는지 확인하지 못했습니다. 아래에서 지금 상태를 확인해 주세요.',
  cancel: '요청을 취소했는지 확인하지 못했습니다. 아래에서 지금 상태를 확인해 주세요.',
  complete:
    '초기화가 끝났는지 확인하지 못했습니다. 등록된 패스키와 아래의 상태를 확인한 뒤 다시 시도해 주세요.',
};

/** Google 로그인한 지 10분이 지나 다시 로그인해야 하는가 */
export const resetNeedsLogin = (error: unknown) =>
  error instanceof ApiError && error.code === 'PASSKEY403_7';

export function resetFailureMessage(action: ResetAction, error: unknown): string {
  if (error instanceof AccountChangedError) return error.message;
  if (!(error instanceof ApiError)) return UNKNOWN[action];
  const { code } = error;
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (action === 'complete' && code?.startsWith('PAYMENT')) return CARD_NOT_DELETED;
  if (error.status >= 500 || error.status < 400) return UNKNOWN[action];
  return error.serverMessage ?? '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}
