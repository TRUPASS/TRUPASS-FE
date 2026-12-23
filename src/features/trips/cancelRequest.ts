import { useRef, useState } from 'react';
import { passkeyFailureMessage } from '@/features/passkey/messages';
import { resultUnknown } from '@/features/pay/approve';
import { cancelCheckout, type CancellationQuote } from '@/shared/api/checkout';
import { ApiError } from '@/shared/api/client';
import { useBookingUpdate } from '@/shared/api/queries/checkouts';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';

export interface CancelProblem {
  message: string;
  /** 사용자가 스스로 멈췄다. 에러로 보이지 않게 한다 */
  soft?: boolean;
  /**
   * 이어서 할 일. requote: 새 금액을 받아 다시 확인받는다. passkeys: 패스키 등록으로 보낸다.
   * stop: 이 창에서는 더 할 수 있는 것이 없다. 없으면 같은 견적으로 다시 누를 수 있다
   */
  next?: 'requote' | 'passkeys' | 'stop';
  /** 이 화면이 아는 예약 상태가 낡았다. 주문과 내 여행을 다시 읽는다 */
  reload?: boolean;
}

const KEPT = '예약은 그대로입니다.';

// 견적을 받지 못하거나 취소를 시작하지 못한 이유. 모두 아무것도 바뀌기 전에 오는 답이다
const BY_CODE: Record<string, CancelProblem> = {
  CHECKOUT404_1: { message: '주문을 찾을 수 없습니다.', next: 'stop', reload: true },
  CHECKOUT409_1: {
    message: '이미 취소하는 중이거나 취소된 예약입니다. 여행의 지금 상태를 확인해 주세요.',
    next: 'stop',
    reload: true,
  },
  CHECKOUT409_7: {
    message: '출발일부터는 여기에서 취소할 수 없습니다. 항공사와 숙소에 직접 문의해 주세요.',
    next: 'stop',
    reload: true,
  },
  CHECKOUT409_8: {
    message: '돌려받을 금액이 바뀌어 취소하지 않았습니다. 새 금액을 확인하고 다시 진행해 주세요.',
    next: 'requote',
  },
  CHECKOUT503_2: {
    message: `지금은 결제를 환불할 수 없어 취소하지 못했습니다. ${KEPT} 잠시 뒤 다시 시도해 주세요.`,
    next: 'stop',
  },
  MERCHANT422_1: { message: `판매자가 취소를 받지 않습니다. ${KEPT}` },
  MERCHANT502_1: {
    message: `판매자 서버에 오류가 있어 취소하지 못했습니다. ${KEPT} 잠시 뒤 다시 시도해 주세요.`,
  },
  MERCHANT504_1: {
    message: `판매자가 제때 답하지 않아 취소하지 못했습니다. ${KEPT} 잠시 뒤 다시 시도해 주세요.`,
  },
};

/** 서버가 취소를 시작하지 않았다고 분명히 답한 5xx. 판매자에게 금액을 묻는 일은 취소를 시작하기 전에 한다 */
const REFUSED = ['CHECKOUT503_2', 'MERCHANT502_1', 'MERCHANT504_1', 'PASSKEY503_1', 'PASSKEY503_2'];

const UNKNOWN: CancelProblem = {
  message:
    '취소 요청의 결과를 받지 못했습니다. 이미 취소가 시작됐을 수 있으니 이 창을 닫고 여행의 상태를 확인해 주세요.',
  next: 'stop',
  reload: true,
};

/** 견적이나 취소가 실패했을 때 보여 줄 말과 이어서 할 일 */
export function cancelProblem(error: unknown): CancelProblem {
  if (error instanceof AccountChangedError) return { message: error.message, next: 'stop' };
  if (error instanceof StepUpError) {
    if (error.reason === 'cancelled') {
      return { message: `본인 확인을 멈췄습니다. ${KEPT}`, soft: true };
    }
    return {
      message: passkeyFailureMessage(error),
      next: error.reason === 'no-passkey' ? 'passkeys' : undefined,
    };
  }
  if (!(error instanceof ApiError)) {
    return { message: `서버에 연결하지 못했습니다. ${KEPT} 잠시 뒤 다시 시도해 주세요.` };
  }
  const { code, status, serverMessage } = error;
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (code?.startsWith('PASSKEY')) return { message: passkeyFailureMessage(error) };
  // 성공 응답인데 내용을 읽지 못했다. 서버 문구("성공했습니다.")를 그대로 보여 주지 않는다
  const own = status >= 400 ? serverMessage : undefined;
  return { message: own ?? '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
}

/**
 * 화면에서 확인받은 견적으로 예약을 취소한다. 누를 때마다 패스키 창을 띄우고, 받은 토큰은 이 요청에 한 번만 싣는다.
 * 취소를 보낸 뒤 결과를 받지 못했으면 다시 보내지 않고 주문 상태부터 다시 읽는다.
 */
export function useCancelBooking(checkoutId: number, owner: number, onStarted: () => void) {
  const { started, reload } = useBookingUpdate(checkoutId);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CancelProblem | null>(null);

  /** 실패하면 그 이유를 돌려준다 */
  const cancel = async (quote: CancellationQuote): Promise<CancelProblem | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setProblem(null);
    let sent = false;
    try {
      // 다른 탭에서 계정이 바뀐 것을 이 탭이 아직 모를 수 있다. 되돌릴 수 없는 일이라 저장소를 다시 보고 보낸다
      if (session.reload()?.user.userId !== owner) throw new AccountChangedError();
      const progress = await withStepUp('BOOKING_CANCEL', checkoutId, (token) => {
        sent = true;
        return cancelCheckout(checkoutId, quote.refundAmount, owner, token);
      });
      if (await started(owner, progress)) onStarted();
      return null;
    } catch (error) {
      const found = sent && resultUnknown(error, REFUSED) ? UNKNOWN : cancelProblem(error);
      setProblem(found);
      if (found.reload) reload();
      return found;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, problem, cancel };
}
