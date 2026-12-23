import { queryOptions, useQuery } from '@tanstack/react-query';
import { ApiError } from '../client';
import { getTrip, listTrips, type MyTrips, type TripStatus, type TripSummary } from '../trips';
import { queryKeys } from './keys';

/** 없는 여행 (없거나 남의 여행이거나 예약이 끝나지 않은 주문) */
export const TRIP_NONE = 'TRIP404_1';

/** 4xx 는 다시 물어도 같다. 연결 문제 · 5xx 만 한 번 더 묻는다 */
export const retryTrip = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ApiError && error.status < 500);

// 결제가 끝나거나 결제사에서 취소되면 서버에서 바뀌므로 화면을 열 때마다 다시 묻는다. 받아 둔 값은 그동안 보여 준다
const listOptions = queryOptions({
  queryKey: queryKeys.tripList,
  queryFn: listTrips,
  staleTime: 0,
  retry: retryTrip,
});
const tripOptions = (tripId: number) =>
  queryOptions({
    queryKey: queryKeys.trip(tripId),
    queryFn: () => getTrip(tripId),
    staleTime: 0,
    retry: retryTrip,
  });

/** 내 여행 목록 */
export const useTrips = () => useQuery(listOptions);

/** 여행 한 건. tripId 가 null 이면 묻지 않는다 */
export const useTrip = (tripId: number | null) =>
  useQuery({ ...tripOptions(tripId ?? 0), enabled: tripId !== null });

/** 다가오는 여행 · 지난 여행 · 취소한 여행을 모두 */
export const allTrips = ({ upcoming, past, cancelled }: MyTrips): TripSummary[] => [
  ...upcoming,
  ...past,
  ...cancelled,
];

/** 서버에서 다른 상태로 돌아가지 않는 상태. 취소하는 중은 판매자가 거절하면 확정으로 돌아간다 */
const FINAL: readonly TripStatus[] = ['UNDER_REVIEW', 'CANCELLED'];

/**
 * 이 여행의 요약. 목록과 상세 가운데 받아 둔 것만 보고 새로 묻지 않는다. 상태 · 남은 날 · 여행 중인지는 나중에 받은 쪽을 따른다.
 * 확인 중 · 취소됨은 다른 상태로 돌아가지 않는다. 늦게 도착한 옛 응답이 덮지 않도록, 받은 순서와 관계없이
 * 한쪽이라도 그렇게 답했으면 그 상태로 본다.
 */
export function useTripSummary(tripId: number): TripSummary | undefined {
  const list = useQuery({ ...listOptions, enabled: false });
  const detail = useQuery({ ...tripOptions(tripId), enabled: false });
  const listed = list.data && allTrips(list.data).find((t) => t.tripId === tripId);
  const own = detail.data?.summary;
  if (!listed || !own) return listed ?? own;
  const [newer, older] = detail.dataUpdatedAt >= list.dataUpdatedAt ? [own, listed] : [listed, own];
  const final = [newer, older].find((s) => FINAL.includes(s.status));
  return final ? { ...newer, status: final.status } : newer;
}
