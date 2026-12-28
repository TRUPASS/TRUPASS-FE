import { offerFlightsOf } from '@/mocks/fixtures/offers';
import { offersOf, type MockSearch } from '@/mocks/fixtures/search';
import type { OfferFlight, OfferStay, SearchOffers } from '@/shared/api/queries/searches';
import { FLIGHTS, STAYS_V1, stays } from '@/shared/sample/data';
import {
  aiPickViews,
  alternativeViews,
  durationText,
  findChosen,
  legView,
  moreOfferViews,
  offerViews,
  sampleFlightView,
  sourceView,
} from './view';

const finished = (versionNo = 1, scenario?: MockSearch['scenario']): MockSearch => ({
  searchId: 1,
  versionNo,
  userId: 1,
  flightSentence: '12월 18일 인천에서 도쿄',
  staySentence: '',
  experienceSentence: '',
  scenario,
  startedAt: Date.now() - 60_000,
});
const offers = (versionNo = 1, scenario?: MockSearch['scenario']): SearchOffers =>
  offersOf(finished(versionNo, scenario), Date.now());

describe('결과 목록 → 항공권 표', () => {
  it('항공권은 rank 순서, 숙소도 항공권마다 rank 순서로 늘어놓는다', () => {
    const o = offers();
    const shuffled: SearchOffers = {
      ...o,
      flights: [...o.flights].reverse().map((f) => ({ ...f, stays: [...f.stays].reverse() })),
    };
    const views = offerViews(shuffled);
    expect(views.map((f) => f.id)).toEqual(['101', '102', '103']);
    expect(views[0]!.stays.map((h) => h.name)).toEqual([
      '우에노 스테이 인',
      '호텔 시노바즈 우에노',
      '닛포리 타운 호텔',
    ]);
  });

  it('항공권 한 줄: 로고 · 표식 · 좌석과 수하물 · 구간 · 요금 · "부터" 금액은 서버 값 그대로', () => {
    const [f] = offerViews(offers());
    expect(f).toMatchObject({
      air: '대한항공',
      logo: 'koreanair',
      tags: ['추천'],
      cls: '이코노미, 위탁 23kg 포함',
      price: 596400,
      src: { brand: 'duffel' },
      fit: '요청한 12월 18일 오전 09:10 출발',
      from: 268400,
      basis: '12.18 (금) ~ 12.21 (월), 3박, 2인 기준',
      out: {
        date: '12.18 (금)',
        no: 'KE 703',
        dep: '09:10',
        depCode: 'ICN',
        arr: '11:35',
        arrCode: 'NRT',
        dur: '2시간 25분',
      },
      back: { date: '12.21 (월)', no: 'KE 704', dep: '18:20', arr: '21:05' },
      addOns: [{ id: '901', kind: 'BAGGAGE', label: '위탁 수하물 한 개 추가', price: 44000 }],
      changed: false,
    });
  });

  it('숙소 카드: 사진이 없으면 순위대로 기본 사진, 조식이 빠진 숙소에만 조식 추가가 붙는다', () => {
    const [f] = offerViews(offers());
    const [a, b, c] = f!.stays;
    expect(a).toMatchObject({
      name: '우에노 스테이 인',
      place: '3성급, 우에노역 도보 3분',
      room: '스탠다드 더블, 조식 불포함',
      cancel: '체크인 2일 전까지 무료 취소',
      price: 312600,
      tags: ['추천'],
      isNew: false,
    });
    expect(a!.photo).toContain('room_d');
    expect(b!.photo).toContain('room_a');
    expect(c!.photo).toContain('room_e');
    expect(a!.addOns.map((x) => x.kind)).toEqual(['BREAKFAST']);
    expect(b!.addOns).toEqual([]);
  });

  it('비어 있는 값: 로고 없는 항공사 · 편도 · 취소 규정 대신 환불 여부 · 위치 대신 주소 · 서버 사진', () => {
    const base = offerFlightsOf({ versionNo: 1 })[0]!;
    const stay: OfferStay = {
      ...base.stays[0]!,
      stars: null,
      area: null,
      address: '東京都台東区上野 7-1',
      cancelPolicy: null,
      refundable: false,
      imageUrl: 'https://img.example.com/hotel.jpg',
    };
    const flight: OfferFlight = {
      ...base,
      airlineCode: 'QQ',
      airlineName: 'Test Air',
      baggage: null,
      fit: null,
      inbound: null,
      stayFromAmount: null,
      stays: [stay],
    };
    const [f] = offerViews({ ...offers(), flights: [flight], adultCount: null });
    expect(f).toMatchObject({
      air: 'Test Air',
      logo: undefined,
      cls: '이코노미',
      back: undefined,
      from: undefined,
    });
    expect(f!.fit).toBeUndefined();
    expect(f!.basis).toBe('12.18 (금) ~ 12.21 (월), 3박');
    expect(f!.stays[0]).toMatchObject({
      place: '東京都台東区上野 7-1',
      cancel: '환불 불가',
      photo: 'https://img.example.com/hotel.jpg',
    });
  });

  it('로고가 있는 항공사는 IATA 코드로 로고와 한국어 이름을 붙이고, 조회처는 마크로 바꾼다', () => {
    const base = offerFlightsOf({ versionNo: 1 })[0]!;
    const flight: OfferFlight = {
      ...base,
      source: 'Duffel',
      airlineCode: 'hr',
      airlineName: 'Hahn Air',
      stays: base.stays.map((h) => ({ ...h, source: 'LiteAPI' })),
    };
    const [f] = offerViews({ ...offers(), flights: [flight] });
    expect(f).toMatchObject({ air: '한에어', logo: 'hahnair', src: { brand: 'duffel' } });
    expect(f!.stays.every((h) => 'brand' in h.src && h.src.brand === 'liteapi')).toBe(true);
    expect(sourceView(' liteapi ')).toEqual({ brand: 'liteapi' });
    expect(sourceView('Amadeus')).toEqual({ name: 'Amadeus' });
  });

  it('수정 요청 뒤(v2)에 새로 들어온 숙소는 표식을 달고, 그 항공권 줄은 바뀐 것으로 본다', () => {
    const [f] = offerViews(offers(2));
    expect(f!.stays.map((h) => h.isNew)).toEqual([false, true, true]);
    expect(f!.changed).toBe(true);
  });

  it('구간 시각은 공항 현지 시각 그대로 읽고, 소요 시간은 시간 · 분으로 적는다', () => {
    expect(
      legView({
        origin: 'ICN',
        destination: 'NRT',
        departingAt: '2026-12-18T23:50:00',
        arrivingAt: '2026-12-19T02:20:00',
        durationMinutes: 150,
        stops: 0,
        flightNo: 'KE 705',
      }),
    ).toMatchObject({ date: '12.18 (금)', dep: '23:50', arr: '02:20', dur: '2시간 30분' });
    expect(durationText(45)).toBe('45분');
    expect(durationText(120)).toBe('2시간');
    expect(durationText(null)).toBe('');
  });
});

describe('더 본 항공권 · 숙소 → 항공권 표', () => {
  it('더 본 숙소는 rank 순서로 표식 없이 잇고, 기본 사진은 추천 숙소 다음 순서부터 쓴다', () => {
    const o = offers(1, 'moreOffers');
    const shuffled: SearchOffers = {
      ...o,
      flights: o.flights.map((f) => ({
        ...f,
        // 서버가 표식을 붙여 보내도 더 본 숙소에는 달지 않는다
        moreStays: [...(f.moreStays ?? [])].reverse().map((h) => ({ ...h, tags: ['추천'] })),
      })),
    };
    const [f, second, third] = offerViews(shuffled);
    const more = f!.moreStays!;
    expect(more.map((h) => h.name)).toEqual([
      '이케노하타 호텔',
      '오카치마치 시티 호텔',
      '시타마치 아트 호텔',
      '뮤지엄 파크 인',
    ]);
    expect(more.map((h) => h.tags)).toEqual([[], [], [], []]);
    expect(more[0]!.photo).toContain('room_b');
    expect(more[1]!.photo).toContain('room_c');
    expect(more[2]!.photo).toContain('room_d');
    // 조식이 빠진 숙소에만 조식 추가가 붙는다
    expect(more.map((h) => h.addOns.length)).toEqual([0, 1, 0, 0]);
    // 추천 숙소 · "부터" 금액은 그대로
    expect(f!.stays.map((h) => h.id)).toEqual(['201', '202', '203']);
    expect(f!.from).toBe(268400);
    expect(second!.moreStays).toHaveLength(3);
    expect(third!.moreStays).toEqual([]);
  });

  it('더 본 항공권은 rank 순서로 표식 없이 늘어놓고, 고를 숙소가 없는 항공권은 뺀다', () => {
    const o = offers(1, 'moreOffers');
    const [a, b, c] = o.moreFlights!;
    const views = moreOfferViews({
      ...o,
      moreFlights: [{ ...c!, tags: ['최저가'] }, { ...a!, stays: [] }, b!],
    });
    expect(views.map((f) => f.id)).toEqual(['105', '106']);
    expect(views.map((f) => f.tags)).toEqual([[], []]);
    // 로고가 없는 항공사는 이름만, 수하물을 더 살 수 없으면 추가 선택이 없다
    expect(views[0]).toMatchObject({ air: '파라타항공', logo: undefined, addOns: [] });
    expect(views[1]).toMatchObject({ air: '대한항공', logo: 'koreanair', price: 568200 });
    // 결과 목록의 항공권(1~3순위)은 그대로
    expect(offerViews(o).map((f) => f.id)).toEqual(['101', '102', '103']);
  });

  it('더 본 항공권 · 숙소가 비었거나 없거나(예전 응답) null 이면 없는 것으로 본다', () => {
    const o = offers();
    expect(o.moreFlights).toEqual([]);
    expect(moreOfferViews(o)).toEqual([]);
    expect(offerViews(o).map((f) => f.moreStays)).toEqual([[], [], []]);
    const old: SearchOffers = {
      ...o,
      flights: o.flights.map((f) => {
        const copy = { ...f };
        delete copy.moreStays;
        return copy;
      }),
    };
    delete old.moreFlights;
    expect(moreOfferViews(old)).toEqual([]);
    expect(offerViews(old)[0]!.moreStays).toEqual([]);
    const nulls = {
      ...o,
      moreFlights: null,
      flights: o.flights.map((f) => ({ ...f, moreStays: null })),
    } as unknown as SearchOffers;
    expect(moreOfferViews(nulls)).toEqual([]);
    expect(offerViews(nulls)[0]!.moreStays).toEqual([]);
  });
});

describe('예시 데이터 → 항공권 표', () => {
  it('예시 화면의 글자를 그대로 옮긴다', () => {
    const f = FLIGHTS[1]!;
    const view = sampleFlightView(f, stays(STAYS_V1, f.id));
    expect(view).toMatchObject({
      id: 'F2',
      tags: ['최저가'],
      cls: '이코노미, 위탁 수하물 별도',
      basis: '12.17 (목) ~ 12.20 (일), 3박, 2인 1실 기준',
      from: 254800,
    });
    expect(view.stays.map((h) => h.addOns.length)).toEqual([1, 0, 1]);
  });
});

describe('취향 반영 조합', () => {
  it('순위 순으로 늘어놓고 합계 · 예산 차이는 서버 값 그대로 옮긴다', () => {
    const o = offersOf({ ...finished(), staySentence: '조용한 호텔' }, Date.now());
    const picks = o.aiPicks!;
    const views = aiPickViews({
      ...o,
      aiPicks: { ...picks, combinations: [...picks.combinations].reverse() },
    });
    expect(views.map((v) => [v.id, v.total, v.gap])).toEqual([
      ['101-301', 952400, 647600],
      ['102-212', 843800, 756200],
      ['103-223', 1010400, 589600],
    ]);
  });

  it('항공권의 숙소 목록에 없는 숙소도 결제 확인 화면이 날짜를 적을 수 있게 찾는다', () => {
    const o = offersOf({ ...finished(), staySentence: '조용한 호텔' }, Date.now());
    const { flight, stay } = findChosen(o, 101, 301);
    expect(flight?.airlineCode).toBe('KE');
    expect(stay).toMatchObject({ hotelName: '유시마 온천 호텔', checkIn: '2026-12-18' });
    expect(findChosen(undefined, 101, 301)).toEqual({ flight: undefined, stay: undefined });
  });
});

describe('날짜를 바꾼 대안', () => {
  const o = () => offersOf({ ...finished(), scenario: 'alternatives' }, Date.now());

  it('대안에 든 항공권과 숙소로 그리고, 항공사 코드가 없으면 받은 이름을 쓴다', () => {
    const offers = o();
    const [a, b] = offers.alternatives!;
    const views = alternativeViews({
      ...offers,
      alternatives: [b!, { ...a!, flight: { ...a!.flight, airlineCode: null } }],
    });
    expect(views.map((v) => [v.id, v.title, v.dates, v.total, v.gap])).toEqual([
      ['151-401', '1박 줄이면 예산 안입니다.', '12.18 (금) ~ 12.20 (일), 2박', 635200, 164800],
      ['152-411', '하루 일찍 떠나면 예산 안입니다.', '12.17 (목) ~ 12.20 (일), 3박', 736400, 63600],
    ]);
    expect(views.map((v) => v.flight.logo)).toEqual([undefined, 'jejuair']);
    expect(views[0]!.flight.air).toBe('제주항공');
  });

  it('고른 대안의 항공권과 숙소를 결제 확인 화면이 찾는다', () => {
    const { flight, stay } = findChosen(o(), 151, 401);
    expect(flight?.inbound?.departingAt).toBe('2026-12-20T20:15:00');
    expect(stay).toMatchObject({ checkIn: '2026-12-18', checkOut: '2026-12-20' });
  });
});
