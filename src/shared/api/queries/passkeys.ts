// 패스키 목록. 등록 · 삭제 뒤에는 목록을 다시 불러온다. 예전 카드까지 지워지는 일이면 카드 · 결제 권한도 함께 고친다.
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { listPasskeys } from '../passkey';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

/** 내 패스키 목록 (등록 순). enabled 가 false 면 조회하지 않는다 */
export function usePasskeys({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.passkeys,
    queryFn: listPasskeys,
    enabled,
    retry: retryOnce,
  });
}

/** 등록 · 삭제 뒤에 목록을 다시 불러오게 한다 */
export function useRefreshPasskeys() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.passkeys });
}

/**
 * 서버가 예전 카드를 지우고 결제 권한을 폐기하는 일이 바꾸는 것: 패스키(초기화 상태도 이 아래에 있다) · 카드 · 결제 권한 ·
 * 자동 결제(카드와 결제 권한이 있어야 켤 수 있다) · 알림
 */
const CHANGED = [
  queryKeys.passkeys,
  queryKeys.paymentMethods,
  queryKeys.myMandate,
  queryKeys.autoPayments,
  queryKeys.notifications,
];

/**
 * 패스키를 초기화하거나, 패스키가 하나도 없는 회원이 새 패스키를 등록하면 서버가 예전 카드와 결제 권한도 없앤다. 받아 둔 값을 거기에 맞춘다.
 * 권한 증명서는 어느 쪽이든 버린다. 폐기됐을 수 있는 권한이 유효로 보이지 않게, 펼칠 때 새로 받는다
 */
export function useOldCardsRemoval() {
  const client = useQueryClient();
  const forget = (queryKey: QueryKey) => client.resetQueries({ queryKey });
  /** 처음 불러오는 중이면 그 조회부터 멈춘다. 그대로 두면 invalidateQueries 가 그 조회를 써서 지우기 전에 읽은 값이 남을 수 있다 */
  const reload = async (queryKey: QueryKey) => {
    await client.cancelQueries({ queryKey, predicate: ({ state }) => state.data === undefined });
    await client.invalidateQueries({ queryKey });
  };
  return {
    /** 끝내지 못했거나 어디까지 됐는지 모를 때: 모두 다시 읽는다. 그동안 받아 둔 값은 그대로 보여 준다 */
    reloadAll: () => Promise.all([forget(queryKeys.mandateCertificates), ...CHANGED.map(reload)]),
    /** 끝냈다: 받아 둔 값을 버리고 다시 읽는다. 다시 읽지 못해도 지워진 패스키 · 카드가 남아 보이지 않는다 */
    forgetAll: () => Promise.all([queryKeys.mandateCertificates, ...CHANGED].map(forget)),
  };
}
