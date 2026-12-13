// 카드 등록: PG 카드 등록창이 돌려준 값으로, 패스키로 본인을 확인한 뒤 카드를 등록한다.
// 재확인은 등록창을 열기 전이 아니라 등록 요청 직전에 한다 (재확인 토큰은 5분 동안 한 번만 쓸 수 있다).
import {
  registerPaymentMethod,
  type CardRegistration,
  type PaymentMethod,
} from '@/shared/api/paymentMethod';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';

/** 카드를 등록하지 못했다 */
export class CardRegisterError extends Error {
  /**
   * 등록 요청을 보내지 못했거나 본인 확인에서 거절됐다. PG 를 부르지 않았으므로 같은 인증 키로 다시 등록할 수 있다.
   * false 면 인증 키를 이미 썼을 수 있어서 카드 등록창부터 다시 해야 한다.
   */
  readonly canRetry: boolean;
  /** 바탕이 된 에러 */
  override readonly cause: unknown;

  constructor(canRetry: boolean, cause: unknown) {
    super('카드를 등록하지 못했습니다');
    this.name = 'CardRegisterError';
    this.canRetry = canRetry;
    this.cause = cause;
  }
}

/**
 * 패스키로 본인을 확인하고 카드를 등록한다. 패스키 창을 하나 띄우므로 사용자 동작(클릭) 안에서 부른다.
 * 실패는 모두 CardRegisterError 로 던진다.
 */
export async function registerCard(registration: CardRegistration): Promise<PaymentMethod> {
  let sent = false;
  try {
    return await withStepUp('PAYMENT_METHOD_REGISTER', undefined, (stepUpToken) => {
      sent = true;
      return registerPaymentMethod(registration, stepUpToken);
    });
  } catch (error) {
    throw new CardRegisterError(!sent || error instanceof StepUpError, error);
  }
}
