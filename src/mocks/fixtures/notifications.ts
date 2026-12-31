// Mock 알림. 백엔드(NotificationService · CheckoutStore)는 주문의 결과가 정해질 때 알림을 적는다.
// 목 서버의 주문은 흐른 시간으로 상태가 정해지므로, 알림을 물을 때 그사이 정해진 결과와 출발 전 안내를 찾아 적는다(syncNotices).
import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import { notPaidNotice, type MockAutoPayment } from '../autoPaymentEngine';
import { expiredNotice, type MockPriceWatch } from '../priceWatchEngine';
import { cancelMs, CANCELED_AT, checkoutProgressOf, STEP_MS, type MockCheckout } from './checkout';
import { plusDays, tripSummaryOf } from './trips';

export type MockNoticeType = Schemas['NotificationType'];

export interface MockNotification {
  notificationId: number;
  userId: number;
  type: MockNoticeType;
  subject: string;
  checkoutId: number | null;
  /** 자동 결제의 알림에만 있다 */
  searchId?: number | null;
  createdAt: number;
  read: boolean;
  /** 같은 결과를 두 번 적지 않게 하는 이름 */
  key: string;
}

type Notice = Pick<MockNotification, 'type' | 'createdAt'> & { subject?: string };

/** 지금까지 정해진 이 주문의 결과들 */
function outcomesOf(order: MockCheckout, now: number): Notice[] {
  const { approvedAt, cancellation } = order;
  const booked = checkoutProgressOf({ ...order, cancellation: undefined }, now);
  const found: Notice[] = [];
  const add = (type: MockNoticeType, createdAt: number) => found.push({ type, createdAt });
  if (approvedAt === undefined || !booked.finishedAt) return found;

  const finishedAt = Date.parse(booked.finishedAt);
  const later = booked.failureCode === 'CHECKOUT409_6';
  if (booked.status === 'COMPLETED' || later) add('BOOKING_CONFIRMED', finishedAt);
  else if (booked.status === 'COMPENSATED') add('BOOKING_FAILED', finishedAt);
  else add('BOOKING_UNDER_REVIEW', finishedAt);
  if (later) add('BOOKING_UNDER_REVIEW', approvedAt + CANCELED_AT * STEP_MS);

  if (cancellation) {
    const { status } = checkoutProgressOf(order, now);
    const endedAt = cancellation.requestedAt + cancelMs(cancellation);
    if (status === 'CANCELLED') add('BOOKING_CANCELLED', endedAt);
    if (status === 'COMPLETED') add('CANCELLATION_REJECTED', endedAt);
    if (status === 'NEEDS_MANUAL_REVIEW') add('BOOKING_UNDER_REVIEW', endedAt);
  }
  return found;
}

const REMINDERS = [
  ['DEPARTURE_SOON', 7],
  ['DEPARTURE_TOMORROW', 1],
] as const;

/**
 * 지금까지 보낸 출발 전 안내(DepartureReminder). 안내할 날 한국 시간 9시에 확정된 여행만 알리고,
 * 그날이 된 뒤에 예약했으면 건너뛴다. 멈추는 일이 없는 목 서버는 늦게 보내지 않는다
 */
function remindersOf(order: MockCheckout, now: number): Notice[] {
  const { approvedAt, trip } = order;
  if (approvedAt === undefined || !trip) return [];
  return REMINDERS.flatMap(([type, days]) => {
    const dueOn = plusDays(trip.flight.outbound.departingAt.slice(0, 10), -days);
    const createdAt = Date.parse(`${dueOn}T09:00:00+09:00`);
    if (now < createdAt || seoulDate(approvedAt) >= dueOn) return [];
    const then = tripSummaryOf(order, createdAt);
    return then?.status === 'CONFIRMED' ? [{ type, createdAt, subject: then.title }] : [];
  });
}

type NewNotice = Omit<MockNotification, 'notificationId' | 'read'>;

/** 이 사람의 주문 · 자동 결제 · 조건부 자동 결제에서 아직 적지 않은 결과와 출발 전 안내를 오래된 순으로 */
export const newNotices = (
  orders: MockCheckout[],
  autoPayments: readonly MockAutoPayment[],
  priceWatches: readonly MockPriceWatch[],
  known: MockNotification[],
  now: number,
): NewNotice[] =>
  [
    ...orders.flatMap((order) =>
      [...outcomesOf(order, now), ...remindersOf(order, now)].map((notice): NewNotice => ({
        subject: order.orderName,
        ...notice,
        userId: order.userId,
        checkoutId: order.checkoutId,
        key: `${order.checkoutId}.${notice.type}.${notice.createdAt}`,
      })),
    ),
    ...autoPayments.flatMap((auto): NewNotice[] => {
      const notice = notPaidNotice(auto);
      return notice ? [{ ...notice, userId: auto.userId, key: `auto.${auto.autoPaymentId}` }] : [];
    }),
    ...priceWatches.flatMap((watch): NewNotice[] => {
      const notice = expiredNotice(watch, now);
      return notice
        ? [{ ...notice, userId: watch.userId, key: `watch.${watch.priceWatchId}` }]
        : [];
    }),
  ]
    .filter(({ key }) => !known.some((n) => n.key === key))
    .sort((a, b) => a.createdAt - b.createdAt);

export const notificationView = ({
  notificationId,
  type,
  subject,
  checkoutId,
  searchId = null,
  createdAt,
  read,
}: MockNotification): Schemas['NotificationItem'] => ({
  notificationId,
  type,
  subject,
  checkoutId,
  searchId,
  createdAt: new Date(createdAt).toISOString(),
  read,
});
