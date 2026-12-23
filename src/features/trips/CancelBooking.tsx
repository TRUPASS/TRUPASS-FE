import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { routes } from '@/app/routes';
import type { CancellationQuote } from '@/shared/api/checkout';
import { useBookingUpdate, useCancellationQuote } from '@/shared/api/queries/checkouts';
import type { TripSummary } from '@/shared/api/trips';
import { useSignedInUser } from '@/shared/auth/member';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Kv, Note, Spinner } from '@/shared/ui/Status';
import { cancelProblem, useCancelBooking, type CancelProblem } from './cancelRequest';
import { CANCEL_STARTED } from './cancelStage';
import { Loading } from './LoadNotice';
import { tripPath } from './tripRef';

/** 항목마다 결제한 금액 · 취소 수수료 · 돌려받을 금액. 금액은 모두 서버가 준 값이다 */
function Quote({ quote }: { quote: CancellationQuote }) {
  const money = (amount: number) => formatMoney(amount, quote.currency);
  return (
    <>
      <table className="vt pt-t quote-t">
        <thead>
          <tr>
            <th scope="col">예약</th>
            <th scope="col">결제 금액</th>
            <th scope="col">취소 수수료</th>
            <th scope="col" className="tr">
              돌려받을 금액
            </th>
          </tr>
        </thead>
        <tbody>
          {quote.items.map((item, i) => (
            <tr key={i}>
              <th scope="row">{item.title}</th>
              <td data-l="결제 금액" className="num">
                {money(item.amount)}
              </td>
              <td data-l="취소 수수료" className="num">
                {money(item.feeAmount)}
              </td>
              <td data-l="돌려받을 금액" className="tr num w6">
                {money(item.refundAmount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pnl-b pnl-kv">
        <Kv k="결제한 금액">
          <span className="num">{money(quote.totalAmount)}</span>
        </Kv>
        <Kv k="취소 수수료">
          <span className="num">{money(quote.feeAmount)}</span>
        </Kv>
        <Kv k="돌려받을 금액">
          <span className="t-h3 num">{money(quote.refundAmount)}</span>
        </Kv>
      </div>
    </>
  );
}

/** 하지 못한 이유와 이어서 할 일 */
function Problem({ problem, retry }: { problem: CancelProblem; retry?: () => void }) {
  return (
    <div className="g12" role={problem.soft ? 'status' : 'alert'}>
      <Note tone={problem.soft ? '' : 'y'} icon={problem.soft ? 'information' : 'warning--alt'}>
        {problem.message}
      </Note>
      {problem.next === 'passkeys' && (
        <div className="row">
          <Button to={routes.passkeys}>패스키 관리로</Button>
        </div>
      )}
      {retry && problem.next !== 'stop' && (
        <div className="row">
          <Button icon="renew" onClick={retry}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * 예약 취소 창. 열면 환불 견적을 받아 보여 주고, 확인하면 패스키 창을 띄운 뒤 취소를 시작한다.
 * 그사이 돌려받을 금액이 줄었으면 견적을 다시 받아 처음부터 다시 확인받는다. 다시 받는 동안 앞 금액으로는 취소할 수 없다.
 */
function CancelDialog({
  tripId,
  owner,
  onClose,
  onStarted,
}: {
  tripId: number;
  owner: number;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { data, error, isFetching, refetch } = useCancellationQuote(tripId, owner);
  const { busy, problem, cancel } = useCancelBooking(tripId, owner, onStarted);
  const { reload } = useBookingUpdate(tripId);
  const quote = data && !isFetching && !error ? data : null;
  const quoteProblem = error && !isFetching ? cancelProblem(error) : null;

  // 이미 취소됐거나 출발일이 됐다는 답이면 창 뒤의 화면이 낡은 것이다
  const outdated = quoteProblem?.reload === true;
  useEffect(() => {
    if (outdated) reload();
  }, [outdated, reload]);

  const confirm = async () => {
    if (!quote) return;
    const found = await cancel(quote);
    if (found?.next === 'requote') void refetch();
  };
  const stopped = problem?.next === 'stop' || quoteProblem !== null;

  return (
    <Modal
      title="예약 취소"
      sub="항공권과 숙소를 함께 취소합니다. 취소한 예약은 되돌릴 수 없습니다."
      onClose={busy ? undefined : onClose}
      foot={
        <>
          <Button disabled={busy} onClick={onClose}>
            닫기
          </Button>
          {!stopped && (
            <Button
              kind="pri"
              icon={busy ? undefined : 'fingerprint-recognition'}
              disabled={!quote || busy}
              aria-busy={busy}
              onClick={() => void confirm()}
            >
              {busy && <Spinner />}
              {busy ? '취소를 요청하는 중' : '패스키로 예약 취소'}
            </Button>
          )}
        </>
      }
    >
      {isFetching ? (
        <div className="pnl-b">
          <Loading text="판매자에게 돌려받을 금액을 확인하는 중입니다" />
        </div>
      ) : (
        quote && <Quote quote={quote} />
      )}
      <div className="pnl-b g12">
        {quote?.refundAmount === 0 && (
          <Note tone="y" icon="warning--alt">
            <b className="w6">돌려받을 금액이 없습니다.</b> 판매자 취소 수수료가 결제한 금액과 같아,
            취소해도 환불되지 않습니다.
          </Note>
        )}
        {quote && quote.refundAmount > 0 && (
          <p className="t-sm c2">
            돌려받을 금액은 결제한 카드로 처리되며, 카드사에 따라 며칠 걸릴 수 있습니다.
          </p>
        )}
        {quoteProblem && <Problem problem={quoteProblem} retry={() => void refetch()} />}
        {problem && <Problem problem={problem} />}
      </div>
    </Modal>
  );
}

/**
 * 여행 상세의 예약 취소. 서버가 지금 취소할 수 있다고 한 여행에만 버튼을 둔다.
 * 취소를 시작하면 그 여행의 화면에서 결과를 이어서 보여 준다.
 */
export function CancelBooking({
  trip,
  cancellable,
}: {
  trip: TripSummary;
  /** 서버가 취소할 수 있다고 답했고, 취소하는 중이 아니다 */
  cancellable: boolean;
}) {
  const owner = useSignedInUser()?.userId;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const path = tripPath(trip.tripId);

  // 답을 기다리는 사이 다른 화면으로 갔으면 데려오지 않는다. 취소는 서버에서 이어지고, 내 여행을 열면 결과가 보인다
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const onStarted = () => {
    if (!here.current) return;
    setOpen(false);
    // 내 여행 목록에서 시작했으면 그 여행의 화면으로 간다: 취소가 끝나면 목록의 첫 여행이 바뀌어 결과를 볼 수 없다
    const same = pathname === path;
    void navigate(path, { state: CANCEL_STARTED, replace: same, preventScrollReset: same });
  };

  return (
    <>
      {cancellable && (
        <section className="pnl" aria-labelledby="trip-cancel-h">
          <div className="pnl-h">
            <h2 id="trip-cancel-h" className="t-h3">
              예약 취소
            </h2>
          </div>
          <div className="pnl-f stack">
            <p className="t-sm c2 grow">
              출발 전날(한국 날짜)까지 항공권과 숙소를 함께 취소할 수 있습니다. 판매자 취소 수수료를
              뺀 금액이 결제한 카드로 돌아갑니다. 돌려받을 금액을 먼저 보여 드립니다.
            </p>
            <Button onClick={() => setOpen(true)}>예약 취소</Button>
          </div>
        </section>
      )}
      {open && owner !== undefined && (
        <CancelDialog
          tripId={trip.tripId}
          owner={owner}
          onClose={() => setOpen(false)}
          onStarted={onStarted}
        />
      )}
    </>
  );
}
