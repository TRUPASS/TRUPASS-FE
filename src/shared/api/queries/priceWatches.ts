import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { session } from '@/shared/auth/session';
import {
  cancelPriceWatch,
  getPriceWatches,
  registerPriceWatch,
  type PriceWatch,
} from '../priceWatch';
import { queryKeys } from './keys';

/** 다시 검색하는 중이거나 자동 결제로 넘겼으면 곧 바뀐다. 기다리는 동안에는 하루 한두 번만 바뀐다 */
const SOON_MS = 10_000;
const LATER_MS = 5 * 60_000;

/** 끝나지 않은 조건부 자동 결제. 한 사람에 하나뿐이다 */
export const activeWatch = (watches: readonly PriceWatch[] | undefined) =>
  watches?.find((w) => w.active);

/** 내 조건부 자동 결제. 끝나지 않은 것이 있는 동안에만 다시 묻는다. 로그인하지 않았으면(owner 가 undefined) 묻지 않는다 */
export const usePriceWatches = (owner: number | undefined, { enabled = true } = {}) =>
  useQuery({
    queryKey: queryKeys.priceWatchList(owner ?? 0),
    queryFn: () => getPriceWatches(owner!),
    enabled: enabled && owner !== undefined,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const active = activeWatch(query.state.data);
      if (!active) return false;
      return active.status === 'WATCHING' ? LATER_MS : SOON_MS;
    },
  });

/** 서명한 조건으로 건다. 성공해도 실패해도 목록을 다시 읽는다. 응답을 받지 못했어도 걸렸을 수 있다 */
export function useRegisterPriceWatch(owner: number) {
  const client = useQueryClient();
  return useMutation({
    // 연결이 끊겼으면 나중에 보내려고 미뤄 두지 않는다. 자리를 뜬 뒤에 걸리면 안 된다
    networkMode: 'always',
    mutationFn: ({
      signingRequestId,
      credential,
    }: {
      signingRequestId: string;
      credential: AuthenticationResponseJSON;
    }) => registerPriceWatch(owner, signingRequestId, credential),
    onSettled: () => {
      if (session.get()?.user.userId !== owner) return;
      void client.invalidateQueries({ queryKey: queryKeys.priceWatches });
    },
  });
}

/** 멈춘다. 성공해도 실패해도 목록과 자동 결제를 다시 읽는다. 멈췄는지는 읽은 상태로 판단한다 */
export function useCancelPriceWatch(owner: number) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: (priceWatchId: number) => cancelPriceWatch(owner, priceWatchId),
    onSettled: async () => {
      if (session.get()?.user.userId !== owner) return;
      void client.invalidateQueries({ queryKey: queryKeys.autoPayments });
      // 다시 읽을 때까지 기다려, 멈춘 뒤에 [멈추기]가 다시 눌리지 않게 한다
      await client.invalidateQueries({ queryKey: queryKeys.priceWatches });
    },
  });
}
