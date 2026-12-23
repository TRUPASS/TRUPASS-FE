// Mock 알림. 백엔드(NotificationService · CheckoutStore)는 주문의 결과가 정해질 때 알림을 적는다.
// 목 서버의 주문은 흐른 시간으로 상태가 정해지므로, 알림을 물을 때 그사이 정해진 결과를 찾아 적는다(syncNotices).
import type { Schemas } from '@/shared/api/client';
import { cancelMs, CANCELED_AT, checkoutProgressOf, STEP_MS, type MockCheckout } from './checkout';

export type MockNoticeType = Schemas['NotificationType'];

export interface MockNotification {
  notificationId: number;
  userId: number;
  type: MockNoticeType;
  subject: string;
  checkoutId: number | null;
  createdAt: number;
  read: boolean;
  /** 같은 결과를 두 번 적지 않게 하는 이름 */
  key: string;
}

type Notice = Pick<MockNotification, 'type' | 'createdAt'>;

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

/** 이 사람의 주문에서 아직 적지 않은 결과를 오래된 순으로 */
export const newNotices = (
  orders: MockCheckout[],
  known: MockNotification[],
  now: number,
): Omit<MockNotification, 'notificationId' | 'read'>[] =>
  orders
    .flatMap((order) =>
      outcomesOf(order, now).map((notice) => ({
        ...notice,
        userId: order.userId,
        subject: order.orderName,
        checkoutId: order.checkoutId,
        key: `${order.checkoutId}.${notice.type}.${notice.createdAt}`,
      })),
    )
    .filter(({ key }) => !known.some((n) => n.key === key))
    .sort((a, b) => a.createdAt - b.createdAt);

export const notificationView = ({
  notificationId,
  type,
  subject,
  checkoutId,
  createdAt,
  read,
}: MockNotification): Schemas['NotificationItem'] => ({
  notificationId,
  type,
  subject,
  checkoutId,
  createdAt: new Date(createdAt).toISOString(),
  read,
});
