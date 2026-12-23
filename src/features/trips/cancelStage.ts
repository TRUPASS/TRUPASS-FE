// 여행 한 건의 예약 취소가 지금 어디까지 왔는가. 내 여행(GET /trips)은 취소가 끝난 뒤의 결과만 주므로,
// 취소하는 중 · 판매자의 거절 · 운영자 확인의 까닭은 주문의 진행 상태(GET /checkouts/{id})에서 읽는다.
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { CheckoutProgress, CheckoutStatus } from '@/shared/api/checkout';
import { useCheckout } from '@/shared/api/queries/checkouts';
import { queryKeys } from '@/shared/api/queries/keys';
import type { TripDetail, TripStatus, TripSummary } from '@/shared/api/trips';

export type CancelStage =
  /** 취소하는 중. agreed: 확인받은 환불 금액. 아직 읽지 못했으면 null. recheck: 상태를 읽지 못해 다시 읽는 중이다 */
  | { kind: 'running'; agreed: number | null; recheck: boolean }
  /** 취소와 환불이 끝났다. fee: 판매자 취소 수수료. 여행을 아직 다시 읽지 못했으면 모른다 */
  | { kind: 'done'; refunded: number; fee: number | null; at: string }
  /** 판매자가 거절해 예약이 그대로다 */
  | { kind: 'rejected'; code: string; requestedAt: string }
  /** 운영자가 확인하고 있다. cause 를 모르면 null */
  | { kind: 'review'; cause: 'cancel' | 'payment' | null };

/** 취소를 시작하고 여행 화면으로 온 표시 (location state). 초점을 취소 상태로 옮겨 어디를 볼지 알게 한다 */
export const CANCEL_STARTED = { cancelStarted: true };

/** 주문이 이 상태면 여행은 이 상태여야 한다 */
const TRIP_OF: Partial<Record<CheckoutStatus, TripStatus>> = {
  COMPLETED: 'CONFIRMED',
  CANCELLING: 'CANCELLING',
  CANCELLED: 'CANCELLED',
  NEEDS_MANUAL_REVIEW: 'UNDER_REVIEW',
};

/** 운영자가 확인하는 까닭 (주문의 failureCode): 예약 취소를 끝내지 못했다 · 결제가 결제사에서 취소됐다 */
const REVIEW_CAUSE: Partial<Record<string, 'cancel' | 'payment'>> = {
  CHECKOUT500_3: 'cancel',
  CHECKOUT409_6: 'payment',
};
const causeOf = ({ status, failureCode }: CheckoutProgress) =>
  (status === 'NEEDS_MANUAL_REVIEW' && REVIEW_CAUSE[failureCode ?? '']) || null;

/** 예약을 취소하지 못해 운영자가 확인하는 주문인가 */
export const cancelUnderReview = (progress: CheckoutProgress) => causeOf(progress) === 'cancel';

/**
 * 화면에 적을 여행의 상태. 취소를 시작하거나 끝낸 것은 주문이 먼저 알고 여행은 다시 읽은 뒤에야 안다.
 * 그사이에 "예약 확정"이라고 적지 않게 주문을 따른다.
 */
export function shownStatus(stage: CancelStage | null, status: TripStatus): TripStatus {
  switch (stage?.kind) {
    case 'running':
      return 'CANCELLING';
    case 'done':
      return 'CANCELLED';
    case 'review':
      return 'UNDER_REVIEW';
    default:
      return status;
  }
}

/** progress: 주문의 진행 상태. failed: 마지막 조회가 실패해 낡았을 수 있다 */
export function stageOf(
  trip: TripSummary,
  detail: TripDetail | undefined,
  progress: CheckoutProgress | undefined,
  failed: boolean,
): CancelStage | null {
  const asked = progress?.cancellation ?? null;
  const ended = detail?.cancellation;
  if (ended) {
    return {
      kind: 'done',
      refunded: ended.refundedAmount,
      fee: ended.feeAmount,
      at: ended.cancelledAt,
    };
  }
  if (progress?.status === 'CANCELLED' && asked?.cancelledAt && asked.refundedAmount !== null) {
    return { kind: 'done', refunded: asked.refundedAmount, fee: null, at: asked.cancelledAt };
  }
  if (trip.status === 'UNDER_REVIEW' || progress?.status === 'NEEDS_MANUAL_REVIEW') {
    return { kind: 'review', cause: progress ? causeOf(progress) : null };
  }
  // 취소가 끝났는지는 주문이 먼저 안다. 주문을 읽지 못했으면 여행이 답한 대로 본다.
  // 취소하는 중이라고 들은 뒤에 읽지 못했으면 들은 대로 둔다: 여행은 아직 취소하기 전의 값(확정)일 수 있다
  const heard = progress?.status === 'CANCELLING' && trip.status !== 'CANCELLED';
  const order = failed && !heard ? undefined : progress?.status;
  if ((order ?? trip.status) === 'CANCELLING') {
    return { kind: 'running', agreed: asked?.agreedRefundAmount ?? null, recheck: failed };
  }
  if (order === 'COMPLETED' && asked?.errorCode) {
    return { kind: 'rejected', code: asked.errorCode, requestedAt: asked.requestedAt };
  }
  return null;
}

/**
 * 이 여행의 취소 상태. 취소하는 중이면 끝날 때까지 주문을 다시 읽고, 끝나면 내 여행도 다시 읽게 한다.
 * 취소할 일이 없는 여행(지난 여행 · 결과까지 받은 취소)은 주문을 묻지 않는다.
 */
export function useCancelStage(
  trip: TripSummary,
  detail: TripDetail | undefined,
): CancelStage | null {
  const { tripId, status } = trip;
  const ask =
    status === 'CANCELLING' ||
    status === 'UNDER_REVIEW' ||
    (status === 'CONFIRMED' && detail?.cancellable === true) ||
    // 취소됐지만 결과를 아직 받지 못했다 (상세가 취소 전에 받은 것이다)
    (status === 'CANCELLED' && detail !== undefined && detail.cancellation === null);
  const { data: progress, isError, isFetching } = useCheckout(ask ? tripId : null);

  // 여행이 주문보다 늦으면(다른 탭에서 취소했거나, 읽는 사이 취소가 끝났다) 한 번 다시 읽는다
  const client = useQueryClient();
  const tripBusy = useIsFetching({ queryKey: queryKeys.trip(tripId) }) > 0;
  const expected = progress && TRIP_OF[progress.status];
  const settled = !isFetching && !isError && !tripBusy;
  const behind = settled && expected && expected !== status ? `${progress.status} ${status}` : null;
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (behind === null || handled.current === behind) return;
    handled.current = behind;
    void client.invalidateQueries({ queryKey: queryKeys.trips });
  }, [behind, client]);

  return stageOf(trip, detail, progress, isError);
}
