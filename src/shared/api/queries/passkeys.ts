// 패스키 목록. 등록 · 삭제 뒤에는 목록을 다시 불러온다.
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
