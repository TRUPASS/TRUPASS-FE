// Mock 주문(결제). 백엔드(CheckoutDraftService · CheckoutService · CheckoutErrorCode)와 같은 검사 순서 · 문구로 돌려준다.
// 진행 상태는 승인한 뒤 흐른 시간으로 정한다. 여행자 · 여권 정보는 주문에 저장하지 않는다(초안에만 있고, 초안은 메모리에만 둔다).
import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import type { MockMandate } from '../db';
import { asksPasskey } from './mandate';
import type { MockTraveler } from './travelers';
import type { MockTrip } from './trips';

type Combination = Schemas['Combination'];
type DraftItem = Schemas['CheckoutDraftItem'];
type Progress = Schemas['CheckoutProgress'];
type Step = Schemas['CheckoutProgressStep'];

/**
 * 주문 목 시나리오 (?mockScenario= 로 고른다. 결제 확인 화면의 주소에 붙이면 초안을 만들 때 정해져 그 주문 내내 쓴다)
 * - payPriceChanged: 판매자 견적이 검색할 때와 다르다 (priceChanged)
 * - paySoldOut: 초안을 만들 때 품절 (409 MERCHANT409_1)
 * - payFareExpired: 초안을 만들 때 요금이 만료됐다 (404 MERCHANT404_1)
 * - payNotBookable: 앱에서 바로 예약할 수 없는 상품이다 (422 MERCHANT422_2)
 * - payQuoteShort: 견적이 20초 뒤에 만료된다
 * - payDeclined: 내 카드 결제가 거절돼 모두 되돌린다 (COMPENSATED · PAYMENT422_1)
 * - payRolledBack: 마지막 확정이 실패해 모두 되돌린다 (COMPENSATED · MERCHANT409_1)
 * - payReview: 되돌리기도 실패해 운영자가 확인한다 (NEEDS_MANUAL_REVIEW)
 * - payCanceledLater: 완료된 뒤 결제가 결제사에서 취소돼 운영자가 확인한다 (NEEDS_MANUAL_REVIEW · CHECKOUT409_6). 여행은 확인 중으로 남는다
 */
export const CHECKOUT_SCENARIOS = [
  'payPriceChanged',
  'paySoldOut',
  'payFareExpired',
  'payNotBookable',
  'payQuoteShort',
  'payDeclined',
  'payRolledBack',
  'payReview',
  'payCanceledLater',
] as const;
export type CheckoutScenario = (typeof CHECKOUT_SCENARIOS)[number];

export function parseCheckoutScenario(value: string | null): CheckoutScenario | undefined {
  const v = value?.toLowerCase();
  return CHECKOUT_SCENARIOS.find((s) => s.toLowerCase() === v);
}

/**
 * 예약 취소 목 시나리오 (여행 화면의 주소에 붙인다). 없으면 판매자마다 수수료 10%를 떼고 취소가 끝난다
 * - cancelNoRefund: 수수료가 결제 금액과 같아 돌려받을 돈이 없다
 * - cancelPriceDrop: 견적을 본 뒤 돌려받을 금액이 줄었다 (첫 취소 요청이 409 CHECKOUT409_8)
 * - cancelRefundOff: 결제사 설정이 바뀌어 환불할 수 없다 (503 CHECKOUT503_2)
 * - cancelRejected: 취소를 시작했지만 판매자가 거절해 예약이 그대로다 (COMPLETED · MERCHANT422_1)
 * - cancelReview: 취소를 끝내지 못해 운영자가 확인한다 (NEEDS_MANUAL_REVIEW · CHECKOUT500_3)
 * - cancelSlow: 판매자의 답이 늦어 1분쯤 걸린다
 */
export const CANCEL_SCENARIOS = [
  'cancelNoRefund',
  'cancelPriceDrop',
  'cancelRefundOff',
  'cancelRejected',
  'cancelReview',
  'cancelSlow',
] as const;
export type CancelScenario = (typeof CANCEL_SCENARIOS)[number];

export function parseCancelScenario(value: string | null): CancelScenario | undefined {
  const v = value?.toLowerCase();
  return CANCEL_SCENARIOS.find((s) => s.toLowerCase() === v);
}

/** 마지막 취소 요청 */
export interface MockCancellation {
  requestedAt: number;
  agreedRefund: number;
  /** 판매자가 돌려줄 금액 */
  refund: number;
  scenario?: CancelScenario;
}

/** 목 서버에 남는 주문 한 건. 여행자는 남기지 않는다 */
export interface MockCheckout {
  checkoutId: number;
  userId: number;
  searchId: number;
  versionNo: number;
  orderName: string;
  items: DraftItem[];
  totalAmount: number;
  currency: string;
  mandateId: number;
  paymentMethodId: number;
  /** 내 여행에 보일 여행 내용. 결제가 끝나야 내 여행에 나온다 */
  trip?: MockTrip;
  scenario?: CheckoutScenario;
  /** 만든 시각 · 승인 마감 · 승인한 시각 (epoch ms) */
  createdAt: number;
  expiresAt: number;
  approvedAt?: number;
  /** 자동 결제가 승인했다 */
  autoPaid?: boolean;
  cancellation?: MockCancellation;
  /** 취소할 때의 시나리오. 화면의 주소에 붙인 것이 먼저다 */
  cancelScenario?: CancelScenario;
  /** cancelPriceDrop: 판매자가 수수료를 올렸다 */
  feeRaised?: boolean;
  /** 메일을 다시 보낸 시각들 (epoch ms) */
  mailResentAt?: number[];
  /** 일정 공유 링크의 token. 끊으면 지운다 */
  shareToken?: string;
}

export const CHECKOUT_ERRORS = {
  CHECKOUT400_2: [400, '여행자 수가 검색한 인원과 다릅니다. 인원만큼 여행자를 골라 주세요.'],
  CHECKOUT400_3: [400, '항공권을 예약하려면 모든 여행자의 여권 정보가 필요합니다.'],
  CHECKOUT400_4: [
    400,
    '여행이 끝나기 전에 만료되는 여권이 있습니다. 여권을 갱신한 뒤 새 여권 정보를 넣어 주세요.',
  ],
  CHECKOUT404_1: [404, '주문을 찾을 수 없습니다.'],
  CHECKOUT409_1: [409, '현재 주문 상태에서 할 수 없는 요청입니다.'],
  CHECKOUT409_3: [409, '진행 중인 주문이 있습니다. 끝난 뒤 다시 시도해 주세요.'],
  CHECKOUT409_4: [409, '견적 유효시간이 지났습니다. 주문을 다시 만들어 주세요.'],
  CHECKOUT409_5: [409, '결제 권한이 바뀌었습니다. 주문을 다시 만들어 주세요.'],
  CHECKOUT409_7: [409, '출발일부터는 취소할 수 없습니다. 항공사와 숙소에 직접 문의해 주세요.'],
  CHECKOUT409_8: [409, '환불 금액이 바뀌었습니다. 새 금액을 확인해 주세요.'],
  CHECKOUT503_2: [503, '지금은 결제를 환불할 수 없습니다. 잠시 후 다시 시도해 주세요.'],
  MERCHANT404_1: [404, '상품을 찾을 수 없습니다.'],
  MERCHANT409_1: [409, '품절된 상품입니다.'],
  MERCHANT422_2: [
    422,
    '앱에서 바로 예약할 수 없는 상품입니다. 다른 항공편이나 숙소를 골라 주세요.',
  ],
} as const;
export type CheckoutErrorCode = keyof typeof CHECKOUT_ERRORS;

/** 본문을 읽을 수 없다: 번호 자리에 번호가 아닌 것이 왔다. 백엔드는 칸 오류가 아니라 COMMON400 으로 답한다 */
export function checkoutBodyUnreadable(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return true;
  const { searchId, versionNo, travelerIds } = body as Record<string, unknown>;
  const numberOrNone = (v: unknown) => v === undefined || v === null || Number.isInteger(v);
  if (!numberOrNone(searchId) || !numberOrNone(versionNo)) return true;
  if (travelerIds === undefined || travelerIds === null) return false;
  return !Array.isArray(travelerIds) || !travelerIds.every(numberOrNone);
}

/** 초안 요청 본문 검사 (백엔드 CheckoutReqDTO.CreateCheckout). 통과하면 null */
export function checkoutBodyErrors(body: unknown): Record<string, string> | null {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  for (const field of ['searchId', 'versionNo', 'travelerIds']) {
    if (b[field] === undefined || b[field] === null) errors[field] = '널이어서는 안됩니다';
  }
  if (Array.isArray(b.travelerIds)) {
    if (b.travelerIds.length < 1 || b.travelerIds.length > 10) {
      errors.travelerIds = '크기가 1에서 10 사이여야 합니다';
    } else if (new Set(b.travelerIds).size !== b.travelerIds.length) {
      errors.travelerIdsDistinct = '같은 여행자를 두 번 넣을 수 없습니다.';
    }
    b.travelerIds.forEach((id, i) => {
      if (id === null) errors[`travelerIds[${i}]`] = '널이어서는 안됩니다';
    });
  }
  if (b.personalInfoAgreed !== true) {
    errors.personalInfoAgreed = '판매자에게 개인정보를 제공하는 데 동의해야 주문할 수 있습니다.';
  }
  return Object.keys(errors).length ? errors : null;
}

const TTL_MS = 10 * 60 * 1000;
const SHORT_TTL_MS = 20 * 1000;
/** payPriceChanged 에서 판매자가 올려 부르는 금액 */
const PRICE_UP = 12_000;

/** 판매자 견적으로 정해진 주문. 추가 선택은 들어가지 않는다 */
export function quoteOf(c: Combination, scenario: CheckoutScenario | undefined, now: number) {
  const { flight, stay } = c;
  const up = scenario === 'payPriceChanged' ? PRICE_UP : 0;
  const numbers = [flight.outboundFlightNo, flight.inboundFlightNo].filter(Boolean).join(' · ');
  const items: DraftItem[] = [
    {
      merchantId: 'A',
      category: 'FLIGHT',
      title: `${flight.airlineName} ${numbers} (${flight.passengerCount}명)`,
      amount: c.flightAmount + up,
      searchedAmount: c.flightAmount,
    },
    {
      merchantId: 'B',
      category: 'STAY',
      title: `${stay.hotelName} ${stay.nights}박${stay.roomType ? ` · ${stay.roomType}` : ''}`,
      amount: c.stayAmount,
      searchedAmount: c.stayAmount,
    },
  ];
  return {
    orderName: `${flight.airlineName} 항공권 · ${stay.hotelName} ${stay.nights}박`,
    items,
    totalAmount: items.reduce((sum, item) => sum + item.amount, 0),
    currency: c.currency,
    expiresAt: now + (scenario === 'payQuoteShort' ? SHORT_TTL_MS : TTL_MS),
  };
}

/** 결제 권한이 이 금액을 허락하는가 (백엔드 MandateAuthorizationService). 허락하지 않으면 에러 코드 */
export function mandateRefusal(
  mandate: MockMandate | undefined,
  amount: number,
  usedThisMonth: number,
) {
  if (!mandate) return 'MANDATE404_2';
  const { allowedItems, perPaymentLimit, monthlyLimit } = mandate.document;
  if (!allowedItems.includes('FLIGHT') || !allowedItems.includes('STAY')) return 'MANDATE422_1';
  if (amount > perPaymentLimit) return 'MANDATE422_2';
  if (usedThisMonth + amount > monthlyLimit) return 'MANDATE422_3';
  return null;
}

const mask = (number: string) => `${'*'.repeat(Math.max(0, number.length - 4))}${number.slice(-4)}`;

/** 여권이 그날 전에 만료되는가 (만료일 당일까지 유효하다) */
export const passportExpiresBefore = (t: MockTraveler, day: string) =>
  t.passport !== null && t.passport.expiresOn < day;

/** 입국일의 6개월 뒤. 없는 날이면 말일이다 (백엔드 LocalDate.plusMonths(6)) */
function sixMonthsAfter(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 6, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + 5, Math.min(date, lastDay))).toISOString().slice(0, 10);
}

export function draftView(
  order: MockCheckout,
  mandate: MockMandate,
  travelers: MockTraveler[],
): Schemas['CheckoutDraft'] {
  const enters = order.trip?.flight.outbound.arrivingAt.slice(0, 10);
  return {
    checkoutId: order.checkoutId,
    status: 'DRAFT',
    orderName: order.orderName,
    items: order.items,
    totalAmount: order.totalAmount,
    currency: order.currency,
    priceChanged: order.items.some((i) => i.amount !== i.searchedAmount),
    passkeyRequired: asksPasskey(mandate),
    expiresAt: new Date(order.expiresAt).toISOString(),
    card: { cardCompany: mandate.document.cardCompany, cardLast4: mandate.document.cardLast4 },
    travelers: travelers.map((t) => ({
      travelerId: t.travelerId,
      nameKo: t.nameKo,
      familyName: t.familyName,
      givenName: t.givenName,
      passportNumberMasked: t.passport ? mask(t.passport.number) : null,
      passportExpiresSoon: !!enters && passportExpiresBefore(t, sixMonthsAfter(enters)),
    })),
  };
}

/** 단계 하나에 걸리는 시간. 화면에서 진행이 보일 만큼, 테스트에서는 짧게 */
export const STEP_MS = import.meta.env.MODE === 'test' ? 100 : 900;

/** 단계의 순서: 판매자마다 확보 → 내 카드 결제 → 판매자마다 결제 → 판매자마다 확정 */
const PLAN = [
  ['HOLD', 'A'],
  ['HOLD', 'B'],
  ['COLLECT', 'trupass'],
  ['PAY', 'A'],
  ['PAY', 'B'],
  ['CONFIRM', 'A'],
  ['CONFIRM', 'B'],
] as const;

/** 시나리오가 실패하는 단계(몇 번째)와 이유 */
const FAILS: Partial<Record<CheckoutScenario, { at: number; code: string }>> = {
  payDeclined: { at: 2, code: 'PAYMENT422_1' },
  payRolledBack: { at: 6, code: 'MERCHANT409_1' },
  payReview: { at: 5, code: 'MERCHANT504_1' },
};

/** payCanceledLater 에서 결제가 취소되는 때 (승인한 뒤 단계 몇 번만큼의 시간) */
export const CANCELED_AT = 20;

const iso = (ms: number) => new Date(ms).toISOString();

/** 취소하는 데 걸리는 시간 */
export const CANCEL_MS = 3 * STEP_MS;
export const cancelMs = (c: MockCancellation) =>
  c.scenario === 'cancelSlow' ? 60 * STEP_MS : CANCEL_MS;

/** 지금의 진행 상태. 끝난 예약을 취소했으면 취소한 뒤 흐른 시간으로 정한다 (백엔드 CheckoutRunner) */
export function checkoutProgressOf(order: MockCheckout, now: number): Progress {
  const booked = paymentProgressOf(order, now);
  const c = order.cancellation;
  // 지난 시각의 상태를 물을 때도 있다(출발 전 안내). 그때 아직 취소하지 않았으면 취소는 없던 일이다
  if (!c || now < c.requestedAt) return booked;
  const endedAt = c.requestedAt + cancelMs(c);
  const view = (
    status: Progress['status'],
    errorCode: string | null = null,
    refundedAmount: number | null = null,
  ): Progress => ({
    ...booked,
    status,
    failureCode: status === 'NEEDS_MANUAL_REVIEW' ? 'CHECKOUT500_3' : booked.failureCode,
    cancellation: {
      requestedAt: iso(c.requestedAt),
      agreedRefundAmount: c.agreedRefund,
      refundedAmount,
      cancelledAt: status === 'CANCELLED' ? iso(endedAt) : null,
      errorCode,
    },
  });
  if (now < endedAt) return view('CANCELLING');
  // 거절되면 취소하기 전의 상태로 돌아간다. 그 뒤에 결제사에서 취소됐으면 운영자 확인이다
  if (c.scenario === 'cancelRejected') {
    const { status, failureCode } = booked;
    return { ...view(status, 'MERCHANT422_1'), failureCode };
  }
  if (c.scenario === 'cancelReview') return view('NEEDS_MANUAL_REVIEW', 'MERCHANT504_1');
  return view('CANCELLED', null, c.refund);
}

/** 지금 취소하면 돌려받을 금액. 수수료는 항목마다 결제 금액의 몇 %이고 1원 미만은 버린다 (mock-merchant 의 기본값) */
export function cancellationQuoteOf(
  order: MockCheckout,
  scenario: CancelScenario | undefined,
): Schemas['CheckoutCancellationQuote'] {
  const percent = scenario === 'cancelNoRefund' ? 100 : order.feeRaised ? 30 : 10;
  const items = order.items.map(({ category, title, amount }) => {
    const feeAmount = Math.floor((amount * percent) / 100);
    return { category, title, amount, refundAmount: amount - feeAmount, feeAmount };
  });
  const refundAmount = items.reduce((sum, item) => sum + item.refundAmount, 0);
  const { checkoutId, totalAmount, currency } = order;
  return {
    checkoutId,
    totalAmount,
    refundAmount,
    feeAmount: totalAmount - refundAmount,
    currency,
    items,
  };
}

/** 결제하고 예약하는 동안의 상태. 판매자를 한 단계씩 진행하고, 실패하면 잠시 되돌린 뒤 끝난다 */
function paymentProgressOf(order: MockCheckout, now: number): Progress {
  const { checkoutId, totalAmount, currency, approvedAt } = order;
  const view = (
    status: Progress['status'],
    stepOf: (i: number) => Pick<Step, 'status' | 'errorCode'>,
    failureCode: string | null = null,
    finishedAt: number | null = null,
  ): Progress => ({
    checkoutId,
    status,
    totalAmount,
    currency,
    failureCode,
    items: order.items,
    steps: PLAN.map(([type, merchantId], i) => ({ type, merchantId, ...stepOf(i) })),
    createdAt: iso(order.createdAt),
    approvedAt: approvedAt === undefined ? null : iso(approvedAt),
    finishedAt: finishedAt === null ? null : iso(finishedAt),
    cancellation: null,
    autoPaid: order.autoPaid ?? false,
    draft: null,
  });
  if (approvedAt === undefined)
    return view('DRAFT', () => ({ status: 'PENDING', errorCode: null }));

  const passed = Math.floor((now - approvedAt) / STEP_MS);
  const fail = order.scenario && FAILS[order.scenario];
  if (!fail || passed <= fail.at) {
    const done = passed >= PLAN.length;
    const canceled = order.scenario === 'payCanceledLater' && passed >= CANCELED_AT;
    return view(
      canceled ? 'NEEDS_MANUAL_REVIEW' : done ? 'COMPLETED' : 'IN_PROGRESS',
      (i) => ({ status: i < passed ? 'SUCCEEDED' : 'PENDING', errorCode: null }),
      canceled ? 'CHECKOUT409_6' : null,
      done ? approvedAt + PLAN.length * STEP_MS : null,
    );
  }
  const undone = passed > fail.at + 2;
  const review = order.scenario === 'payReview';
  return view(
    !undone ? 'COMPENSATING' : review ? 'NEEDS_MANUAL_REVIEW' : 'COMPENSATED',
    (i) => {
      if (i === fail.at) return { status: 'FAILED', errorCode: fail.code };
      if (i > fail.at) return { status: 'PENDING', errorCode: null };
      if (!undone) return { status: 'SUCCEEDED', errorCode: null };
      // 운영자 확인: 내 카드 결제를 되돌리지 못했다
      if (review && PLAN[i]![0] === 'COLLECT') {
        return { status: 'COMPENSATION_FAILED', errorCode: 'PAYMENT504_1' };
      }
      return { status: 'COMPENSATED', errorCode: null };
    },
    fail.code,
    undone ? approvedAt + (fail.at + 3) * STEP_MS : null,
  );
}

const RUNNING: readonly Progress['status'][] = ['IN_PROGRESS', 'COMPENSATING'];
export const checkoutRunning = (order: MockCheckout, now: number) =>
  RUNNING.includes(checkoutProgressOf(order, now).status);

/** 이번 달(한국 시간)에 쓴 금액. 되돌린 주문은 세지 않고, 취소한 주문은 돌려받은 만큼 뺀다 */
export const usedThisMonth = (orders: MockCheckout[], now: number) =>
  orders
    .filter((o) => {
      if (o.approvedAt === undefined) return false;
      const sameMonth = seoulDate(o.approvedAt).slice(0, 7) === seoulDate(now).slice(0, 7);
      return sameMonth && checkoutProgressOf(o, now).status !== 'COMPENSATED';
    })
    .reduce(
      (sum, o) =>
        sum + o.totalAmount - (checkoutProgressOf(o, now).cancellation?.refundedAmount ?? 0),
      0,
    );
