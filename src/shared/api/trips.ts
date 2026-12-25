// 내 여행 (백엔드 TripController). 로그인이 필요하다. 예약이 끝난 주문만 나오고, 여행 ID 는 주문 ID(checkoutId)와 같다.
// 값은 주문할 때의 것이라 검색에서 조합을 바꿔도 달라지지 않는다. 금액은 서버 값을 그대로 쓰고 더하거나 빼지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { ApiError, apiClient, type Schemas } from './client';
import {
  all,
  isCount,
  isId,
  isNumber,
  isOneOf,
  isText,
  isTime,
  Malformed,
  need,
  orNull,
  readFile,
  readResult,
  record,
  type Check,
} from './read';

/** UNKNOWN: 나중에 생긴 상태라 모른다. 확정됐다고도 취소됐다고도 하지 않는다 */
export type TripStatus = Schemas['TripStatus'] | 'UNKNOWN';
export type TripPhase = Schemas['TripPhase'];
export type TripScheduleType = Schemas['TripScheduleType'];
export type TripDay = Schemas['TripDay'];
export type TripPlaces = Schemas['TripPlaces'];
/** category: 나중에 생긴 종류면 null */
export type TripPaymentItem = Filled<Schemas['TripPaymentItem'], 'category'>;
export type TripCancellation = Schemas['TripCancellation'];

/** 값이 없으면 null 인 칸. 키가 빠져 와도 null 로 읽는다 */
type Filled<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> | null };

export type TripSummary = Omit<Filled<Schemas['TripSummary'], 'destinationName'>, 'status'> & {
  status: TripStatus;
};
export type TripLeg = Filled<
  Schemas['TripFlightLeg'],
  'flightNo' | 'originName' | 'destinationName' | 'durationMinutes'
>;
export type TripStay = Filled<
  Schemas['TripStay'],
  'roomType' | 'address' | 'latitude' | 'longitude' | 'bookingNo'
>;
export type TripPayment = Omit<Filled<Schemas['TripPayment'], 'paidAt'>, 'items'> & {
  items: TripPaymentItem[];
};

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
  /** 취소한 여행. 날짜와 관계없이 최근에 취소한 순 */
  cancelled: TripSummary[];
}

export interface TripDetail {
  summary: TripSummary;
  flight: TripFlight;
  stay: TripStay;
  /** 날짜별 일정의 종류. 자세한 값은 flight · stay · places 에서 읽는다 */
  schedule: TripDay[];
  places: TripPlaces;
  payment: TripPayment;
  /** 지금 예약을 취소할 수 있다 */
  cancellable: boolean;
  /** 취소와 환불의 결과. 취소가 끝난 여행에만 있다 */
  cancellation: TripCancellation | null;
}

/** 공항 현지 시각 "2026-11-10T09:05:00". 시간대가 붙어 있지 않다 */
const isLocalTime: Check<string> = (v): v is string =>
  isText(v) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && isCalendarDate(v.slice(0, 10));

const isStatus = isOneOf<TripStatus>('CONFIRMED', 'UNDER_REVIEW', 'CANCELLING', 'CANCELLED');
const isPhase = isOneOf<TripPhase>('UPCOMING', 'ONGOING', 'PAST');
const isCategory = isOneOf<Schemas['OfferCategory']>('FLIGHT', 'STAY', 'EXPERIENCE');
const SCHEDULE: readonly unknown[] = [
  'OUTBOUND_FLIGHT',
  'CHECK_IN',
  'FREE',
  'CHECK_OUT',
  'INBOUND_FLIGHT',
] satisfies TripScheduleType[];

function readSummary(raw: unknown): TripSummary {
  const v = record(raw);
  return {
    tripId: need(v.tripId, isId),
    orderNo: need(v.orderNo, isText),
    title: need(v.title, isText),
    status: isStatus(need(v.status, isText)) ? (v.status as TripStatus) : 'UNKNOWN',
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

export function readLeg(raw: unknown): TripLeg {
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

export function readDay(raw: unknown): TripDay {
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
        category: isCategory(category) ? category : null,
        title: need(title, isText),
        amount: need(amount, isCount),
      };
    }),
    cardCompany: need(v.cardCompany, isText),
    cardLast4: need(v.cardLast4, isText),
    paidAt: orNull(v.paidAt, isTime),
  };
}

function readCancellation(raw: unknown): TripCancellation {
  const v = record(raw);
  return {
    cancelledAt: need(v.cancelledAt, isTime),
    refundedAmount: need(v.refundedAmount, isCount),
    feeAmount: need(v.feeAmount, isCount),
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
    // 취소할 수 있다고 분명히 답했을 때만 취소 버튼을 둔다
    cancellable: v.cancellable === true,
    cancellation: v.cancellation == null ? null : readCancellation(v.cancellation),
  };
}

/** 내 여행 목록. 없으면 빈 배열이다 */
export async function listTrips(): Promise<MyTrips> {
  const res = await apiClient.GET('/trips');
  return readResult(res, (raw) => {
    const v = record(raw);
    return {
      upcoming: all(v.upcoming, readSummary),
      past: all(v.past, readSummary),
      // 예약 취소가 생기기 전의 서버는 이 칸을 주지 않는다. 그때는 취소한 여행도 없다
      cancelled: v.cancelled === undefined ? [] : all(v.cancelled, readSummary),
    };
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

/** 캘린더 파일의 처음과 끝. 다른 본문이거나 받다 끊긴 파일이면 캘린더 앱이 열지 못한다 */
const CALENDAR = /^BEGIN:VCALENDAR\r?\n[^]*\nEND:VCALENDAR\s*$/;

/**
 * 여행 일정 캘린더 파일(.ics). 버튼을 누른 사람(owner)의 토큰으로만 보낸다.
 * 취소했거나 취소하는 중이거나 확인 중인 여행이면 TRIP409_1
 */
export async function getTripCalendar(tripId: number, owner: number): Promise<Blob> {
  const res = await apiClient.GET('/trips/{tripId}/calendar', {
    params: { path: { tripId } },
    parseAs: 'blob',
    fetch: authFetchAs(owner),
  });
  const file = readFile(res, 'text/calendar');
  if (!CALENDAR.test(await file.text())) throw new ApiError(res.response.status, undefined);
  return file;
}
