// 결제수단(카드) 목록. 등록 · 삭제 뒤에는 받아 둔 목록을 먼저 고치고 다시 불러온다.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Mandate } from '../mandate';
import { listPaymentMethods, type PaymentMethod, type PaymentMethodList } from '../paymentMethod';
import { queryKeys } from './keys';
import { createMandateOrder } from './mandateOrder';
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

/** 받아 둔 목록에 마지막으로 반영한 결제 권한 번호 */
const noteLinked = createMandateOrder();

/**
 * 결제 권한을 등록한 카드를 '결제 권한에 연결됨'으로 바꾼다. 결제 권한은 하나뿐이라 다른 카드의 연결은 풀린다.
 * - 먼저 등록한 권한의 응답이 늦게 오면 고치지 않는다. 서버는 등록한 순서대로 번호를 붙이므로,
 *   이미 반영한 것보다 번호가 작으면 그 뒤에 다른 권한이 등록된 것이다
 * - 등록하는 사이 다른 사람으로 바뀌었으면(목록에 그 카드가 없으면) 고치지 않는다
 */
export function useLinkPaymentMethod() {
  const queryClient = useQueryClient();
  return ({ mandateId, paymentMethod }: Pick<Mandate, 'mandateId' | 'paymentMethod'>) => {
    if (!noteLinked(queryClient, mandateId)) return;
    const { paymentMethodId } = paymentMethod;
    queryClient.setQueryData<PaymentMethodList>(queryKeys.paymentMethods, (list) => {
      if (!list?.paymentMethods.some((m) => m.paymentMethodId === paymentMethodId)) return list;
      return {
        ...list,
        paymentMethods: list.paymentMethods.map((m) => ({
          ...m,
          linkedToMandate: m.paymentMethodId === paymentMethodId,
        })),
      };
    });
  };
}

/**
 * 결제 권한을 폐기해 그 카드의 연결을 푼다. 목록을 다시 불러오지 못해도 카드를 삭제할 수 있게 보인다.
 * 그사이 새로 등록한 권한을 이미 반영했거나, 조회로 받은 새 권한이 같은 카드를 쓰면 고치지 않는다.
 */
export function useUnlinkPaymentMethod() {
  const queryClient = useQueryClient();
  return ({ mandateId, paymentMethod }: Pick<Mandate, 'mandateId' | 'paymentMethod'>) => {
    if (!noteLinked(queryClient, mandateId)) return;
    // 폐기한 권한의 등록 응답이 늦게 와도 다시 연결하지 않게, 이 번호까지는 지나간 것으로 적는다
    noteLinked(queryClient, mandateId + 1);
    const current = queryClient.getQueryData<Mandate | null>(queryKeys.myMandate);
    if (
      current &&
      current.mandateId > mandateId &&
      current.paymentMethod.paymentMethodId === paymentMethod.paymentMethodId
    ) {
      return;
    }
    queryClient.setQueryData<PaymentMethodList>(
      queryKeys.paymentMethods,
      (list) =>
        list && {
          ...list,
          paymentMethods: list.paymentMethods.map((m) =>
            m.paymentMethodId === paymentMethod.paymentMethodId
              ? { ...m, linkedToMandate: false }
              : m,
          ),
        },
    );
  };
}

/**
 * 카드 등록 · 삭제나 결제 권한 등록 · 폐기 뒤에 목록을 다시 불러오게 한다.
 * 처음 불러오는 중이면 그 조회부터 멈춘다. 받아 둔 목록이 없으면 invalidateQueries 가 진행 중인 조회를 그대로 써서,
 * 바뀌기 전에 읽은 목록이 남을 수 있다. 받아 둔 목록이 있으면 invalidateQueries 가 알아서 멈추고 다시 묻는다.
 */
export function useRefreshPaymentMethods() {
  const queryClient = useQueryClient();
  return async () => {
    const filter = { queryKey: queryKeys.paymentMethods };
    if (queryClient.getQueryData(queryKeys.paymentMethods) === undefined) {
      await queryClient.cancelQueries(filter);
    }
    await queryClient.invalidateQueries(filter);
  };
}
