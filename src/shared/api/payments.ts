// 결제 내역 (백엔드 PaymentHistoryController). 로그인이 필요하다. 금액은 서버가 원장에서 읽어 준 값이고 여기서 계산하지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { apiClient, type Schemas } from './client';
import {
  all,
  isCount,
  isId,
  isOneOf,
  isText,
  isTime,
  need,
  orNull,
  readResult,
  record,
} from './read';

/** 결제 상태. FE 가 모르는 상태는 UNKNOWN 으로 두고, 끝났다고 적지 않는다 */
export type PaymentStatus = Schemas['PaymentHistoryStatus'] | 'UNKNOWN';

/** 결제 한 건 (주문 한 건) */
export interface PaymentRow {
  checkoutId: number;
  orderNo: string;
  orderName: string;
  status: PaymentStatus;
  amount: number;
  /** 돌려준 금액. 없으면 0 */
  refundedAmount: number;
  currency: string;
  /** 어느 카드인지 모르면 null */
  card: { cardCompany: string; cardLast4: string } | null;
  /** 결제한 시각. 결제됐는지 확인 중이면 null */
  paidAt: string | null;
  refundedAt: string | null;
  /** 여행 번호. 예약이 끝난 적 없는 주문이면 null */
  tripId: number | null;
}

export interface PaymentPage {
  items: PaymentRow[];
  /** 다음 쪽을 읽을 때 넣는 값. 더 없으면 null */
  nextBefore: number | null;
}

const known = isOneOf(
  'PROCESSING',
  'PAID',
  'REFUNDING',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'UNDER_REVIEW',
);

function readRow(raw: unknown): PaymentRow {
  const v = record(raw);
  const status = need(v.status, isText);
  const cardCompany = orNull(v.cardCompany, isText);
  const cardLast4 = orNull(v.cardLast4, isText);
  return {
    checkoutId: need(v.checkoutId, isId),
    orderNo: need(v.orderNo, isText),
    orderName: need(v.orderName, isText),
    status: known(status) ? status : 'UNKNOWN',
    amount: need(v.amount, isCount),
    refundedAmount: need(v.refundedAmount, isCount),
    currency: need(v.currency, isText),
    card: cardCompany && cardLast4 ? { cardCompany, cardLast4 } : null,
    paidAt: orNull(v.paidAt, isTime),
    refundedAt: orNull(v.refundedAt, isTime),
    tripId: orNull(v.tripId, isId),
  };
}

/** 결제 내역 한 쪽을 최근 순으로. before 를 주면 그 주문보다 앞선 것만. owner(화면을 연 사람)의 토큰으로만 묻는다 */
export async function listPayments(owner: number, before: number | null): Promise<PaymentPage> {
  const res = await apiClient.GET('/payments', {
    params: { query: before === null ? {} : { before } },
    fetch: authFetchAs(owner),
  });
  return readResult(res, (raw) => {
    const v = record(raw);
    return { items: all(v.items, readRow), nextBefore: orNull(v.nextBefore, isId) };
  });
}
