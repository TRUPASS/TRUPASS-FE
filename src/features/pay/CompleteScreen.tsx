import { Navigate } from 'react-router';
import { routes } from '@/app/routes';
import { useCheckout } from '@/shared/api/queries/checkouts';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { payPaths } from './checkoutRef';
import { OrderApproval } from './OrderApproval';
import { NO_CHECKOUT, OrderLookup, OrderNotice } from './OrderLookup';
import { PayShell } from './PayShell';

const TAB = '결제 완료';

/**
 * 로그인한 사람의 결제 완료. 주문이 정말 끝났는지(COMPLETED) 확인하고 결제한 금액과 승인 시각을 보여 준다.
 * 끝나지 않았거나 운영자 확인으로 바뀌었으면 결제 진행 화면으로 보낸다.
 */
export function CompleteScreen({ checkoutId }: { checkoutId: number | null }) {
  const { data, error, errorUpdateCount } = useCheckout(checkoutId);

  if (data && data.status !== 'COMPLETED') {
    return <Navigate to={payPaths.paying(data.checkoutId)} replace />;
  }
  if (checkoutId === null || !data) {
    return (
      <PayShell tab={TAB} head="결제 결과를 확인합니다" current={3}>
        {checkoutId === null ? (
          <OrderNotice text={NO_CHECKOUT} />
        ) : (
          <OrderLookup error={error} failed={errorUpdateCount > 0} />
        )}
      </PayShell>
    );
  }
  return (
    <PayShell tab={TAB} head="여행 준비가 끝났습니다" current={5}>
      <div className="two">
        <div className="two-m">
          <section className="pnl">
            <div className="done-h">
              <Icon name="checkmark--filled" size={28} className="cok" />
              <div className="g4 grow">
                <h2 className="t-h2">결제가 완료되었습니다</h2>
                <p className="t-md c2">항공권과 숙소 예약이 모두 확정되었습니다.</p>
              </div>
            </div>
          </section>
        </div>
        <aside className="two-r">
          <OrderApproval progress={data} />
          <div className="g8">
            <Button kind="pri" size="lg" className="fill" to={routes.search}>
              새 검색
            </Button>
          </div>
        </aside>
      </div>
    </PayShell>
  );
}
