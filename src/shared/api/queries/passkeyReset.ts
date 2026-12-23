import { useQuery, useQueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';
import { getPasskeyReset, type PasskeyReset } from '../passkeyReset';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** 다음에 다시 물을 때까지(ms). 끝낼 수 있게 되는 때와 기한이 지나는 때에, 늦어도 10분마다 묻는다. 기기의 시계가 빨라도 자주 묻지 않는다 */
export function nextAsk(reset: PasskeyReset | undefined, now: number): number | false {
  if (reset?.status !== 'WAITING' && reset?.status !== 'READY') return false;
  const left = Date.parse(reset.status === 'WAITING' ? reset.availableAt : reset.expiresAt) - now;
  return Math.min(Math.max(left + SECOND, 10 * SECOND), 10 * MINUTE);
}

/** 내 패스키 초기화 요청의 상태. owner(화면을 연 사람)가 없으면 묻지 않는다 */
export const usePasskeyReset = (owner: number | undefined) =>
  useQuery({
    queryKey: queryKeys.passkeyReset(owner ?? 0),
    queryFn: () => getPasskeyReset(owner!),
    enabled: owner !== undefined,
    staleTime: 0,
    retry: retryOnce,
    refetchInterval: ({ state }) => nextAsk(state.data, Date.now()),
    // 다른 기기나 탭에서 취소했을 수 있다
    refetchOnWindowFocus: true,
  });

/** 초기화가 바꾸는 것: 패스키(초기화 상태도 이 아래에 있다) · 카드 · 결제 권한. 요청하거나 끝내면 알림도 생긴다 */
const CHANGED = [
  queryKeys.passkeys,
  queryKeys.paymentMethods,
  queryKeys.myMandate,
  queryKeys.notifications,
];

export function useEditPasskeyReset() {
  const client = useQueryClient();
  return {
    /** 요청 · 취소의 답을 화면에 바로 넣는다. 그전에 물은 옛 상태가 나중에 와서 덮지 않게 한다 */
    put: async (owner: number, reset: PasskeyReset) => {
      const queryKey = queryKeys.passkeyReset(owner);
      await client.cancelQueries({ queryKey });
      if (session.get()?.user.userId === owner) client.setQueryData(queryKey, reset);
      void client.invalidateQueries({ queryKey: queryKeys.notifications });
    },
    /** 끝내지 못했거나 어디까지 됐는지 모를 때: 모두 다시 읽는다. 그동안 받아 둔 값은 그대로 보여 준다 */
    reloadAll: () => Promise.all(CHANGED.map((queryKey) => client.invalidateQueries({ queryKey }))),
    /** 초기화를 끝냈다: 받아 둔 값을 버리고 다시 읽는다. 다시 읽지 못해도 지워진 패스키 · 카드가 남아 보이지 않는다 */
    forgetAll: () => Promise.all(CHANGED.map((queryKey) => client.resetQueries({ queryKey }))),
  };
}
