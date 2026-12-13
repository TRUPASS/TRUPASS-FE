// 결제수단(카드) 목록. 등록 · 삭제 뒤에는 받아 둔 목록을 먼저 고치고 다시 불러온다.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listPaymentMethods, type PaymentMethod, type PaymentMethodList } from '../paymentMethod';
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

/**
 * 등록한 카드를 받아 둔 목록 맨 앞에 넣는다. 목록을 다시 불러오지 못해도 등록한 카드가 보이게 한다.
 * 등록하는 사이 다른 사람으로 바뀌었으면(고객 키가 다르면) 그 사람의 목록에 넣지 않는다.
 */
export function useAddPaymentMethod() {
  const queryClient = useQueryClient();
  return (customerKey: string, added: PaymentMethod) =>
    queryClient.setQueryData<PaymentMethodList>(queryKeys.paymentMethods, (list) => {
      if (list?.customerKey !== customerKey) return list;
      const others = list.paymentMethods.filter((m) => m.paymentMethodId !== added.paymentMethodId);
      return { ...list, paymentMethods: [added, ...others] };
    });
}

/** 삭제한 카드를 받아 둔 목록에서 뺀다. 목록을 다시 불러오지 못해도 삭제한 카드가 남아 보이지 않게 한다 */
export function useDropPaymentMethod() {
  const queryClient = useQueryClient();
  return (paymentMethodId: number) =>
    queryClient.setQueryData<PaymentMethodList>(
      queryKeys.paymentMethods,
      (list) =>
        list && {
          ...list,
          paymentMethods: list.paymentMethods.filter((m) => m.paymentMethodId !== paymentMethodId),
        },
    );
}

/** 등록 · 삭제 뒤에 목록을 다시 불러오게 한다 */
export function useRefreshPaymentMethods() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.paymentMethods });
}
