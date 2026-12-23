import { getUnreadCount, listNotifications, markRead } from '@/shared/api/notifications';
import { listPayments } from '@/shared/api/payments';
import { authFetch } from '@/shared/auth/authFetch';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { STEP_MS, type CancelScenario, type CheckoutScenario } from './fixtures/checkout';
import { combinationOf } from './fixtures/search';
import { tripOf } from './fixtures/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const LONG_AGO = 60 * STEP_MS;

/** 결제를 승인하고 ago 만큼 지난 주문. cancel 을 주면 그 뒤에 취소도 끝까지 갔다 */
function order(
  userId: number,
  {
    scenario,
    cancel,
    ago = LONG_AGO,
    approved = true,
  }: {
    scenario?: CheckoutScenario;
    cancel?: CancelScenario | 'done';
    ago?: number;
    approved?: boolean;
  } = {},
) {
  const now = Date.now();
  const search = mockDb.createSearch({
    userId,
    flightSentence: '인천에서 도쿄',
    staySentence: '',
    experienceSentence: '',
    startedAt: now - 60_000,
  });
  const card = { cardCompany: '목업카드', cardLast4: '4821' };
  return mockDb.addCheckout({
    userId,
    searchId: search.searchId,
    versionNo: 1,
    orderName: '도쿄 여행',
    items: [],
    totalAmount: 900_000,
    currency: 'KRW',
    mandateId: 1,
    paymentMethodId: 1,
    trip: tripOf(search, combinationOf(search, now)!, card, now),
    scenario,
    createdAt: now - ago - 1000,
    expiresAt: now + 60_000,
    approvedAt: approved ? now - ago : undefined,
    cancellation: cancel && {
      agreedRefund: 810_000,
      refund: 810_000,
      requestedAt: now - 30 * STEP_MS,
      scenario: cancel === 'done' ? undefined : cancel,
    },
  }).checkoutId;
}

describe('목 결제 내역', () => {
  it('결제한 주문만 최근 순으로 주고, 결과마다 상태와 돌려준 금액이 다르다', async () => {
    const { userId } = signInMock();
    const paid = order(userId);
    order(userId, { approved: false });
    order(userId, { scenario: 'payDeclined' });
    const cancelled = order(userId, { cancel: 'done' });
    const review = order(userId, { cancel: 'cancelReview' });
    order(userId + 100);
    const { rows, nextBefore } = await listPayments(userId, null).then((p) => ({
      rows: p.items.map((r) => [r.checkoutId, r.status, r.refundedAmount, r.tripId]),
      nextBefore: p.nextBefore,
    }));
    expect(nextBefore).toBeNull();
    expect(rows).toEqual([
      [review, 'UNDER_REVIEW', 0, review],
      [cancelled, 'PARTIALLY_REFUNDED', 810_000, cancelled],
      [paid, 'PAID', 0, paid],
    ]);
  });

  it('20건씩 나눠 주고, 범위를 벗어난 값은 COMMON400_1 이다', async () => {
    const { userId } = signInMock();
    const ids = Array.from({ length: 21 }, () => order(userId));
    const first = await listPayments(userId, null);
    expect(first.items).toHaveLength(20);
    expect(first.nextBefore).toBe(ids[1]);
    const next = await listPayments(userId, first.nextBefore);
    expect(next.items.map((r) => r.checkoutId)).toEqual([ids[0]]);
    expect(next.nextBefore).toBeNull();
    for (const query of ['size=0', 'size=51', 'before=0', 'before=x']) {
      const res = await authFetch(
        new Request(new URL(`/payments?${query}`, 'http://localhost:8080')),
      );
      expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([
        400,
        'COMMON400_1',
      ]);
    }
  });
});

describe('목 알림', () => {
  it('주문의 결과가 정해질 때마다 한 건씩 적고, 읽었다고 한 번호까지만 읽음이 된다', async () => {
    const { userId } = signInMock();
    const cancelled = order(userId, { cancel: 'done' });
    const kept = order(userId, { cancel: 'cancelRejected' });
    expect(await getUnreadCount(userId)).toBe(4);
    const { items } = await listNotifications(userId, null);
    expect(items.map((n) => [n.type, n.checkoutId, n.read]).sort()).toEqual(
      [
        ['BOOKING_CONFIRMED', cancelled, false],
        ['BOOKING_CONFIRMED', kept, false],
        ['BOOKING_CANCELLED', cancelled, false],
        ['CANCELLATION_REJECTED', kept, false],
      ].sort(),
    );
    // 목록을 읽는 것만으로는 읽음이 되지 않는다. 다시 물어도 같은 알림을 두 번 적지 않는다
    expect(await getUnreadCount(userId)).toBe(4);
    expect(await markRead(userId, items[1]!.notificationId)).toBe(1);
    const again = await listNotifications(userId, null);
    expect(again.items.map((n) => n.read)).toEqual([false, true, true, true]);
  });

  it('읽은 번호는 양의 정수만 받는다', async () => {
    const { userId } = signInMock();
    order(userId);
    for (const upTo of [0, -1, 1.5]) {
      await expect(markRead(userId, upTo)).rejects.toMatchObject({ code: 'COMMON400_1' });
    }
    expect(await getUnreadCount(userId)).toBe(1);
  });

  it('남의 알림은 보이지 않고, 읽었다는 요청도 남의 것을 바꾸지 않는다', async () => {
    const { userId } = signInMock();
    order(userId);
    const [mine] = (await listNotifications(userId, null)).items;
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect((await listNotifications(other.userId, null)).items).toEqual([]);
    expect(await markRead(other.userId, mine!.notificationId)).toBe(0);
    signInMock();
    expect(await getUnreadCount(userId)).toBe(1);
  });
});
