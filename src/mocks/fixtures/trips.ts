// Mock 내 여행. 백엔드(TripService · TripSchedule · CheckoutTripService)와 같은 규칙으로 끝난 주문에서 만든다.
// 여행 내용은 주문할 때 복사해 둔 값이라, 검색에서 조합을 바꿔도 달라지지 않는다. 오늘은 한국 날짜로 본다.
import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import { checkoutProgressOf, type MockCheckout } from './checkout';
import { choosableFlightsOf } from './offers';
import type { MockSearch } from './search';

type Leg = Schemas['TripFlightLeg'];
type Day = Schemas['TripDay'];

/** 주문할 때 복사해 두는 여행 내용 */
export interface MockTrip {
  destinationName: string | null;
  travelerCount: number;
  flight: Schemas['TripFlight'];
  stay: Schemas['TripStay'];
  cardCompany: string;
  cardLast4: string;
  /** 추천 장소를 셀 때 같은 숙소인지 본다 */
  stayOfferId: number;
}

const AIRPORTS: Record<string, string> = { ICN: '인천', GMP: '김포', NRT: '나리타', HND: '하네다' };

function legOf(leg: Schemas['FlightLeg']): Leg {
  return {
    flightNo: leg.flightNo,
    origin: leg.origin,
    originName: AIRPORTS[leg.origin] ?? null,
    destination: leg.destination,
    destinationName: AIRPORTS[leg.destination] ?? null,
    departingAt: leg.departingAt,
    arrivingAt: leg.arrivingAt,
    durationMinutes: leg.durationMinutes ?? null,
    stops: leg.stops,
  };
}

/**
 * 지금 고른 조합의 여행 내용. 목 검색 결과의 날짜는 정해져 있어, 출발일이 지났으면 같은 일정을
 * 4주씩 뒤로 옮긴다 (결제한 여행이 곧바로 지난 여행이 되지 않게. 요일은 그대로다)
 */
export function tripOf(
  search: MockSearch,
  c: Schemas['Combination'],
  card: { cardCompany: string; cardLast4: string },
  now: number,
): MockTrip {
  const flight = choosableFlightsOf(search).find(
    (f) => f.flightOfferId === c.flight.flightOfferId,
  )!;
  const stay = [...flight.stays, ...(flight.moreStays ?? [])].find(
    (s) => s.stayOfferId === c.stay.stayOfferId,
  )!;
  const late = daysBetween(flight.outbound.departingAt.slice(0, 10), seoulDate(now));
  const shift = late < 0 ? 0 : (Math.floor(late / 28) + 1) * 28;
  const moved = (leg: Leg): Leg => ({
    ...leg,
    departingAt: plusDays(leg.departingAt.slice(0, 10), shift) + leg.departingAt.slice(10),
    arrivingAt: plusDays(leg.arrivingAt.slice(0, 10), shift) + leg.arrivingAt.slice(10),
  });
  return {
    destinationName: '도쿄',
    travelerCount: c.flight.passengerCount,
    flight: {
      airlineName: c.flight.airlineName,
      cabinClass: c.flight.cabinClass,
      bookingNo: 'MRA-000417',
      outbound: moved(legOf(flight.outbound)),
      inbound: flight.inbound ? moved(legOf(flight.inbound)) : null,
    },
    stay: {
      hotelName: c.stay.hotelName,
      roomType: c.stay.roomType ?? null,
      address: c.stay.address ?? null,
      latitude: c.stay.latitude ?? null,
      longitude: c.stay.longitude ?? null,
      breakfastIncluded: c.stay.breakfastIncluded,
      checkIn: plusDays(stay.checkIn, shift),
      checkOut: plusDays(stay.checkOut, shift),
      nights: c.stay.nights,
      bookingNo: 'MRB-000417',
    },
    cardCompany: card.cardCompany,
    cardLast4: card.cardLast4,
    stayOfferId: c.stay.stayOfferId,
  };
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
export const plusDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/** 확인 중이어도 예약이 끝난 적이 있는 주문: 완료된 뒤 결제가 결제사에서 취소됐거나, 예약 취소를 끝내지 못했다 */
const AFTER_BOOKING: readonly (string | null | undefined)[] = ['CHECKOUT409_6', 'CHECKOUT500_3'];

/** 예약이 끝난 주문이면 여행의 상태. 아니면 null */
function bookedAs(order: MockCheckout, now: number): Schemas['TripStatus'] | null {
  const { status, failureCode } = checkoutProgressOf(order, now);
  if (status === 'COMPLETED') return 'CONFIRMED';
  if (status === 'CANCELLING' || status === 'CANCELLED') return status;
  const review = status === 'NEEDS_MANUAL_REVIEW' && AFTER_BOOKING.includes(failureCode);
  return review ? 'UNDER_REVIEW' : null;
}

/** 출발 전날(한국 날짜)까지 취소할 수 있다 */
export const departed = (order: MockCheckout, now: number) =>
  !order.trip || seoulDate(now) >= order.trip.flight.outbound.departingAt.slice(0, 10);

/** 주문번호: TP-승인한 한국 날짜-주문 번호(네 자리 이상) */
export const orderNoOf = (order: MockCheckout) =>
  `TP-${seoulDate(order.approvedAt ?? order.createdAt).replaceAll('-', '')}-${String(order.checkoutId).padStart(4, '0')}`;

/** 여행 한 건 요약. 예약이 끝나지 않은 주문이면 null */
export function tripSummaryOf(order: MockCheckout, now: number): Schemas['TripSummary'] | null {
  const status = bookedAs(order, now);
  if (!status || !order.trip) return null;
  const { flight, stay, destinationName, travelerCount } = order.trip;
  const startDate = flight.outbound.departingAt.slice(0, 10);
  const endDate = flight.inbound ? flight.inbound.arrivingAt.slice(0, 10) : stay.checkOut;
  const today = seoulDate(now);
  return {
    tripId: order.checkoutId,
    orderNo: orderNoOf(order),
    title: `${destinationName ?? stay.hotelName} ${stay.nights}박 ${daysBetween(startDate, endDate) + 1}일`,
    status,
    phase: today < startDate ? 'UPCOMING' : today > endDate ? 'PAST' : 'ONGOING',
    daysUntilDeparture: Math.max(0, daysBetween(today, startDate)),
    destinationName,
    startDate,
    endDate,
    nights: stay.nights,
    travelerCount,
    airlineName: flight.airlineName,
    hotelName: stay.hotelName,
    totalAmount: order.totalAmount,
    currency: order.currency,
  };
}

/** 내 여행 목록: 다가오는 여행은 출발이 빠른 순, 지난 여행은 최근 순, 취소한 여행은 날짜와 상관없이 나중에 취소한 순 */
export function myTripsOf(orders: MockCheckout[], now: number): Schemas['MyTrips'] {
  const booked = orders.map((o) => tripSummaryOf(o, now)).filter((t) => t !== null);
  const trips = booked.filter((t) => t.status !== 'CANCELLED');
  const cancelledAt = (t: Schemas['TripSummary']) =>
    orders.find((o) => o.checkoutId === t.tripId)?.cancellation?.requestedAt ?? 0;
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    upcoming: trips
      .filter((t) => t.phase !== 'PAST')
      .sort((a, b) => order(a.startDate, b.startDate) || a.tripId - b.tripId),
    past: trips
      .filter((t) => t.phase === 'PAST')
      .sort((a, b) => order(b.endDate, a.endDate) || b.tripId - a.tripId),
    cancelled: booked
      .filter((t) => t.status === 'CANCELLED')
      .sort((a, b) => cancelledAt(b) - cancelledAt(a)),
  };
}

/** 날짜별 일정: 가는 편 → 체크인 → 자유 일정(이어진 날을 하나로) → 체크아웃 → 오는 편 */
function scheduleOf({ flight, stay }: MockTrip): Day[] {
  const days = new Map<string, Day>();
  const add = (date: string, item: Day['items'][number], endDate = date) => {
    const day = days.get(date) ?? { date, endDate, items: [] };
    day.items.push(item);
    days.set(date, { ...day, endDate });
  };
  add(flight.outbound.departingAt.slice(0, 10), 'OUTBOUND_FLIGHT');
  add(stay.checkIn, 'CHECK_IN');
  if (stay.nights > 1) add(plusDays(stay.checkIn, 1), 'FREE', plusDays(stay.checkOut, -1));
  add(stay.checkOut, 'CHECK_OUT');
  if (flight.inbound) add(flight.inbound.departingAt.slice(0, 10), 'INBOUND_FLIGHT');
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** 여행 상세. 예약이 끝나지 않은 주문이면 null */
export function tripDetailOf(
  order: MockCheckout,
  now: number,
  recommendation: Schemas['PlaceRecommendation'] | undefined,
): Schemas['TripDetail'] | null {
  const summary = tripSummaryOf(order, now);
  if (!summary || !order.trip) return null;
  const { flight, stay, cardCompany, cardLast4, stayOfferId } = order.trip;
  const sameStay = recommendation?.hotel.stayOfferId === stayOfferId;
  const { cancelledAt, refundedAmount } = checkoutProgressOf(order, now).cancellation ?? {};
  return {
    summary,
    flight,
    stay,
    schedule: scheduleOf(order.trip),
    places: {
      searchId: order.searchId,
      versionNo: order.versionNo,
      count: sameStay ? recommendation.placeCount : 0,
    },
    payment: {
      totalAmount: order.totalAmount,
      currency: order.currency,
      items: order.items.map(({ category, title, amount }) => ({ category, title, amount })),
      cardCompany,
      cardLast4,
      paidAt: order.approvedAt === undefined ? null : new Date(order.approvedAt).toISOString(),
    },
    cancellable: summary.status === 'CONFIRMED' && !departed(order, now),
    cancellation:
      cancelledAt && typeof refundedAmount === 'number'
        ? { cancelledAt, refundedAmount, feeAmount: order.totalAmount - refundedAmount }
        : null,
  };
}
