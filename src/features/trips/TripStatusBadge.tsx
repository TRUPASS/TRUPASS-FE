import type { TripStatus } from '@/shared/api/trips';
import { Status } from '@/shared/ui/Status';

/** 예약 상태. 결제가 취소돼 운영자가 확인하는 동안에는 확정이라고 적지 않는다 */
export function TripStatusBadge({ status }: { status: TripStatus }) {
  return status === 'UNDER_REVIEW' ? (
    <Status tone="warn">확인 중</Status>
  ) : (
    <Status tone="ok">예약 확정</Status>
  );
}
