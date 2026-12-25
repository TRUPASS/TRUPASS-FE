// Mock 자동 결제의 규칙. 백엔드(AutoPaymentReservationService)와 같은 순서 · 코드 · 문구다.
import type { Schemas } from '@/shared/api/client';
import type { MockMandate, MockPaymentMethod } from '../db';
import { MANDATE_ERRORS } from './mandate';
import { PAYMENT_ERRORS } from './payment';

/** 화면 주소에 ?mockScenario=autoPayClosed 를 붙이면 자동 결제를 열지 않은 서버처럼 답한다 */
export const AUTO_PAY_CLOSED = 'autoPayClosed';

/** 자동 결제 에러의 상태와 문구 (백엔드 AutoPaymentErrorCode 와 같다) */
export const AUTO_PAYMENT_ERRORS = {
  AUTOPAY503_1: { status: 503, message: '지금은 자동 결제를 켤 수 없습니다.' },
} as const;

/** 지금 켤 수 없는 까닭. 켤 수 있으면 null */
export function autoPaymentBlock(
  open: boolean,
  mandate: MockMandate | undefined,
  cards: MockPaymentMethod[],
): Schemas['AutoPaymentBlock'] | null {
  const block = (code: string, { message }: { message: string }) => ({ code, message });
  if (!open) return block('AUTOPAY503_1', AUTO_PAYMENT_ERRORS.AUTOPAY503_1);
  if (!mandate) return block('MANDATE404_2', MANDATE_ERRORS.MANDATE404_2);
  const { approvalMode, allowedItems } = mandate.document;
  if (approvalMode !== 'AUTO_AFTER_NOTICE') {
    return block('MANDATE409_2', MANDATE_ERRORS.MANDATE409_2);
  }
  if (!allowedItems.includes('FLIGHT') || !allowedItems.includes('STAY')) {
    return block('MANDATE422_1', MANDATE_ERRORS.MANDATE422_1);
  }
  if (!cards.some((card) => card.paymentMethodId === mandate.paymentMethodId)) {
    return block('PAYMENT404_2', PAYMENT_ERRORS.PAYMENT404_2);
  }
  return null;
}
