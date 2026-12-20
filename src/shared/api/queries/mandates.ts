// 내 결제 권한. 등록한 뒤에는 받아 둔 값을 먼저 고치고 다시 불러온다.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMyMandate, type Mandate } from '../mandate';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

/** 지금 유효한 내 결제 권한. 없으면 data 가 null 이다. enabled 가 false 면 조회하지 않는다 */
export function useMyMandate({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.myMandate,
    queryFn: getMyMandate,
    enabled,
    retry: retryOnce,
  });
}

/**
 * 방금 등록한 결제 권한을 내 결제 권한으로 둔다. 다시 불러오지 못해도 등록한 권한이 보이게 한다.
 * 먼저 등록한 권한의 응답이 늦게 오면 고치지 않는다 (서버는 등록한 순서대로 번호를 붙인다).
 */
export function useSetMyMandate() {
  const queryClient = useQueryClient();
  return (registered: Mandate) =>
    queryClient.setQueryData<Mandate | null>(queryKeys.myMandate, (current) =>
      current && current.mandateId > registered.mandateId ? current : registered,
    );
}

/** 등록 뒤에 내 결제 권한을 다시 불러오게 한다 */
export function useRefreshMyMandate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.myMandate });
}
