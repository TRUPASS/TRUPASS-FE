// 디자인된 화면이 쓰는 예시 데이터: 한 건의 검색이 로그인부터 결제 완료까지 가는 동안의 값.
// 실제 API 가 붙기 전까지 화면을 채우는 용도이며, API 가 붙으면 화면별로 이 값을 응답으로 바꾼다.
// 항공사 · 요금 조회처 · 후기 사이트는 실제 회사 이름을 쓴다(실제로 조회하는 곳이 아니라 예시다. 예시라는 사실은 화면 푸터에 적는다. 실제 조회처는 shared/ui/searchSources.ts).
// 편명 · 시각 · 요금 · 평점은 모두 예시 값이다. 숙소와 음식점 이름은 가상이고, 미술관 · 명소는 실제 장소다.
import type { PaymentMethod } from '@/shared/api/paymentMethod';
import type { PromptKey } from '@/shared/lib/prompts';
import type { AirlineKey } from '@/shared/ui/BrandMark';
import type { BrandKey } from '@/shared/ui/brands';
import type { IconName } from '@/shared/ui/icons';

// 회원 이름 자리는 특정 인물로 보이지 않게 OO 로 둔다 (화면에는 "OO님"으로 나온다).
export const U = {
  name: 'OOO',
  nick: 'OO',
  mail: 'user@example.com',
  birth: 1994,
  card: '한울카드 ···· 4821',
};
/** 결제 권한 등록에서 고르는 예시 카드 (U.card 와 같은 카드) */
export const SAMPLE_CARD: PaymentMethod = {
  paymentMethodId: 1,
  cardCompany: '한울카드',
  cardType: 'CREDIT',
  cardLast4: '4821',
  expiryMonth: 8,
  expiryYear: 2029,
  status: 'ACTIVE',
  linkedToMandate: false,
  createdAt: '2026-11-10T05:00:00Z',
};

export interface Prompt {
  k: PromptKey;
  /** 이름 */
  l: string;
  /** 랜딩의 구간 이름 */
  en: string;
  icon: IconName;
  /** 랜딩 구간의 배경 사진 (src/assets 아래 경로) */
  img: string;
  /** 질문 */
  q: string;
  /** 빈 칸에 연하게 깔리는 예시 (형식을 강제하지 않는다는 표시) */
  ph: string;
  /** 이 예시에서 고객이 적은 문장 */
  v: string;
  /** 눌러서 채우는 예시 */
  egs: string[];
  /** 랜딩의 설명 */
  d: string;
}

// 검색 입력 (랜딩 · 새 검색): 항공 · 숙소 · 체험을 문장 세 개로 받는다.
// 랜딩 · 새 검색의 예시(ph · egs)는 examples.ts 가 고른 벌로 바뀐다. 여기 적힌 것은 시안 화면이 쓰는 도쿄 예시다.
export const PROMPTS: Prompt[] = [
  {
    k: 'flight',
    l: '항공',
    en: 'Flights',
    icon: 'plane',
    img: 'bg/flight.jpg',
    q: '어디로, 언제 떠나시나요?',
    ph: '예) 12월 18일쯤 인천에서 도쿄로, 아침 출발, 성인 2명',
    v: '12월 18일 전후로 인천에서 도쿄, 아침에 출발하는 왕복 항공권. 성인 2명',
    egs: ['12월 18일쯤 도쿄, 아침 출발', '1월 둘째 주 후쿠오카 2박', '2월 말 제주, 부모님과'],
    d: '날짜와 도시를 대략 적어도 됩니다. 앞뒤 날짜와 가까운 공항까지 넓혀 조건에 맞는 항공권을 여러 건 찾습니다.',
  },
  {
    k: 'stay',
    l: '숙소',
    en: 'Hotels',
    icon: 'hotel',
    img: 'bg/hotel.jpg',
    q: '어떤 곳에서 머물고 싶으신가요?',
    ph: '예) 미술관에서 가까운 조용한 호텔, 3박, 총 160만원 이내',
    v: '미술관에서 가까운 조용한 호텔로 3박. 항공권까지 합쳐 160만원 이내',
    egs: ['미술관 근처 조용한 호텔', '역에서 5분 이내, 조식 포함', '온천이 있는 료칸'],
    d: '위치 · 분위기 · 예산을 적어 주세요. 고른 항공권의 일정에 실제로 예약할 수 있는 숙소만 보여 줍니다.',
  },
  {
    k: 'exp',
    l: '체험 · 여행 요구사항',
    en: 'Experiences',
    icon: 'compass',
    img: 'bg/exp.jpg',
    q: '여행에서 무엇을 하고 싶으신가요?',
    ph: '예) 미술관과 건축물 위주로 조용하게, 쇼핑은 하루만',
    v: '미술관과 건축물 탐방 위주로 조용하게. 쇼핑은 하루만.',
    egs: ['미술관과 건축물 탐방', '현지 시장과 골목 식당', '아이와 함께 갈 곳'],
    d: '하고 싶은 것을 자유롭게 적어 주세요. 숙소 주변의 장소와 활동을 후기와 함께 추천합니다.',
  },
];

// 랜딩 숫자 구간. 예시 검색(도쿄 3박) 한 건을 기준으로 한 값이며 화면에도 예시라고 적는다. (실제 값이 나오면 바꾼다)
export const STATS = [
  { n: 6, pre: '+', u: '', l: '연동 API', s: '항공 2, 숙소 2, 지도, 후기 검색' },
  { n: 23, pre: '', u: '건', l: '한 번에 조회하는 항공편', s: '출발일 앞뒤 3일까지 넓혀서 조회' },
  { n: 9, pre: '', u: '가지', l: '함께 비교하는 숙소 조합', s: '항공권 3건 × 일정별 숙소 3곳' },
  { n: 30, pre: '약 ', u: '초', l: '검색에 걸리는 시간', s: '항공 · 숙소 · 장소 · 후기를 한 번에' },
];

// 랜딩 이용 방법(좌우로 넘겨 보는 상자). 그림은 src/assets/tutorial/step1–5.jpg.
export const HOW = [
  {
    t: '문장 세 개로 적습니다',
    d: '항공 · 숙소 · 하고 싶은 것을 평소 말하듯 적습니다. 날짜나 예산은 대략 적어도 됩니다.',
  },
  {
    t: '항공권과 숙소를 한 번에 찾습니다',
    d: '적은 문장을 조건으로 바꿔 항공권을 먼저 찾고, 그 일정에 예약할 수 있는 숙소를 이어서 찾습니다.',
  },
  {
    t: '항공권마다 숙소 3곳을 고릅니다',
    d: '항공권 줄을 펼치면 그 일정에 맞는 추천 숙소 3곳이 나옵니다. 마음에 들지 않으면 아래 수정 요청에 문장으로 적습니다.',
  },
  {
    t: '숙소 위치와 주변 장소를 확인합니다',
    d: '지도에서 숙소 위치를 보고, 요청에 맞춘 장소와 활동을 후기와 함께 살펴봅니다.',
  },
  {
    t: '정해 둔 한도 안에서 결제합니다',
    d: '미리 서명한 결제 권한의 한도와 항목 안에서 한 번에 결제하고, 확정서를 이메일로 받습니다.',
  },
];

// 검색 중 화면의 지구본: 출발 국가와 도착 국가(ISO 3166-1 숫자 코드), 공항 좌표, 숙소가 지어지는 도시 좌표.
export const ROUTE = {
  from: { id: '410', name: '대한민국', city: '인천', lon: 126.45, lat: 37.46 },
  to: { id: '392', name: '일본', city: '도쿄', lon: 140.39, lat: 35.77 },
  sites: [
    [139.69, 35.69],
    [135.5, 34.69],
    [141.35, 43.06],
    [130.4, 33.59],
    [136.91, 35.18],
  ] as [number, number][],
};

/** 조건 한 줄: [이름, 값, 넓혀 잡거나 바뀐 경우의 표식] */
export type Cond = [name: string, value: string, mark?: string];

// 문장을 해석해 실제 검색에 적용한 조건 (결과 화면의 요청 표).
// 대략 적은 말이 어떤 범위로 바뀌었는지 문장 옆에 나란히 보여 준다.
export const APPLIED: Record<PromptKey, Cond[]> = {
  flight: [
    ['구간', '인천, 김포 → 도쿄 (나리타, 하네다)', '가까운 공항 포함'],
    ['출발', '12.15 (화) ~ 12.21 (월), 오전 06:00 ~ 12:00', '앞뒤 3일로 넓힘'],
    ['인원', '성인 2명'],
  ],
  stay: [
    ['위치', '우에노 일대, 미술관 도보권'],
    ['기간', '3박'],
    ['예산', '항공 + 숙소 1,600,000원 이하'],
  ],
  exp: [
    ['장소', '미술관, 건축물 위주'],
    ['쇼핑', '하루만'],
  ],
};

export const REQ = {
  range: '12.18 (금) ~ 12.21 (월)',
  nights: '3박 4일',
  pax: '성인 2명',
  budget: 1600000,
  at: '2026.11.10 14:02',
  order: 'TP-20261110-0417',
};
// 결과 화면 아래 수정 요청 독에 적은 문장
export const REV = {
  text: '숙소를 우에노역에서 걸어서 5분 안쪽인 곳으로만 보여 주세요. 항공편은 그대로 둡니다.',
  at: '2026.11.10 14:06',
};
export const REV_PLACES = {
  text: '건축물 탐방 장소를 더 넣어 주세요. 저녁 식당은 조용한 곳으로 부탁합니다.',
};

export interface Leg {
  no: string;
  d: string;
  dep: string;
  from: string;
  fc: string;
  arr: string;
  to: string;
  tc: string;
  dur: string;
}
const leg = (
  no: string,
  d: string,
  dep: string,
  from: string,
  fc: string,
  arr: string,
  to: string,
  tc: string,
  dur: string,
): Leg => ({ no, d, dep, from, fc, arr, to, tc, dur });

export type FlightId = 'F1' | 'F2' | 'F3';
export interface Flight {
  id: FlightId;
  air: string;
  logo: AirlineKey;
  tag?: string;
  cls: string;
  bag: string;
  price: number;
  /** 요금을 조회한 곳 */
  src: BrandKey;
  /** 요청과 맞는 점(또는 다른 점)을 그대로 적은 문장 */
  fit: string;
  out: Leg;
  back: Leg;
}

// 항공권 3건: "12월 18일 전후로 … 아침에 출발"이라고 적었으므로 하루 이른 편과 다른 공항 노선도 함께 보여 준다.
export const FLIGHTS: Flight[] = [
  {
    id: 'F1',
    air: '대한항공',
    logo: 'koreanair',
    tag: '추천',
    cls: '이코노미',
    bag: '위탁 23kg 포함',
    price: 596400,
    src: 'tripdotcom',
    fit: '요청한 12월 18일 오전 09:10 출발',
    out: leg(
      'KE 703',
      '12.18 (금)',
      '09:10',
      '인천',
      'ICN',
      '11:35',
      '나리타',
      'NRT',
      '2시간 25분',
    ),
    back: leg(
      'KE 704',
      '12.21 (월)',
      '18:20',
      '나리타',
      'NRT',
      '21:05',
      '인천',
      'ICN',
      '2시간 45분',
    ),
  },
  {
    id: 'F2',
    air: '제주항공',
    logo: 'jejuair',
    tag: '최저가',
    cls: '이코노미',
    bag: '위탁 수하물 별도',
    price: 438200,
    src: 'expedia',
    fit: '요청일보다 하루 이른 12월 17일 오전 07:25 출발',
    out: leg(
      '7C 1102',
      '12.17 (목)',
      '07:25',
      '인천',
      'ICN',
      '09:55',
      '나리타',
      'NRT',
      '2시간 30분',
    ),
    back: leg(
      '7C 1105',
      '12.20 (일)',
      '20:15',
      '나리타',
      'NRT',
      '23:05',
      '인천',
      'ICN',
      '2시간 50분',
    ),
  },
  {
    id: 'F3',
    air: '대한항공',
    logo: 'koreanair',
    cls: '이코노미',
    bag: '위탁 23kg 포함',
    price: 742000,
    src: 'tripdotcom',
    fit: '요청한 12월 18일 오전 08:05 출발, 김포에서 하네다로 가는 노선',
    out: leg(
      'KE 2101',
      '12.18 (금)',
      '08:05',
      '김포',
      'GMP',
      '10:15',
      '하네다',
      'HND',
      '2시간 10분',
    ),
    back: leg(
      'KE 2104',
      '12.21 (월)',
      '19:40',
      '하네다',
      'HND',
      '22:10',
      '김포',
      'GMP',
      '2시간 30분',
    ),
  },
];
// 추가 선택 (항공권을 펼친 자리에서 숙소와 함께 고른다)
export const BAG = {
  label: '위탁 수하물 한 개 추가',
  sub: '성인 2명 왕복',
  price: 44000,
  line: '위탁 수하물 추가',
};
export const MEAL = { label: '조식 추가', sub: '2인 3박', price: 48000 };

export type HotelId = 'H4' | 'H5' | 'H6' | 'H7' | 'H8';
export interface Hotel {
  id: HotelId;
  name: string;
  grade: string;
  area: string;
  room: string;
  meal: string;
  cancel: string;
  src: BrandKey;
  photo: string;
  tag?: string;
}
const H = (
  id: HotelId,
  name: string,
  grade: string,
  area: string,
  room: string,
  meal: string,
  cancel: string,
  src: BrandKey,
  photo: string,
  tag?: string,
): Hotel => ({ id, name, grade, area, room, meal, cancel, src, photo: `photos/${photo}`, tag });

export const HOTELS: Record<HotelId, Hotel> = {
  H4: H(
    'H4',
    '우에노 스테이 인',
    '3성급',
    '우에노역 도보 3분',
    '스탠다드 더블',
    '조식 불포함',
    '체크인 2일 전까지 무료 취소',
    'hotelsdotcom',
    'room_d.jpg',
    '추천',
  ),
  H5: H(
    'H5',
    '호텔 시노바즈 우에노',
    '4성급',
    '유시마역 도보 3분',
    '스탠다드 트윈',
    '조식 포함',
    '체크인 4일 전까지 무료 취소',
    'bookingdotcom',
    'room_a.jpg',
  ),
  H6: H(
    'H6',
    '닛포리 타운 호텔',
    '3성급',
    '닛포리역 도보 5분',
    '세미더블',
    '조식 불포함',
    '환불 불가',
    'hotelsdotcom',
    'room_e.jpg',
  ),
  H7: H(
    'H7',
    '우에노 파크사이드 호텔',
    '4성급',
    '우에노역 도보 2분',
    '모더레이트 트윈',
    '조식 포함',
    '체크인 3일 전까지 무료 취소',
    'bookingdotcom',
    'room_b.jpg',
  ),
  H8: H(
    'H8',
    '게이세이 우에노 레지던스',
    '3성급',
    '게이세이우에노역 도보 1분',
    '스탠다드 더블',
    '조식 불포함',
    '체크인 2일 전까지 무료 취소',
    'hotelsdotcom',
    'room_c.jpg',
  ),
};

/** 항공권마다 그 일정에 예약할 수 있는 숙소 3곳과 3박 요금: [숙소 id, 요금] */
export type StayMap = Record<FlightId, [HotelId, number][]>;
// V1 은 첫 검색(미술관에서 가까운 우에노 일대), V2 는 수정 요청 "우에노역에서 걸어서 5분 안쪽" 을 반영한 뒤.
export const STAYS_V1: StayMap = {
  F1: [
    ['H4', 312600],
    ['H5', 421800],
    ['H6', 268400],
  ],
  F2: [
    ['H4', 298200],
    ['H5', 405600],
    ['H6', 254800],
  ],
  F3: [
    ['H4', 312600],
    ['H5', 421800],
    ['H6', 268400],
  ],
};
export const STAYS_V2: StayMap = {
  F1: [
    ['H4', 312600],
    ['H7', 438000],
    ['H8', 334200],
  ],
  F2: [
    ['H4', 298200],
    ['H7', 421500],
    ['H8', 318600],
  ],
  F3: [
    ['H4', 312600],
    ['H7', 438000],
    ['H8', 334200],
  ],
};
// 수정 요청 뒤 새로 들어온 숙소
export const NEW_IN_V2: HotelId[] = ['H7', 'H8'];

export interface Stay extends Hotel {
  price: number;
}
export const stays = (map: StayMap, fid: FlightId): Stay[] =>
  map[fid].map(([id, price]) => ({ ...HOTELS[id], price }));
export const period = (f: Flight) => `${f.out.d} ~ ${f.back.d}`;

// 숙소 위치와 추천 장소. 지도 그림은 OSM 타일을 이어 붙인 이미지(크기와 좌표는 src/assets/map/meta.json).
// 평점 · 후기 수 · 후기 제목은 예시 값이다. 실제 화면에서는 지도 · 후기 검색 결과가 들어간다.
export interface Review {
  photo: string;
  t: string;
  /** 후기가 올라온 사이트 */
  s: BrandKey;
}
export interface Place {
  no: number;
  name: string;
  kind: string;
  lat: number;
  lon: number;
  walk: string;
  dist: string;
  photo: string;
  why: string;
  rate?: string;
  cnt?: string;
  /** 요청사항의 어느 말과 맞는지 */
  fit?: string;
  site: BrandKey;
  /** 웹 검색으로 찾은 후기. 후기가 없는 장소는 빈 배열 */
  rv: Review[];
}
interface PlaceMore {
  rate?: string;
  cnt?: string;
  fit?: string;
  site?: BrandKey;
  rv?: [photo: string, title: string, site: BrandKey][];
}
const P = (
  no: number,
  name: string,
  kind: string,
  lat: number,
  lon: number,
  walk: string,
  dist: string,
  photo: string,
  why: string,
  o: PlaceMore = {},
): Place => ({
  no,
  name,
  kind,
  lat,
  lon,
  walk,
  dist,
  photo: `photos/${photo}`,
  why,
  rate: o.rate,
  cnt: o.cnt,
  fit: o.fit,
  site: o.site || 'googlemaps',
  rv: (o.rv || []).map(([p, t, s]) => ({ photo: `photos/${p}`, t, s })),
});

export const AREA = {
  key: 'ueno',
  title: '우에노',
  at: '2026.11.10 14:06',
  hotel: { name: '우에노 스테이 인', lat: 35.7126, lon: 139.7792, access: '우에노역 도보 3분' },
  groups: [
    {
      key: 'fit',
      title: '요청 맞춤',
      sub: '미술관과 건축물 탐방',
      items: [
        P(
          1,
          '국립서양미술관',
          '미술관, 세계유산',
          35.7154,
          139.7758,
          '도보 7분',
          '440m',
          'nmwa.jpg',
          '르 코르뷔지에가 설계한 본관',
          {
            rate: '4.5',
            cnt: '9,214',
            fit: '건축물 탐방',
            rv: [
              ['rv_nmwa_1.jpg', '본관 건축과 상설전 관람 후기', 'naver'],
              ['rv_nmwa_2.jpg', '앞뜰 조각과 건물 외관 사진', 'tripadvisor'],
            ],
          },
        ),
        P(
          2,
          '도쿄도 미술관',
          '미술관',
          35.7172,
          139.7729,
          '도보 13분',
          '770m',
          'tobikan.jpg',
          '마에카와 구니오가 설계한 기획전 중심 미술관',
          {
            rate: '4.3',
            cnt: '6,480',
            fit: '미술관',
            rv: [
              ['rv_tobikan_1.jpg', '기획전 관람과 입구 조형물 사진', 'naver'],
              ['rv_tobikan_2.jpg', '벽돌 외관과 중정 둘러보기', 'tripadvisor'],
            ],
          },
        ),
        P(
          3,
          '도쿄 국립박물관',
          '박물관',
          35.7188,
          139.7765,
          '도보 12분',
          '730m',
          'tnm.jpg',
          '본관 일본 미술 상설전과 호류지 보물관',
          {
            rate: '4.6',
            cnt: '12,907',
            fit: '미술관',
            rv: [
              ['rv_tnm_1.jpg', '고고 유물 전시실 관람 후기', 'naver'],
              ['rv_tnm_2.jpg', '병풍 전시실 사진 후기', 'tripadvisor'],
            ],
          },
        ),
      ],
    },
    {
      key: 'sight',
      title: '많이 찾는 명소',
      sub: '숙소 2km 이내',
      items: [
        P(
          4,
          '시노바즈 연못',
          '우에노 공원 산책로',
          35.7122,
          139.771,
          '도보 12분',
          '740m',
          'shinobazu.jpg',
          '연못 둘레를 도는 산책로',
          {
            rate: '4.2',
            cnt: '3,156',
            rv: [
              ['rv_shinobazu_1.jpg', '연잎이 덮인 여름 연못 산책', 'naver'],
              ['rv_shinobazu_2.jpg', '연못 너머로 보이는 시내 풍경', 'tripadvisor'],
            ],
          },
        ),
        P(
          5,
          '우에노 도쇼구',
          '신사',
          35.7154,
          139.7711,
          '도보 13분',
          '790m',
          'toshogu.jpg',
          '에도 시대에 지은 금색 사전과 가라몬',
          {
            rate: '4.3',
            cnt: '4,022',
            rv: [
              ['rv_toshogu_1.jpg', '금색 가라몬을 가까이서 본 사진', 'naver'],
              ['rv_toshogu_2.jpg', '에마가 걸린 경내 풍경', 'tripadvisor'],
            ],
          },
        ),
        P(
          6,
          '우에노 동물원',
          '동물원',
          35.7163,
          139.7717,
          '도보 12분',
          '700m',
          'zoo.jpg',
          '1882년에 문을 연 일본에서 가장 오래된 동물원',
          {
            rate: '4.2',
            cnt: '18,350',
            rv: [
              ['rv_zoo_1.jpg', '정문 매표소와 입장 안내', 'naver'],
              ['rv_zoo_2.jpg', '입장 줄이 늘어선 정문 사진', 'tripadvisor'],
            ],
          },
        ),
      ],
    },
    {
      key: 'food',
      title: '주변 음식점',
      sub: '도보 5분 이내',
      items: [
        P(
          7,
          '소바도코로 하나미즈',
          '소바, 1인 1,500엔대',
          35.7124,
          139.7812,
          '도보 3분',
          '180m',
          'soba.jpg',
          '점심부터 여는 자루소바 집',
          {
            rate: '4.1',
            cnt: '312',
            rv: [
              ['rv_soba_1.jpg', '자루소바 점심 세트 후기', 'tabelog'],
              ['rv_soba_2.jpg', '김을 올린 자루소바 사진', 'naver'],
            ],
          },
        ),
        P(
          8,
          '돈카츠 야마베',
          '돈카츠, 1인 2,000엔대',
          35.7116,
          139.78,
          '도보 2분',
          '130m',
          'tonkatsu.jpg',
          '숙소에서 가장 가까운 음식점',
          {
            rate: '4.0',
            cnt: '187',
            rv: [
              ['rv_tonkatsu_1.jpg', '로스카츠 정식 후기', 'tabelog'],
              ['rv_tonkatsu_2.jpg', '점심 정식 구성 사진', 'naver'],
            ],
          },
        ),
        P(
          9,
          '야키토리 도리신',
          '꼬치구이, 1인 2,500엔대',
          35.7139,
          139.7806,
          '도보 3분',
          '190m',
          'yakitori.jpg',
          '저녁에 여는 카운터석 가게',
        ),
      ],
    },
  ],
};

// 추천 활동: 요청사항의 어느 말과 맞는지(fit)를 함께 보여 준다.
export const ACTS = [
  {
    t: '우에노 공원 건축 산책',
    fit: '건축물 탐방',
    time: '약 2시간, 도보 2km 안팎',
    photo: 'photos/act_arch.jpg',
    d: '국립서양미술관(르 코르뷔지에) → 도쿄문화회관(마에카와 구니오) → 국제어린이도서관(안도 다다오 증축) → 호류지 보물관(다니구치 요시오) 순서로 걷습니다.',
  },
  {
    t: '아메요코 상점가 둘러보기',
    fit: '쇼핑은 하루만',
    time: '약 1~2시간, 숙소에서 도보 7분',
    photo: 'photos/act_ameyoko.jpg',
    d: '우에노역과 오카치마치역 사이 철로를 따라 이어지는 시장 골목입니다. 잡화, 의류, 식료품 가게가 모여 있습니다.',
  },
  {
    t: '시노바즈 연못 보트와 산책',
    fit: '조용하게',
    time: '약 1시간, 숙소에서 도보 12분',
    photo: 'photos/act_pond.jpg',
    d: '연못 둘레 산책로를 걷거나 보트장에서 보트를 탑니다.',
  },
];
// 장소 화면의 검색 출처: [쓰임, 회사 키들, 건수]
export const PLACE_SRC: [use: string, brands: BrandKey[], count: string][] = [
  ['지도와 장소', ['googlemaps'], '9곳'],
  ['후기', ['tripadvisor', 'tabelog', 'naver'], '16건'],
  ['활동', [], '웹 검색 3건'],
];

export interface SumLine {
  /** 항목 (항공권 · 수하물 · 숙소) */
  k: string;
  t: string;
  s: string;
  p: number;
  /** 결제 대상 (항공사 · 숙소 이름) */
  m: string;
  src: BrandKey;
}

// 예시 화면의 합계 계산은 전부 여기서 한다 (화면에 숫자를 직접 적지 않는다).
// 실제 서비스에서는 금액을 FE 가 계산하지 않고 백엔드 값을 그대로 보여 준다.
export const combo = ({
  flight = 'F1',
  hotel = 'H4',
  bag = false,
  map = STAYS_V1,
}: { flight?: FlightId; hotel?: HotelId; bag?: boolean; map?: StayMap } = {}) => {
  const f = FLIGHTS.find((x) => x.id === flight)!;
  const h = stays(map, flight).find((x) => x.id === hotel)!;
  const lines: SumLine[] = [
    {
      k: '항공권',
      t: `${f.air} ${f.out.no} / ${f.back.no}`,
      s: `${f.cls}, 성인 2명 왕복`,
      p: f.price,
      m: f.air,
      src: f.src,
    },
    ...(bag ? [{ k: '수하물', t: BAG.line, s: BAG.sub, p: BAG.price, m: f.air, src: f.src }] : []),
    { k: '숙소', t: h.name, s: `${h.room}, 3박, ${h.meal}`, p: h.price, m: h.name, src: h.src },
  ];
  const total = lines.reduce((s, l) => s + l.p, 0);
  return {
    f,
    h,
    bag,
    map,
    lines,
    total,
    left: REQ.budget - total,
    air: f.price + (bag ? BAG.price : 0),
  };
};
export type Combo = ReturnType<typeof combo>;
export const V1 = combo();
export const V2 = combo({ map: STAYS_V2 });

// 내 여행: 결제를 마친 여행의 일정. 체크인 · 체크아웃 시각은 예시 값이다.
export const TRIP = {
  title: '도쿄 3박 4일',
  free: '12.19 (토) ~ 12.20 (일)',
  checkin: '15:00',
  checkout: '11:00',
};

// 결제 권한(사전 서명된 권한 증명서)
export const MANDATE = {
  id: 'TP-M-26111002',
  signed: '2026.11.10 14:07',
  until: '2027.11.09',
  from: '2026.11.10',
  per: 2000000,
  month: 5000000,
  scope: '항공권, 숙소',
  method: '매 결제마다 패스키로 본인 확인',
};
export const PAY = {
  at: '2026.11.10 14:08',
  approved: '2026.11.10 14:08:09',
  air: { no: '7K2M9Q', hold: '14:08:12', pay: '14:08:15', done: '14:08:21' },
  stay: { no: '2093115512', hold: '14:08:13', pay: '14:08:24', done: '14:08:31' },
  mailed: '14:09',
};
