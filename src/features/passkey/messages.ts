import { ApiError } from '@/shared/api/client';
import { StepUpError, type StepUpFailure } from '@/shared/auth/stepUp';
import { PasskeyRegisterError, type RegisterFailure } from './register';

// 백엔드 에러 코드(PasskeyErrorCode)별로 화면에 보여 줄 말. 백엔드 message 와 같은 문구다
const BY_CODE: Record<string, string> = {
  PASSKEY400_1: '확인 시간이 지났습니다. 다시 시도해 주세요.',
  PASSKEY400_2: '패스키를 확인하지 못했습니다.',
  PASSKEY403_1: '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.',
  PASSKEY403_2: '본인 확인이 필요합니다.',
  PASSKEY403_3: '본인 확인이 만료되었거나 유효하지 않습니다.',
  PASSKEY403_4: '보안을 위해 다시 로그인한 뒤 패스키를 등록해 주세요.',
  PASSKEY403_5:
    '최근에 등록한 패스키로는 다른 패스키를 삭제할 수 없습니다. 먼저 등록한 패스키로 확인해 주세요.',
  PASSKEY403_6: '보안을 위해 다시 로그인한 뒤 진행해 주세요.',
  PASSKEY404_1: '패스키를 찾을 수 없습니다.',
  PASSKEY409_1: '이미 등록된 패스키입니다.',
  PASSKEY409_2: '패스키는 10개까지 등록할 수 있습니다.',
  PASSKEY503_1: '지금은 본인 확인을 할 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
  PASSKEY503_2: '지금은 본인 확인 기능을 사용할 수 없습니다.',
};

/** 패스키를 쓸 수 없는 브라우저에 보여 줄 말 */
export const UNSUPPORTED_MESSAGE =
  '이 브라우저는 패스키를 지원하지 않습니다. 최신 Chrome · Safari · Edge 에서 이용해 주세요.';

/** 첫 패스키 등록에 필요한 "방금 로그인한 상태"가 아닐 때 보여 줄 말 */
export const RELOGIN_MESSAGE =
  '첫 패스키는 방금 로그인한 상태(10분 이내)에서만 등록할 수 있습니다. 다시 로그인한 뒤 등록해 주세요.';

/** 마지막 패스키를 지우기 전에 알리는 말. 카드는 지울 때가 아니라 새 패스키를 등록할 때 없어진다. 카드가 있는지는 묻지 않는다 */
export const LAST_PASSKEY_MESSAGE =
  '마지막 패스키입니다. 지운 뒤 패스키를 새로 등록하면, 등록한 카드가 삭제되고 결제 권한이 폐기됩니다.';

/**
 * 패스키가 없는 회원에게 새로 등록하기 전에 알리는 말. 마지막 패스키를 예전에 지운 회원은 그때의 안내를 보지 못했거나 잊었을 수 있다.
 * 카드가 있는지는 묻지 않아 처음 등록하는 회원에게도 보인다. 그래서 카드가 있을 때의 일이라고 적는다
 */
export const FIRST_PASSKEY_MESSAGE =
  '예전에 등록한 카드가 있으면, 패스키를 새로 등록할 때 카드가 삭제되고 결제 권한이 폐기됩니다.';

/** 사용자가 패스키 창을 닫았을 때. 에러가 아니라 알림이다 */
export const CANCELLED_MESSAGE = '취소했습니다.';

const UNAVAILABLE = BY_CODE.PASSKEY503_1 as string;

// 등록 · 재확인이 끝나지 못한 이유별로 화면에 보여 줄 말
const BY_REASON: Record<RegisterFailure | StepUpFailure, string> = {
  unsupported: UNSUPPORTED_MESSAGE,
  relogin: RELOGIN_MESSAGE,
  cancelled: CANCELLED_MESSAGE,
  'already-registered': '이 기기에는 이미 패스키가 등록되어 있습니다.',
  limit: BY_CODE.PASSKEY409_2 as string,
  failed: '패스키를 확인하지 못했습니다. 다시 시도해 주세요.',
  unavailable: UNAVAILABLE,
  'old-cards':
    '예전에 등록한 카드를 지우지 못해 패스키를 등록하지 않았습니다. 잠시 뒤 다시 등록해 주세요.',
  'no-passkey': BY_CODE.PASSKEY403_1 as string,
  'approver-too-new': BY_CODE.PASSKEY403_5 as string,
};

/** 등록 · 재확인이 끝나지 못한 이유를 문장으로 바꾼다 */
export function passkeyReasonMessage(reason: RegisterFailure | StepUpFailure): string {
  return BY_REASON[reason];
}

/** 패스키 API 가 실패했을 때 보여 줄 문장 */
export function passkeyErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && BY_CODE[error.code]) return BY_CODE[error.code] as string;
    if (error.serverMessage) return error.serverMessage;
    return `요청을 처리하지 못했습니다 (오류 ${error.status}). 잠시 뒤 다시 시도해 주세요.`;
  }
  return '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}

/** 실패의 바탕에 서버 에러가 있으면 그 코드 (등록 실패 → 재확인 실패 → 서버 에러 순으로 감싸여 있다) */
function serverCode(error: unknown): string | undefined {
  let at = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (at instanceof ApiError) return at.code;
    if (!(at instanceof PasskeyRegisterError || at instanceof StepUpError)) return undefined;
    at = at.cause;
  }
  return undefined;
}

/** 패스키 등록 · 삭제 · 재확인이 실패했을 때 화면에 보여 줄 문장 */
export function passkeyFailureMessage(error: unknown): string {
  if (error instanceof PasskeyRegisterError || error instanceof StepUpError) {
    // 서버가 이유를 알려 준 실패는 그 문구를 쓴다 (예: 확인 시간이 지났습니다)
    const code = error.reason === 'failed' ? serverCode(error) : undefined;
    return (code && BY_CODE[code]) || BY_REASON[error.reason];
  }
  return passkeyErrorMessage(error);
}
