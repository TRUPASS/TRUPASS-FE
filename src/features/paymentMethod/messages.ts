import { passkeyFailureMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';
import { CardRegisterError } from './register';
import { CardRemoveError } from './remove';

const INVALID = '카드 등록 정보가 올바르지 않습니다. 카드 등록을 처음부터 다시 진행해 주세요.';

// 백엔드 에러 코드(PaymentErrorCode)별로 화면에 보여 줄 말. 다시 하려면 무엇을 해야 하는지도 적는다
const BY_CODE: Record<string, string> = {
  COMMON400_1: INVALID,
  PAYMENT400_1: INVALID,
  PAYMENT422_3:
    '카드 등록이 승인되지 않았습니다. 카드 정보를 확인한 뒤 다시 등록하거나 다른 카드를 이용해 주세요.',
  PAYMENT502_1: '결제사 서버에 오류가 발생했습니다. 잠시 뒤 카드를 다시 등록해 주세요.',
  PAYMENT504_1: '결제사 응답 시간이 초과됐습니다. 잠시 뒤 카드를 다시 등록해 주세요.',
};

/** 요청은 보냈지만 결과를 받지 못했을 때. 카드가 등록됐을 수도 있다 */
const UNKNOWN_RESULT =
  '카드가 등록됐는지 확인하지 못했습니다. 카드 목록을 확인하고, 카드가 없으면 다시 등록해 주세요.';

/** 카드 등록(registerCard)이 실패했을 때 화면에 보여 줄 문장 */
export function cardRegisterMessage(error: unknown): string {
  if (!(error instanceof CardRegisterError)) return passkeyFailureMessage(error);
  const { canRetry, cause } = error;
  // 등록 요청까지 가지 못했다: 본인 확인이 실패한 이유를 보여 준다
  if (canRetry) return passkeyFailureMessage(cause);
  // 응답이 오지 않았거나, 성공 응답인데 카드 정보를 읽지 못했다
  if (!(cause instanceof ApiError) || cause.status < 400) return UNKNOWN_RESULT;
  return (
    (cause.code && BY_CODE[cause.code]) ||
    cause.serverMessage ||
    `카드를 등록하지 못했습니다 (오류 ${cause.status}). 잠시 뒤 다시 시도해 주세요.`
  );
}

// 삭제가 거절됐을 때 보여 줄 말. 결제사 오류면 카드는 그대로 남아 있다
const REMOVE_BY_CODE: Record<string, string> = {
  PAYMENT404_2: '이미 삭제된 카드입니다.',
  PAYMENT409_1:
    '결제 권한에 연결된 카드는 삭제할 수 없습니다. 결제 권한을 먼저 폐기하거나 다른 카드로 결제 권한을 다시 등록해 주세요.',
  PAYMENT502_1:
    '결제사 서버에 오류가 발생해 카드를 삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  PAYMENT504_1: '결제사 응답 시간이 초과돼 카드를 삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
};

/** 삭제 요청은 보냈지만 결과를 받지 못했을 때. 카드가 삭제됐을 수도 있다 */
const UNKNOWN_REMOVAL =
  '카드가 삭제됐는지 확인하지 못했습니다. 카드 목록을 확인하고, 카드가 남아 있으면 다시 삭제해 주세요.';

/** 카드 삭제(removeCard)가 실패했을 때 화면에 보여 줄 문장 */
export function cardRemoveMessage(error: unknown): string {
  if (!(error instanceof CardRemoveError)) return passkeyFailureMessage(error);
  const { sent, cause } = error;
  if (!sent) return passkeyFailureMessage(cause);
  if (!(cause instanceof ApiError) || cause.status < 400) return UNKNOWN_REMOVAL;
  return (
    (cause.code && REMOVE_BY_CODE[cause.code]) ||
    cause.serverMessage ||
    `카드를 삭제하지 못했습니다 (오류 ${cause.status}). 잠시 뒤 다시 시도해 주세요.`
  );
}
