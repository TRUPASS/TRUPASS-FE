import { getTrip, listTrips } from '@/shared/api/trips';
import { seoulDate } from '@/shared/lib/seoulDate';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { STEP_MS, type CheckoutScenario } from './fixtures/checkout';
import { combinationOf } from './fixtures/search';
import { tripOf, type MockTrip } from './fixtures/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const DAY = 86_400_000;
const LONG_AGO = 60 * STEP_MS;
const day = (n: number) => seoulDate(Date.now() + n * DAY);

/** 고른 조합으로 만든 여행. 며칠 뒤에 떠나 몇 박 하는지만 바꾼다 */
function trip(userId: number, start: number, nights = 3, oneWay = false): MockTrip {
  const search = mockDb.createSearch({
    userId,
    flightSentence: '인천에서 도쿄',
    staySentence: '',
    experienceSentence: '',
    startedAt: Date.now() - 60_000,
  });
  const now = Date.now();
  const card = { cardCompany: '목업카드', cardLast4: '4821' };
  const made = tripOf(search, combinationOf(search, now)!, card, now);
  const at = (date: string, leg: { departingAt: string; arrivingAt: string }) => ({
    departingAt: date + leg.departingAt.slice(10),
    arrivingAt: date + leg.arrivingAt.slice(10),
  });
  const { outbound, inbound } = made.flight;
  return {
    ...made,
    flight: {
      ...made.flight,
      outbound: { ...outbound, ...at(day(start), outbound) },
      inbound: oneWay ? null : { ...inbound!, ...at(day(start + nights), inbound!) },
    },
    stay: { ...made.stay, checkIn: day(start), checkOut: day(start + nights), nights },
  };
}

function book(userId: number, made: MockTrip, scenario?: CheckoutScenario, ago = LONG_AGO) {
  const now = Date.now();
  return mockDb.addCheckout({
    userId,
    searchId: 1,
    versionNo: 1,
    orderName: '',
    items: [],
    totalAmount: 909_000,
    currency: 'KRW',
    mandateId: 1,
    paymentMethodId: 1,
    trip: made,
    scenario,
    createdAt: now - ago - 1000,
    expiresAt: now + 60_000,
    approvedAt: now - ago,
  }).checkoutId;
}

describe('목 내 여행', () => {
  it('다가오는 여행(여행 중 포함)은 출발이 빠른 순, 지난 여행은 최근 순으로 준다', async () => {
    const { userId } = signInMock();
    const later = book(userId, trip(userId, 30));
    const soon = book(userId, trip(userId, 5));
    const now = book(userId, trip(userId, -1));
    const older = book(userId, trip(userId, -40));
    const old = book(userId, trip(userId, -20));
    const { upcoming, past } = await listTrips();
    expect(upcoming.map((t) => [t.tripId, t.phase, t.daysUntilDeparture])).toEqual([
      [now, 'ONGOING', 0],
      [soon, 'UPCOMING', 5],
      [later, 'UPCOMING', 30],
    ]);
    expect(past.map((t) => t.tripId)).toEqual([old, older]);
  });

  it('예약이 끝나지 않은 주문과 남의 여행은 목록에 없고 상세는 TRIP404_1 이다', async () => {
    const { userId } = signInMock();
    const declined = book(userId, trip(userId, 5), 'payDeclined');
    const running = book(userId, trip(userId, 5), undefined, 0);
    const others = book(userId + 100, trip(userId, 5));
    expect(await listTrips()).toEqual({ upcoming: [], past: [] });
    for (const id of [declined, running, others, 999]) {
      await expect(getTrip(id)).rejects.toMatchObject({ code: 'TRIP404_1', status: 404 });
    }
  });

  it('완료된 뒤 결제가 취소된 주문은 확인 중으로 남고, 되돌리지 못한 주문은 나오지 않는다', async () => {
    const { userId } = signInMock();
    const canceled = book(userId, trip(userId, 5), 'payCanceledLater');
    book(userId, trip(userId, 5), 'payReview');
    const { upcoming } = await listTrips();
    expect(upcoming.map((t) => [t.tripId, t.status])).toEqual([[canceled, 'UNDER_REVIEW']]);
  });

  it('일정: 자유 일정은 이어진 날을 하나로 묶고, 1박이면 없고, 편도면 오는 편이 없다', async () => {
    const { userId } = signInMock();
    const three = await getTrip(book(userId, trip(userId, 5, 3)));
    expect(three.schedule).toEqual([
      { date: day(5), endDate: day(5), items: ['OUTBOUND_FLIGHT', 'CHECK_IN'] },
      { date: day(6), endDate: day(7), items: ['FREE'] },
      { date: day(8), endDate: day(8), items: ['CHECK_OUT', 'INBOUND_FLIGHT'] },
    ]);
    expect(three.summary.title).toBe('도쿄 3박 4일');
    const one = await getTrip(book(userId, trip(userId, 5, 1, true)));
    expect(one.schedule.map((d) => d.items)).toEqual([
      ['OUTBOUND_FLIGHT', 'CHECK_IN'],
      ['CHECK_OUT'],
    ]);
    expect(one.flight.inbound).toBeNull();
    expect(one.summary.endDate).toBe(day(6));
  });

  it('결제한 여행이 곧바로 지난 여행이 되지 않게, 지난 날짜의 목 일정은 앞으로 옮긴다', () => {
    const { userId } = signInMock();
    const search = mockDb.createSearch({
      userId,
      flightSentence: '',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    const now = Date.parse('2027-03-01T00:00:00+09:00');
    const c = combinationOf(search, Date.now())!;
    const made = tripOf(search, c, { cardCompany: '', cardLast4: '' }, now);
    const start = made.flight.outbound.departingAt.slice(0, 10);
    expect(start > '2027-03-01').toBe(true);
    expect(made.stay.checkIn).toBe(start);
    expect(made.flight.inbound!.departingAt.slice(0, 10)).toBe(made.stay.checkOut);
  });
});
