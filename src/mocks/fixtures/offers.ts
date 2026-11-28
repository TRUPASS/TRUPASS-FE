// 결과 목록(offers) · 조합 바꾸기(PUT combination) 목 응답. FE 가 배포본 결과 화면에 맞춰 적은 계약(openapi/trupass.yaml)과 같은 모양이다.
// 항공권 3건(요청에 가까운 순)과 항공권마다 숙소 3곳(순위 순)은 디자인의 예시 검색(도쿄 3박)과 같은 값이고,
// 1순위 항공권 + 그 항공권의 1순위 숙소가 기본 조합이다. v2 는 수정 요청("우에노역 도보 5분 이내") 뒤의 결과다.
// 금액은 모두 아래에 고정값으로 적는다. 조합마다의 합계 · 예산 차이도 미리 적어 둔 표(COMBOS)에서 찾는다 (목에서도 계산하지 않는다).
import type { Schemas } from '@/shared/api/client';
import type { MockSearch } from './search';

type OfferFlight = Schemas['OfferFlight'];
type OfferStay = Schemas['OfferStay'];
type OfferAddon = Schemas['OfferAddon'];
type Combination = Schemas['Combination'];

/** 목 데이터의 판: 첫 검색(1)과 수정 요청 뒤(2). 세 번째 이후 수정 요청도 2 의 결과를 돌려준다 */
type DataVersion = 1 | 2;
export const dataVersionOf = (s: Pick<MockSearch, 'versionNo'>): DataVersion =>
  s.versionNo >= 2 ? 2 : 1;

type HotelKey = 'H4' | 'H5' | 'H6' | 'H7' | 'H8';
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
  },
  H5: {
    hotelName: '호텔 시노바즈 우에노',
    stars: 4,
    area: '유시마역 도보 3분',
    roomType: '스탠다드 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 4일 전까지 무료 취소',
  },
  H6: {
    hotelName: '닛포리 타운 호텔',
    stars: 3,
    area: '닛포리역 도보 5분',
    roomType: '세미더블',
    breakfastIncluded: false,
    refundable: false,
    cancelPolicy: '환불 불가',
  },
  H7: {
    hotelName: '우에노 파크사이드 호텔',
    stars: 4,
    area: '우에노역 도보 2분',
    roomType: '모더레이트 트윈',
    breakfastIncluded: true,
    refundable: true,
    cancelPolicy: '체크인 3일 전까지 무료 취소',
  },
  H8: {
    hotelName: '게이세이 우에노 레지던스',
    stars: 3,
    area: '게이세이우에노역 도보 1분',
    roomType: '스탠다드 더블',
    breakfastIncluded: false,
    refundable: true,
    cancelPolicy: '체크인 2일 전까지 무료 취소',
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
  flight: Omit<OfferFlight, 'rank' | 'stays' | 'stayFromAmount' | 'addons'>;
  bagId: number;
  checkIn: string;
  checkOut: string;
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

/** v2 에서 새로 들어온 숙소 */
const NEW_IN_V2: HotelKey[] = ['H7', 'H8'];

function stayOf(row: StayRow, rank: number, f: FlightRow, v: DataVersion): OfferStay {
  const [stayOfferId, hotel, priceAmount, mealId] = row;
  return {
    rank,
    stayOfferId,
    source: 'LiteAPI',
    ...HOTELS[hotel],
    reviewScore: null,
    reviewCount: null,
    address: null,
    checkIn: f.checkIn,
    checkOut: f.checkOut,
    nights: 3,
    priceAmount,
    imageUrl: null,
    tags: rank === 1 ? ['추천'] : [],
    isNew: v === 2 && NEW_IN_V2.includes(hotel),
    addons: mealId === null ? [] : [meal(mealId)],
  };
}

function flightOf(f: FlightRow, rank: number, v: DataVersion): OfferFlight {
  const { rows, from } = f.stays[v];
  return {
    rank,
    ...f.flight,
    stayFromAmount: from,
    stays: rows.map((row, i) => stayOf(row, i + 1, f, v)),
    addons: [bag(f.bagId)],
  };
}

/** 결과 목록의 항공권들 (순위 순) */
export const offerFlightsOf = (s: Pick<MockSearch, 'versionNo'>): OfferFlight[] =>
  FLIGHTS.map((f, i) => flightOf(f, i + 1, dataVersionOf(s)));

/**
 * 조합마다의 금액 (미리 적어 둔 값):
 * [판, 항공권, 숙소, 추가 선택(작은 id 부터), 항공 금액, 숙소 금액, 추가 금액, 합계, 예산 1,600,000원 대비, 예산 800,000원 대비]
 */
type ComboRow = [
  version: DataVersion,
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

export function comboRowOf(s: Pick<MockSearch, 'versionNo'>, pick: MockSelection) {
  const v = dataVersionOf(s);
  return COMBOS.find(
    ([cv, f, st, ids]) =>
      cv === v &&
      f === pick.flightOfferId &&
      st === pick.stayOfferId &&
      sameIds(ids, pick.addonIds),
  );
}

/** 바꾸려는 조합을 검사한다. 없는 항공권 · 그 항공권의 숙소가 아님 · 고를 수 없는 추가 선택이면 그 오류 코드 */
export function selectionError(
  s: Pick<MockSearch, 'versionNo'>,
  pick: MockSelection,
): 'COMBINATION400_1' | 'COMBINATION400_2' | 'COMBINATION400_3' | null {
  const flight = offerFlightsOf(s).find((f) => f.flightOfferId === pick.flightOfferId);
  if (!flight) return 'COMBINATION400_1';
  const stay = flight.stays.find((h) => h.stayOfferId === pick.stayOfferId);
  if (!stay) return 'COMBINATION400_2';
  const allowed = [...flight.addons, ...stay.addons].map((a) => a.addonId);
  if (!pick.addonIds.every((id) => allowed.includes(id))) return 'COMBINATION400_3';
  return comboRowOf(s, pick) ? null : 'COMBINATION400_3';
}

type BudgetKind = 'normal' | 'over' | 'none';

/** 고른 것과 그 금액으로 [선택한 조합] 응답을 만든다 (금액은 COMBOS 의 값 그대로) */
export function combinationFor(
  s: MockSearch,
  pick: MockSelection,
  budget: { kind: BudgetKind; budgetAmount: number | null },
  at: string,
): Combination | null {
  const row = comboRowOf(s, pick);
  const flight = offerFlightsOf(s).find((f) => f.flightOfferId === pick.flightOfferId);
  const stay = flight?.stays.find((h) => h.stayOfferId === pick.stayOfferId);
  if (!row || !flight || !stay) return null;
  const addons = [...flight.addons, ...stay.addons].filter((a) =>
    pick.addonIds.includes(a.addonId),
  );
  const [, , , , flightAmount, stayAmount, addonAmount, totalAmount, gapNormal, gapOver] = row;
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
      roomType: stay.roomType ?? '',
      nights: stay.nights,
      breakfastIncluded: stay.breakfastIncluded,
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
    budgetGap: budget.kind === 'normal' ? gapNormal : budget.kind === 'over' ? gapOver : null,
    currency: 'KRW',
    selectedAt: at,
    updatedAt: at,
  };
}
