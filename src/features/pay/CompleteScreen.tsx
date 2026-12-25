import { Navigate, useLocation } from 'react-router';
import { routes } from '@/app/routes';
import { wasTooLate } from '@/features/autoPay/stop';
import { LoadFailed, Loading } from '@/features/trips/LoadNotice';
import { TripBookings } from '@/features/trips/TripBookings';
import { TripPaySummary } from '@/features/trips/TripPaySummary';
import { tripPath } from '@/features/trips/tripRef';
import type { CheckoutProgress } from '@/shared/api/checkout';
import type { TripStatus } from '@/shared/api/trips';
import { useCheckout } from '@/shared/api/queries/checkouts';
import { useTrip, useTripSummary } from '@/shared/api/queries/trips';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';
import { payPaths } from './checkoutRef';
import { CompleteMail } from './CompleteMail';
import { OrderApproval } from './OrderApproval';
import { NO_CHECKOUT, OrderLookup, OrderNotice } from './OrderLookup';
import { PayShell } from './PayShell';

const TAB = '결제 완료';

/** 결제가 끝난 뒤 예약이 이렇게 바뀌었으면 결제 완료 대신 그 여행을 보여 준다 */
const CHANGED: readonly TripStatus[] = ['UNDER_REVIEW', 'CANCELLING', 'CANCELLED'];

/**
 * 결제가 끝난 주문. 예약번호 · 항공 · 숙소는 내 여행(GET /trips/{id}, 여행 번호 = 주문 번호)에서 읽는다.
 * 내 여행을 읽지 못해도 결제는 끝난 것이므로 완료는 그대로 알리고, 예약 내역 칸에서만 다시 시도하게 한다. 확정 메일도 같다.
 */
function Paid({ progress }: { progress: CheckoutProgress }) {
  const { data: trip, isError, isFetching, refetch } = useTrip(progress.checkoutId);
  const summary = useTripSummary(progress.checkoutId);
  const tooLate = wasTooLate(useLocation().state);
  // 주문을 확인한 뒤 결제가 결제사에서 취소됐거나 예약을 취소했다. 확정됐다고 쓰지 않고, 지금 상태를 알리는 그 여행으로 보낸다
  if (summary && CHANGED.includes(summary.status)) {
    return <Navigate to={tripPath(progress.checkoutId)} replace />;
  }
  // 확정됐다는 말은 내 여행이 그렇게 답했을 때만 한다. 주문이 끝난 뒤에도 결제가 취소될 수 있다
  const booked = isError
    ? '지금 예약 상태는 확인하지 못했습니다.'
    : !trip
      ? '예약 상태를 확인하고 있습니다.'
      : trip.summary.status === 'CONFIRMED'
        ? '항공권과 숙소 예약이 모두 확정되었습니다.'
        : '지금 예약 상태는 내 여행에서 확인해 주세요.';
  return (
    <PayShell tab={TAB} head="여행 준비가 끝났습니다" current={5}>
      <div className="two">
        <div className="two-m">
          {tooLate && (
            <div role="alert">
              <Note tone="y" icon="warning--alt">
                결제가 이미 시작돼 자동 결제를 멈추지 못했습니다. 내 여행에서 취소할 수 있습니다.
              </Note>
            </div>
          )}
          <section className="pnl">
            <div className="done-h">
              <Icon name="checkmark--filled" size={28} className="cok" />
              <div className="g4 grow">
                <h2 className="t-h2">결제가 완료되었습니다</h2>
                <p className="t-md c2">
                  {trip ? `${booked} 주문번호 ${trip.summary.orderNo}` : booked}
                </p>
              </div>
            </div>
          </section>
          {trip && isError && (
            <LoadFailed
              text="최신 예약 내역을 불러오지 못해 앞서 받은 내역을 보여 줍니다."
              retry={() => void refetch()}
              busy={isFetching}
            />
          )}
          {trip ? (
            <>
              <CompleteMail trip={trip.summary} />
              <TripBookings trip={trip} />
            </>
          ) : (
            <section className="pnl">
              <div className="pnl-h">
                <h2 className="t-h3">예약 내역</h2>
              </div>
              <div className="pnl-b">
                {isError ? (
                  <LoadFailed
                    text="결제는 완료되었지만 예약 내역을 불러오지 못했습니다."
                    retry={() => void refetch()}
                    busy={isFetching}
                  />
                ) : (
                  <Loading text="예약 내역을 불러오는 중입니다" />
                )}
              </div>
            </section>
          )}
        </div>
        <aside className="two-r">
          {trip && <TripPaySummary trip={trip} />}
          {/* 결제 요약이 있으면 금액은 거기에만 적는다 */}
          <OrderApproval progress={progress} amount={!trip} />
          <div className="g8">
            <Button kind="pri" size="lg" className="fill" to={tripPath(progress.checkoutId)}>
              내 여행에서 일정 보기
            </Button>
            <Button size="lg" className="fill" to={routes.search}>
              새 검색
            </Button>
          </div>
        </aside>
      </div>
    </PayShell>
  );
}

/**
 * 로그인한 사람의 결제 완료. 주문이 정말 끝났는지(COMPLETED) 확인하고 예약 내역 · 결제 요약 · 승인 시각을 보여 준다.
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
  return <Paid progress={data} />;
}
