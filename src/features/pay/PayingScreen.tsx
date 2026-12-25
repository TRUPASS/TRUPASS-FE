import { Navigate, useLocation } from 'react-router';
import { routes } from '@/app/routes';
import { STOP_TOO_LATE, wasTooLate } from '@/features/autoPay/stop';
import { searchPaths } from '@/features/search/searchRef';
import { cancelUnderReview } from '@/features/trips/cancelStage';
import { tripPath } from '@/features/trips/tripRef';
import type { CheckoutProgress } from '@/shared/api/checkout';
import { useCheckout, useCheckoutDraft } from '@/shared/api/queries/checkouts';
import type { SearchKey } from '@/shared/api/queries/searches';
import { Button } from '@/shared/ui/Button';
import { Note } from '@/shared/ui/Status';
import { payPaths } from './checkoutRef';
import { checkoutFailureText } from './messages';
import { OrderApproval } from './OrderApproval';
import { NO_CHECKOUT, OrderLookup, OrderNotice, RECHECKING } from './OrderLookup';
import { OrderProgress } from './OrderProgress';
import { PayShell } from './PayShell';

const TAB = '결제 진행';

/** 상태마다 화면 제목 */
const HEAD: Partial<Record<CheckoutProgress['status'], string>> = {
  IN_PROGRESS: '결제를 진행하고 있습니다',
  COMPENSATING: '결제를 되돌리고 있습니다',
  COMPENSATED: '결제하지 못했습니다',
  NEEDS_MANUAL_REVIEW: '운영자가 확인하고 있습니다',
};

/** 상태마다 진행 상황 아래의 안내 */
function StatusNote({ progress }: { progress: CheckoutProgress }) {
  switch (progress.status) {
    case 'COMPENSATING':
      return (
        <Note tone="y" icon="warning--alt">
          {`${checkoutFailureText(progress.failureCode)} 잡아 둔 예약과 결제를 되돌리고 있습니다. 이 화면을 닫아도 계속 진행됩니다.`}
        </Note>
      );
    case 'COMPENSATED':
      return (
        <div role="alert">
          <Note tone="y" icon="warning--alt">
            {`${checkoutFailureText(progress.failureCode)} 잡아 둔 예약과 결제를 모두 되돌렸습니다.`}
          </Note>
        </div>
      );
    default:
      return (
        <Note>
          두 판매자의 재고를 먼저 확보한 뒤 차례로 결제합니다. 한 곳이라도 실패하면 이미 결제된 건을
          자동으로 취소하고 결제 전 상태로 되돌립니다. 이 화면을 닫아도 결제는 계속 진행됩니다.
        </Note>
      );
  }
}

/** 받은 진행 상태를 그린다 */
function Progress({
  progress,
  searchKey,
  recheck,
}: {
  progress: CheckoutProgress;
  searchKey: SearchKey | null;
  /** 마지막 조회가 실패해 다시 읽는 중이다 */
  recheck: boolean;
}) {
  const draft = useCheckoutDraft(progress.checkoutId);
  const tooLate = wasTooLate(useLocation().state);
  // 어디까지 됐는지 단정하지 않는다: 확인이 끝나기 전에는 환불됐다거나 예약됐다고 쓰지 않는다
  if (progress.status === 'NEEDS_MANUAL_REVIEW') {
    return (
      <div className="two">
        <div className="two-m">
          <section className="pnl">
            <div className="pnl-b" role="status">
              <Note tone="y" icon="warning--alt">
                {cancelUnderReview(progress)
                  ? '예약 취소를 자동으로 끝내지 못해 운영자가 확인하고 있습니다.'
                  : '결제를 자동으로 마무리하지 못해 운영자가 확인하고 있습니다.'}
              </Note>
            </div>
          </section>
        </div>
        <aside className="two-r">
          <OrderApproval progress={progress} draft={draft} />
        </aside>
      </div>
    );
  }
  return (
    <div className="two">
      <div className="two-m">
        {tooLate && progress.status === 'IN_PROGRESS' && (
          <div role="alert">
            <Note tone="y" icon="warning--alt">
              결제가 이미 시작돼 자동 결제를 멈추지 못했습니다. 예약이 끝나면 내 여행에서 취소할 수
              있습니다.
            </Note>
          </div>
        )}
        <OrderProgress progress={progress} />
        <StatusNote progress={progress} />
        {recheck && (
          <div role="status">
            <Note>{RECHECKING}</Note>
          </div>
        )}
      </div>
      <aside className="two-r">
        <OrderApproval progress={progress} draft={draft} />
        {progress.status === 'COMPENSATED' && (
          <div className="g8">
            {searchKey && (
              <Button kind="pri" size="lg" className="fill" to={searchPaths.results(searchKey)}>
                검색 결과로
              </Button>
            )}
            <Button size="lg" className="fill" to={routes.search}>
              새 검색
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}

/**
 * 로그인한 사람의 결제 진행. 주문 상태(GET /checkouts/{id})를 끝날 때까지 다시 읽어 판매자별 진행 상황을 보여 준다.
 * 끝나면 상태에 맞는 화면으로 간다: 승인 전이면 결제 확인, 완료면 결제 완료. 되돌렸거나 운영자 확인이면 여기서 알린다.
 * 조회가 실패해도 결제가 실패한 것이 아니므로 받아 둔 상태를 그대로 두고 계속 읽는다.
 */
export function PayingScreen({
  checkoutId,
  searchKey,
}: {
  checkoutId: number | null;
  /** 주소에 검색 번호가 있으면 검색 결과 · 결제 확인으로 돌아갈 때 쓴다 */
  searchKey: SearchKey | null;
}) {
  const { data, error, errorUpdateCount } = useCheckout(checkoutId);
  const tooLate = wasTooLate(useLocation().state);

  if (data?.status === 'COMPLETED') {
    return (
      <Navigate
        to={payPaths.complete(data.checkoutId)}
        replace
        state={tooLate ? STOP_TOO_LATE : undefined}
      />
    );
  }
  // 끝난 예약을 취소한 주문이다. 취소의 진행과 결과는 그 여행이 보여 준다
  if (data?.status === 'CANCELLING' || data?.status === 'CANCELLED') {
    return <Navigate to={tripPath(data.checkoutId)} replace />;
  }
  if (data?.status === 'DRAFT' && searchKey) {
    // 주문 번호를 함께 넘긴다: 앞서 받아 둔 '승인 전'일 수 있어 결제 확인이 이 주문부터 다시 확인한다
    return <Navigate to={payPaths.approving(data.checkoutId, searchKey)} replace />;
  }
  return (
    <PayShell
      tab={TAB}
      head={(data && HEAD[data.status]) ?? '결제 진행 상태를 확인합니다'}
      current={3}
    >
      {checkoutId === null ? (
        <OrderNotice text={NO_CHECKOUT} />
      ) : !data ? (
        <OrderLookup error={error} failed={errorUpdateCount > 0} />
      ) : data.status === 'DRAFT' ? (
        <OrderNotice text="아직 승인하지 않은 주문이라 결제되지 않았습니다. 검색 결과에서 다시 결제해 주세요." />
      ) : data.status === 'UNKNOWN' ? (
        <OrderNotice text="이 주문의 지금 상태를 여기에서 보여 줄 수 없습니다. 내 여행에서 예약을 확인해 주세요.">
          <Button to={routes.trips}>내 여행</Button>
        </OrderNotice>
      ) : (
        <Progress progress={data} searchKey={searchKey} recheck={error !== null} />
      )}
    </PayShell>
  );
}
