// 결과 화면의 항공권 표가 그리는 모양. 예시 데이터(shared/sample)와 결과 목록 API(offers)를 같은 모양으로 옮겨
// 항공권 줄 · 숙소 카드 · 추가 선택이 같은 마크업을 쓰게 한다. API 쪽 금액은 받은 값을 그대로 옮기고 더하거나 빼지 않는다.
import airlines from '@/assets/brands/airlines.json';
import { shortDate } from '@/features/search/progressText';
import type {
  AiPickStay,
  AlternativeFlight,
  FlightLeg,
  OfferAddon,
  OfferFlight,
  OfferStay,
  SearchOffers,
} from '@/shared/api/queries/searches';
import { asset } from '@/shared/lib/assets';
import { BAG, MEAL, period, type Flight, type Leg, type Stay } from '@/shared/sample/data';
import type { AirlineKey } from '@/shared/ui/BrandMark';
import type { BrandKey } from '@/shared/ui/brands';

/** 요금을 조회한 곳: 마크가 있는 회사면 brand, 없으면 이름만 */
export type SourceView = { brand: BrandKey } | { name: string };

/** 한 구간: 날짜 · 편명, 출발 시각 · 공항 ─ 소요 시간 ─ 도착 시각 · 공항 */
export interface LegView {
  date: string;
  no: string;
  dep: string;
  depCode: string;
  arr: string;
  arrCode: string;
  dur: string;
}

/** 추가 선택 한 줄 (위탁 수하물 · 조식) */
export interface AddOnView {
  id: string;
  /** BAGGAGE · BREAKFAST · OTHER. 항공권을 바꿀 때 같은 종류를 이어서 고른다 */
  kind: string;
  label: string;
  sub: string;
  price: number;
}

export interface StayView {
  id: string;
  name: string;
  /** 사진 주소 */
  photo: string;
  tags: string[];
  /** "3성급, 우에노역 도보 3분" */
  place: string;
  /** "스탠다드 더블, 조식 불포함" */
  room: string;
  /** 취소 규정. 모르면 비운다 */
  cancel?: string;
  price: number;
  src: SourceView;
  /** 수정 요청 뒤 새로 들어온 숙소 */
  isNew: boolean;
  /** 이 숙소를 골랐을 때만 붙일 수 있는 추가 선택 (조식 불포함 숙소의 조식) */
  addOns: AddOnView[];
}

export interface FlightView {
  id: string;
  air: string;
  /** 로고가 있는 항공사만. 없으면 이름만 보인다 */
  logo?: AirlineKey;
  tags: string[];
  /** "이코노미, 위탁 23kg 포함" */
  cls: string;
  price: number;
  src: SourceView;
  /** 요청과 맞는 점(또는 다른 점) 한 문장 */
  fit?: string;
  out: LegView;
  /** 편도면 없다 */
  back?: LegView;
  /** 펼친 자리 맨 위의 기준 한 줄: "12.18 (금) ~ 12.21 (월), 3박, 2인 1실 기준" */
  basis: string;
  /** 숙소 요금 가운데 가장 낮은 값 ("추천 숙소 3곳, 268,400원부터"). 모르면 비운다 */
  from?: number;
  stays: StayView[];
  /** stays 다음 순위의 숙소 (표식 없음). 펼친 자리에서 넘겨 본다. 없으면 넘기기도 없다 */
  moreStays?: StayView[];
  /** 이 항공권에 붙일 수 있는 추가 선택 (위탁 수하물) */
  addOns: AddOnView[];
  /** 수정 요청 뒤 숙소가 바뀐 항공권 */
  changed: boolean;
}

/** 항공권 + 숙소 조합 한 장 (취향 반영 탭) */
export interface ComboView {
  id: string;
  flightId: string;
  stayId: string;
  title: string;
  /** 고른 까닭 (AI 가 쓴 글) */
  reason?: string;
  flight: Pick<FlightView, 'air' | 'logo' | 'cls' | 'price' | 'src' | 'out' | 'back'>;
  stay: StayView;
  /** 숙박 날짜: "12.18 (금) ~ 12.21 (월), 3박" */
  dates: string;
  total: number;
  /** 예산에서 합계를 뺀 값. 예산을 말하지 않았으면 null */
  gap: number | null;
}

/* ───────── 예시 데이터 ───────── */

const sampleLeg = (l: Leg): LegView => ({
  date: l.d,
  no: l.no,
  dep: l.dep,
  depCode: l.fc,
  arr: l.arr,
  arrCode: l.tc,
  dur: l.dur,
});

/** 예시의 추가 선택: 수하물은 항공권마다, 조식은 조식이 빠진 숙소에만 */
export const SAMPLE_BAG: AddOnView = {
  id: 'bag',
  kind: 'BAGGAGE',
  label: BAG.label,
  sub: BAG.sub,
  price: BAG.price,
};
export const SAMPLE_MEAL: AddOnView = {
  id: 'meal',
  kind: 'BREAKFAST',
  label: MEAL.label,
  sub: MEAL.sub,
  price: MEAL.price,
};

export function sampleStayView(h: Stay, isNew = false): StayView {
  return {
    id: h.id,
    name: h.name,
    photo: asset(h.photo),
    tags: h.tag ? [h.tag] : [],
    place: `${h.grade}, ${h.area}`,
    room: `${h.room}, ${h.meal}`,
    cancel: h.cancel,
    price: h.price,
    src: { brand: h.src },
    isNew,
    addOns: h.meal === '조식 불포함' ? [SAMPLE_MEAL] : [],
  };
}

/** 예시 항공권 한 줄. 숙소 요금의 최저값은 예시 데이터라 여기서 고른다 (API 화면은 서버의 stayFromAmount) */
export function sampleFlightView(
  f: Flight,
  stays: Stay[],
  {
    changed = false,
    isNew = () => false,
  }: { changed?: boolean; isNew?: (h: Stay) => boolean } = {},
): FlightView {
  return {
    id: f.id,
    air: f.air,
    logo: f.logo,
    tags: f.tag ? [f.tag] : [],
    cls: `${f.cls}, ${f.bag}`,
    price: f.price,
    src: { brand: f.src },
    fit: f.fit,
    out: sampleLeg(f.out),
    back: sampleLeg(f.back),
    basis: `${period(f)}, 3박, 2인 1실 기준`,
    from: Math.min(...stays.map((h) => h.price)),
    stays: stays.map((h) => sampleStayView(h, isNew(h))),
    addOns: [SAMPLE_BAG],
    changed,
  };
}

/* ───────── 결과 목록 API (offers) ───────── */

/** 로고 그림이 있는 항공사 (IATA 코드 → 로고). 로고 파일 · 크기 · 한국어 이름은 assets/brands/airlines.json 에 있다 */
const LOGOS = new Map(
  (Object.keys(airlines) as AirlineKey[]).map((key) => [airlines[key].iata, key] as const),
);

/** 서버가 적어 보내는 요금 조회처 이름 → 마크. 마크가 없는 곳은 받은 이름을 그대로 적는다 */
const SOURCES: Record<string, BrandKey> = { duffel: 'duffel', liteapi: 'liteapi' };

export function sourceView(name: string): SourceView {
  const brand = SOURCES[name.trim().toLowerCase()];
  return brand ? { brand } : { name };
}

const CABIN: Record<string, string> = {
  ECONOMY: '이코노미',
  PREMIUM_ECONOMY: '프리미엄 이코노미',
  BUSINESS: '비즈니스',
  FIRST: '퍼스트',
};
export const cabinText = (cabin: string) => CABIN[cabin.toUpperCase()] ?? cabin;

/** 숙소 사진이 없을 때 순위대로 쓰는 기본 사진 (디자인의 객실 사진). 넷째부터는 더 본 숙소(moreStays)의 것 */
const FALLBACK_PHOTOS = [
  'photos/room_d.jpg',
  'photos/room_a.jpg',
  'photos/room_e.jpg',
  'photos/room_b.jpg',
  'photos/room_c.jpg',
];

/** 순위 순 */
const byRank = (a: { rank: number }, b: { rank: number }) => a.rank - b.rank;

/** 새 필드(moreFlights · moreStays)는 예전 응답에 없거나 null 일 수 있다: 목록이 아니면 빈 목록으로 본다 */
export function listOf<T>(value: readonly T[] | null | undefined): T[] {
  return Array.isArray(value) ? [...(value as T[])] : [];
}

/** "2026-12-18T09:10:00" → { date: "2026-12-18", time: "09:10" } (공항 현지 시각을 그대로 읽는다) */
export function splitLocal(value: string): { date: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value);
  return m ? { date: m[1]!, time: m[2]! } : { date: value, time: '' };
}

/** 145 → "2시간 25분" */
export function durationText(minutes: number | null | undefined): string {
  if (minutes == null || minutes < 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

export function legView(l: FlightLeg): LegView {
  const dep = splitLocal(l.departingAt);
  const arr = splitLocal(l.arrivingAt);
  return {
    date: shortDate(dep.date),
    no: l.flightNo,
    dep: dep.time,
    depCode: l.origin,
    arr: arr.time,
    arrCode: l.destination,
    dur: durationText(l.durationMinutes),
  };
}

export const addOnView = (a: OfferAddon): AddOnView => ({
  id: String(a.addonId),
  kind: a.kind,
  label: a.label,
  sub: a.detail ?? '',
  price: a.amount,
});

/** 취소 규정: 서버 문구가 있으면 그것, 없으면 환불 여부로 */
function cancelText(s: OfferStay): string | undefined {
  if (s.cancelPolicy) return s.cancelPolicy;
  if (s.refundable === true) return '무료 취소 가능';
  if (s.refundable === false) return '환불 불가';
  return undefined;
}

export function offerStayView(s: OfferStay, index: number): StayView {
  const grade = s.stars ? `${s.stars}성급` : '';
  return {
    id: String(s.stayOfferId),
    name: s.hotelName,
    photo: s.imageUrl || asset(FALLBACK_PHOTOS[index % FALLBACK_PHOTOS.length]!),
    tags: s.tags,
    place: [grade, s.area || s.address].filter(Boolean).join(', '),
    room: [s.roomType, s.breakfastIncluded ? '조식 포함' : '조식 불포함']
      .filter(Boolean)
      .join(', '),
    cancel: cancelText(s),
    price: s.priceAmount,
    src: sourceView(s.source),
    isNew: s.isNew === true,
    addOns: s.addons.map(addOnView),
  };
}

/** 펼친 자리의 기준 한 줄: 숙박 기간 · 박 수 · 인원 */
function basisText(f: OfferFlight, adults: number | null | undefined): string {
  const first = f.stays[0];
  const parts = [
    first ? `${shortDate(first.checkIn)} ~ ${shortDate(first.checkOut)}` : '',
    first ? `${first.nights}박` : '',
    adults != null ? `${adults}인 기준` : '',
  ];
  return parts.filter(Boolean).join(', ');
}

/** 항공사 · 좌석 · 요금 · 시간표. 결과 목록의 항공권과 날짜를 바꾼 대안의 항공권이 함께 쓴다 */
function fareView(f: OfferFlight | AlternativeFlight): ComboView['flight'] {
  // 어느 항공사를 보일지(airlineCode · airlineName)는 백엔드가 고른다. 로고가 있는 항공사는 airlines.json 의 한국어 이름을, 없으면 받은 이름을 그대로 쓴다
  const logo = LOGOS.get((f.airlineCode ?? '').toUpperCase());
  return {
    air: logo ? airlines[logo].label : f.airlineName,
    logo,
    cls: [cabinText(f.cabinClass), f.baggage].filter(Boolean).join(', '),
    price: f.priceAmount,
    src: sourceView(f.source),
    out: legView(f.outbound),
    back: f.inbound ? legView(f.inbound) : undefined,
  };
}

export function offerFlightView(f: OfferFlight, offers: SearchOffers): FlightView {
  const stays = [...f.stays].sort((a, b) => a.rank - b.rank);
  const more = listOf(f.moreStays).sort(byRank);
  return {
    ...fareView(f),
    id: String(f.flightOfferId),
    tags: f.tags,
    fit: f.fit ?? undefined,
    basis: basisText({ ...f, stays }, offers.adultCount),
    from: f.stayFromAmount ?? undefined,
    stays: stays.map(offerStayView),
    // 기본 사진은 stays 다음 순서부터 이어 쓰고, 표식은 붙이지 않는다
    moreStays: more.map((s, i) => ({ ...offerStayView(s, stays.length + i), tags: [] })),
    addOns: f.addons.map(addOnView),
    changed: stays.some((s) => s.isNew === true),
  };
}

/** 결과 목록 → 항공권 줄들 (순위 순) */
export function offerViews(offers: SearchOffers): FlightView[] {
  return [...offers.flights].sort((a, b) => a.rank - b.rank).map((f) => offerFlightView(f, offers));
}

/**
 * 더 본 항공권(moreFlights, 순위 순). 고를 숙소가 없거나 모양이 맞지 않는 항공권은 뺀다
 * (항공권을 고르면 그 항공권의 1순위 숙소를 함께 고르기 때문)
 */
export function moreOfferFlights(offers: SearchOffers): OfferFlight[] {
  return listOf(offers.moreFlights)
    .filter((f) => Array.isArray(f.stays) && f.stays.length > 0 && Array.isArray(f.addons))
    .sort(byRank);
}

/** 더 본 항공권 → 항공권 줄들. 표식(추천 · 최저가)은 붙이지 않는다 */
export function moreOfferViews(offers: SearchOffers): FlightView[] {
  return moreOfferFlights(offers).map((f) => ({ ...offerFlightView(f, offers), tags: [] }));
}

/** 조합의 숙소(순위 · 표식 · 추가 선택이 없다) → 숙소 카드와 같은 모양 */
export const comboStayView = (s: OfferStay | AiPickStay, index: number): StayView =>
  offerStayView({ ...s, rank: index + 1, tags: [], addons: [] }, index);

const stayDates = (s: AiPickStay) =>
  `${shortDate(s.checkIn)} ~ ${shortDate(s.checkOut)}, ${s.nights}박`;

/**
 * 취향 반영 조합 (1순위부터). 항공권은 flights 와 moreFlights 에서 찾고, 찾지 못한 조합은 뺀다.
 * 합계와 예산 차이는 서버 값을 그대로 쓴다
 */
export function aiPickViews(offers: SearchOffers): ComboView[] {
  const flights = [...offerViews(offers), ...moreOfferViews(offers)];
  return listOf(offers.aiPicks?.combinations)
    .sort(byRank)
    .flatMap((p, i) => {
      const flightId = String(p.flightOfferId);
      const flight = flights.find((f) => f.id === flightId);
      if (!flight) return [];
      const stay = comboStayView(p.stay, i);
      return {
        id: `${flightId}-${stay.id}`,
        flightId,
        stayId: stay.id,
        title: p.title?.trim() || `${flight.air} · ${stay.name}`,
        reason: p.reason?.trim() || undefined,
        flight,
        stay,
        dates: stayDates(p.stay),
        total: p.totalAmount,
        gap: p.budgetGap ?? null,
      };
    });
}

/**
 * 날짜를 바꾼 대안 (싼 순서). 항공권이 flights · moreFlights 에 없으므로 대안에 든 값으로 그린다.
 * 제목은 서버 문구를 그대로 쓴다
 */
export function alternativeViews(offers: SearchOffers): ComboView[] {
  return listOf(offers.alternatives)
    .sort(byRank)
    .map((a, i) => {
      const flightId = String(a.flight.flightOfferId);
      const stay = comboStayView(a.stay, i);
      return {
        id: `${flightId}-${stay.id}`,
        flightId,
        stayId: stay.id,
        title: a.title,
        flight: fareView(a.flight),
        stay,
        dates: stayDates(a.stay),
        total: a.totalAmount,
        gap: a.budgetGap ?? null,
      };
    });
}

/**
 * 고른 조합의 항공권과 숙소를 결과 목록에서 찾는다. 결제 확인 화면이 날짜 · 취소 규정을 적을 때 쓴다.
 * 취향 반영 조합의 숙소는 항공권의 숙소 목록에 없을 수 있어 aiPicks 에서도 찾고,
 * 날짜를 바꾼 대안은 항공권과 숙소가 모두 alternatives 에만 있다
 */
export function findChosen(
  offers: SearchOffers | undefined,
  flightOfferId: number,
  stayOfferId: number,
): { flight?: OfferFlight | AlternativeFlight; stay?: OfferStay | AiPickStay } {
  const alternatives = listOf(offers?.alternatives).filter(
    (a) => a.flight.flightOfferId === flightOfferId,
  );
  const flight = [...(offers?.flights ?? []), ...listOf(offers?.moreFlights)].find(
    (f) => f.flightOfferId === flightOfferId,
  );
  const stay = [
    ...(flight?.stays ?? []),
    ...listOf(flight?.moreStays),
    ...listOf(offers?.aiPicks?.combinations).map((p) => p.stay),
    ...alternatives.map((a) => a.stay),
  ].find((s) => s.stayOfferId === stayOfferId);
  return { flight: flight ?? alternatives[0]?.flight, stay };
}
