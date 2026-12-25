// Mock 자동 결제의 규칙. 백엔드(AutoPaymentReservationService)와 같은 순서 · 코드 · 문구다.
import type { Schemas } from '@/shared/api/client';
import type { MockMandate, MockPaymentMethod } from '../db';
import { MANDATE_ERRORS } from './mandate';
import { PAYMENT_ERRORS } from './payment';

/** 화면 주소에 ?mockScenario=autoPayClosed 를 붙이면 자동 결제를 열지 않은 서버처럼 답한다 */
export const AUTO_PAY_CLOSED = 'autoPayClosed';
/** 자동 결제를 켜고 시작할 때 화면 주소에 ?mockScenario=autoPaySoon 이 있으면 3분 대신 20초를 기다린다 (화면을 손으로 볼 때) */
export const AUTO_PAY_SOON = 'autoPaySoon';
export const AUTO_PAY_SOON_MS = 20_000;

/** 자동 결제 에러의 상태와 문구 (백엔드 AutoPaymentErrorCode 와 같다) */
export const AUTO_PAYMENT_ERRORS = {
  AUTOPAY404_1: { status: 404, message: '자동 결제를 찾을 수 없습니다.' },
  AUTOPAY404_2: { status: 404, message: '쓸 수 없는 링크입니다.' },
  AUTOPAY409_1: {
    status: 409,
    message: '이미 기다리는 자동 결제가 있습니다. 먼저 멈춘 뒤 다시 켜 주세요.',
  },
  AUTOPAY409_2: {
    status: 409,
    message: '이미 결제가 시작돼 멈출 수 없습니다. 예약이 끝나면 내 여행에서 취소할 수 있습니다.',
  },
  AUTOPAY503_1: { status: 503, message: '지금은 자동 결제를 켤 수 없습니다.' },
} as const;

export type AutoPaymentErrorCode = keyof typeof AUTO_PAYMENT_ERRORS;

/** POST /searches 의 autoPayment 칸 검사 (백엔드 SearchReqDTO.AutoPayment). 통과하면 빈 객체 */
export function autoPaymentErrors(value: unknown): Record<string, string> {
  const { travelerIds, personalInfoAgreed } = (value ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const ids = Array.isArray(travelerIds) ? (travelerIds as unknown[]) : [];
  if (ids.length < 1) errors['autoPayment.travelerIds'] = '비어 있을 수 없습니다';
  else if (ids.length > 10) errors['autoPayment.travelerIds'] = '크기가 0에서 10 사이여야 합니다';
  else if (new Set(ids).size !== ids.length) {
    errors['autoPayment.travelersDistinct'] = '같은 여행자를 두 번 넣을 수 없습니다.';
  }
  if (personalInfoAgreed !== true) {
    errors['autoPayment.personalInfoAgreed'] =
      '판매자에게 개인정보를 제공하는 데 동의해야 자동 결제를 켤 수 있습니다.';
  }
  return errors;
}

/** 지금 켤 수 없는 까닭. 켤 수 있으면 null */
export function autoPaymentBlock(
  open: boolean,
  waiting: boolean,
  mandate: MockMandate | undefined,
  cards: MockPaymentMethod[],
): Schemas['AutoPaymentBlock'] | null {
  const block = (code: string, { message }: { message: string }) => ({ code, message });
  if (!open) return block('AUTOPAY503_1', AUTO_PAYMENT_ERRORS.AUTOPAY503_1);
  if (waiting) return block('AUTOPAY409_1', AUTO_PAYMENT_ERRORS.AUTOPAY409_1);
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
