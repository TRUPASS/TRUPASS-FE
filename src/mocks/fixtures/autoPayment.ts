// Mock 자동 결제의 규칙. 백엔드(AutoPaymentReservationService)와 같은 순서 · 코드 · 문구다.
import type { Schemas } from '@/shared/api/client';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import type { MockMandate, MockPaymentMethod } from '../db';
import { MANDATE_ERRORS, registerMandateBodyErrors } from './mandate';
import { PAYMENT_ERRORS } from './payment';

/** 화면 주소에 ?mockScenario=autoPayClosed 를 붙이면 자동 결제를 열지 않은 서버처럼 답한다 */
export const AUTO_PAY_CLOSED = 'autoPayClosed';
/** 자동 결제를 켜고 시작할 때 화면 주소에 ?mockScenario=autoPaySoon 이 있으면 고른 시간 대신 20초를 기다린다 (화면을 손으로 볼 때) */
export const AUTO_PAY_SOON = 'autoPaySoon';
export const AUTO_PAY_SOON_MS = 20_000;

/** 자동 결제 에러의 상태와 문구 (백엔드 AutoPaymentErrorCode 와 같다) */
export const AUTO_PAYMENT_ERRORS = {
  AUTOPAY400_1: { status: 400, message: '서명을 확인하지 못했습니다. 다시 서명해 주세요.' },
  AUTOPAY404_1: { status: 404, message: '자동 결제를 찾을 수 없습니다.' },
  AUTOPAY404_2: { status: 404, message: '쓸 수 없는 링크입니다.' },
  AUTOPAY404_3: { status: 404, message: '조건부 자동 결제를 찾을 수 없습니다.' },
  AUTOPAY409_1: {
    status: 409,
    message: '이미 기다리는 자동 결제가 있습니다. 먼저 멈춘 뒤 다시 켜 주세요.',
  },
  AUTOPAY409_2: {
    status: 409,
    message: '이미 결제가 시작돼 멈출 수 없습니다. 예약이 끝나면 내 여행에서 취소할 수 있습니다.',
  },
  AUTOPAY409_3: {
    status: 409,
    message: '이미 걸어 둔 조건부 자동 결제가 있습니다. 먼저 멈춘 뒤 다시 걸어 주세요.',
  },
  AUTOPAY410_1: { status: 410, message: '서명 요청이 만료됐습니다. 다시 시도해 주세요.' },
  AUTOPAY422_1: {
    status: 422,
    message: '지금 가격이 이미 목표가 이하입니다. 바로 결제해 주세요.',
  },
  AUTOPAY422_2: {
    status: 422,
    message: '기한은 내일부터 30일 안, 출발일 전날까지 정할 수 있습니다.',
  },
  AUTOPAY422_3: {
    status: 422,
    message: '기한이 결제 권한의 유효기간을 넘습니다. 기한을 앞당겨 주세요.',
  },
  AUTOPAY422_4: {
    status: 422,
    message:
      '밤 11시부터 오전 8시 사이에도 자동으로 결제하는 데 동의해야 이 시간대를 고를 수 있습니다.',
  },
  AUTOPAY503_1: { status: 503, message: '지금은 자동 결제를 켤 수 없습니다.' },
  AUTOPAY503_2: {
    status: 503,
    message: '지금은 자동 결제를 켤 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
  },
} as const;

export type AutoPaymentErrorCode = keyof typeof AUTO_PAYMENT_ERRORS;

/** POST /searches 의 autoPayment 칸 검사 (백엔드 SearchReqDTO.AutoPayment). 서명 없이 여행자만 보내던 예전 모양도 여기서 걸린다. 통과하면 빈 객체 */
export const autoPaymentErrors = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(registerMandateBodyErrors(value) ?? {}).map(([field, message]) => [
      `autoPayment.${field}`,
      message,
    ]),
  );

/** 서명 준비 본문의 여행자 · 대기 시간 · 동의 검사 (백엔드 AutoPaymentReqDTO.Terms). 문장은 검색과 같은 검사를 따로 한다. 통과하면 빈 객체 */
export function autoPaymentTermsErrors(value: unknown): Record<string, string> {
  const { travelerIds, waitMinutes, personalInfoAgreed } = (value ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const ids = Array.isArray(travelerIds) ? (travelerIds as unknown[]) : [];
  if (ids.length < 1) errors.travelerIds = '비어 있을 수 없습니다';
  else if (ids.length > 10) errors.travelerIds = '크기가 0에서 10 사이여야 합니다';
  else if (new Set(ids).size !== ids.length) {
    errors.travelersDistinct = '같은 여행자를 두 번 넣을 수 없습니다.';
  }
  const minutes = Number.isInteger(waitMinutes) ? Number(waitMinutes) : 0;
  if (waitMinutes != null && !(minutes >= 3 && minutes <= 7)) {
    errors.waitMinutes = '3에서 7 사이여야 합니다';
  }
  if (personalInfoAgreed !== true) {
    errors.personalInfoAgreed =
      '판매자에게 개인정보를 제공하는 데 동의해야 자동 결제를 켤 수 있습니다.';
  }
  return errors;
}

/** 대기 시간을 적지 않았을 때 (분) */
export const DEFAULT_WAIT_MINUTES = 3;

/** 자동 결제 서명 요청의 번호 앞글자와 원문의 종류 (백엔드 SignedKind.AUTO_PAYMENT) */
export const AUTO_PAYMENT_SIGNING = { prefix: 'aps_', type: 'trupass.auto-payment.v1' };

/** 조건부 자동 결제 서명 요청 (백엔드 SignedKind.PRICE_WATCH) */
export const PRICE_WATCH_SIGNING = { prefix: 'pws_', type: 'trupass.price-watch.v1' };

/** 고른 시간대 안에서 검색하는 분. 실제 서버는 건마다 다르게 정한다 */
export const CHECK_MINUTE = 17;

/** 조건부 자동 결제 서명 준비 본문 검사 (백엔드 PriceWatchReqDTO.Terms). 통과하면 빈 객체 */
export function priceWatchTermsErrors(value: unknown): Record<string, string> {
  const v = (value ?? {}) as Record<string, unknown>;
  const errors = autoPaymentTermsErrors(v);
  const whole = (x: unknown) => Number.isSafeInteger(x) && Number(x) > 0;
  if (!whole(v.searchId)) errors.searchId = '널이어서는 안됩니다';
  if (!whole(v.versionNo)) errors.versionNo = '0보다 커야 합니다';
  if (!whole(v.targetAmount)) errors.targetAmount = '0보다 커야 합니다';
  if (!isCalendarDate(v.deadline)) errors.deadline = '널이어서는 안됩니다';
  if (v.intervalHours != null && v.intervalHours !== 12 && v.intervalHours !== 24) {
    errors.intervalSupported = '재검색 간격은 12시간이나 24시간입니다.';
  }
  const hour = Number.isInteger(v.checkHour) ? Number(v.checkHour) : -1;
  if (v.checkHour != null && !(hour >= 0 && hour <= 23)) {
    errors.checkHour = '0에서 23 사이여야 합니다';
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
