import { useInfiniteQuery } from '@tanstack/react-query';
import { listPayments } from '../payments';
import { queryKeys } from './keys';
import { retryTrip } from './trips';

/** 결제 내역. 예약과 환불이 서버에서 이어지므로 화면을 열 때마다 다시 묻는다. 다음 쪽은 [더 보기]로 받는다 */
export const usePayments = (owner: number) =>
  useInfiniteQuery({
    queryKey: queryKeys.paymentList(owner),
    queryFn: ({ pageParam }) => listPayments(owner, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore,
    staleTime: 0,
    retry: retryTrip,
  });
