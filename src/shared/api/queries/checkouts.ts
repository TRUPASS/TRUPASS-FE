// 주문(결제). 초안에는 여행자 정보가 있어 쿼리 캐시(메모리)에만 둔다. 새로고침하면 사라져 진행 상태의 draft 로 다시 받고, 로그아웃하면 clearOnSignOut 이 지운다.
import { skipToken, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import {
  getCancellationQuote,
  getCheckout,
  type CheckoutDraft,
  type CheckoutProgress,
  type CheckoutStatus,
} from '../checkout';
import { ApiError } from '../client';
import { queryKeys } from './keys';

/** 결제 진행 화면이 상태를 다시 읽는 간격 */
export const CHECKOUT_POLL_MS = 1500;
/** 취소는 판매자가 답하지 않으면 몇 분 걸린다. 처음 몇 번만 자주 읽고 그 뒤로는 천천히 읽는다 */
export const CANCEL_POLL_MS = 10_000;
const CANCEL_QUICK_READS = 20;
/** 승인 전 주문이 다른 탭에서 승인됐는지 보는 간격 */
export const DRAFT_POLL_MS = 5000;
/** 초안은 10분이 지나면 승인할 수 없다. 그 뒤로는 저절로 읽지 않는다 */
const DRAFT_READS = 150;

/** 받아 둔 초안을 버리지 않는 시간. 결제 진행 화면이 카드를 여기서 읽는다 */
const DRAFT_KEEP_MS = 30 * 60 * 1000;

/** 아직 끝나지 않아 다시 읽어야 하는 상태인가 */
export const checkoutRunning = (status: CheckoutStatus) =>
  status === 'IN_PROGRESS' || status === 'COMPENSATING' || status === 'CANCELLING';

/** 다시 물어도 같은 답이 오는 실패인가 (없거나 남의 주문 등). 연결 문제 · 5xx · 요청이 많은 경우는 다시 읽는다 */
export const checkoutGone = (error: unknown) =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429;

/** 다음에 다시 읽을 간격. 끝난 주문을 확인했거나 다시 물어도 같은 실패면 멈춘다. reads: 지금까지 읽은 횟수 */
export function checkoutPollInterval(
  progress: CheckoutProgress | undefined,
  error: unknown,
  reads = 0,
): number | false {
  if (checkoutGone(error)) return false;
  if (progress?.status === 'CANCELLING' && reads > CANCEL_QUICK_READS) return CANCEL_POLL_MS;
  // 마지막 조회가 실패했으면 읽을 때까지 묻는다. 앞서 받아 둔 상태가 끝난 주문이어도 그사이 운영자 확인으로 바뀌었을 수 있다
  return error || !progress || checkoutRunning(progress.status) ? CHECKOUT_POLL_MS : false;
}

/** 예약을 취소하기 시작하면 함께 바뀌는 것: 내 여행과 문서함, 결제 내역 */
const BOOKING = [queryKeys.trips, queryKeys.payments];
/** 주문이 끝나거나 취소되면 함께 바뀌는 것: 여기에 이번 달에 쓴 금액과 알림을 더한다 */
const FOLLOWS = [...BOOKING, queryKeys.myMandate, queryKeys.notifications];

/**
 * 주문이 끝난 것(완료 · 되돌림 · 취소 · 운영자 확인)이나 취소가 시작된 것을 보면 그에 따라 바뀌는 것들을 다시 읽게 한다.
 * 받아 둔 상태와 견주므로 새 상태를 캐시에 넣기 전에 부른다. 처음 읽은 상태면 바뀐 것인지 알 수 없어 낡았다고만 적어 둔다
 * (화면들은 열릴 때 스스로 새로 읽는다).
 */
function refreshOnChange(client: QueryClient, { checkoutId, status }: CheckoutProgress) {
  if (status === 'DRAFT' || status === 'IN_PROGRESS' || status === 'COMPENSATING') return;
  const known = client.getQueryData<CheckoutProgress>(queryKeys.checkout(checkoutId));
  if (known?.status === status) return;
  const refetchType = known ? 'active' : 'none';
  for (const queryKey of FOLLOWS) void client.invalidateQueries({ queryKey, refetchType });
}

/** 화면에서 버린 초안의 주문 번호. 그 뒤에 온 답의 초안(여행자 정보가 들어 있다)은 캐시에 넣지 않는다 */
const dropped = new WeakMap<QueryClient, Set<number>>();

/**
 * 주문의 진행 상태. 진행 중이면 끝날 때까지 다시 읽는다. checkoutId 가 null 이면 조회하지 않는다.
 * 조회가 실패해도 결제가 실패한 것이 아니므로, 이미 받은 상태는 그대로 두고 계속 읽는다.
 * watchDraft: 승인 전이어도 다시 읽어 다른 탭에서 승인됐는지 본다
 */
export function useCheckout(checkoutId: number | null, { watchDraft = false } = {}) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.checkout(checkoutId ?? 0),
    queryFn: async () => {
      const owner = session.get()?.user.userId;
      if (owner === undefined) throw new AccountChangedError();
      const progress = await getCheckout(checkoutId!, owner);
      refreshOnChange(queryClient, progress);
      return dropped.get(queryClient)?.has(progress.checkoutId)
        ? { ...progress, draft: null }
        : progress;
    },
    enabled: checkoutId !== null,
    // 화면을 열 때마다 지금 상태를 묻는다. 끝난 주문도 결제가 결제사에서 취소되면 운영자 확인으로 바뀔 수 있다
    staleTime: 0,
    // 다시 읽기가 재시도를 대신한다
    retry: false,
    refetchInterval: ({ state }) => {
      const next = checkoutPollInterval(state.data, state.error, state.dataUpdateCount);
      const waiting = watchDraft && !state.error && state.data?.status === 'DRAFT';
      return waiting && state.dataUpdateCount < DRAFT_READS ? DRAFT_POLL_MS : next;
    },
    refetchOnWindowFocus: watchDraft,
  });
}

/**
 * 예약 취소 환불 견적. 창을 열어 둔 동안만 들고 있고 저절로 다시 묻지 않는다: 확인받던 금액이 바뀌면 다시 확인받아야 한다.
 */
export function useCancellationQuote(checkoutId: number, owner: number) {
  return useQuery({
    queryKey: queryKeys.cancellationQuote(owner, checkoutId),
    // 답을 받기 전에 창을 닫으면 요청도 그만둔다. 다시 열었을 때 앞 요청의 답을 쓰지 않고 새로 묻는다
    queryFn: ({ signal }) => getCancellationQuote(checkoutId, owner, signal),
    staleTime: Infinity,
    gcTime: 0,
    // 판매자의 답을 기다리는 요청이라 오래 걸린다. 다시 묻는 것은 사용자가 정한다
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** 예약 취소를 요청한 뒤 받아 둔 값을 맞춘다 */
export function useBookingUpdate(checkoutId: number) {
  const client = useQueryClient();
  return {
    /** 취소가 시작됐다(CANCELLING). 받은 상태부터 이어서 읽는다. 그사이 다른 사람으로 바뀌었으면 넣지 않는다 */
    started: useCallback(
      async (owner: number, progress: CheckoutProgress) => {
        const queryKey = queryKeys.checkout(checkoutId);
        const mine = () => session.get()?.user.userId === owner;
        if (!mine()) return false;
        // 취소하기 전에 읽기 시작한 옛 상태(완료)가 나중에 돌아와 덮으면 다시 읽기가 멈춘다
        await client.cancelQueries({ queryKey });
        if (!mine()) return false;
        client.setQueryData(queryKey, progress);
        for (const key of BOOKING) void client.invalidateQueries({ queryKey: key });
        return true;
      },
      [client, checkoutId],
    ),
    /** 취소가 시작됐는지 모르거나 이미 취소됐다고 한다. 주문 · 내 여행 · 결제 내역을 다시 읽어 화면을 맞춘다 */
    reload: useCallback(() => {
      for (const queryKey of [queryKeys.checkout(checkoutId), ...BOOKING])
        void client.invalidateQueries({ queryKey });
    }, [client, checkoutId]),
  };
}

/** 이 탭에서 만들었거나 이어받은 초안. 없으면(결제 진행에서 새로고침 등) null */
export function useCheckoutDraft(checkoutId: number | null): CheckoutDraft | null {
  const { data } = useQuery<CheckoutDraft>({
    queryKey: queryKeys.checkoutDraft(checkoutId ?? 0),
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: DRAFT_KEEP_MS,
  });
  return data ?? null;
}

/** 받은 초안 · 진행 상태를 캐시에 넣는다. 요청을 시작한 사람(owner)이 지금 로그인한 사람이 아니면 넣지 않는다 */
export function useKeepCheckout() {
  const queryClient = useQueryClient();
  const mine = (owner: number | undefined) =>
    owner !== undefined && session.get()?.user.userId === owner;
  return {
    draft: useCallback(
      (owner: number | undefined, draft: CheckoutDraft) => {
        if (!mine(owner)) return false;
        queryClient.setQueryData(queryKeys.checkoutDraft(draft.checkoutId), draft);
        return true;
      },
      [queryClient],
    ),
    progress: useCallback(
      (owner: number | undefined, progress: CheckoutProgress) => {
        if (!mine(owner)) return false;
        refreshOnChange(queryClient, progress);
        queryClient.setQueryData(queryKeys.checkout(progress.checkoutId), progress);
        return true;
      },
      [queryClient],
    ),
    /** 버린 초안(여행자 정보가 들어 있다)을 캐시에서 지운다. 진행 상태에 딸려 온 것도 지우고, 나중에 다시 읽어도 넣지 않는다 */
    drop: useCallback(
      (checkoutId: number) => {
        dropped.set(queryClient, (dropped.get(queryClient) ?? new Set()).add(checkoutId));
        queryClient.removeQueries({ queryKey: queryKeys.checkoutDraft(checkoutId) });
        queryClient.setQueryData<CheckoutProgress>(queryKeys.checkout(checkoutId), (prev) =>
          prev?.draft ? { ...prev, draft: null } : prev,
        );
      },
      [queryClient],
    ),
  };
}
