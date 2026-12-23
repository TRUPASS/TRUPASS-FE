import { routes } from '@/app/routes';
import { cardName } from '@/features/paymentMethod/card';
import { payPaths } from '@/features/pay/checkoutRef';
import { stampText } from '@/features/search/progressText';
import { PdfButton, Problem } from '@/features/trips/DocButtons';
import { usePdf } from '@/features/trips/docActions';
import { Loading, LoadFailed } from '@/features/trips/LoadNotice';
import { tripPath } from '@/features/trips/tripRef';
import type { PaymentRow } from '@/shared/api/payments';
import { usePayments } from '@/shared/api/queries/payments';
import { cx } from '@/shared/lib/cx';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Status } from '@/shared/ui/Status';
import { MoreButton } from '@/shared/ui/MoreButton';
import { hasReceipt, paymentView, receiptName } from './view';

/** 여행으로 남은 결제: 여행 상세와 영수증 */
function TripLinks({ row, tripId }: { row: PaymentRow; tripId: number }) {
  const pdf = usePdf(tripId, 'RECEIPT', receiptName(row.orderNo));
  return (
    <>
      <div className="row g8 wrap">
        <Button size="sm" to={tripPath(tripId)} aria-label={`${row.orderName} 여행 보기`}>
          여행 보기
        </Button>
        {hasReceipt(row) && (
          <PdfButton pdf={pdf} name={`${row.orderName} 영수증`} text="영수증 받기" size="sm" />
        )}
      </div>
      <Problem text={pdf.problem} />
    </>
  );
}

/** 결제 한 건. 예약이 끝난 적 없는 주문에는 여행과 영수증이 없어 주문의 진행 화면만 잇는다 */
function Payment({ row, first }: { row: PaymentRow; first: boolean }) {
  const { tone, text, note } = paymentView(row);
  return (
    <li className={cx('li pay-row', first && 'first')}>
      <div className="g8 grow">
        <div className="g2">
          <div className="row g10 wrap">
            <span className="t-md w6">{row.orderName}</span>
            <Status tone={tone}>{text}</Status>
          </div>
          <span className="t-sm c2 num">
            {[stampText(row.paidAt) ?? '결제 시각 확인 중', row.card && cardName(row.card)]
              .filter(Boolean)
              .join(', ')}
          </span>
          <span className="t-xs c3 num">{`주문번호 ${row.orderNo}`}</span>
          {note && <span className="t-sm c2 num">{note}</span>}
        </div>
        {row.tripId === null ? (
          <div className="row">
            <Button
              size="sm"
              to={payPaths.paying(row.checkoutId)}
              aria-label={`${row.orderName} 주문 상태 보기`}
            >
              주문 상태 보기
            </Button>
          </div>
        ) : (
          <TripLinks row={row} tripId={row.tripId} />
        )}
      </div>
      <span className="t-md w6 num fn">{formatMoney(row.amount, row.currency)}</span>
    </li>
  );
}

/** 로그인한 사람의 결제 내역. 예약에 실패해 돌려준 결제와 취소한 예약도 나온다 */
export function PaymentsScreen({ owner }: { owner: number }) {
  const list = usePayments(owner);
  const { data, isError, isFetching } = list;
  const retry = () => void list.refetch();
  const rows = data?.pages.flatMap((page) => page.items) ?? [];
  // 앞서 받은 것이 빈 목록뿐인데 다시 읽지 못했으면, 결제한 적이 없다고 하지 않고 읽지 못했다고 한다
  if (!data || (isError && rows.length === 0)) {
    return (
      <section className="pnl">
        <div className="pnl-b g12">
          {isError ? (
            <LoadFailed text="결제 내역을 불러오지 못했습니다." retry={retry} busy={isFetching} />
          ) : (
            <Loading text="결제 내역을 불러오는 중입니다" />
          )}
        </div>
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="pnl">
        <div className="pnl-b g12">
          <p className="t-md">아직 결제한 내역이 없습니다.</p>
          <div className="row">
            <Button kind="pri" to={routes.search}>
              새 검색
            </Button>
          </div>
        </div>
      </section>
    );
  }
  return (
    <>
      {isError && !list.isFetchNextPageError && (
        <LoadFailed
          text="최신 내용을 불러오지 못해 앞서 받은 결제 내역을 보여 줍니다."
          retry={retry}
          busy={isFetching}
        />
      )}
      <section className="pnl clip" aria-label="결제 목록">
        <ul>
          {rows.map((row, i) => (
            <Payment key={row.checkoutId} row={row} first={i === 0} />
          ))}
        </ul>
        <MoreButton list={list} what="결제 내역" />
      </section>
      <p className="t-sm c3">환불은 결제한 카드로 처리되며, 카드사에 따라 며칠 걸릴 수 있습니다.</p>
    </>
  );
}
