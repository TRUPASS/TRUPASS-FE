// Mock 결제 내역. 백엔드(PaymentHistoryService)와 같은 규칙으로 주문에서 만든다.
import type { Schemas } from '@/shared/api/client';
import { checkoutProgressOf, type MockCheckout } from './checkout';
import { orderNoOf, tripSummaryOf } from './trips';

type Row = Schemas['PaymentRow'];
type Progress = Schemas['CheckoutProgress'];

function statusOf(status: Progress['status'], amount: number, refunded: number): Row['status'] {
  switch (status) {
    case 'COMPLETED':
      return 'PAID';
    case 'COMPENSATING':
    case 'CANCELLING':
      return 'REFUNDING';
    case 'COMPENSATED':
    case 'CANCELLED':
      return refunded >= amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    case 'NEEDS_MANUAL_REVIEW':
      return 'UNDER_REVIEW';
    default:
      return 'PROCESSING';
  }
}

/** 결제한 주문이면 한 줄. 내 카드로 결제한 적이 없으면(결제 전 · 카드 거절) null */
function rowOf(order: MockCheckout, now: number): Row | null {
  const progress = checkoutProgressOf(order, now);
  const collect = progress.steps.find((s) => s.type === 'COLLECT')?.status;
  if (order.approvedAt === undefined || collect === 'PENDING' || collect === 'FAILED') return null;
  const { cancellation, status, finishedAt } = progress;
  const undone = status === 'COMPENSATED';
  const refundedAmount = undone ? order.totalAmount : (cancellation?.refundedAmount ?? 0);
  return {
    checkoutId: order.checkoutId,
    orderNo: orderNoOf(order),
    orderName: order.orderName,
    status: statusOf(status, order.totalAmount, refundedAmount),
    amount: order.totalAmount,
    refundedAmount,
    currency: order.currency,
    cardCompany: order.trip?.cardCompany ?? null,
    cardLast4: order.trip?.cardLast4 ?? null,
    paidAt: new Date(order.approvedAt).toISOString(),
    refundedAt: undone
      ? finishedAt
      : refundedAmount > 0
        ? (cancellation?.cancelledAt ?? null)
        : null,
    tripId: tripSummaryOf(order, now) ? order.checkoutId : null,
  };
}

/** 한 사람의 결제 내역을 최근 주문 순으로 */
export const paymentsOf = (orders: MockCheckout[], now: number): Row[] =>
  orders
    .map((o) => rowOf(o, now))
    .filter((r) => r !== null)
    .sort((a, b) => b.checkoutId - a.checkoutId);
