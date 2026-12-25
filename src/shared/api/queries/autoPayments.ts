import { useQuery } from '@tanstack/react-query';
import { getMyAutoPayment } from '../autoPayment';
import { queryKeys } from './keys';

/**
 * 내 자동 결제. 로그인하지 않았으면(owner 가 undefined) 묻지 않는다.
 * 조회하지 못했으면 자동 결제를 숨기면 되므로 다시 시도하지 않고, 쓰는 쪽도 오류를 보이지 않는다.
 */
export const useMyAutoPayment = (owner: number | undefined) =>
  useQuery({
    queryKey: queryKeys.myAutoPayment(owner ?? 0),
    queryFn: () => getMyAutoPayment(owner!),
    enabled: owner !== undefined,
    staleTime: 0,
    retry: false,
  });

/** 자동 결제 화면을 보여 줘도 되는가. 서버가 열었다고 답했을 때만 true 다 (처음 묻는 중이거나 실패했으면 숨기고, 다시 묻는 동안에는 마지막 답을 쓴다) */
export function useAutoPaymentOpen(owner: number | undefined): boolean {
  const mine = useMyAutoPayment(owner);
  return mine.isSuccess && mine.data.available;
}
