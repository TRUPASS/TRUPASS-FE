import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { stampText } from '@/features/search/progressText';
import { formatMoney } from '@/shared/lib/format';
import { Kv, Note, Spinner } from '@/shared/ui/Status';
import type { CancelStage } from './cancelStage';

/** 취소를 요청했지만 판매자가 받지 않은 이유 (주문의 cancellation.errorCode) */
const REJECTED: Record<string, string> = {
  MERCHANT502_1: '판매자 서버에 오류가 있어 예약을 취소하지 못했습니다.',
  MERCHANT504_1: '판매자가 제때 답하지 않아 예약을 취소하지 못했습니다.',
};

const REVIEW = {
  cancel:
    '예약 취소를 자동으로 끝내지 못해 운영자가 확인하고 있습니다. 확인이 끝날 때까지 취소나 환불이 끝난 것으로 보지 않습니다.',
  payment:
    '이 여행의 결제가 취소되어 운영자가 확인하고 있습니다. 예약은 확인이 끝날 때까지 확정으로 보지 않습니다.',
  unknown:
    '운영자가 이 여행을 확인하고 있습니다. 예약은 확인이 끝날 때까지 확정으로 보지 않습니다.',
};

/** 상태가 바뀌면 스크린리더가 읽는다. 방금 취소를 시작했으면 초점도 받는다 */
function Box({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { state, key } = useLocation() as {
    state: { cancelStarted?: boolean } | null;
    key: string;
  };
  const started = state?.cancelStarted === true;
  useEffect(() => {
    if (started) ref.current?.focus();
  }, [started, key]);
  return (
    <div ref={ref} className="pnl-b g12" role="status" tabIndex={-1} aria-label="예약 취소 상태">
      {children}
    </div>
  );
}

/** 여행 한 건의 취소 상태: 취소하는 중 · 취소한 결과와 환불 금액 · 판매자의 거절 · 운영자 확인 */
export function CancelNotice({ stage, currency }: { stage: CancelStage; currency: string }) {
  switch (stage.kind) {
    case 'running':
      return (
        <Box>
          <div className="row g8">
            <Spinner />
            <span className="t-md w6">예약을 취소하고 있습니다</span>
          </div>
          <p className="t-sm c2">
            {stage.agreed !== null &&
              `확인한 환불 금액은 ${formatMoney(stage.agreed, currency)}입니다. `}
            보통 몇 초면 끝나지만 판매자의 답이 늦으면 몇 분 걸릴 수 있습니다. 이 화면을 닫아도
            취소는 계속됩니다.
          </p>
          {stage.recheck && (
            <Note>
              지금 상태를 불러오지 못해 다시 확인하고 있습니다. 취소는 서버에서 이어집니다.
            </Note>
          )}
        </Box>
      );
    case 'done':
      return (
        <Box>
          <p className="t-md">
            <b className="w6">예약을 취소했습니다.</b> 아래 일정은 예약했을 때의 내용입니다.
          </p>
          <div>
            <Kv k="환불 금액" line={false}>
              <span className="w6 num">{formatMoney(stage.refunded, currency)}</span>
            </Kv>
            {stage.fee !== null && (
              <Kv k="취소 수수료">
                <span className="num">{formatMoney(stage.fee, currency)}</span>
              </Kv>
            )}
            <Kv k="취소한 시각">
              <span className="num">{stampText(stage.at)}</span>
            </Kv>
          </div>
          {stage.refunded === 0 ? (
            <Note tone="y" icon="warning--alt">
              판매자 취소 수수료가 결제한 금액과 같아 환불한 금액이 없습니다.
            </Note>
          ) : (
            <p className="t-sm c3">
              환불은 결제한 카드로 처리되며, 카드사에 따라 며칠 걸릴 수 있습니다.
            </p>
          )}
        </Box>
      );
    case 'rejected':
      return (
        <Box>
          <Note tone="y" icon="warning--alt">
            {`${REJECTED[stage.code] ?? '판매자가 예약 취소를 받지 않았습니다.'} 예약은 그대로이고 환불한 금액은 없습니다. (취소 요청 ${stampText(stage.requestedAt)})`}
          </Note>
        </Box>
      );
    case 'review':
      return (
        <Box>
          <Note tone="y" icon="warning--alt">
            {REVIEW[stage.cause ?? 'unknown']}
          </Note>
        </Box>
      );
  }
}
