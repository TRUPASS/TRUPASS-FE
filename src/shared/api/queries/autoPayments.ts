import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelAutoPayment,
  getMyAutoPayment,
  getSearchAutoPayment,
  type AutoPaymentState,
  type MyAutoPayment,
} from '../autoPayment';
import { session } from '@/shared/auth/session';
import { queryKeys } from './keys';
import { retryOnce, type SearchKey } from './searches';

/**
 * 내 자동 결제. 로그인하지 않았으면(owner 가 undefined) 묻지 않는다.
 * 조회하지 못했으면 자동 결제를 숨기면 되므로 다시 시도하지 않고, 쓰는 쪽도 오류를 보이지 않는다.
 * every 를 주면 그 간격(ms)으로 다시 묻고, 탭이 다시 보일 때도 묻는다.
 */
export const useMyAutoPayment = (
  owner: number | undefined,
  every?: (mine: MyAutoPayment | undefined) => number | false,
) =>
  useQuery({
    queryKey: queryKeys.myAutoPayment(owner ?? 0),
    queryFn: () => getMyAutoPayment(owner!),
    enabled: owner !== undefined,
    staleTime: 0,
    retry: false,
    ...(every && {
      refetchOnWindowFocus: true,
      refetchInterval: (query: { state: { data: MyAutoPayment | undefined } }) =>
        every(query.state.data),
    }),
  });

/** 자동 결제 화면을 보여 줘도 되는가. 서버가 열었다고 답했을 때만 true 다 (처음 묻는 중이거나 실패했으면 숨기고, 다시 묻는 동안에는 마지막 답을 쓴다) */
export function useAutoPaymentOpen(owner: number | undefined): boolean {
  const mine = useMyAutoPayment(owner);
  return mine.isSuccess && mine.data.available;
}

/**
 * 이 검색의 자동 결제. every 는 받은 상태와 마지막 실패를 보고 다시 물을 간격(ms)을 정한다. false 면 그만 묻는다.
 * 가려진 탭에서는 묻지 않으므로, 탭이 다시 보이면 바로 묻는다.
 */
export const useSearchAutoPayment = (
  owner: number | undefined,
  { searchId, versionNo }: SearchKey,
  every: (state: AutoPaymentState | undefined, error: Error | null) => number | false,
) =>
  useQuery({
    queryKey: queryKeys.searchAutoPayment(owner ?? 0, searchId, versionNo),
    queryFn: () => getSearchAutoPayment(owner!, { searchId, versionNo }),
    enabled: owner !== undefined,
    staleTime: 0,
    retry: retryOnce,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => every(query.state.data, query.state.error),
  });

/**
 * 자동 결제 멈추기. 서버가 준 상태를 그대로 넣고, 실패했거나 응답을 받지 못했으면 상태를 다시 읽는다.
 * 멈췄는지는 이 요청의 성공이 아니라 읽은 상태(status)로 판단한다.
 */
export function useStopAutoPayment(owner: number | undefined, { searchId, versionNo }: SearchKey) {
  const client = useQueryClient();
  return useMutation({
    // 응답을 기다리는 사이 계정이나 검색이 바뀌면 아래 콜백은 바뀐 값으로 불린다. 보낼 때의 값을 적어 두고 그것만 쓴다
    onMutate: () => ({
      owner,
      stateKey: queryKeys.searchAutoPayment(owner ?? 0, searchId, versionNo),
    }),
    mutationFn: (autoPaymentId: number) => cancelAutoPayment(owner!, autoPaymentId),
    // 연결이 끊겼으면 나중에 보내려고 미뤄 두지 않고 바로 알린다
    networkMode: 'always',
    onSuccess: async (state, _autoPaymentId, sent) => {
      const changed = () => sent.owner !== session.get()?.user.userId;
      if (sent.owner === undefined || changed()) return;
      // 먼저 보낸 조회가 늦게 와서 멈추기 전의 상태로 덮지 않게 한다
      await client.cancelQueries({ queryKey: sent.stateKey });
      if (changed()) return;
      client.setQueryData(sent.stateKey, state);
      void client.invalidateQueries({ queryKey: queryKeys.myAutoPayment(sent.owner) });
    },
    onError: () => void client.invalidateQueries({ queryKey: queryKeys.autoPayments }),
  });
}
