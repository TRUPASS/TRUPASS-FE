import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { session } from '@/shared/auth/session';
import { ApiError } from '../client';
import { getSharedTrip, getTripShare, type TripShareLink } from '../tripShare';
import { queryKeys } from './keys';
import { retryTrip } from './trips';

/** 공유가 끝났거나 없는 링크 (끊음 · 취소 · 기간 지남을 구분하지 않는다) */
const SHARE_NONE = 'TRIP404_2';

/** 지금 열려 있는 공유 링크. 창을 열 때마다 새로 묻고, 닫으면 묻던 것을 그만두고 받아 둔 token 을 버린다 */
export const useTripShare = (tripId: number, owner: number) =>
  useQuery({
    queryKey: queryKeys.tripShare(owner, tripId),
    queryFn: ({ signal }) => getTripShare(tripId, owner, signal),
    staleTime: 0,
    gcTime: 0,
    retry: retryTrip,
  });

/** 만들거나 끊은 결과를 받아 둔 값에 반영한다 */
export function useEditTripShare(tripId: number, owner: number) {
  const client = useQueryClient();
  return {
    /** 지금 링크를 이것으로 바꾼다. 그사이 다른 사람으로 바뀌었으면 넣지 않는다 */
    put: useCallback(
      async (link: TripShareLink | null) => {
        const queryKey = queryKeys.tripShare(owner, tripId);
        // 만들거나 끊기 전에 읽기 시작한 옛 상태가 나중에 돌아와 덮지 않게 한다
        await client.cancelQueries({ queryKey });
        if (session.get()?.user.userId === owner) client.setQueryData(queryKey, link);
      },
      [client, owner, tripId],
    ),
    /** 서버에 있는 링크를 다시 읽는다 */
    reload: useCallback(
      () => client.invalidateQueries({ queryKey: queryKeys.tripShare(owner, tripId) }),
      [client, owner, tripId],
    ),
  };
}

/**
 * 공유받은 일정. 주인이 언제든 끊을 수 있어, 화면으로 돌아올 때마다 다시 묻는다.
 * 공유가 끝났거나 없으면 null 이다. 오류로 두면 다음 조회가 연결 문제로 실패했을 때 앞서 받은 일정이 다시 보인다
 */
export const useSharedTrip = (token: string) =>
  useQuery({
    queryKey: queryKeys.sharedTrip(token),
    queryFn: async ({ signal }) => {
      try {
        return await getSharedTrip(token, signal);
      } catch (error) {
        if (error instanceof ApiError && error.code === SHARE_NONE) return null;
        throw error;
      }
    },
    staleTime: 0,
    gcTime: 0,
    retry: retryTrip,
    refetchOnWindowFocus: true,
  });
