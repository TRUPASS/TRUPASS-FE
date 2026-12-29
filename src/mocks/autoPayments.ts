// Mock 자동 결제가 기대는 검색 · 견적 · 주문을 목 서버의 데이터로 답한다 (백엔드 AutoPaymentPreparer · AutoPaymentPayer).
import { mockDb } from './db';
import {
  advanced,
  autoPaymentActive,
  stopped,
  type AutoPaymentReason,
  type AutoPaymentWorld,
  type MockAutoPayment,
} from './autoPaymentEngine';
import {
  checkoutProgressOf,
  checkoutRunning,
  draftView,
  mandateRefusal,
  passportExpiresBefore,
  quoteOf,
  usedThisMonth,
} from './fixtures/checkout';
import { combinationOf, searchPhase } from './fixtures/search';
import { tripOf, tripSummaryOf, type MockTrip } from './fixtures/trips';

const REFUSED: Record<NonNullable<ReturnType<typeof mandateRefusal>>, AutoPaymentReason> = {
  MANDATE404_2: 'MANDATE_UNAVAILABLE',
  MANDATE422_1: 'MANDATE_UNAVAILABLE',
  MANDATE422_2: 'OVER_PAYMENT_LIMIT',
  MANDATE422_3: 'OVER_MONTHLY_LIMIT',
};

const startsOn = (t: MockTrip) => t.flight.outbound.departingAt.slice(0, 10);
const endsOn = (t: MockTrip) => t.flight.inbound?.arrivingAt.slice(0, 10) ?? t.stay.checkOut;

/** 같은 날짜에 이미 확정된 여행이 있는가 */
const hasBooked = (userId: number, trip: MockTrip, at: number) =>
  mockDb.checkoutsOf(userId).some((o) => {
    const status = tripSummaryOf(o, at)?.status;
    if (!o.trip || status === undefined || status === 'CANCELLED') return false;
    return startsOn(o.trip) <= endsOn(trip) && startsOn(trip) <= endsOn(o.trip);
  });

/** 자동 결제를 허락하는 권한. 없거나 카드를 쓸 수 없으면 그 까닭 */
function grantOf(userId: number, at: number) {
  const mandate = mockDb.activeMandateOf(userId, at);
  if (mandate?.document.approvalMode !== 'AUTO_AFTER_NOTICE') return 'MANDATE_UNAVAILABLE';
  const usable = mockDb
    .paymentMethodsOf(userId)
    .some((card) => card.paymentMethodId === mandate.paymentMethodId);
  return usable ? mandate : 'CARD_UNAVAILABLE';
}

const world = (now: number): AutoPaymentWorld => ({
  searchOf({ searchId, versionNo }) {
    return searchPhase(mockDb.findSearch(searchId, versionNo)!, now);
  },

  quote({ userId, searchId, versionNo, travelerIds, maxAmount }, at) {
    const mandate = grantOf(userId, at);
    if (typeof mandate === 'string') return mandate;
    const search = mockDb.findSearch(searchId, versionNo)!;
    const combination = combinationOf(search, at);
    if (!combination) return 'QUOTE_FAILED';
    const trip = tripOf(search, combination, mandate.document, at);
    if (hasBooked(userId, trip, at)) return 'DATE_CONFLICT';
    const travelers = travelerIds
      .map((id) => mockDb.findTraveler(id))
      .filter((t) => t !== undefined);
    if (travelers.length !== travelerIds.length || travelers.some((t) => !t.passport)) {
      return 'TRAVELER_CHANGED';
    }
    if (travelers.length !== combination.flight.passengerCount) return 'TRAVELER_COUNT_MISMATCH';
    if (travelers.some((t) => passportExpiresBefore(t, endsOn(trip)))) return 'PASSPORT_EXPIRES';
    const quoted = quoteOf(combination, undefined, at);
    const used = usedThisMonth(mockDb.checkoutsOf(userId), at);
    // 켠 뒤 권한을 다시 등록했으면 서명한 최대 금액과 지금의 한도 가운데 작은 쪽을 본다
    if (maxAmount !== undefined && quoted.totalAmount > maxAmount) return 'OVER_PAYMENT_LIMIT';
    const refused = mandateRefusal(mandate, quoted.totalAmount, used);
    if (refused) return REFUSED[refused];
    const order = mockDb.addCheckout({
      userId,
      searchId,
      versionNo,
      ...quoted,
      mandateId: mandate.mandateId,
      paymentMethodId: mandate.paymentMethodId,
      trip,
      createdAt: at,
    });
    mockDb.keepDraft(draftView(order, mandate, travelers));
    const { cardCompany, cardLast4 } = mandate.document;
    const { budgetAmount } = combination;
    return {
      checkoutId: order.checkoutId,
      orderName: order.orderName,
      amount: order.totalAmount,
      searchedAmount: order.items.reduce((sum, item) => sum + item.searchedAmount, 0),
      currency: order.currency,
      card: { cardCompany, cardLast4 },
      ...(budgetAmount != null &&
        order.totalAmount > budgetAmount && { stop: 'OVER_BUDGET' as const }),
    };
  },

  approve({ userId, checkoutId }, at) {
    const order = mockDb.findCheckout(checkoutId!)!;
    const mine = mockDb.checkoutsOf(userId);
    if (order.expiresAt <= at) return 'QUOTE_EXPIRED';
    const mandate = grantOf(userId, at);
    if (typeof mandate === 'string') return mandate;
    const refused = mandateRefusal(mandate, order.totalAmount, usedThisMonth(mine, at));
    if (refused) return REFUSED[refused];
    if (mandate.mandateId !== order.mandateId) return 'MANDATE_UNAVAILABLE';
    if (mine.some((o) => checkoutRunning(o, at))) return 'OTHER_PAYMENT_RUNNING';
    if (order.trip && hasBooked(userId, order.trip, at)) return 'DATE_CONFLICT';
    mockDb.updateCheckout(order.checkoutId, { approvedAt: at, autoPaid: true });
    return null;
  },

  outcomeOf({ checkoutId }) {
    const { status, failureCode, finishedAt } = checkoutProgressOf(
      mockDb.findCheckout(checkoutId!)!,
      now,
    );
    if (!finishedAt) return null;
    const endedAt = Date.parse(finishedAt);
    if (status === 'NEEDS_MANUAL_REVIEW') {
      return { status: 'FAILED', reason: 'UNDER_REVIEW', charge: 'UNDER_REVIEW', endedAt };
    }
    if (status !== 'COMPENSATED') {
      return { status: 'COMPLETED', reason: null, charge: 'PAID', endedAt };
    }
    // 카드에서 막혔으면 돈이 움직이지 않았고, 예약에서 막혔으면 결제한 돈을 돌려줬다
    return failureCode === 'PAYMENT422_1'
      ? { status: 'FAILED', reason: 'CARD_DECLINED', charge: 'NONE', endedAt }
      : { status: 'FAILED', reason: 'BOOKING_FAILED', charge: 'REFUNDED', endedAt };
  },
});

/** 이 사람의 자동 결제에 그사이 일어났어야 할 일을 적는다. 요청을 받을 때마다 부른다 */
export function settleAutoPayments(userId: number, now: number) {
  for (const payment of mockDb.autoPaymentsOf(userId)) {
    if (!autoPaymentActive(payment)) continue;
    const next = advanced(payment, now, world(now));
    if (next !== payment) mockDb.saveAutoPayment(next);
  }
}

/** 사용자가 다른 일을 해서 멈춘다. searchId 를 주면 그 검색의 것만 멈춘다. 결제를 시작했으면 그대로 둔다 (AutoPaymentStore) */
export function stopAutoPayments(userId: number, reason: AutoPaymentReason, searchId?: number) {
  const now = Date.now();
  settleAutoPayments(userId, now);
  for (const payment of mockDb.autoPaymentsOf(userId)) {
    if (searchId !== undefined && payment.searchId !== searchId) continue;
    const next = stopped(payment, reason, now);
    if (next !== payment) mockDb.saveAutoPayment(next);
  }
}

/** 끝나지 않은 자동 결제. 회원마다 하나뿐이다 */
export const pendingAutoPayment = (userId: number): MockAutoPayment | undefined =>
  mockDb.autoPaymentsOf(userId).find(autoPaymentActive);
