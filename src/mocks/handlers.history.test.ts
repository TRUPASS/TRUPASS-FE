import { getUnreadCount, listNotifications, markRead } from '@/shared/api/notifications';
import { listPayments } from '@/shared/api/payments';
import { requestPasskeyReset } from '@/shared/api/passkeyReset';
import { getTrip, getTripCalendar, listTrips } from '@/shared/api/trips';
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

  /** 여행(2026.12.18 출발)까지 넉넉히 남은 날에 예약한다. 테스트를 돌리는 날에 따라 안내할 날이 달라지지 않게 한다 */
  async function bookedEarly() {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-02T12:00:00+09:00') });
    onTestFinished(() => void vi.useRealTimers());
    const { userId } = signInMock();
    const kept = order(userId);
    const { startDate, title } = (await listTrips()).upcoming[0]!;
    /** 출발 days 일 전 한국 시각 hour 시로 옮긴다 */
    const goTo = (days: number, hour: string) => {
      const day = new Date(Date.parse(startDate) - days * 86_400_000).toISOString().slice(0, 10);
      vi.setSystemTime(`${day}T${hour}:00+09:00`);
      signInMock();
    };
    return { userId, kept, title, goTo };
  }

  it('출발 일주일 전과 하루 전 한국 시간 9시에 확정된 여행만 한 번씩 알린다', async () => {
    const { userId, kept, title, goTo } = await bookedEarly();
    order(userId, { cancel: 'done' });
    /** 그때까지 받은 출발 전 안내 */
    const askAt = async (days: number, hour: string) => {
      goTo(days, hour);
      const { items } = await listNotifications(userId, null);
      return items.filter((n) => n.type.startsWith('DEPARTURE_'));
    };
    expect(await askAt(7, '08:59')).toEqual([]);
    const [soon, ...rest] = await askAt(7, '09:00');
    expect(rest).toEqual([]);
    expect(soon).toMatchObject({ type: 'DEPARTURE_SOON', checkoutId: kept, subject: title });
    expect(await askAt(1, '08:59')).toEqual([soon]);
    expect(await askAt(1, '21:30')).toMatchObject([{ type: 'DEPARTURE_TOMORROW' }, soon!]);
    expect(await askAt(-3, '10:00')).toHaveLength(2);
  });

  it('안내가 온 뒤에 취소하거나 패스키를 초기화하면, 그 뒤에 처음 열어도 안내가 먼저 온 것으로 남는다', async () => {
    const { userId, kept, goTo } = await bookedEarly();
    goTo(6, '10:00');
    mockDb.addPasskey({ userId, credentialId: 'cred-1', transports: [], backedUp: false });
    await requestPasskeyReset(userId);
    mockDb.updateCheckout(kept, {
      cancellation: { requestedAt: Date.now(), agreedRefund: 0, refund: 0 },
    });
    goTo(5, '10:00');
    const { items } = await listNotifications(userId, null);
    expect(items.map((n) => n.type)).toEqual([
      'BOOKING_CANCELLED',
      'PASSKEY_RESET_REQUESTED',
      'DEPARTURE_SOON',
      'BOOKING_CONFIRMED',
    ]);
  });

  it('안내할 날이 된 뒤에 예약한 여행은 그 안내를 건너뛴다', async () => {
    const { userId, kept, goTo } = await bookedEarly();
    goTo(3, '00:00');
    mockDb.updateCheckout(kept, { approvedAt: Date.now() });
    goTo(0, '12:00');
    const { items } = await listNotifications(userId, null);
    expect(items.map((n) => n.type).sort()).toEqual(['BOOKING_CONFIRMED', 'DEPARTURE_TOMORROW']);
  });

  it('캘린더 파일은 확정된 여행만 준다. 숙소는 체크아웃 날까지 종일 일정이다', async () => {
    const { userId } = signInMock();
    const mine = order(userId);
    const cancelled = order(userId, { cancel: 'done' });
    const { stay, summary } = await getTrip(mine);
    const text = await (await getTripCalendar(mine, userId)).text();
    const day = (date: string) => date.replaceAll('-', '');
    const dayAfter = new Date(Date.parse(stay.checkOut) + 86_400_000).toISOString().slice(0, 10);
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/);
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(text).toContain(`DTSTART;VALUE=DATE:${day(stay.checkIn)}`);
    expect(text).toContain(`DTEND;VALUE=DATE:${day(dayAfter)}`);
    expect(text).not.toMatch(new RegExp(`${stay.bookingNo}|${summary.orderNo}`));
    await expect(getTripCalendar(cancelled, userId)).rejects.toMatchObject({
      status: 409,
      code: 'TRIP409_1',
    });
    await expect(getTripCalendar(999, userId)).rejects.toMatchObject({ code: 'TRIP404_1' });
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
