// 결제수단(카드) 목록
import { useQuery } from '@tanstack/react-query';
import { listPaymentMethods } from '../paymentMethod';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

/** 내 카드 목록(최근 등록 순)과 고객 키. enabled 가 false 면 조회하지 않는다 */
export function usePaymentMethods({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.paymentMethods,
    queryFn: listPaymentMethods,
    enabled,
    retry: retryOnce,
  });
}
