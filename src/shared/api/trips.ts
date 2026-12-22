// 내 여행 (백엔드 TripController). 로그인이 필요하다. 예약이 끝난 주문만 나오고, 여행 ID 는 주문 ID(checkoutId)와 같다.
// 값은 주문할 때의 것이라 검색에서 조합을 바꿔도 달라지지 않는다. 금액은 서버 값을 그대로 쓰고 더하거나 빼지 않는다.
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { ApiError, apiClient, unwrapResult, type Schemas } from './client';

export type TripStatus = Schemas['TripStatus'];
export type TripPhase = Schemas['TripPhase'];
export type TripScheduleType = Schemas['TripScheduleType'];
export type TripDay = Schemas['TripDay'];
export type TripPlaces = Schemas['TripPlaces'];
export type TripPaymentItem = Schemas['TripPaymentItem'];

/** 값이 없으면 null 인 칸. 키가 빠져 와도 null 로 읽는다 */
type Filled<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> | null };

export type TripSummary = Filled<Schemas['TripSummary'], 'destinationName'>;
export type TripLeg = Filled<
  Schemas['TripFlightLeg'],
  'flightNo' | 'originName' | 'destinationName' | 'durationMinutes'
>;
export type TripStay = Filled<
  Schemas['TripStay'],
  'roomType' | 'address' | 'latitude' | 'longitude' | 'bookingNo'
>;
export type TripPayment = Filled<Schemas['TripPayment'], 'paidAt'>;

export interface TripFlight {
  airlineName: string;
  cabinClass: string;
  bookingNo: string | null;
  outbound: TripLeg;
  /** 편도면 null */
  inbound: TripLeg | null;
}

export interface MyTrips {
  /** 다가오는 여행과 여행 중인 여행. 출발이 빠른 순 */
  upcoming: TripSummary[];
  /** 지난 여행. 최근에 다녀온 순 */
  past: TripSummary[];
}

export interface TripDetail {
  summary: TripSummary;
  flight: TripFlight;
  stay: TripStay;
  /** 날짜별 일정의 종류. 자세한 값은 flight · stay · places 에서 읽는다 */
  schedule: TripDay[];
  places: TripPlaces;
  payment: TripPayment;
}

type Check<T> = (v: unknown) => v is T;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText: Check<string> = (v): v is string => typeof v === 'string' && v.length > 0;
const isId: Check<number> = (v): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isCount: Check<number> = (v): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isNumber: Check<number> = (v): v is number => Number.isFinite(v);
const isTime: Check<string> = (v): v is string => isText(v) && !Number.isNaN(Date.parse(v));
const isOneOf =
  <T extends string>(...values: T[]): Check<T> =>
  (v): v is T =>
    (values as unknown[]).includes(v);
/** 공항 현지 시각 "2026-11-10T09:05:00". 시간대가 붙어 있지 않다 */
const isLocalTime: Check<string> = (v): v is string =>
  isText(v) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && isCalendarDate(v.slice(0, 10));

const isStatus = isOneOf<TripStatus>('CONFIRMED', 'UNDER_REVIEW');
const isPhase = isOneOf<TripPhase>('UPCOMING', 'ONGOING', 'PAST');
const isCategory = isOneOf<TripPaymentItem['category']>('FLIGHT', 'STAY', 'EXPERIENCE');
const SCHEDULE: readonly unknown[] = [
  'OUTBOUND_FLIGHT',
  'CHECK_IN',
  'FREE',
  'CHECK_OUT',
  'INBOUND_FLIGHT',
] satisfies TripScheduleType[];

/** 있어야 하는 칸이 약속한 값이 아닐 때. 밖으로는 ApiError 로 바꿔 던진다 */
class Malformed extends Error {}

function need<T>(v: unknown, check: Check<T>): T {
  if (!check(v)) throw new Malformed();
  return v;
}
/** 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다 */
const orNull = <T>(v: unknown, check: Check<T>): T | null => (v == null ? null : need(v, check));
const record = (v: unknown) => need(v, isRecord);
/** 모든 줄을 읽는다. 하나라도 읽지 못하면 실패한다 (여행이나 금액을 조용히 빠뜨리지 않는다) */
const all = <T>(v: unknown, read: (item: unknown) => T): T[] =>
  need(v, (a): a is unknown[] => Array.isArray(a)).map(read);

function readSummary(raw: unknown): TripSummary {
  const v = record(raw);
  return {
    tripId: need(v.tripId, isId),
    orderNo: need(v.orderNo, isText),
    title: need(v.title, isText),
    status: need(v.status, isStatus),
    phase: need(v.phase, isPhase),
    daysUntilDeparture: need(v.daysUntilDeparture, isCount),
    destinationName: orNull(v.destinationName, isText),
    startDate: need(v.startDate, isCalendarDate),
    endDate: need(v.endDate, isCalendarDate),
    nights: need(v.nights, isCount),
    travelerCount: need(v.travelerCount, isCount),
    airlineName: need(v.airlineName, isText),
    hotelName: need(v.hotelName, isText),
    totalAmount: need(v.totalAmount, isCount),
    currency: need(v.currency, isText),
  };
}

function readLeg(raw: unknown): TripLeg {
  const v = record(raw);
  return {
    flightNo: orNull(v.flightNo, isText),
    origin: need(v.origin, isText),
    originName: orNull(v.originName, isText),
    destination: need(v.destination, isText),
    destinationName: orNull(v.destinationName, isText),
    departingAt: need(v.departingAt, isLocalTime),
    arrivingAt: need(v.arrivingAt, isLocalTime),
    durationMinutes: orNull(v.durationMinutes, isCount),
    stops: need(v.stops, isCount),
  };
}

function readFlight(raw: unknown): TripFlight {
  const v = record(raw);
  return {
    airlineName: need(v.airlineName, isText),
    cabinClass: need(v.cabinClass, isText),
    bookingNo: orNull(v.bookingNo, isText),
    outbound: readLeg(v.outbound),
    inbound: v.inbound == null ? null : readLeg(v.inbound),
  };
}

function readStay(raw: unknown): TripStay {
  const v = record(raw);
  return {
    hotelName: need(v.hotelName, isText),
    roomType: orNull(v.roomType, isText),
    address: orNull(v.address, isText),
    latitude: orNull(v.latitude, isNumber),
    longitude: orNull(v.longitude, isNumber),
    breakfastIncluded: need(v.breakfastIncluded, (b): b is boolean => typeof b === 'boolean'),
    checkIn: need(v.checkIn, isCalendarDate),
    checkOut: need(v.checkOut, isCalendarDate),
    nights: need(v.nights, isCount),
    bookingNo: orNull(v.bookingNo, isText),
  };
}

function readDay(raw: unknown): TripDay {
  const v = record(raw);
  return {
    date: need(v.date, isCalendarDate),
    endDate: need(v.endDate, isCalendarDate),
    // 나중에 생긴 종류는 그릴 줄 모르므로 뺀다. 여행 전체를 못 보게 하지 않는다
    items: all(v.items, (item) => item).filter((item): item is TripScheduleType =>
      SCHEDULE.includes(item),
    ),
  };
}

function readPayment(raw: unknown): TripPayment {
  const v = record(raw);
  return {
    totalAmount: need(v.totalAmount, isCount),
    currency: need(v.currency, isText),
    items: all(v.items, (item) => {
      const { category, title, amount } = record(item);
      return {
        category: need(category, isCategory),
        title: need(title, isText),
        amount: need(amount, isCount),
      };
    }),
    cardCompany: need(v.cardCompany, isText),
    cardLast4: need(v.cardLast4, isText),
    paidAt: orNull(v.paidAt, isTime),
  };
}

function readDetail(raw: unknown): TripDetail {
  const v = record(raw);
  const places = record(v.places);
  return {
    summary: readSummary(v.summary),
    flight: readFlight(v.flight),
    stay: readStay(v.stay),
    schedule: all(v.schedule, readDay),
    places: {
      searchId: need(places.searchId, isId),
      versionNo: need(places.versionNo, isId),
      count: need(places.count, isCount),
    },
    payment: readPayment(v.payment),
  };
}

/** 응답을 읽는다. 약속한 모양이 아니면 ApiError */
function readResult<T>(
  res: { data?: { isSuccess?: boolean; result?: unknown }; error?: unknown; response: Response },
  read: (raw: unknown) => T,
): T {
  const result = unwrapResult(res);
  try {
    return read(result);
  } catch (error) {
    if (error instanceof Malformed) throw new ApiError(res.response.status, res.data);
    throw error;
  }
}

/** 내 여행 목록. 없으면 빈 배열이다 */
export async function listTrips(): Promise<MyTrips> {
  const res = await apiClient.GET('/trips');
  return readResult(res, (raw) => {
    const v = record(raw);
    return { upcoming: all(v.upcoming, readSummary), past: all(v.past, readSummary) };
  });
}

/** 여행 한 건의 일정과 결제 요약. 없거나 남의 여행이거나 예약이 끝나지 않았으면 TRIP404_1 */
export async function getTrip(tripId: number): Promise<TripDetail> {
  const res = await apiClient.GET('/trips/{tripId}', { params: { path: { tripId } } });
  return readResult(res, (raw) => {
    const detail = readDetail(raw);
    if (detail.summary.tripId !== tripId) throw new Malformed();
    return detail;
  });
}
