// Mock 일정 공유 링크 (백엔드 TripShareService). 항공편 · 숙소 · 날짜만 준다. 예약번호 · 인원 · 금액 · 카드는 넣지 않는다.
import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import type { MockCheckout } from './checkout';
import { plusDays, tripDetailOf, tripSummaryOf } from './trips';

/** 여행이 끝난 뒤 링크가 열려 있는 날 */
const DAYS_AFTER_END = 7;

/** 링크를 열어 둘 수 있는 여행이면 열리는 마지막 날(한국 날짜), 아니면 null. 확정된 여행만 된다 */
export function shareUntil(order: MockCheckout, now: number): string | null {
  const summary = tripSummaryOf(order, now);
  if (summary?.status !== 'CONFIRMED') return null;
  const last = plusDays(summary.endDate, DAYS_AFTER_END);
  return seoulDate(now) <= last ? last : null;
}

/** 지금 열려 있는 링크 */
export function shareLinkOf(order: MockCheckout, now: number): Schemas['TripShareLink'] | null {
  const openUntil = shareUntil(order, now);
  return order.shareToken && openUntil ? { token: order.shareToken, openUntil } : null;
}

/** 링크로 본 일정. 닫혔으면 null */
export function sharedTripOf(
  order: MockCheckout | undefined,
  now: number,
): Schemas['SharedTrip'] | null {
  const trip = order && shareLinkOf(order, now) ? tripDetailOf(order, now, undefined) : null;
  if (!trip) return null;
  const { title, destinationName, startDate, endDate, nights } = trip.summary;
  const { airlineName, outbound, inbound } = trip.flight;
  const { hotelName, address, latitude, longitude, checkIn, checkOut } = trip.stay;
  return {
    // 목 예약은 모두 테스트 예약이다
    testBooking: true,
    title,
    destinationName,
    startDate,
    endDate,
    nights,
    flight: { airlineName, outbound, inbound },
    stay: { hotelName, address, latitude, longitude, checkIn, checkOut },
    schedule: trip.schedule,
  };
}
