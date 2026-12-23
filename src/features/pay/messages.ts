import { CANCELLED_MESSAGE, passkeyFailureMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';
import { fieldErrorsOf } from '@/shared/api/profile';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { StepUpError } from '@/shared/auth/stepUp';

/** 결제하지 못한 이유를 알린 뒤 이어서 할 일 */
export type CheckoutNext =
  | 'travelers' // 탑승객 · 투숙객 칸으로
  | 'results' // 검색 결과로 (다른 조합 고르기)
  | 'mandate' // 결제 권한 등록으로
  | 'passkeys' // 패스키 등록으로
  | 'retry'; // 같은 일을 다시

export interface CheckoutProblem {
  message: string;
  /** 붉은 오류가 아니라 알림으로 보여 준다 (취소 · 다시 확인) */
  soft?: boolean;
  next?: CheckoutNext;
  /** 이 초안으로는 더 승인할 수 없다: 버리고 [결제 금액 확인]부터 */
  discard?: boolean;
  /** 여행자 목록을 다시 불러온다 */
  refreshTravelers?: boolean;
  /** 내 결제 권한을 다시 불러온다 */
  refreshMandate?: boolean;
  /** 이미 승인된 주문이다: 진행 상태를 읽어 맞는 화면으로 보낸다 */
  approved?: boolean;
  /** 다시 해도 나아지지 않는다: 버튼을 잠근다 */
  blocked?: boolean;
}

const MANDATE_AGAIN = '결제 권한을 다시 등록하면 결제할 수 있습니다.';

// 백엔드 에러 코드별로 무엇을 해야 하는지. 없는 코드는 서버 문구를 그대로 보여 준다.
// useServerMessage 는 서버 문구를 그대로 쓰고 이어서 할 일만 정한다 (여기 적은 말은 서버 문구가 오지 않았을 때만 쓴다)
const BY_CODE: Record<string, CheckoutProblem & { useServerMessage?: boolean }> = {
  CHECKOUT400_2: {
    message: '여행자 수가 검색한 인원과 다릅니다. 인원만큼 탑승객 · 투숙객을 골라 주세요.',
    next: 'travelers',
  },
  CHECKOUT400_3: {
    message:
      '항공권을 예약하려면 모든 여행자의 여권 정보가 필요합니다. 여권 정보가 없는 여행자를 고쳐 주세요.',
    next: 'travelers',
    refreshTravelers: true,
  },
  CHECKOUT400_4: {
    message:
      '여행이 끝나기 전에 만료되는 여권이 있습니다. 여권을 갱신한 뒤 새 여권 정보를 넣어 주세요.',
    useServerMessage: true,
    next: 'travelers',
    refreshTravelers: true,
  },
  TRAVELER404_1: {
    message: '고른 여행자를 찾을 수 없습니다. 목록을 다시 불러왔으니 다시 골라 주세요.',
    next: 'travelers',
    refreshTravelers: true,
  },
  COMBINATION404_1: {
    message: '결제할 조합이 없습니다. 검색 결과에서 항공권과 숙소를 골라 주세요.',
    next: 'results',
  },
  MANDATE404_2: {
    message: '사용할 수 있는 결제 권한이 없습니다. 결제 권한을 먼저 등록해 주세요.',
    next: 'mandate',
    refreshMandate: true,
    discard: true,
  },
  CHECKOUT409_5: {
    message: '금액을 확인한 뒤 결제 권한이 바뀌었습니다. 결제 금액을 다시 확인해 주세요.',
    refreshMandate: true,
    discard: true,
  },
  MANDATE422_1: {
    message: `결제 권한이 허용하지 않은 항목이 있습니다. 항공권과 숙소를 모두 허용하도록 ${MANDATE_AGAIN}`,
    next: 'mandate',
    refreshMandate: true,
    discard: true,
  },
  MANDATE422_2: {
    message: `결제 금액이 결제 권한의 1회 결제 한도를 넘었습니다. 1회 한도를 올려 ${MANDATE_AGAIN}`,
    next: 'mandate',
    refreshMandate: true,
    discard: true,
  },
  MANDATE422_3: {
    message: `결제 금액이 결제 권한의 이번 달 결제 한도를 넘었습니다. 월 한도를 올려 ${MANDATE_AGAIN}`,
    next: 'mandate',
    refreshMandate: true,
    discard: true,
  },
  CHECKOUT409_4: {
    message: '견적 유효시간이 지났습니다. 결제 금액을 다시 확인해 주세요.',
    discard: true,
  },
  CHECKOUT409_1: { message: '이미 승인한 주문입니다.', approved: true },
  CHECKOUT409_3: {
    message: '진행 중인 다른 결제가 있습니다. 그 결제가 끝난 뒤 다시 승인해 주세요.',
  },
  CHECKOUT404_1: {
    message: '주문을 찾을 수 없습니다. 결제 금액을 다시 확인해 주세요.',
    discard: true,
  },
  // 항공권 요금은 검색하고 15~30분이면 만료된다
  MERCHANT404_1: {
    message:
      '항공권이나 숙소의 요금이 만료됐거나 판매가 끝났습니다. 다시 검색해 지금 요금을 확인해 주세요.',
    next: 'results',
  },
  MERCHANT422_2: {
    message: '앱에서 바로 예약할 수 없는 상품입니다. 다른 항공편이나 숙소를 골라 주세요.',
    useServerMessage: true,
    next: 'results',
  },
  MERCHANT409_1: { message: '품절된 상품입니다. 다른 조합을 골라 주세요.', next: 'results' },
  MERCHANT502_1: {
    message: '판매자 서버에 오류가 발생해 금액을 확인하지 못했습니다.',
    next: 'retry',
  },
  MERCHANT504_1: {
    message: '판매자의 응답이 늦어 금액을 확인하지 못했습니다.',
    next: 'retry',
  },
  // 결제사 설정 문제라 다시 해도 같다
  CHECKOUT503_1: {
    message: '지금은 결제를 시작할 수 없습니다. 결제되지 않았고, 복구되면 다시 이용할 수 있습니다.',
    blocked: true,
  },
};

const NO_CONNECTION = '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/** 초안 만들기 · 승인이 실패했을 때 보여 줄 말과 이어서 할 일. 승인 결과를 모르는 경우는 따로 다룬다(ApprovalUnknownError) */
export function checkoutProblem(error: unknown): CheckoutProblem {
  if (error instanceof StepUpError) {
    if (error.reason === 'cancelled') {
      return { message: `${CANCELLED_MESSAGE} 결제되지 않았습니다.`, soft: true };
    }
    return {
      message: passkeyFailureMessage(error),
      next: error.reason === 'no-passkey' ? 'passkeys' : undefined,
    };
  }
  if (error instanceof AccountChangedError) return { message: error.message, blocked: true };
  if (!(error instanceof ApiError)) return { message: NO_CONNECTION, next: 'retry' };
  const { code, status, serverMessage } = error;
  // 성공 응답인데 내용을 읽지 못했다. 서버 문구("성공했습니다.")를 그대로 보여 주지 않는다
  if (status < 400) {
    return { message: '결제 금액을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.', next: 'retry' };
  }
  const known = code ? BY_CODE[code] : undefined;
  if (known) {
    const { useServerMessage, ...problem } = known;
    return useServerMessage && serverMessage ? { ...problem, message: serverMessage } : problem;
  }
  if (code?.startsWith('SEARCH404_')) {
    return {
      message: `${serverMessage ?? '검색을 찾을 수 없습니다.'} 검색 결과를 다시 확인해 주세요.`,
      next: 'results',
    };
  }
  if (code?.startsWith('PASSKEY')) return { message: passkeyFailureMessage(error) };
  // 칸 오류는 칸별 문구를 이어 적는다 (이 화면에는 적는 칸이 없다)
  const fields = Object.values(fieldErrorsOf(error));
  if (fields.length > 0) return { message: fields.join(' ') };
  return {
    message:
      serverMessage ?? `요청을 처리하지 못했습니다 (오류 ${status}). 잠시 뒤 다시 시도해 주세요.`,
    next: status >= 500 ? 'retry' : undefined,
  };
}

// 주문이 실패해 모두 되돌린 뒤 보여 줄 이유 (진행 상태의 failureCode)
const FAILURE_BY_CODE: Record<string, string> = {
  PAYMENT422_1: '카드 결제가 승인되지 않았습니다. 카드 한도와 상태를 확인해 주세요.',
  PAYMENT502_1: '결제사 서버에 오류가 발생했습니다.',
  PAYMENT504_1: '결제사의 응답이 늦어 결제를 마치지 못했습니다.',
  PAYMENT404_2: '결제할 카드를 찾을 수 없습니다. 결제 권한에 연결한 카드를 확인해 주세요.',
  MERCHANT404_1: '항공권이나 숙소의 요금이 만료됐거나 판매가 끝났습니다.',
  MERCHANT409_1: '그사이 상품이 품절됐습니다.',
  MERCHANT410_1: '잡아 둔 자리의 유효시간이 지났습니다.',
  MERCHANT422_1: '판매자가 예약을 받아들이지 않았습니다.',
  MERCHANT422_2: '앱에서 바로 예약할 수 없는 상품입니다.',
  MERCHANT502_1: '판매자 서버에 오류가 발생했습니다.',
  MERCHANT504_1: '판매자의 응답이 늦어 예약을 마치지 못했습니다.',
  CHECKOUT409_2: '그사이 판매자의 금액이 바뀌었습니다.',
};

/** 되돌린 주문(COMPENSATED)의 이유 한 문장 */
export const checkoutFailureText = (failureCode: string | null) =>
  (failureCode && FAILURE_BY_CODE[failureCode]) || '결제하는 중에 문제가 생겼습니다.';
