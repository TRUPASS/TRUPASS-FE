// 여행 일정 공유 링크 (백엔드 TripShareController). 링크를 아는 사람은 로그인하지 않고 항공편 · 숙소 · 날짜를 본다.
// token 이 곧 열쇠다. 저장소 · 로그 · 분석에 남기지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { ApiError, apiClient, unwrap, type Schemas } from './client';
import { all, isCount, isNumber, isText, need, orNull, readResult, record } from './read';
import { readDay, readLeg, type TripDay, type TripLeg } from './trips';

export type TripShareLink = Schemas['TripShareLink'];

/** 공유받은 일정. 여행자 이름 · 인원 · 예약번호 · 금액은 오지 않는다 */
export interface SharedTrip {
  /** 실제 예약이 아니다. 탑승 · 투숙에 쓸 수 없다고 알린다 */
  testBooking: boolean;
  title: string;
  destinationName: string | null;
  startDate: string;
  endDate: string;
  nights: number;
  flight: { airlineName: string; outbound: TripLeg; /** 편도면 null */ inbound: TripLeg | null };
  stay: {
    hotelName: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    checkIn: string;
    checkOut: string;
  };
  schedule: TripDay[];
}

function readLink(raw: unknown): TripShareLink {
  const v = record(raw);
  return { token: need(v.token, isText), openUntil: need(v.openUntil, isCalendarDate) };
}

function readSharedTrip(raw: unknown): SharedTrip {
  const v = record(raw);
  const flight = record(v.flight);
  const stay = record(v.stay);
  return {
    // 실제 예약이라고 분명히 답했을 때만 테스트 안내를 뺀다
    testBooking: v.testBooking !== false,
    title: need(v.title, isText),
    destinationName: orNull(v.destinationName, isText),
    startDate: need(v.startDate, isCalendarDate),
    endDate: need(v.endDate, isCalendarDate),
    nights: need(v.nights, isCount),
    flight: {
      airlineName: need(flight.airlineName, isText),
      outbound: readLeg(flight.outbound),
      inbound: flight.inbound == null ? null : readLeg(flight.inbound),
    },
    stay: {
      hotelName: need(stay.hotelName, isText),
      address: orNull(stay.address, isText),
      latitude: orNull(stay.latitude, isNumber),
      longitude: orNull(stay.longitude, isNumber),
      checkIn: need(stay.checkIn, isCalendarDate),
      checkOut: need(stay.checkOut, isCalendarDate),
    },
    schedule: all(v.schedule, readDay),
  };
}

// 링크를 보고 만들고 끊는 것은 창을 연 사람(owner)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 AccountChangedError 다
const mine = (tripId: number, owner: number) => ({
  params: { path: { tripId } },
  fetch: authFetchAs(owner),
});

/** 지금 열려 있는 링크. 만들지 않았거나 닫혔으면 null */
export async function getTripShare(
  tripId: number,
  owner: number,
  signal?: AbortSignal,
): Promise<TripShareLink | null> {
  const res = await apiClient.GET('/trips/{tripId}/share', { ...mine(tripId, owner), signal });
  return readResult(res, (raw) => {
    const { link } = record(raw);
    return link == null ? null : readLink(link);
  });
}

/** 링크를 만든다. 이미 있으면 같은 링크가 온다. 확정된 여행이 아니거나 끝난 지 오래됐으면 TRIP409_2 */
export async function createTripShare(tripId: number, owner: number): Promise<TripShareLink> {
  const res = await apiClient.POST('/trips/{tripId}/share', mine(tripId, owner));
  return readResult(res, readLink);
}

/** 공유를 끊는다. 이미 보낸 링크가 바로 닫힌다. 링크가 없어도 성공이다 */
export async function revokeTripShare(tripId: number, owner: number): Promise<void> {
  const res = await apiClient.DELETE('/trips/{tripId}/share', mine(tripId, owner));
  // 이 응답에는 result 가 없다. 성공 여부만 본다
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}

/**
 * 공유받은 일정. 로그인해 있어도 토큰을 붙이지 않는다(authFetch 의 OPEN_PATH).
 * 없는 링크 · 끊은 링크 · 취소한 여행 · 기간이 지난 링크는 모두 TRIP404_2 다
 */
export async function getSharedTrip(token: string, signal?: AbortSignal): Promise<SharedTrip> {
  const res = await apiClient.GET('/shared-trips/{token}', { params: { path: { token } }, signal });
  return readResult(res, readSharedTrip);
}
