// 카드 삭제: 패스키로 본인을 확인한 뒤 카드를 삭제한다.
import { deletePaymentMethod } from '@/shared/api/paymentMethod';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';

/** 카드를 삭제하지 못했다 */
export class CardRemoveError extends Error {
  /** 서버가 삭제 요청을 받았을 수 있다. false 면 본인 확인에서 멈췄고 카드는 그대로다 */
  readonly sent: boolean;
  /** 바탕이 된 에러 */
  override readonly cause: unknown;

  constructor(sent: boolean, cause: unknown) {
    super('카드를 삭제하지 못했습니다');
    this.name = 'CardRemoveError';
    this.sent = sent;
    this.cause = cause;
  }
}

/**
 * 패스키로 본인을 확인하고 카드를 삭제한다. 패스키 창을 하나 띄우므로 사용자 동작(클릭) 안에서 부른다.
 * 실패는 모두 CardRemoveError 로 던진다.
 */
export async function removeCard(paymentMethodId: number): Promise<void> {
  let sent = false;
  try {
    await withStepUp('PAYMENT_METHOD_DELETE', paymentMethodId, (stepUpToken) => {
      sent = true;
      return deletePaymentMethod(paymentMethodId, stepUpToken);
    });
  } catch (error) {
    // 요청을 보냈어도 재확인 토큰이 거절됐으면 서버는 카드를 건드리지 않았다
    throw new CardRemoveError(sent && !(error instanceof StepUpError), error);
  }
}
