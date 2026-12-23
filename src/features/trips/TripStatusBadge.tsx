import type { TripStatus } from '@/shared/api/trips';
import { Status } from '@/shared/ui/Status';

const VIEW: Record<TripStatus, { tone?: 'ok' | 'warn' | 'run'; text: string }> = {
  CONFIRMED: { tone: 'ok', text: '예약 확정' },
  UNDER_REVIEW: { tone: 'warn', text: '확인 중' },
  CANCELLING: { tone: 'run', text: '취소하는 중' },
  CANCELLED: { text: '취소됨' },
  UNKNOWN: { tone: 'warn', text: '상태 확인 필요' },
};

/** 예약 상태. 서버가 확정이라고 답했을 때만 확정이라고 적는다 */
export function TripStatusBadge({ status }: { status: TripStatus }) {
  const { tone, text } = VIEW[status];
  return <Status tone={tone}>{text}</Status>;
}
