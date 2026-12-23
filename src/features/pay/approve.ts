import { approveCheckout, type CheckoutDraft, type CheckoutProgress } from '@/shared/api/checkout';
import { ApiError } from '@/shared/api/client';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';

/** 승인 요청은 보냈지만 결과를 받지 못했다. 이미 결제가 시작됐을 수 있어 다시 보내지 않고 주문 상태부터 본다 */
export class ApprovalUnknownError extends Error {
  override readonly cause?: unknown;

  constructor(cause: unknown) {
    super('승인 결과를 받지 못했습니다');
    this.name = 'ApprovalUnknownError';
    this.cause = cause;
  }
}

/** 서버가 승인하지 않았다고 분명히 답한 5xx */
const REFUSED = ['CHECKOUT503_1', 'PASSKEY503_1', 'PASSKEY503_2'];

/**
 * 이 실패로는 서버가 요청을 받아들였는지 알 수 없는가: 연결이 끊김 · 읽지 못한 성공 응답 · 이유를 모르는 5xx.
 * refused: 받아들이지 않았다고 분명히 답한 5xx 코드
 */
export function resultUnknown(error: unknown, refused: readonly string[]): boolean {
  // 계정이 바뀌었으면 보내기 전에 멈춘 것이다
  if (error instanceof StepUpError || error instanceof AccountChangedError) return false;
  if (!(error instanceof ApiError)) return true;
  if (error.status === 408) return true;
  if (error.status >= 400 && error.status < 500) return false;
  return !(error.code && refused.includes(error.code));
}

/**
 * 초안을 승인한다. 결제마다 패스키가 필요한 권한이면 패스키 창을 띄우고 받은 토큰을 이 요청에 한 번 싣는다(토큰은 매번 새로 받는다).
 * 패스키 창을 띄우므로 사용자 동작(클릭) 안에서 부른다. 승인을 보낸 뒤 결과를 받지 못하면 ApprovalUnknownError 로 던진다.
 */
export async function approveDraft(
  { checkoutId, passkeyRequired }: Pick<CheckoutDraft, 'checkoutId' | 'passkeyRequired'>,
  owner: number,
  onSend?: () => void,
): Promise<CheckoutProgress> {
  let sent = false;
  const send = (stepUpToken?: string) => {
    sent = true;
    onSend?.();
    return approveCheckout(checkoutId, owner, stepUpToken);
  };
  try {
    return passkeyRequired ? await withStepUp('CHECKOUT_APPROVE', checkoutId, send) : await send();
  } catch (error) {
    if (sent && resultUnknown(error, REFUSED)) throw new ApprovalUnknownError(error);
    throw error;
  }
}
