import { alternativeViews } from '@/features/results/view';
import { alternativesOf, moreFlightsOf, offerFlightsOf } from '@/mocks/fixtures/offers';
import {
  SEARCH_POLL_MS,
  searchPollInterval,
  withUsableAlternatives,
  withUsableMore,
  withUsablePicks,
  type OfferFlight,
  type OfferStay,
  type SearchOffers,
} from './searches';

const MORE = { versionNo: 1, scenario: 'moreOffers' } as const;

/** 목의 moreOffers 결과 목록 (추천 항공권 3건 · 더 본 항공권 3건) */
const offersWith = (over: Partial<SearchOffers> = {}): SearchOffers => ({
  searchId: 1,
  versionNo: 1,
  status: 'COMPLETED',
  currency: 'KRW',
  notices: [],
  flights: offerFlightsOf(MORE),
  moreFlights: moreFlightsOf(MORE),
  ...over,
});

/** 계약과 다른 응답(null, 빠진 필드)을 흉내 낼 때만 쓴다 */
const broken = <T>(value: unknown) => value as T;
const flightIds = (flights: OfferFlight[] | undefined) =>
  (flights ?? []).map((f) => f.flightOfferId);
const stayIds = (stays: OfferStay[] | undefined) => (stays ?? []).map((s) => s.stayOfferId);

describe('검색 진행 상태 폴링', () => {
  it('진행 중이면 1.5초마다 다시 묻고, 끝났거나 아직 모르면 멈춘다', () => {
    expect(SEARCH_POLL_MS).toBe(1500);
    expect(searchPollInterval('IN_PROGRESS')).toBe(1500);
    expect(searchPollInterval('COMPLETED')).toBe(false);
    expect(searchPollInterval('FAILED')).toBe(false);
    expect(searchPollInterval('CANCELED')).toBe(false);
    expect(searchPollInterval(undefined)).toBe(false);
  });
});

describe('결과 목록의 더 본 항공권 · 숙소', () => {
  it('모양이 맞으면 그대로 둔다', () => {
    const offers = offersWith();
    expect(withUsableMore(offers)).toEqual(offers);
  });

  it('없거나 null 이면 빈 목록으로 본다', () => {
    const got = withUsableMore(
      offersWith({
        flights: offerFlightsOf(MORE).map((f) => ({ ...f, moreStays: broken<OfferStay[]>(null) })),
        moreFlights: undefined,
      }),
    );
    expect(got.moreFlights).toEqual([]);
    for (const f of got.flights) expect(f.moreStays).toEqual([]);
  });

  it('그릴 수 없는 항목만 빼고, 추천 항공권과 그 추천 숙소는 그대로 둔다', () => {
    const flights = offerFlightsOf(MORE);
    const [best, ...rest] = flights;
    const stay = best!.moreStays![0]!;
    const [first, second, third] = moreFlightsOf(MORE);
    const got = withUsableMore(
      offersWith({
        flights: [
          {
            ...best!,
            moreStays: broken([
              null,
              { ...stay, stayOfferId: String(stay.stayOfferId) },
              { ...stay, priceAmount: null },
              { ...stay, addons: null },
              stay,
            ]),
          },
          ...rest,
        ],
        moreFlights: broken([
          null,
          'KE 703',
          first,
          { ...second, stays: [] },
          { ...second, stays: null },
          { ...second, stays: [{ ...second!.stays[0]!, tags: null }] },
          { ...second, airlineCode: null },
          { ...second, addons: undefined },
          { ...third, outbound: null },
          { ...third, flightOfferId: undefined },
          third,
        ]),
      }),
    );

    expect(flightIds(got.flights)).toEqual(flightIds(flights));
    expect(got.flights.map((f) => f.stays)).toEqual(flights.map((f) => f.stays));
    expect(stayIds(got.flights[0]!.moreStays)).toEqual([stay.stayOfferId]);
    expect(flightIds(got.moreFlights)).toEqual([first!.flightOfferId, third!.flightOfferId]);
    expect(got.moreFlights![0]).toEqual(first);
  });

  it('화면이 펼치기 전에 바꿔 두며 읽는 값(좌석 등급 · 출발 · 도착 시각 · 추가 선택)이 깨진 항목도 뺀다', () => {
    const flights = offerFlightsOf(MORE);
    const [best, ...rest] = flights;
    const stay = best!.moreStays![0]!;
    const [first, second, third] = moreFlightsOf(MORE);
    const addon = first!.addons[0]!;
    // 편도(오는 편 없음)는 그릴 수 있다
    const oneWay = { ...third!, inbound: null };
    const got = withUsableMore(
      offersWith({
        flights: [
          {
            ...best!,
            moreStays: broken([
              { ...stay, addons: [null] },
              { ...stay, addons: [{ ...addon, amount: String(addon.amount) }] },
              stay,
            ]),
          },
          ...rest,
        ],
        moreFlights: broken([
          first,
          { ...second, cabinClass: null },
          { ...second, cabinClass: undefined },
          { ...second, outbound: {} },
          { ...second, outbound: { ...second!.outbound, departingAt: null } },
          { ...second, inbound: { ...second!.inbound!, arrivingAt: undefined } },
          { ...second, addons: [null] },
          { ...second, addons: [{ ...addon, addonId: String(addon.addonId) }] },
          { ...second, addons: [{ ...addon, label: null }] },
          { ...second, stays: [{ ...second!.stays[0]!, addons: [addon, null] }] },
          oneWay,
        ]),
      }),
    );

    expect(got.flights.map((f) => f.stays)).toEqual(flights.map((f) => f.stays));
    expect(stayIds(got.flights[0]!.moreStays)).toEqual([stay.stayOfferId]);
    expect(flightIds(got.moreFlights)).toEqual([first!.flightOfferId, third!.flightOfferId]);
    expect(got.moreFlights).toEqual([first, oneWay]);
  });
});

describe('날짜를 바꾼 대안', () => {
  it('안내가 글이 아니거나 목록이 없으면 비워 둔다', () => {
    const got = withUsableAlternatives(offersWith({ alternativesNotice: broken<string>({}) }));
    expect(got).toMatchObject({ alternativesNotice: null, alternatives: [] });
  });

  it('취소 규정 · 항공사 코드가 글이 아니면 비우고 대안과 조합은 남긴다', () => {
    const [alt] = alternativesOf({
      searchId: 1,
      versionNo: 1,
      userId: 1,
      flightSentence: '도쿄',
      staySentence: '온천',
      experienceSentence: '',
      scenario: 'alternatives',
      startedAt: 0,
    }).alternatives!;
    const stay = { ...alt!.stay, cancelPolicy: broken<string>({}) };
    const flight = { ...alt!.flight, airlineCode: broken<string>(123) };
    const offers = offersWith({
      alternatives: [{ ...alt!, flight, stay }, alt!],
      aiPicks: {
        status: 'READY',
        summary: null,
        combinations: [
          {
            rank: 1,
            title: null,
            reason: null,
            flightOfferId: 101,
            stay,
            totalAmount: 1,
            budgetGap: null,
          },
        ],
      },
    });
    const got = withUsablePicks(withUsableAlternatives(offers));
    expect(got.alternatives).toEqual([
      {
        ...alt,
        flight: { ...alt!.flight, airlineCode: null },
        stay: { ...alt!.stay, cancelPolicy: null },
      },
      alt,
    ]);
    expect(got.aiPicks!.combinations[0]!.stay.cancelPolicy).toBeNull();
    // 화면으로 바꿔도 멈추지 않는다
    expect(alternativeViews(got)).toHaveLength(2);
  });
});
