import { getTripDocuments, getTripPdf, resendTripMail } from '@/shared/api/tripDocuments';
import {
  createTripShare,
  getSharedTrip,
  getTripShare,
  revokeTripShare,
} from '@/shared/api/tripShare';
import { getTrip, listTrips } from '@/shared/api/trips';
import { seoulDate } from '@/shared/lib/seoulDate';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { STEP_MS, type CheckoutScenario } from './fixtures/checkout';
import { MAIL_MS, mailOf } from './fixtures/documents';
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
    expect(await listTrips()).toEqual({ upcoming: [], past: [], cancelled: [] });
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

  it('판매자가 취소를 거절한 뒤에는 거절하기 전의 상태를 따른다: 확정이거나, 결제가 취소됐으면 확인 중이다', async () => {
    const { userId } = signInMock();
    const kept = book(userId, trip(userId, 5));
    const canceled = book(userId, trip(userId, 6), 'payCanceledLater');
    for (const id of [kept, canceled]) {
      mockDb.updateCheckout(id, {
        cancellation: {
          requestedAt: Date.now() - LONG_AGO,
          agreedRefund: 0,
          refund: 0,
          scenario: 'cancelRejected',
        },
      });
    }
    const { upcoming } = await listTrips();
    expect(upcoming.map((t) => [t.tripId, t.status])).toEqual([
      [kept, 'CONFIRMED'],
      [canceled, 'UNDER_REVIEW'],
    ]);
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

  it('항공권의 숙소 목록에 없는 취향 반영 숙소도 여행으로 만든다', () => {
    const { userId } = signInMock();
    const search = mockDb.createSearch({
      userId,
      flightSentence: '',
      staySentence: '조용한 호텔',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    search.selection = { flightOfferId: 101, stayOfferId: 301, addonIds: [] };
    const c = combinationOf(search, Date.now())!;
    const now = Date.parse('2026-12-01T00:00:00+09:00');
    const made = tripOf(search, c, { cardCompany: '', cardLast4: '' }, now);
    expect(made.stay).toMatchObject({ hotelName: '유시마 온천 호텔', checkIn: '2026-12-18' });
  });
});

describe('목 문서함 · 확정 메일', () => {
  /** 예약이 끝난 지 ago 가 지난 내 여행 */
  function booked(ago = LONG_AGO, scenario?: CheckoutScenario) {
    const { userId } = signInMock();
    return { userId, tripId: book(userId, trip(userId, 5), scenario, 7 * STEP_MS + ago) };
  }
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('문서 세 건과 파일 이름을 주고, 예약이 끝난 뒤 메일은 보내는 중에서 보낸 것으로 바뀐다', async () => {
    const { tripId } = booked(0);
    const orderNo = (await getTrip(tripId)).summary.orderNo;
    const first = await getTripDocuments(tripId);
    expect(first.documents.map((d) => [d.type, d.title, d.fileName])).toEqual([
      ['RECEIPT', '결제 영수증', `trupass-${orderNo}-receipt.pdf`],
      ['FLIGHT', '항공 예약 확정서', `trupass-${orderNo}-flight.pdf`],
      ['STAY', '숙소 예약 확정서', `trupass-${orderNo}-stay.pdf`],
    ]);
    await wait(MAIL_MS);
    const { mail } = await getTripDocuments(tripId);
    expect(mail?.status).toBe('SENT');
    expect(Date.parse(mail!.sentAt!)).toBeGreaterThan(Date.parse(mail!.requestedAt!));
  });

  it('시나리오에 따라 보내지 않은 것(SIMULATED)이나 못 보낸 것(FAILED)이 된다. 보낸 시각은 없다', () => {
    const order = mockDb.findCheckout(booked().tripId)!;
    const now = Date.now();
    const at = (scenario: string | null) => mailOf(order, now, scenario);
    expect(at(null)?.status).toBe('SENT');
    expect(at('mailSimulated')).toMatchObject({ status: 'SIMULATED', sentAt: null });
    expect(at('MAILFAILED')).toMatchObject({ status: 'FAILED', sentAt: null });
    const { approvedAt } = order;
    expect(mailOf(order, approvedAt! + 7 * STEP_MS, 'mailFailed')?.status).toBe('PENDING');
    expect(mailOf(order, approvedAt!, null)).toBeNull(); // 예약이 끝나기 전
  });

  it('PDF 는 한 건씩 또는 모두 한 파일로 받는다', async () => {
    const { userId, tripId } = booked();
    for (const type of ['RECEIPT', null] as const) {
      const file = await getTripPdf(tripId, type, userId);
      expect(file.type).toBe('application/pdf');
      expect(await file.text()).toMatch(/^%PDF-1\.4[\s\S]*%%EOF\n$/);
    }
  });

  it('확인 중인 예약은 문서가 비고, PDF 와 다시 보내기는 DOCUMENT409_1 이다', async () => {
    const { userId, tripId } = booked(LONG_AGO, 'payCanceledLater');
    const docs = await getTripDocuments(tripId);
    expect(docs.documents).toEqual([]);
    expect(docs.mail?.status).toBe('SENT');
    const held = { code: 'DOCUMENT409_1', status: 409 };
    await expect(getTripPdf(tripId, null, userId)).rejects.toMatchObject(held);
    await expect(resendTripMail(tripId, userId)).rejects.toMatchObject(held);
  });

  it('없거나 남의 여행이면 셋 다 TRIP404_1 이다', async () => {
    const { userId } = signInMock();
    const others = book(userId + 100, trip(userId, 5));
    const none = { code: 'TRIP404_1', status: 404 };
    await expect(getTripDocuments(others)).rejects.toMatchObject(none);
    await expect(getTripPdf(others, 'STAY', userId)).rejects.toMatchObject(none);
    await expect(resendTripMail(999, userId)).rejects.toMatchObject(none);
  });

  it('보내는 중이면 같은 메일을 돌려주고 횟수도 세지 않는다. 24시간에 5번을 넘으면 DOCUMENT429_1 이다', async () => {
    const { userId, tripId } = booked();
    const first = await resendTripMail(tripId, userId);
    expect(first.status).toBe('PENDING');
    expect(await resendTripMail(tripId, userId)).toEqual(first);
    const now = Date.now();
    const resentAt = (...ago: number[]) =>
      mockDb.updateCheckout(tripId, { mailResentAt: ago.map((ms) => now - ms) });
    resentAt(DAY + 1000, 5000, 4000, 3000, 2000); // 하나는 하루가 지났다
    expect((await resendTripMail(tripId, userId)).status).toBe('PENDING');
    resentAt(5000, 4000, 3000, 2000, 1000);
    await expect(resendTripMail(tripId, userId)).rejects.toMatchObject({
      code: 'DOCUMENT429_1',
      status: 429,
      serverMessage: '메일은 하루에 5번까지 다시 보낼 수 있습니다.',
    });
  });
});

describe('목 일정 공유', () => {
  const gone = { code: 'TRIP404_2', status: 404 };
  const refused = { code: 'TRIP409_2', status: 409 };

  it('만들면 같은 링크를 주고, 끊으면 닫히고, 다시 만들면 주소가 바뀐다. 여행이 끝나고 7일 뒤까지 연다', async () => {
    const { userId } = signInMock();
    const id = book(userId, trip(userId, 5, 3));
    expect(await getTripShare(id, userId)).toBeNull();
    const link = await createTripShare(id, userId);
    expect(link).toEqual({
      token: expect.stringMatching(/^[\w-]{43}$/) as string,
      openUntil: day(15),
    });
    expect(await createTripShare(id, userId)).toEqual(link);
    expect(await getTripShare(id, userId)).toEqual(link);

    const shared = await getSharedTrip(link.token);
    const { summary, flight } = await getTrip(id);
    expect(shared).toMatchObject({ testBooking: true, title: summary.title, nights: 3 });
    expect(shared.flight.outbound).toEqual(flight.outbound);
    // 예약번호 · 인원 · 금액은 주지 않는다
    expect(Object.keys(shared.flight).sort()).toEqual(['airlineName', 'inbound', 'outbound']);
    expect(JSON.stringify(shared)).not.toContain(summary.orderNo);

    await revokeTripShare(id, userId);
    await revokeTripShare(id, userId); // 링크가 없어도 성공이다
    await expect(getSharedTrip(link.token)).rejects.toMatchObject(gone);
    const again = await createTripShare(id, userId);
    expect(again.token).not.toBe(link.token);
  });

  it('확정된 여행이 아니거나 끝난 지 7일이 지났으면 만들지 못하고, 만들어 둔 링크도 닫힌다', async () => {
    const { userId } = signInMock();
    const review = book(userId, trip(userId, 5), 'payCanceledLater');
    const old = book(userId, trip(userId, -11, 3)); // 8일 전에 끝났다
    const last = book(userId, trip(userId, -10, 3)); // 7일 전에 끝났다
    for (const id of [review, old]) {
      mockDb.updateCheckout(id, { shareToken: `closed-${id}` });
      expect(await getTripShare(id, userId)).toBeNull();
      await expect(createTripShare(id, userId)).rejects.toMatchObject(refused);
      await expect(getSharedTrip(`closed-${id}`)).rejects.toMatchObject(gone);
    }
    expect((await createTripShare(last, userId)).openUntil).toBe(day(0));

    const mine = book(userId, trip(userId, 5));
    const { token } = await createTripShare(mine, userId);
    mockDb.updateCheckout(mine, {
      cancellation: { requestedAt: Date.now(), agreedRefund: 0, refund: 0 },
    });
    await expect(getSharedTrip(token)).rejects.toMatchObject(gone);
  });

  it('없거나 남의 여행이면 셋 다 TRIP404_1 이다', async () => {
    const { userId } = signInMock();
    const others = book(userId + 100, trip(userId, 5));
    const none = { code: 'TRIP404_1', status: 404 };
    await expect(getTripShare(others, userId)).rejects.toMatchObject(none);
    await expect(createTripShare(others, userId)).rejects.toMatchObject(none);
    await expect(revokeTripShare(999, userId)).rejects.toMatchObject(none);
  });
});
