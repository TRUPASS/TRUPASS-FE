// 내 결제 권한. 등록한 뒤에는 받아 둔 값을 먼저 고치고 다시 불러온다.
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getMyMandate, type Mandate } from '../mandate';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

/** 지금 유효한 내 결제 권한. 없으면 data 가 null 이다. enabled 가 false 면 조회하지 않는다 */
export function useMyMandate({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.myMandate,
    queryFn: getMyMandate,
    enabled,
    // 다른 탭에서 등록 · 폐기했거나 유효기간이 지났을 수 있어 화면을 열 때마다 다시 묻는다
    staleTime: 0,
    retry: retryOnce,
  });
}

/** 캐시마다 마지막으로 반영한 결제 권한 번호. 다시 불러온 값으로 바뀌어도 순서를 잃지 않게 따로 둔다 */
const setMandate = new WeakMap<QueryClient, number>();

/**
 * 방금 등록한 결제 권한을 내 결제 권한으로 둔다. 다시 불러오지 못해도 등록한 권한이 보이게 한다.
 * 먼저 등록한 권한의 응답이 늦게 오면 고치지 않는다 (서버는 등록한 순서대로 번호를 붙인다).
 */
export function useSetMyMandate() {
  const queryClient = useQueryClient();
  return (registered: Mandate) => {
    if (registered.mandateId < (setMandate.get(queryClient) ?? 0)) return;
    setMandate.set(queryClient, registered.mandateId);
    queryClient.setQueryData<Mandate | null>(queryKeys.myMandate, registered);
  };
}

/** 등록 뒤에 내 결제 권한을 다시 불러오게 한다 */
export function useRefreshMyMandate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.myMandate });
}
