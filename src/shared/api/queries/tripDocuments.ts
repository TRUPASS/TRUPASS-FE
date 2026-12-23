import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';
import { getTripDocuments, type TripDocuments, type TripMail } from '../tripDocuments';
import { queryKeys } from './keys';
import { retryTrip } from './trips';

/** 메일을 보내는 중(PENDING)이면 이 간격으로 다시 읽고, 이만큼 지나도 그대로면 멈춘다 */
export const MAIL_POLL_MS = 5_000;
export const MAIL_WATCH_MS = 60_000;

const sending = (docs: TripDocuments | undefined) => docs?.mail?.status === 'PENDING';

/**
 * 여행 문서함. 메일을 보내는 중이면 결과가 나올 때까지 다시 읽는다. 화면을 떠나면 멈춘다.
 * late: 1분을 지켜봐도 아직 보내는 중이라 다시 읽기를 멈췄다. 새 메일을 요청하면 처음부터 다시 센다.
 * cancelled: 취소한 여행인가. 취소하기 전에 받은 문서함은 쓰지 않고 새로 읽는다.
 */
export function useTripDocuments(tripId: number, cancelled: boolean) {
  /** 지켜보다 그만둔 메일 */
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  const mailKey = (docs: TripDocuments | undefined) =>
    sending(docs) ? `${tripId} ${docs?.mail?.requestedAt}` : null;
  const query = useQuery<TripDocuments>({
    queryKey: queryKeys.tripDocuments(tripId, cancelled),
    queryFn: () => getTripDocuments(tripId),
    // 메일 상태는 서버에서 바뀐다. 화면을 열 때마다 다시 묻고, 받아 둔 값은 그동안 보여 준다
    staleTime: 0,
    retry: retryTrip,
    refetchInterval: ({ state }) =>
      sending(state.data) && mailKey(state.data) !== gaveUp ? MAIL_POLL_MS : false,
    // 다른 탭에 있는 동안은 다시 읽지 않는다. 돌아왔을 때 아직 보내는 중이면 한 번 읽는다
    refetchOnWindowFocus: ({ state }) => sending(state.data),
  });
  const watching = mailKey(query.data);
  useEffect(() => {
    if (watching === null) return;
    const timer = window.setTimeout(() => setGaveUp(watching), MAIL_WATCH_MS);
    return () => window.clearTimeout(timer);
  }, [watching]);
  // 서버가 문서를 주지 않으면 예약이 확인 중으로 바뀐 것이다. 여행을 다시 읽어 확정으로 보이던 화면을 맞춘다
  const client = useQueryClient();
  const held = query.data?.held;
  useEffect(() => {
    if (!held) return;
    void client.invalidateQueries({ queryKey: queryKeys.tripList });
    void client.invalidateQueries({ queryKey: queryKeys.trip(tripId) });
  }, [held, client, tripId]);
  return { query, late: watching !== null && watching === gaveUp };
}

/** 문서함에서 한 일을 받아 둔 값에 반영한다 */
export function useEditTripDocuments(tripId: number, cancelled: boolean) {
  const client = useQueryClient();
  return {
    /** 다시 보낸 메일의 상태로 바꾼다. 그사이 다른 사람으로 바뀌었으면 넣지 않는다 */
    putMail: useCallback(
      async (owner: number, mail: TripMail) => {
        const queryKey = queryKeys.tripDocuments(tripId, cancelled);
        if (session.get()?.user.userId !== owner) return;
        // 요청하기 전에 읽기 시작한 옛 상태가 나중에 돌아와 덮지 않게 한다
        await client.cancelQueries({ queryKey });
        // 멈추기를 기다리는 사이 계정이 바뀌었을 수 있다
        if (session.get()?.user.userId !== owner) return;
        client.setQueryData<TripDocuments>(queryKey, (prev) => prev && { ...prev, mail });
      },
      [client, tripId, cancelled],
    ),
    /** 문서함만 다시 읽는다 */
    reload: useCallback(
      () => client.invalidateQueries({ queryKey: queryKeys.tripDocuments(tripId, cancelled) }),
      [client, tripId, cancelled],
    ),
  };
}

/** 이 화면이 아는 예약 상태가 낡았다. 내 여행(목록 · 상세 · 문서함)과 결제 내역을 다시 읽어 화면을 맞춘다 */
export function useReloadTrips() {
  const client = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        [queryKeys.trips, queryKeys.payments].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
    [client],
  );
}
