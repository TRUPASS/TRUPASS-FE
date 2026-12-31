// 알림 (백엔드 NotificationController). 로그인이 필요하다. 실시간으로 오지 않아 화면을 옮길 때 읽지 않은 수를 묻는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { apiClient, type Schemas } from './client';
import {
  all,
  isCount,
  isFlag,
  isId,
  isOneOf,
  isText,
  isTime,
  need,
  orNull,
  readResult,
  record,
} from './read';

/** 알림 종류. FE 가 모르는 종류는 UNKNOWN 으로 두고 일반 문장으로 보여 준다 */
export type NotificationType = Schemas['NotificationType'] | 'UNKNOWN';

export interface NotificationItem {
  notificationId: number;
  type: NotificationType;
  /** 무엇에 대한 알림인지 (주문 이름 등) */
  subject: string;
  /** 주문 번호. 주문에 대한 알림이 아니면 null */
  checkoutId: number | null;
  /** 검색 번호. 결제하지 않은 자동 결제와 끝난 조건부 자동 결제의 알림에만 있다 */
  searchId: number | null;
  createdAt: string;
  read: boolean;
}

export interface NotificationPage {
  items: NotificationItem[];
  /** 읽지 않은 알림 수. 이 쪽에 없는 것도 센다 */
  unreadCount: number;
  nextBefore: number | null;
}

const known = isOneOf(
  'BOOKING_CONFIRMED',
  'BOOKING_FAILED',
  'BOOKING_UNDER_REVIEW',
  'BOOKING_CANCELLED',
  'CANCELLATION_REJECTED',
  'DEPARTURE_SOON',
  'DEPARTURE_TOMORROW',
  'PASSKEY_RESET_REQUESTED',
  'PASSKEY_RESET_COMPLETED',
  'AUTO_PAYMENT_NOT_PAID',
  'PRICE_WATCH_ENDED',
);

function readItem(raw: unknown): NotificationItem {
  const v = record(raw);
  const type = need(v.type, isText);
  return {
    notificationId: need(v.notificationId, isId),
    type: known(type) ? type : 'UNKNOWN',
    subject: need(v.subject, isText),
    checkoutId: orNull(v.checkoutId, isId),
    searchId: orNull(v.searchId, isId),
    createdAt: need(v.createdAt, isTime),
    read: need(v.read, isFlag),
  };
}

const readUnread = (raw: unknown) => need(record(raw).unreadCount, isCount);

/** 내 알림 한 쪽을 최근 순으로. 읽어도 읽음으로 바뀌지 않는다. owner(화면을 연 사람)의 토큰으로만 묻는다 */
export async function listNotifications(
  owner: number,
  before: number | null,
): Promise<NotificationPage> {
  const res = await apiClient.GET('/notifications', {
    params: { query: before === null ? {} : { before } },
    fetch: authFetchAs(owner),
  });
  return readResult(res, (raw) => {
    const v = record(raw);
    return {
      items: all(v.items, readItem),
      unreadCount: readUnread(raw),
      nextBefore: orNull(v.nextBefore, isId),
    };
  });
}

/** 읽지 않은 알림 수 */
export async function getUnreadCount(owner: number): Promise<number> {
  const res = await apiClient.GET('/notifications/unread-count', { fetch: authFetchAs(owner) });
  return readResult(res, readUnread);
}

/** upTo 와 그 전 알림을 모두 읽은 것으로 하고 남은 수를 받는다. upTo 는 화면에 보인 가장 최근 알림이다 */
export async function markRead(owner: number, upTo: number): Promise<number> {
  const res = await apiClient.POST('/notifications/read', {
    body: { upTo },
    fetch: authFetchAs(owner),
  });
  return readResult(res, readUnread);
}
