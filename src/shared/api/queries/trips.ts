import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../client';
import { getTrip, listTrips } from '../trips';
import { queryKeys } from './keys';

/** 없는 여행 (없거나 남의 여행이거나 예약이 끝나지 않은 주문) */
export const TRIP_NONE = 'TRIP404_1';

/** 4xx 는 다시 물어도 같다. 연결 문제 · 5xx 만 한 번 더 묻는다 */
const retry = (failures: number, error: unknown) =>
  failures < 1 && !(error instanceof ApiError && error.status < 500);

// 결제가 끝나거나 결제사에서 취소되면 서버에서 바뀌므로 화면을 열 때마다 다시 묻는다. 받아 둔 값은 그동안 보여 준다

/** 내 여행 목록 */
export const useTrips = () =>
  useQuery({ queryKey: queryKeys.tripList, queryFn: listTrips, staleTime: 0, retry });

/** 여행 한 건. tripId 가 null 이면 묻지 않는다 */
export const useTrip = (tripId: number | null) =>
  useQuery({
    queryKey: queryKeys.trip(tripId ?? 0),
    queryFn: () => getTrip(tripId!),
    enabled: tripId !== null,
    staleTime: 0,
    retry,
  });
