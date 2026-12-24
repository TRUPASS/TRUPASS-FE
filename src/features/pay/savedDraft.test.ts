import { mockDb } from '@/mocks/db';
import { quoteOf } from '@/mocks/fixtures/checkout';
import { combinationOf } from '@/mocks/fixtures/search';
import type { CheckoutDraft } from '@/shared/api/checkout';
import type { Combination } from '@/shared/api/queries/searches';
import type { Traveler } from '@/shared/api/travelers';
import { sameOrder } from './savedDraft';

const BEFORE = '2026-12-20T00:00:00Z';
const MADE = '2026-12-20T00:00:05Z';
const AFTER = '2026-12-20T00:00:06Z';

const base: Combination = {
  ...combinationOf(
    mockDb.createSearch({
      userId: 1,
      flightSentence: '',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    }),
    Date.now(),
  )!,
  updatedAt: BEFORE,
};
const withStay = (stay: Partial<Combination['stay']>): Combination => ({
  ...base,
  stay: { ...base.stay, ...stay },
});
const withFlight = (flight: Partial<Combination['flight']>): Combination => ({
  ...base,
  flight: { ...base.flight, ...flight },
});

const traveler: Traveler = {
  travelerId: 1,
  self: true,
  nameKo: null,
  familyName: 'HONG',
  givenName: 'GILDONG',
  birthDate: '1994-03-22',
  gender: 'MALE',
  nationality: 'KR',
  passport: { numberMasked: '*****5678', expiresOn: '2032-01-01', issuingCountry: 'KR' },
  updatedAt: BEFORE,
};

/** 조합 c 로 만든 초안 */
const madeFrom = (c: Combination) => ({
  createdAt: MADE,
  draft: {
    items: quoteOf(c, undefined, 0).items.map((item) => ({
      ...item,
      // 서버는 제목을 200자에서 자른다
      title: item.title.slice(0, 200),
    })),
    travelers: [
      {
        travelerId: 1,
        nameKo: null,
        familyName: 'HONG',
        givenName: 'GILDONG',
        passportNumberMasked: '*****5678',
      },
    ],
  } as unknown as CheckoutDraft,
});

describe('다시 받은 초안이 지금 고른 것으로 만든 것인가', () => {
  it('조합과 여행자가 그대로면 이어받는다', () => {
    expect(sameOrder(madeFrom(base), base, [traveler])).toBe(true);
  });

  it.each([
    ['편도', withFlight({ inboundFlightNo: null })],
    ['객실 이름이 없는 숙소', withStay({ roomType: null })],
  ])('%s도 서버가 붙이는 제목과 맞는다', (_, c) => {
    expect(sameOrder(madeFrom(c), c, [traveler])).toBe(true);
  });

  it.each([
    [
      '객실 이름이 초안의 객실 이름에 들어 있을 때',
      withStay({ roomType: '디럭스 트윈' }),
      withStay({ roomType: '트윈' }),
    ],
    [
      '숙소 이름이 초안의 숙소 이름에 들어 있을 때',
      withStay({ hotelName: '신우에노 스테이' }),
      withStay({ hotelName: '우에노 스테이' }),
    ],
    ['1박과 11박', withStay({ nights: 11 }), withStay({ nights: 1 })],
    [
      '편명이 초안의 편명에 들어 있을 때',
      withFlight({ outboundFlightNo: 'KE 7031' }),
      withFlight({ outboundFlightNo: 'KE 703' }),
    ],
    ['객실 이름이 새로 생겼을 때', withStay({ roomType: null }), withStay({ roomType: '트윈' })],
    ['인원', withFlight({ passengerCount: 2 }), withFlight({ passengerCount: 1 })],
  ])('일부만 같은 이름을 같은 상품으로 보지 않는다: %s', (_, made, now) => {
    expect(sameOrder(madeFrom(made), now, [traveler])).toBe(false);
  });

  it('제목이 잘려 뒤쪽 이름을 견줄 수 없으면 이어받지 않는다', () => {
    const c = withStay({ roomType: '가'.repeat(200) });
    expect(sameOrder(madeFrom(c), c, [traveler])).toBe(false);
  });

  it('지금 제목이 꼭 200자면 앞 초안의 더 긴 제목이 잘린 것인지 알 수 없어 이어받지 않는다', () => {
    const rest = withStay({ hotelName: '', roomType: '가' });
    const short = quoteOf(rest, undefined, 0).items[1]!.title.length;
    const named = (length: number) =>
      withStay({ hotelName: '', roomType: '가'.repeat(length - short + 1) });
    const made = madeFrom(named(201));
    expect(made.draft.items[1]!.title).toBe(quoteOf(named(200), undefined, 0).items[1]!.title);
    expect(sameOrder(made, named(200), [traveler])).toBe(false);
    expect(sameOrder(madeFrom(named(199)), named(199), [traveler])).toBe(true);
  });

  it('초안을 만든 뒤에 조합을 바꾼 적이 있으면 이어받지 않는다', () => {
    expect(sameOrder(madeFrom(base), { ...base, updatedAt: AFTER }, [traveler])).toBe(false);
  });

  it.each([
    ['고쳤으면 가린 여권번호가 같아도', AFTER],
    ['고친 때를 모르면', null],
  ])('초안을 만든 뒤에 여행자를 %s 이어받지 않는다', (_, updatedAt) => {
    expect(sameOrder(madeFrom(base), base, [{ ...traveler, updatedAt }])).toBe(false);
  });
});
