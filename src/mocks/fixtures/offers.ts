// 결과 목록(offers) · 조합 바꾸기(PUT combination) 목 응답. FE 가 배포본 결과 화면에 맞춰 적은 계약(openapi/trupass.yaml)과 같은 모양이다.
// 항공권 3건(요청에 가까운 순)과 항공권마다 숙소 3곳(순위 순)은 디자인의 예시 검색(도쿄 3박)과 같은 값이고,
// 1순위 항공권 + 그 항공권의 1순위 숙소가 기본 조합이다. v2 는 수정 요청("우에노역 도보 5분 이내") 뒤의 결과다.
// 더 본 항공권(moreFlights, 4순위~)과 더 본 숙소(moreStays, 4순위~)는 moreOffers 시나리오에만 있고, 다른 시나리오에서는 빈 목록이다.
// 금액은 모두 아래에 고정값으로 적는다. 조합마다의 합계 · 예산 차이도 미리 적어 둔 표(COMBOS · MORE_COMBOS)에서 찾는다 (목에서도 계산하지 않는다).
import type { Schemas } from '@/shared/api/client';
import type { MockSearch } from './search';

type OfferFlight = Schemas['OfferFlight'];
type OfferStay = Schemas['OfferStay'];
type OfferAddon = Schemas['OfferAddon'];
type AiPick = Schemas['AiPick'];
type AiPickStay = Schemas['AiPickStay'];
type Alternative = Schemas['Alternative'];
type Combination = Schemas['Combination'];

/** 목 데이터의 판: 첫 검색(1)과 수정 요청 뒤(2). 세 번째 이후 수정 요청도 2 의 결과를 돌려준다 */
type DataVersion = 1 | 2;
export const dataVersionOf = (s: Pick<MockSearch, 'versionNo'>): DataVersion =>
  s.versionNo >= 2 ? 2 : 1;

type HotelKey = 'H4' | 'H5' | 'H6' | 'H7' | 'H8' | 'H9' | 'H10' | 'H11' | 'H12' | 'H13';
const HOTELS: Record<
  HotelKey,
  Pick<
    OfferStay,
    | 'hotelName'
    | 'stars'
    | 'area'
    | 'roomType'
    | 'breakfastIncluded'
    | 'refundable'
    | 'cancelPolicy'
    | 'latitude'
    | 'longitude'
    | 'address'
  >
> = {
  H4: {
    hotelName: '우에노 스테이 인',
    stars: 3,
    area: '우에노역 도보 3분',
    roomType: '스탠다드 더블',
    breakfastIncluded: false,
    refundable: true,
    cancelPolicy: '체크인 2일 전까지 무료 취소',
    latitude: 35.7126,
    longitude: 139.7792,
    address: '도쿄도 다이토구 히가시우에노 3-18-1',
  },
  H5: {
    hotelName: '호텔 시노바즈 우에노',
    stars: 4,
    area: '유시마역 도보 3분',
    roomType: '스탠다드 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 4일 전까지 무료 취소',
    latitude: 35.7075,
    longitude: 139.77,
    address: '도쿄도 분쿄구 유시마 3-41-8',
  },
  H6: {
    hotelName: '닛포리 타운 호텔',
    stars: 3,
    area: '닛포리역 도보 5분',
    roomType: '세미더블',
    breakfastIncluded: false,
    refundable: false,
    cancelPolicy: '환불 불가',
    latitude: 35.728,
    longitude: 139.771,
    address: '도쿄도 아라카와구 니시닛포리 2-20-5',
  },
  H7: {
    hotelName: '우에노 파크사이드 호텔',
    stars: 4,
    area: '우에노역 도보 2분',
    roomType: '모더레이트 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 3일 전까지 무료 취소',
    latitude: 35.7095,
    longitude: 139.7735,
    address: '도쿄도 다이토구 우에노 2-11-4',
  },
  H8: {
    hotelName: '게이세이 우에노 레지던스',
    stars: 3,
    area: '게이세이우에노역 도보 1분',
    roomType: '스탠다드 더블',
    breakfastIncluded: false,
    refundable: true,
    cancelPolicy: '체크인 2일 전까지 무료 취소',
    latitude: 35.7115,
    longitude: 139.7745,
    address: '도쿄도 다이토구 우에노 6-2-12',
  },
  // moreOffers 시나리오의 더 본 숙소
  H9: {
    hotelName: '이케노하타 호텔',
    stars: 4,
    area: '우에노역 도보 4분',
    roomType: '스탠다드 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 3일 전까지 무료 취소',
    latitude: 35.712,
    longitude: 139.769,
    address: '도쿄도 다이토구 이케노하타 1-3-45',
  },
  H10: {
    hotelName: '오카치마치 시티 호텔',
    stars: 3,
    area: '우에노역 도보 5분',
    roomType: '스탠다드 더블',
    breakfastIncluded: false,
    refundable: true,
    cancelPolicy: '체크인 1일 전까지 무료 취소',
    latitude: 35.7075,
    longitude: 139.7745,
    address: '도쿄도 다이토구 우에노 3-24-6',
  },
  H11: {
    hotelName: '시타마치 아트 호텔',
    stars: 3,
    area: '우에노히로코지역 도보 2분',
    roomType: '세미더블',
    breakfastIncluded: true,
    refundable: false,
    cancelPolicy: '환불 불가',
    latitude: 35.7078,
    longitude: 139.7725,
    address: '도쿄도 다이토구 우에노 1-16-3',
  },
  H12: {
    hotelName: '뮤지엄 파크 인',
    stars: 3,
    area: '우에노역 도보 3분',
    roomType: '스탠다드 더블',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 2일 전까지 무료 취소',
    latitude: 35.714,
    longitude: 139.78,
    address: '도쿄도 다이토구 히가시우에노 4-7-10',
  },
  // 취향 반영 조합에만 있는 숙소
  H13: {
    hotelName: '유시마 온천 호텔',
    stars: 4,
    area: '유시마역 도보 5분',
    roomType: '스탠다드 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 3일 전까지 무료 취소',
    latitude: 35.7081,
    longitude: 139.7689,
    address: '도쿄도 분쿄구 유시마 3-20-4',
  },
};

// 추가 선택: 수하물은 항공권마다, 조식은 조식이 빠진 숙소마다 (금액은 인원 · 기간 전체)
const bag = (addonId: number): OfferAddon => ({
  addonId,
  kind: 'BAGGAGE',
  label: '위탁 수하물 한 개 추가',
  detail: '성인 2명 왕복',
  amount: 44000,
});
const meal = (addonId: number): OfferAddon => ({
  addonId,
  kind: 'BREAKFAST',
  label: '조식 추가',
  detail: '2인 3박',
  amount: 48000,
});
/** [선택한 조합]에 붙는 이름 (offers 의 label 보다 짧다) */
const ADDON_NAME: Record<OfferAddon['kind'], string> = {
  BAGGAGE: '위탁 수하물 추가',
  BREAKFAST: '조식 추가',
  OTHER: '추가 선택',
};

/** 숙소 한 줄: [stayOfferId, 숙소, 요금, 조식 추가 id(조식이 빠진 숙소만)] */
type StayRow = [stayOfferId: number, hotel: HotelKey, priceAmount: number, mealId: number | null];

interface FlightRow {
  flight: Omit<OfferFlight, 'rank' | 'stays' | 'moreStays' | 'stayFromAmount' | 'addons'>;
  /** 수하물 추가 id. 수하물을 더 살 수 없는 항공권은 null */
  bagId: number | null;
  checkIn: string;
  checkOut: string;
  /** 숙박 일수. 없으면 3박 */
  nights?: number;
  /** 판마다 숙소 3곳 (순위 순)과 그 가운데 가장 낮은 요금 */
  stays: Record<DataVersion, { rows: StayRow[]; from: number }>;
}

const leg = (
  flightNo: string,
  origin: string,
  destination: string,
  departingAt: string,
  arrivingAt: string,
  durationMinutes: number,
) => ({ flightNo, origin, destination, departingAt, arrivingAt, durationMinutes, stops: 0 });

const FLIGHTS: FlightRow[] = [
  {
    flight: {
      flightOfferId: 101,
      source: 'Duffel',
      airlineCode: 'KE',
      airlineName: '대한항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 596400,
      baggage: '위탁 23kg 포함',
      fit: '요청한 12월 18일 오전 09:10 출발',
      tags: ['추천'],
      outbound: leg('KE 703', 'ICN', 'NRT', '2026-12-18T09:10:00', '2026-12-18T11:35:00', 145),
      inbound: leg('KE 704', 'NRT', 'ICN', '2026-12-21T18:20:00', '2026-12-21T21:05:00', 165),
    },
    bagId: 901,
    checkIn: '2026-12-18',
    checkOut: '2026-12-21',
    stays: {
      1: {
        rows: [
          [201, 'H4', 312600, 951],
          [202, 'H5', 421800, null],
          [203, 'H6', 268400, 953],
        ],
        from: 268400,
      },
      2: {
        rows: [
          [201, 'H4', 312600, 951],
          [204, 'H7', 438000, null],
          [205, 'H8', 334200, 955],
        ],
        from: 312600,
      },
    },
  },
  {
    flight: {
      flightOfferId: 102,
      source: 'Duffel',
      airlineCode: '7C',
      airlineName: '제주항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 438200,
      baggage: '위탁 수하물 별도',
      fit: '요청일보다 하루 이른 12월 17일 오전 07:25 출발',
      tags: ['최저가'],
      outbound: leg('7C 1102', 'ICN', 'NRT', '2026-12-17T07:25:00', '2026-12-17T09:55:00', 150),
      inbound: leg('7C 1105', 'NRT', 'ICN', '2026-12-20T20:15:00', '2026-12-20T23:05:00', 170),
    },
    bagId: 902,
    checkIn: '2026-12-17',
    checkOut: '2026-12-20',
    stays: {
      1: {
        rows: [
          [211, 'H4', 298200, 961],
          [212, 'H5', 405600, null],
          [213, 'H6', 254800, 963],
        ],
        from: 254800,
      },
      2: {
        rows: [
          [211, 'H4', 298200, 961],
          [214, 'H7', 421500, null],
          [215, 'H8', 318600, 965],
        ],
        from: 298200,
      },
    },
  },
  {
    flight: {
      flightOfferId: 103,
      source: 'Duffel',
      airlineCode: 'KE',
      airlineName: '대한항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 742000,
      baggage: '위탁 23kg 포함',
      fit: '요청한 12월 18일 오전 08:05 출발, 김포에서 하네다로 가는 노선',
      tags: [],
      outbound: leg('KE 2101', 'GMP', 'HND', '2026-12-18T08:05:00', '2026-12-18T10:15:00', 130),
      inbound: leg('KE 2104', 'HND', 'GMP', '2026-12-21T19:40:00', '2026-12-21T22:10:00', 150),
    },
    bagId: 903,
    checkIn: '2026-12-18',
    checkOut: '2026-12-21',
    stays: {
      1: {
        rows: [
          [221, 'H4', 312600, 971],
          [222, 'H5', 421800, null],
          [223, 'H6', 268400, 973],
        ],
        from: 268400,
      },
      2: {
        rows: [
          [221, 'H4', 312600, 971],
          [224, 'H7', 438000, null],
          [225, 'H8', 334200, 975],
        ],
        from: 312600,
      },
    },
  },
];

/**
 * moreOffers 시나리오: 항공권마다 추천 숙소 3곳 다음 순위의 숙소 (4순위부터, 표식 없음).
 * 판(v1 · v2)과 상관없이 같다. 없는 항공권은 더 본 숙소도 없다(빈 목록)
 */
const MORE_STAYS: Partial<Record<number, StayRow[]>> = {
  101: [
    [206, 'H9', 468600, null],
    [207, 'H10', 276000, 957],
    [208, 'H11', 289800, null],
    [209, 'H12', 351000, null],
  ],
  102: [
    [216, 'H9', 452700, null],
    [217, 'H10', 262200, 967],
    [218, 'H11', 276300, null],
  ],
  104: [
    [236, 'H9', 468600, null],
    [237, 'H12', 351000, null],
  ],
};

/** moreOffers 시나리오: 더 본 항공권 (4순위부터, 표식 없음). 항공권마다 숙소 3곳은 위 항공권들과 같은 방식으로 판마다 다르다 */
const MORE_FLIGHTS: FlightRow[] = [
  {
    flight: {
      flightOfferId: 104,
      source: 'Duffel',
      airlineCode: 'OZ',
      airlineName: '아시아나항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 624600,
      baggage: '위탁 23kg 포함',
      fit: '요청한 12월 18일 오전 10:20 출발',
      tags: [],
      outbound: leg('OZ 104', 'ICN', 'NRT', '2026-12-18T10:20:00', '2026-12-18T12:45:00', 145),
      inbound: leg('OZ 107', 'NRT', 'ICN', '2026-12-21T13:40:00', '2026-12-21T16:20:00', 160),
    },
    bagId: 904,
    checkIn: '2026-12-18',
    checkOut: '2026-12-21',
    stays: {
      1: {
        rows: [
          [231, 'H4', 312600, 981],
          [232, 'H5', 421800, null],
          [233, 'H6', 268400, 983],
        ],
        from: 268400,
      },
      2: {
        rows: [
          [231, 'H4', 312600, 981],
          [234, 'H7', 438000, null],
          [235, 'H8', 334200, 985],
        ],
        from: 312600,
      },
    },
  },
  {
    flight: {
      flightOfferId: 105,
      source: 'Duffel',
      airlineCode: 'WE',
      airlineName: '파라타항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 452400,
      baggage: '위탁 15kg 포함',
      fit: '요청한 시간대 끝인 12월 18일 오전 11:50 출발',
      tags: [],
      outbound: leg('WE 213', 'ICN', 'NRT', '2026-12-18T11:50:00', '2026-12-18T14:20:00', 150),
      inbound: leg('WE 214', 'NRT', 'ICN', '2026-12-21T15:30:00', '2026-12-21T18:15:00', 165),
    },
    // 수하물을 더 살 수 없는 항공권 (추가 선택은 조식만)
    bagId: null,
    checkIn: '2026-12-18',
    checkOut: '2026-12-21',
    stays: {
      1: {
        rows: [
          [241, 'H4', 312600, 991],
          [242, 'H5', 421800, null],
          [243, 'H6', 268400, 993],
        ],
        from: 268400,
      },
      2: {
        rows: [
          [241, 'H4', 312600, 991],
          [244, 'H7', 438000, null],
          [245, 'H8', 334200, 995],
        ],
        from: 312600,
      },
    },
  },
  {
    flight: {
      flightOfferId: 106,
      source: 'Duffel',
      airlineCode: 'KE',
      airlineName: '대한항공',
      cabinClass: 'ECONOMY',
      passengerCount: 2,
      priceAmount: 568200,
      baggage: '위탁 23kg 포함',
      fit: '요청한 시간대(오전)보다 늦은 12월 18일 오후 01:05 출발',
      tags: [],
      outbound: leg('KE 705', 'ICN', 'NRT', '2026-12-18T13:05:00', '2026-12-18T15:30:00', 145),
      inbound: leg('KE 706', 'NRT', 'ICN', '2026-12-21T16:40:00', '2026-12-21T19:20:00', 160),
    },
    bagId: 906,
    checkIn: '2026-12-18',
    checkOut: '2026-12-21',
    stays: {
      1: {
        rows: [
          [251, 'H4', 312600, 1001],
          [252, 'H5', 421800, null],
          [253, 'H6', 268400, 1003],
        ],
        from: 268400,
      },
      2: {
        rows: [
          [251, 'H4', 312600, 1001],
          [254, 'H7', 438000, null],
          [255, 'H8', 334200, 1005],
        ],
        from: 312600,
      },
    },
  },
];

/**
 * alternatives 시나리오: 날짜를 바꾼 대안 (싼 순서). 항공권과 숙소가 결과 목록에는 없고 여기에만 있다. 판과 상관없이 같다
 */
const ALTERNATIVES: { kind: Alternative['kind']; title: string; row: FlightRow }[] = [
  {
    kind: 'ONE_NIGHT_LESS',
    title: '1박 줄이면 예산 안입니다.',
    row: {
      flight: {
        flightOfferId: 151,
        source: 'Duffel',
        airlineCode: '7C',
        airlineName: '제주항공',
        cabinClass: 'ECONOMY',
        passengerCount: 2,
        priceAmount: 451200,
        baggage: '위탁 수하물 별도',
        fit: null,
        tags: [],
        outbound: leg('7C 1102', 'ICN', 'NRT', '2026-12-18T07:25:00', '2026-12-18T09:55:00', 150),
        inbound: leg('7C 1105', 'NRT', 'ICN', '2026-12-20T20:15:00', '2026-12-20T23:05:00', 170),
      },
      bagId: null,
      checkIn: '2026-12-18',
      checkOut: '2026-12-20',
      nights: 2,
      stays: {
        1: { rows: [[401, 'H10', 184000, null]], from: 184000 },
        2: { rows: [[401, 'H10', 184000, null]], from: 184000 },
      },
    },
  },
  {
    kind: 'DEPART_EARLIER',
    title: '하루 일찍 떠나면 예산 안입니다.',
    row: {
      flight: {
        flightOfferId: 152,
        source: 'Duffel',
        airlineCode: '7C',
        airlineName: '제주항공',
        cabinClass: 'ECONOMY',
        passengerCount: 2,
        priceAmount: 438200,
        baggage: '위탁 수하물 별도',
        fit: null,
        tags: [],
        outbound: leg('7C 1102', 'ICN', 'NRT', '2026-12-17T07:25:00', '2026-12-17T09:55:00', 150),
        inbound: leg('7C 1105', 'NRT', 'ICN', '2026-12-20T20:15:00', '2026-12-20T23:05:00', 170),
      },
      bagId: null,
      checkIn: '2026-12-17',
      checkOut: '2026-12-20',
      stays: {
        1: { rows: [[411, 'H4', 298200, null]], from: 298200 },
        2: { rows: [[411, 'H4', 298200, null]], from: 298200 },
      },
    },
  },
];
const ALTERNATIVES_NOTICE =
  '요청한 날짜에는 예산 안 조합이 없습니다. 날짜를 조정하면 예산에 맞출 수 있습니다.';

/** v2 에서 새로 들어온 숙소 */
const NEW_IN_V2: HotelKey[] = ['H7', 'H8'];

/**
 * 숙소 한 줄. isNew 는 서버처럼 추천 자리(항공권 1~3순위의 숙소 1~3순위)에서만 판단한다:
 * v2 의 추천 자리면 새로 들어온 숙소인지, 첫 검색(v1)이거나 더보기면 null
 */
function stayOf(
  row: StayRow,
  rank: number,
  f: FlightRow,
  v: DataVersion,
  recommended: boolean,
): OfferStay {
  const [stayOfferId, hotel, priceAmount, mealId] = row;
  return {
    rank,
    stayOfferId,
    source: 'LiteAPI',
    ...HOTELS[hotel],
    reviewScore: null,
    reviewCount: null,
    checkIn: f.checkIn,
    checkOut: f.checkOut,
    nights: f.nights ?? 3,
    priceAmount,
    imageUrl: null,
    tags: rank === 1 ? ['추천'] : [],
    isNew: v === 2 && recommended ? NEW_IN_V2.includes(hotel) : null,
    addons: mealId === null ? [] : [meal(mealId)],
  };
}

/** 항공권 한 건. more 이면 더 본 숙소(moreStays)를 붙인다 ("부터" 금액은 추천 숙소 3곳 가운데 가장 낮은 값 그대로) */
function flightOf(f: FlightRow, rank: number, v: DataVersion, more: boolean): OfferFlight {
  const { rows, from } = f.stays[v];
  const extra = more ? (MORE_STAYS[f.flight.flightOfferId] ?? []) : [];
  // 추천 항공권(1~3순위)의 추천 숙소만 추천 자리다
  const recommended = rank <= FLIGHTS.length;
  return {
    rank,
    ...f.flight,
    stayFromAmount: from,
    stays: rows.map((row, i) => stayOf(row, i + 1, f, v, recommended)),
    moreStays: extra.map((row, i) => stayOf(row, rows.length + i + 1, f, v, false)),
    addons: f.bagId === null ? [] : [bag(f.bagId)],
  };
}

/** 더 본 항공권 · 숙소가 있는 시나리오인가 */
const moreOn = (s: Pick<MockSearch, 'scenario'>) => s.scenario === 'moreOffers';

/** 날짜를 바꾼 대안이 있는 시나리오인가 */
const altOn = (s: Pick<MockSearch, 'scenario'>) => s.scenario === 'alternatives';

/**
 * 결과 목록의 항공권들 (순위 순). moreOffers 시나리오면 항공권마다 더 본 숙소(moreStays)가 붙는다.
 * alternatives 시나리오에서는 예산 안 조합이 있는 최저가 항공권(102)을 뺀다
 */
export const offerFlightsOf = (s: Pick<MockSearch, 'versionNo' | 'scenario'>): OfferFlight[] =>
  FLIGHTS.filter((f) => !altOn(s) || f.flight.flightOfferId !== 102).map((f, i) =>
    flightOf(f, i + 1, dataVersionOf(s), moreOn(s)),
  );

/** 결과 목록의 더 본 항공권들 (4순위부터). moreOffers 시나리오가 아니면 빈 목록 */
export const moreFlightsOf = (s: Pick<MockSearch, 'versionNo' | 'scenario'>): OfferFlight[] =>
  moreOn(s)
    ? MORE_FLIGHTS.map((f, i) => flightOf(f, FLIGHTS.length + i + 1, dataVersionOf(s), true))
    : [];

/** 날짜를 바꾼 대안의 항공권들 (숙소는 대안마다 한 곳). alternatives 시나리오가 아니면 빈 목록 */
const alternativeFlightsOf = (s: Pick<MockSearch, 'versionNo' | 'scenario'>): OfferFlight[] =>
  altOn(s) ? ALTERNATIVES.map(({ row }, i) => flightOf(row, i + 1, dataVersionOf(s), false)) : [];

/** 고를 수 있는 항공권 전부: 결과 목록의 항공권, 더 본 항공권, 날짜를 바꾼 대안의 항공권 */
export const choosableFlightsOf = (s: Pick<MockSearch, 'versionNo' | 'scenario'>) => [
  ...offerFlightsOf(s),
  ...moreFlightsOf(s),
  ...alternativeFlightsOf(s),
];

/**
 * 한 조합의 금액 (미리 적어 둔 값):
 * [항공권, 숙소, 추가 선택(작은 id 부터), 항공 금액, 숙소 금액, 추가 금액, 합계, 예산 1,600,000원 대비, 예산 800,000원 대비]
 */
type Amounts = [
  flightOfferId: number,
  stayOfferId: number,
  addonIds: number[],
  flightAmount: number,
  stayAmount: number,
  addonAmount: number,
  totalAmount: number,
  gapNormal: number,
  gapOver: number,
];
/** 조합마다의 금액: [판, ...한 조합의 금액] */
type ComboRow = [version: DataVersion, ...amounts: Amounts];
const COMBOS: ComboRow[] = [
  // v1
  [1, 101, 201, [], 596400, 312600, 0, 909000, 691000, -109000],
  [1, 101, 201, [901], 596400, 312600, 44000, 953000, 647000, -153000],
  [1, 101, 201, [951], 596400, 312600, 48000, 957000, 643000, -157000],
  [1, 101, 201, [901, 951], 596400, 312600, 92000, 1001000, 599000, -201000],
  [1, 101, 202, [], 596400, 421800, 0, 1018200, 581800, -218200],
  [1, 101, 202, [901], 596400, 421800, 44000, 1062200, 537800, -262200],
  [1, 101, 203, [], 596400, 268400, 0, 864800, 735200, -64800],
  [1, 101, 203, [901], 596400, 268400, 44000, 908800, 691200, -108800],
  [1, 101, 203, [953], 596400, 268400, 48000, 912800, 687200, -112800],
  [1, 101, 203, [901, 953], 596400, 268400, 92000, 956800, 643200, -156800],
  [1, 102, 211, [], 438200, 298200, 0, 736400, 863600, 63600],
  [1, 102, 211, [902], 438200, 298200, 44000, 780400, 819600, 19600],
  [1, 102, 211, [961], 438200, 298200, 48000, 784400, 815600, 15600],
  [1, 102, 211, [902, 961], 438200, 298200, 92000, 828400, 771600, -28400],
  [1, 102, 212, [], 438200, 405600, 0, 843800, 756200, -43800],
  [1, 102, 212, [902], 438200, 405600, 44000, 887800, 712200, -87800],
  [1, 102, 213, [], 438200, 254800, 0, 693000, 907000, 107000],
  [1, 102, 213, [902], 438200, 254800, 44000, 737000, 863000, 63000],
  [1, 102, 213, [963], 438200, 254800, 48000, 741000, 859000, 59000],
  [1, 102, 213, [902, 963], 438200, 254800, 92000, 785000, 815000, 15000],
  [1, 103, 221, [], 742000, 312600, 0, 1054600, 545400, -254600],
  [1, 103, 221, [903], 742000, 312600, 44000, 1098600, 501400, -298600],
  [1, 103, 221, [971], 742000, 312600, 48000, 1102600, 497400, -302600],
  [1, 103, 221, [903, 971], 742000, 312600, 92000, 1146600, 453400, -346600],
  [1, 103, 222, [], 742000, 421800, 0, 1163800, 436200, -363800],
  [1, 103, 222, [903], 742000, 421800, 44000, 1207800, 392200, -407800],
  [1, 103, 223, [], 742000, 268400, 0, 1010400, 589600, -210400],
  [1, 103, 223, [903], 742000, 268400, 44000, 1054400, 545600, -254400],
  [1, 103, 223, [973], 742000, 268400, 48000, 1058400, 541600, -258400],
  [1, 103, 223, [903, 973], 742000, 268400, 92000, 1102400, 497600, -302400],
  // v2
  [2, 101, 201, [], 596400, 312600, 0, 909000, 691000, -109000],
  [2, 101, 201, [901], 596400, 312600, 44000, 953000, 647000, -153000],
  [2, 101, 201, [951], 596400, 312600, 48000, 957000, 643000, -157000],
  [2, 101, 201, [901, 951], 596400, 312600, 92000, 1001000, 599000, -201000],
  [2, 101, 204, [], 596400, 438000, 0, 1034400, 565600, -234400],
  [2, 101, 204, [901], 596400, 438000, 44000, 1078400, 521600, -278400],
  [2, 101, 205, [], 596400, 334200, 0, 930600, 669400, -130600],
  [2, 101, 205, [901], 596400, 334200, 44000, 974600, 625400, -174600],
  [2, 101, 205, [955], 596400, 334200, 48000, 978600, 621400, -178600],
  [2, 101, 205, [901, 955], 596400, 334200, 92000, 1022600, 577400, -222600],
  [2, 102, 211, [], 438200, 298200, 0, 736400, 863600, 63600],
  [2, 102, 211, [902], 438200, 298200, 44000, 780400, 819600, 19600],
  [2, 102, 211, [961], 438200, 298200, 48000, 784400, 815600, 15600],
  [2, 102, 211, [902, 961], 438200, 298200, 92000, 828400, 771600, -28400],
  [2, 102, 214, [], 438200, 421500, 0, 859700, 740300, -59700],
  [2, 102, 214, [902], 438200, 421500, 44000, 903700, 696300, -103700],
  [2, 102, 215, [], 438200, 318600, 0, 756800, 843200, 43200],
  [2, 102, 215, [902], 438200, 318600, 44000, 800800, 799200, -800],
  [2, 102, 215, [965], 438200, 318600, 48000, 804800, 795200, -4800],
  [2, 102, 215, [902, 965], 438200, 318600, 92000, 848800, 751200, -48800],
  [2, 103, 221, [], 742000, 312600, 0, 1054600, 545400, -254600],
  [2, 103, 221, [903], 742000, 312600, 44000, 1098600, 501400, -298600],
  [2, 103, 221, [971], 742000, 312600, 48000, 1102600, 497400, -302600],
  [2, 103, 221, [903, 971], 742000, 312600, 92000, 1146600, 453400, -346600],
  [2, 103, 224, [], 742000, 438000, 0, 1180000, 420000, -380000],
  [2, 103, 224, [903], 742000, 438000, 44000, 1224000, 376000, -424000],
  [2, 103, 225, [], 742000, 334200, 0, 1076200, 523800, -276200],
  [2, 103, 225, [903], 742000, 334200, 44000, 1120200, 479800, -320200],
  [2, 103, 225, [975], 742000, 334200, 48000, 1124200, 475800, -324200],
  [2, 103, 225, [903, 975], 742000, 334200, 92000, 1168200, 431800, -368200],
];

/** 취향 반영 조합에만 있는 숙소를 고른 조합. 판과 상관없이 같다 */
const PICK_COMBOS: ComboRow[] = ([1, 2] as const).flatMap((v): ComboRow[] => [
  [v, 101, 301, [], 596400, 356000, 0, 952400, 647600, -152400],
  [v, 101, 301, [901], 596400, 356000, 44000, 996400, 603600, -196400],
]);

/** alternatives 시나리오: 날짜를 바꾼 대안을 고른 조합. 판과 상관없이 같다 */
const ALTERNATIVE_COMBOS: ComboRow[] = ([1, 2] as const).flatMap((v): ComboRow[] => [
  [v, 151, 401, [], 451200, 184000, 0, 635200, 964800, 164800],
  [v, 152, 411, [], 438200, 298200, 0, 736400, 863600, 63600],
]);

/** moreOffers 시나리오: 더 본 숙소(moreStays)를 고른 조합. 더 본 숙소는 판과 상관없이 같으므로 두 판에 똑같이 쓴다 */
const MORE_STAY_COMBOS: Amounts[] = [
  [101, 206, [], 596400, 468600, 0, 1065000, 535000, -265000],
  [101, 206, [901], 596400, 468600, 44000, 1109000, 491000, -309000],
  [101, 207, [], 596400, 276000, 0, 872400, 727600, -72400],
  [101, 207, [901], 596400, 276000, 44000, 916400, 683600, -116400],
  [101, 207, [957], 596400, 276000, 48000, 920400, 679600, -120400],
  [101, 207, [901, 957], 596400, 276000, 92000, 964400, 635600, -164400],
  [101, 208, [], 596400, 289800, 0, 886200, 713800, -86200],
  [101, 208, [901], 596400, 289800, 44000, 930200, 669800, -130200],
  [101, 209, [], 596400, 351000, 0, 947400, 652600, -147400],
  [101, 209, [901], 596400, 351000, 44000, 991400, 608600, -191400],
  [102, 216, [], 438200, 452700, 0, 890900, 709100, -90900],
  [102, 216, [902], 438200, 452700, 44000, 934900, 665100, -134900],
  [102, 217, [], 438200, 262200, 0, 700400, 899600, 99600],
  [102, 217, [902], 438200, 262200, 44000, 744400, 855600, 55600],
  [102, 217, [967], 438200, 262200, 48000, 748400, 851600, 51600],
  [102, 217, [902, 967], 438200, 262200, 92000, 792400, 807600, 7600],
  [102, 218, [], 438200, 276300, 0, 714500, 885500, 85500],
  [102, 218, [902], 438200, 276300, 44000, 758500, 841500, 41500],
  [104, 236, [], 624600, 468600, 0, 1093200, 506800, -293200],
  [104, 236, [904], 624600, 468600, 44000, 1137200, 462800, -337200],
  [104, 237, [], 624600, 351000, 0, 975600, 624400, -175600],
  [104, 237, [904], 624600, 351000, 44000, 1019600, 580400, -219600],
];

/** moreOffers 시나리오에만 있는 조합: 더 본 항공권(104 · 105 · 106)의 추천 숙소 3곳(판마다)과 더 본 숙소 */
const MORE_COMBOS: ComboRow[] = [
  // v1
  [1, 104, 231, [], 624600, 312600, 0, 937200, 662800, -137200],
  [1, 104, 231, [904], 624600, 312600, 44000, 981200, 618800, -181200],
  [1, 104, 231, [981], 624600, 312600, 48000, 985200, 614800, -185200],
  [1, 104, 231, [904, 981], 624600, 312600, 92000, 1029200, 570800, -229200],
  [1, 104, 232, [], 624600, 421800, 0, 1046400, 553600, -246400],
  [1, 104, 232, [904], 624600, 421800, 44000, 1090400, 509600, -290400],
  [1, 104, 233, [], 624600, 268400, 0, 893000, 707000, -93000],
  [1, 104, 233, [904], 624600, 268400, 44000, 937000, 663000, -137000],
  [1, 104, 233, [983], 624600, 268400, 48000, 941000, 659000, -141000],
  [1, 104, 233, [904, 983], 624600, 268400, 92000, 985000, 615000, -185000],
  [1, 105, 241, [], 452400, 312600, 0, 765000, 835000, 35000],
  [1, 105, 241, [991], 452400, 312600, 48000, 813000, 787000, -13000],
  [1, 105, 242, [], 452400, 421800, 0, 874200, 725800, -74200],
  [1, 105, 243, [], 452400, 268400, 0, 720800, 879200, 79200],
  [1, 105, 243, [993], 452400, 268400, 48000, 768800, 831200, 31200],
  [1, 106, 251, [], 568200, 312600, 0, 880800, 719200, -80800],
  [1, 106, 251, [906], 568200, 312600, 44000, 924800, 675200, -124800],
  [1, 106, 251, [1001], 568200, 312600, 48000, 928800, 671200, -128800],
  [1, 106, 251, [906, 1001], 568200, 312600, 92000, 972800, 627200, -172800],
  [1, 106, 252, [], 568200, 421800, 0, 990000, 610000, -190000],
  [1, 106, 252, [906], 568200, 421800, 44000, 1034000, 566000, -234000],
  [1, 106, 253, [], 568200, 268400, 0, 836600, 763400, -36600],
  [1, 106, 253, [906], 568200, 268400, 44000, 880600, 719400, -80600],
  [1, 106, 253, [1003], 568200, 268400, 48000, 884600, 715400, -84600],
  [1, 106, 253, [906, 1003], 568200, 268400, 92000, 928600, 671400, -128600],
  // v2
  [2, 104, 231, [], 624600, 312600, 0, 937200, 662800, -137200],
  [2, 104, 231, [904], 624600, 312600, 44000, 981200, 618800, -181200],
  [2, 104, 231, [981], 624600, 312600, 48000, 985200, 614800, -185200],
  [2, 104, 231, [904, 981], 624600, 312600, 92000, 1029200, 570800, -229200],
  [2, 104, 234, [], 624600, 438000, 0, 1062600, 537400, -262600],
  [2, 104, 234, [904], 624600, 438000, 44000, 1106600, 493400, -306600],
  [2, 104, 235, [], 624600, 334200, 0, 958800, 641200, -158800],
  [2, 104, 235, [904], 624600, 334200, 44000, 1002800, 597200, -202800],
  [2, 104, 235, [985], 624600, 334200, 48000, 1006800, 593200, -206800],
  [2, 104, 235, [904, 985], 624600, 334200, 92000, 1050800, 549200, -250800],
  [2, 105, 241, [], 452400, 312600, 0, 765000, 835000, 35000],
  [2, 105, 241, [991], 452400, 312600, 48000, 813000, 787000, -13000],
  [2, 105, 244, [], 452400, 438000, 0, 890400, 709600, -90400],
  [2, 105, 245, [], 452400, 334200, 0, 786600, 813400, 13400],
  [2, 105, 245, [995], 452400, 334200, 48000, 834600, 765400, -34600],
  [2, 106, 251, [], 568200, 312600, 0, 880800, 719200, -80800],
  [2, 106, 251, [906], 568200, 312600, 44000, 924800, 675200, -124800],
  [2, 106, 251, [1001], 568200, 312600, 48000, 928800, 671200, -128800],
  [2, 106, 251, [906, 1001], 568200, 312600, 92000, 972800, 627200, -172800],
  [2, 106, 254, [], 568200, 438000, 0, 1006200, 593800, -206200],
  [2, 106, 254, [906], 568200, 438000, 44000, 1050200, 549800, -250200],
  [2, 106, 255, [], 568200, 334200, 0, 902400, 697600, -102400],
  [2, 106, 255, [906], 568200, 334200, 44000, 946400, 653600, -146400],
  [2, 106, 255, [1005], 568200, 334200, 48000, 950400, 649600, -150400],
  [2, 106, 255, [906, 1005], 568200, 334200, 92000, 994400, 605600, -194400],
  // 더 본 숙소 (두 판 모두)
  ...([1, 2] as const).flatMap((v) => MORE_STAY_COMBOS.map((row): ComboRow => [v, ...row])),
];

/** 고른 것: 항공권 · 숙소 · 추가 선택 */
export interface MockSelection {
  flightOfferId: number;
  stayOfferId: number;
  addonIds: number[];
}
/** 검색이 끝나면 서버가 저장해 두는 기본 조합: 1순위 항공권 + 그 항공권의 1순위 숙소 */
export const DEFAULT_SELECTION: MockSelection = {
  flightOfferId: 101,
  stayOfferId: 201,
  addonIds: [],
};

const sameIds = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);

/** 고른 조합의 금액 줄. moreOffers 시나리오면 더 본 항공권 · 숙소의 조합에서도 찾는다 */
export function comboRowOf(s: Pick<MockSearch, 'versionNo' | 'scenario'>, pick: MockSelection) {
  const v = dataVersionOf(s);
  return [
    ...COMBOS,
    ...PICK_COMBOS,
    ...(moreOn(s) ? MORE_COMBOS : []),
    ...(altOn(s) ? ALTERNATIVE_COMBOS : []),
  ].find(
    ([cv, f, st, ids]) =>
      cv === v &&
      f === pick.flightOfferId &&
      st === pick.stayOfferId &&
      sameIds(ids, pick.addonIds),
  );
}

/** 항공권의 숙소 목록에는 없고 취향 반영 조합에만 있는 숙소 (항공권마다) */
const PICK_STAYS: Partial<Record<number, StayRow[]>> = { 101: [[301, 'H13', 356000, null]] };

/** 그 항공권의 숙소: 추천 숙소나 더 본 숙소(moreStays), 취향 반영 조합의 숙소 가운데 하나 */
export function stayIn(flight: OfferFlight, stayOfferId: number): OfferStay | undefined {
  const listed = [...flight.stays, ...(flight.moreStays ?? [])].find(
    (h) => h.stayOfferId === stayOfferId,
  );
  if (listed) return listed;
  const row = PICK_STAYS[flight.flightOfferId]?.find(([id]) => id === stayOfferId);
  const dates = FLIGHTS.find((f) => f.flight.flightOfferId === flight.flightOfferId);
  return row && dates && { ...stayOf(row, 0, dates, 1, false), tags: [] };
}

/** 취향을 알 수 있는 것: 숙소 · 체험 문장과 회원 정보의 관심사 */
type Taste = Partial<
  Pick<MockSearch, 'scenario' | 'staySentence' | 'experienceSentence' | 'hasInterests'>
>;

/** 취향 반영 추천의 상태. 문장과 관심사가 모두 없으면 NO_TASTE, aiFailed 시나리오면 FAILED */
function pickStatusOf(s: Taste): Schemas['AiPicks']['status'] {
  const known = !!s.staySentence?.trim() || !!s.experienceSentence?.trim() || !!s.hasInterests;
  if (!known) return 'NO_TASTE';
  return s.scenario === 'aiFailed' ? 'FAILED' : 'READY';
}

/**
 * 바꾸려는 조합을 검사한다. 없는 항공권 · 그 항공권의 숙소가 아님 · 고를 수 없는 추가 선택이면 그 오류 코드.
 * moreOffers 시나리오면 더 본 항공권 · 숙소도 고를 수 있다
 */
export function selectionError(
  s: Pick<MockSearch, 'versionNo' | 'scenario'> & Taste,
  pick: MockSelection,
): 'COMBINATION400_1' | 'COMBINATION400_2' | 'COMBINATION400_3' | null {
  const flight = choosableFlightsOf(s).find((f) => f.flightOfferId === pick.flightOfferId);
  if (!flight) return 'COMBINATION400_1';
  const stay = stayIn(flight, pick.stayOfferId);
  if (!stay) return 'COMBINATION400_2';
  // 취향 반영에만 있는 숙소는 그 추천을 준 검색에서만 고를 수 있다
  const listed = [...flight.stays, ...(flight.moreStays ?? [])].includes(stay);
  if (!listed && pickStatusOf(s) !== 'READY') return 'COMBINATION400_2';
  const allowed = [...flight.addons, ...stay.addons].map((a) => a.addonId);
  if (!pick.addonIds.every((id) => allowed.includes(id))) return 'COMBINATION400_3';
  return comboRowOf(s, pick) ? null : 'COMBINATION400_3';
}

type BudgetKind = 'normal' | 'over' | 'none';

/** 판마다의 취향 반영 조합 (1순위부터): 항공권 · 숙소와 AI 가 쓴 글 */
type PickRow = [flightOfferId: number, stayOfferId: number, title: string, reason: string];
const PICKS: Record<DataVersion, PickRow[]> = {
  1: [
    [
      101,
      301,
      '미술관 산책과 온천',
      '오전에 출발하는 직항편으로 첫날부터 미술관을 둘러볼 수 있고, 온천이 있는 숙소에서 조용히 쉴 수 있습니다.',
    ],
    [
      102,
      212,
      '가볍게 떠나는 미술관 여행',
      '항공 요금을 아끼고, 우에노 공원과 가까운 조식 포함 숙소에서 머뭅니다.',
    ],
    [
      103,
      223,
      '여유로운 일정',
      '늦은 귀국편으로 마지막 날까지 건축물을 둘러볼 수 있고, 숙소 요금이 낮습니다.',
    ],
  ],
  2: [
    [
      101,
      301,
      '미술관 산책과 온천',
      '오전에 출발하는 직항편으로 첫날부터 미술관을 둘러볼 수 있고, 온천이 있는 숙소에서 조용히 쉴 수 있습니다.',
    ],
    [102, 215, '역 바로 앞 숙소', '역에서 걸어서 1분 거리라 미술관으로 이동하기 편합니다.'],
    [103, 225, '여유로운 일정', '늦은 귀국편으로 마지막 날까지 건축물을 둘러볼 수 있습니다.'],
  ],
};
const PICK_SUMMARY = '미술관과 조용한 휴식을 즐길 수 있는 추천 조합입니다.';

/** 조합 카드의 숙소: 순위 · 표식 · 추가 선택 없이 숙소 정보만 담는다 */
function pickStayOf(h: OfferStay): AiPickStay {
  return {
    stayOfferId: h.stayOfferId,
    source: h.source,
    hotelId: `mock-${h.hotelName}`,
    hotelName: h.hotelName,
    stars: h.stars,
    reviewScore: h.reviewScore,
    reviewCount: h.reviewCount,
    address: h.address,
    latitude: h.latitude,
    longitude: h.longitude,
    roomType: h.roomType,
    breakfastIncluded: h.breakfastIncluded,
    refundable: h.refundable,
    cancelPolicy: h.cancelPolicy,
    checkIn: h.checkIn,
    checkOut: h.checkOut,
    nights: h.nights,
    priceAmount: h.priceAmount,
    imageUrl: h.imageUrl,
  };
}

/** 미리 적어 둔 금액 줄에서 예산에 맞는 차이를 고른다. 예산이 없으면 null */
const gapOf = ([, , , , , , , , normal, over]: ComboRow, kind: BudgetKind) =>
  kind === 'normal' ? normal : kind === 'over' ? over : null;

/** 취향 반영 조합 (aiPicks). READY 일 때만 조합이 있다 */
export function aiPicksOf(s: MockSearch, kind: BudgetKind): Schemas['AiPicks'] {
  const status = pickStatusOf(s);
  if (status !== 'READY') return { status, summary: null, combinations: [] };
  const flights = offerFlightsOf(s);
  return {
    status,
    summary: PICK_SUMMARY,
    combinations: PICKS[dataVersionOf(s)]
      .filter(([id]) => flights.some((f) => f.flightOfferId === id))
      .map(([flightOfferId, stayOfferId, title, reason], i): AiPick => {
        const flight = flights.find((f) => f.flightOfferId === flightOfferId)!;
        const row = comboRowOf(s, { flightOfferId, stayOfferId, addonIds: [] })!;
        return {
          rank: i + 1,
          title,
          reason,
          flightOfferId,
          stay: pickStayOf(stayIn(flight, stayOfferId)!),
          totalAmount: row[7],
          budgetGap: gapOf(row, kind),
        };
      }),
  };
}

/** 날짜를 바꾼 대안과 그 안내 (alternatives · alternativesNotice). alternatives 시나리오가 아니면 비어 있다 */
export function alternativesOf(
  s: MockSearch,
): Pick<Schemas['SearchOffers'], 'alternatives' | 'alternativesNotice'> {
  const flights = alternativeFlightsOf(s);
  return {
    alternatives: flights.map((f, i): Alternative => {
      const stay = f.stays[0]!;
      const pick = { flightOfferId: f.flightOfferId, stayOfferId: stay.stayOfferId, addonIds: [] };
      const row = comboRowOf(s, pick)!;
      return {
        rank: i + 1,
        kind: ALTERNATIVES[i]!.kind,
        title: ALTERNATIVES[i]!.title,
        flight: {
          flightOfferId: f.flightOfferId,
          source: f.source,
          airlineCode: f.airlineCode,
          airlineName: f.airlineName,
          cabinClass: f.cabinClass,
          passengerCount: f.passengerCount,
          priceAmount: f.priceAmount,
          baggage: f.baggage,
          outbound: f.outbound,
          inbound: f.inbound,
        },
        stay: pickStayOf(stay),
        totalAmount: row[7],
        budgetGap: gapOf(row, 'over')!,
      };
    }),
    alternativesNotice: flights.length ? ALTERNATIVES_NOTICE : null,
  };
}

/** 고른 것과 그 금액으로 [선택한 조합] 응답을 만든다 (금액은 COMBOS 의 값 그대로) */
export function combinationFor(
  s: MockSearch,
  pick: MockSelection,
  budget: { kind: BudgetKind; budgetAmount: number | null },
  at: string,
): Combination | null {
  const row = comboRowOf(s, pick);
  const flight = choosableFlightsOf(s).find((f) => f.flightOfferId === pick.flightOfferId);
  const stay = flight && stayIn(flight, pick.stayOfferId);
  if (!row || !flight || !stay) return null;
  const addons = [...flight.addons, ...stay.addons].filter((a) =>
    pick.addonIds.includes(a.addonId),
  );
  const [, , , , flightAmount, stayAmount, addonAmount, totalAmount] = row;
  return {
    combinationId: 40 + s.searchId,
    searchId: s.searchId,
    versionNo: s.versionNo,
    flight: {
      flightOfferId: flight.flightOfferId,
      airlineName: flight.airlineName,
      outboundFlightNo: flight.outbound.flightNo,
      inboundFlightNo: flight.inbound?.flightNo ?? null,
      cabinClass: flight.cabinClass,
      passengerCount: flight.passengerCount,
    },
    stay: {
      stayOfferId: stay.stayOfferId,
      hotelName: stay.hotelName,
      roomType: stay.roomType ?? null,
      nights: stay.nights,
      breakfastIncluded: stay.breakfastIncluded,
      latitude: stay.latitude ?? null,
      longitude: stay.longitude ?? null,
      address: stay.address ?? null,
    },
    addons: addons.map((a) => ({
      addonId: a.addonId,
      kind: a.kind,
      name: ADDON_NAME[a.kind],
      amount: a.amount,
    })),
    flightAmount,
    stayAmount,
    addonAmount,
    totalAmount,
    budgetAmount: budget.budgetAmount,
    budgetGap: gapOf(row, budget.kind),
    currency: 'KRW',
    selectedAt: at,
    updatedAt: at,
  };
}
