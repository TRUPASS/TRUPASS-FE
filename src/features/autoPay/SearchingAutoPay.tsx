import { useRef } from 'react';
import type { AutoPaymentState } from '@/shared/api/autoPayment';
import { useSearchAutoPayment, useStopAutoPayment } from '@/shared/api/queries/autoPayments';
import type { SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { Button } from '@/shared/ui/Button';
import { Status } from '@/shared/ui/Status';
import { stopFailureText } from './stop';

/** 검색하는 동안에는 이 화면에서 멈추지 않는 한 바뀔 일이 거의 없다(다른 탭에서 멈춤) */
const POLL_MS = 10_000;
/** 받지 못했으면(undefined) 다시 묻고, 켜지 않은 검색이거나 멈췄으면 그만 묻는다 */
const every = (state: AutoPaymentState | undefined) =>
  !state || state.autoPayment?.cancellable ? POLL_MS : false;

/**
 * 검색 중 화면의 자동 결제. 켜고 시작한 검색에만 보인다. 멈춰도 검색은 계속된다.
 * 켜졌는지 멈췄는지는 서버가 준 상태로만 적는다. 상태를 받지 못했으면 아무것도 보이지 않고 다시 묻는다.
 */
export function SearchingAutoPay({ searchKey }: { searchKey: SearchKey }) {
  const owner = useSignedInUser()?.userId;
  const box = useRef<HTMLDivElement>(null);
  const auto = useSearchAutoPayment(owner, searchKey, every).data?.autoPayment;
  const stop = useStopAutoPayment(owner, searchKey);
  if (!auto) return null;

  const waiting = auto.status === 'PREPARING' || auto.status === 'SCHEDULED';
  const text = waiting
    ? '검색이 끝나면 1순위 조합을 메일로 알리고, 고른 시간만큼 기다린 뒤 결제합니다.'
    : auto.status === 'CANCELLED'
      ? '자동 결제를 멈췄습니다. 검색은 계속됩니다.'
      : auto.status === 'SKIPPED'
        ? '자동 결제하지 않고 끝났습니다. 검색은 계속됩니다.'
        : '자동 결제 상태를 확인하고 있습니다.';
  return (
    <div className="srch-n">
      <div ref={box} className="srch-ap" tabIndex={-1}>
        <div className="g2 grow" role="status">
          <Status tone={waiting ? 'run' : undefined}>
            {waiting ? '자동 결제 켜짐' : '자동 결제'}
          </Status>
          <span className="t-sm c2">{text}</span>
        </div>
        {auto.cancellable && (
          <Button
            size="sm"
            aria-label="자동 결제 멈추기"
            disabled={stop.isPending}
            onClick={() =>
              stop.mutate(auto.autoPaymentId, { onSuccess: () => box.current?.focus() })
            }
          >
            {stop.isPending ? '멈추는 중' : '멈추기'}
          </Button>
        )}
      </div>
      {stop.isError && auto.status !== 'CANCELLED' && (
        <p className="t-sm cbad" role="alert">
          {stopFailureText(stop.error)}
        </p>
      )}
    </div>
  );
}
