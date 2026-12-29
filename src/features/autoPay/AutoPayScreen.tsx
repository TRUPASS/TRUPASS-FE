import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import { Navigate } from 'react-router';
import { routes } from '@/app/routes';
import { payPaths } from '@/features/pay/checkoutRef';
import { OrderNotice } from '@/features/pay/OrderLookup';
import { PayShell } from '@/features/pay/PayShell';
import { cardName } from '@/features/paymentMethod/card';
import { summaryOf } from '@/features/results/searchResult';
import { searchPaths } from '@/features/search/searchRef';
import type { AutoPayment, AutoPaymentState, ServerClock } from '@/shared/api/autoPayment';
import { ApiError } from '@/shared/api/client';
import { useSearchAutoPayment, useStopAutoPayment } from '@/shared/api/queries/autoPayments';
import { checkoutGone } from '@/shared/api/queries/checkouts';
import { useCombination, type SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { cx } from '@/shared/lib/cx';
import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';
import { autoPayPoll, clockLeft, useSecondsLeft } from './countdown';
import { autoPayMoney, autoPayResult, autoPayUnpaid, autoPayWaiting } from './result';
import { STOP_TOO_LATE, stopFailureText } from './stop';
import { TestPaymentNote } from './TestPaymentNote';

const TAB = '자동 결제';
const STARTING = '결제를 시작하고 있습니다';
const RECHECKING =
  '자동 결제 상태를 불러오지 못해 다시 확인하고 있습니다. 멈추지 않았다면 결제는 서버에서 예정대로 진행됩니다.';

const preparingText = ({ amount }: AutoPayment) =>
  amount === null
    ? '1순위 조합의 확정 금액과 조건을 확인하고 있습니다.'
    : '조합 안내 메일을 보내고 있습니다.';

function headOf(auto: AutoPayment | null | undefined): string {
  if (!auto) return '자동 결제 상태를 확인합니다';
  if (auto.status === 'PREPARING') return '자동 결제를 준비하고 있습니다';
  if (auto.status === 'SCHEDULED') return '곧 자동으로 결제합니다';
  return autoPayUnpaid(auto) ? autoPayResult(auto).title : '자동 결제 상태를 확인합니다';
}

/** 스크린리더에 알리는 말. 매초 읽지 않게 1분 단위와 상태가 바뀔 때만 글이 바뀐다 */
function Announce({ auto, clock }: { auto: AutoPayment; clock: ServerClock }) {
  const left = useSecondsLeft(auto.scheduledAt, clock);
  const text = autoPayUnpaid(auto)
    ? `${autoPayResult(auto).title}. ${autoPayResult(auto).reason}`
    : auto.status === 'PREPARING'
      ? preparingText(auto)
      : auto.status !== 'SCHEDULED' || left === null
        ? ''
        : left === 0
          ? `${STARTING}.`
          : `자동 결제까지 약 ${Math.ceil(left / 60)}분 남았습니다.`;
  return (
    <p className="vh" role="status">
      {text}
    </p>
  );
}

/** 결제까지 남은 시간. 0초가 돼도 화면은 결제를 요청하지 않는다. 서버가 시작했는지 상태만 다시 읽는다 */
function Countdown({ auto, clock }: { auto: AutoPayment; clock: ServerClock }) {
  const left = useSecondsLeft(auto.scheduledAt, clock);
  if (!left) {
    return (
      <div className="g4">
        <div className="row g8">
          <Spinner />
          <span className="t-h3">{STARTING}</span>
        </div>
        <p className="t-sm c2">
          서버가 결제를 시작하면 결제 진행 화면으로 넘어갑니다. 몇 초 걸릴 수 있습니다.
        </p>
      </div>
    );
  }
  return (
    <div className="g4">
      <h2 className="t-md w6">결제까지 남은 시간</h2>
      <span className="ap-left num" role="timer" aria-live="off">
        {clockLeft(left)}
      </span>
      <p className="t-sm c2">
        {`시간이 다 되면 버튼을 누르지 않아도 등록한 카드로 ${
          auto.amount === null ? '' : `${autoPayMoney(auto, auto.amount)}을 `
        }결제합니다. 이 화면을 닫아도 그대로 진행됩니다.`}
      </p>
    </div>
  );
}

/** 고른 조합. 항목마다의 금액은 검색에서 본 값이라 적지 않고, 확정 금액은 옆 칸에 적는다 */
function Picked({ searchKey }: { searchKey: SearchKey }) {
  const { data } = useCombination(searchKey.searchId, searchKey.versionNo);
  if (!data) return null;
  return (
    <section className="pnl" aria-labelledby="ap-picked-h">
      <div className="pnl-h">
        <h2 id="ap-picked-h" className="t-h3">
          결제할 조합
        </h2>
      </div>
      <div className="pnl-b">
        {summaryOf(data).sum.lines.map((line, i) => (
          <div key={`${i}-${line.k}`} className={cx('sl', i === 0 && 'first')}>
            <span className="k">{line.k}</span>
            <div className="g2 grow">
              <span className="t-sm w5">{line.t}</span>
              {line.s && <span className="t-xs c3">{line.s}</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** 확정 금액과 카드. 아직 받지 않았으면 확인 중이라고 적는다 */
function Amount({ auto }: { auto: AutoPayment }) {
  const { amount, searchedAmount, card, orderName } = auto;
  const waiting = autoPayWaiting(auto);
  const changed = amount !== null && searchedAmount !== null && searchedAmount !== amount;
  return (
    <section className="pnl" aria-labelledby="ap-amount-h">
      <div className="pnl-h">
        <h2 id="ap-amount-h" className="t-h3">
          {waiting ? '결제 금액' : '자동 결제하려던 주문'}
        </h2>
      </div>
      <div className="pnl-b g12">
        {amount === null ? (
          <p className="t-sm c2">항공사와 숙소에서 확정 금액을 받는 중입니다.</p>
        ) : (
          <>
            {orderName && <span className="t-sm w5">{orderName}</span>}
            <div className="row jb">
              <span className="t-md w6">확정 금액</span>
              <span className="t-h2 num">{autoPayMoney(auto, amount)}</span>
            </div>
            {changed && (
              <Note tone="y" icon="information">
                {`검색에서 본 금액은 ${autoPayMoney(auto, searchedAmount)}이었습니다.${
                  waiting ? ' 판매자가 확정한 금액으로 결제합니다.' : ''
                }`}
              </Note>
            )}
          </>
        )}
        {auto.maxAmount !== null && (
          <div className="row jb">
            <span className="t-sm c2">서명한 최대 금액</span>
            <span className="t-sm w5 num">{autoPayMoney(auto, auto.maxAmount)}</span>
          </div>
        )}
        {card && (
          <div className="row jb">
            <span className="t-sm c2">결제 카드</span>
            <span className="t-sm w5">{cardName(card)}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function Columns({ children, auto }: { children: ReactNode; auto: AutoPayment }) {
  return (
    <div className="two">
      <div className="two-m">{children}</div>
      {(autoPayWaiting(auto) || auto.amount !== null) && (
        <aside className="two-r">
          <Amount auto={auto} />
        </aside>
      )}
    </div>
  );
}

/** 결제하지 않고 끝났다. 까닭과 돈이 빠졌는지, 이어서 할 일을 이 화면에서 알린다 */
function Result({ auto, box }: { auto: AutoPayment; box: Ref<HTMLElement> }) {
  const { reason, money, steps } = autoPayResult(auto);
  return (
    <Columns auto={auto}>
      <section ref={box} className="pnl" tabIndex={-1} aria-label="자동 결제 결과">
        <div className="pnl-b g16">
          <Note tone={auto.status === 'CANCELLED' ? '' : 'y'} icon="information">
            <div className="g4">
              <span className="w6 c1">{reason}</span>
              <span>{money}</span>
            </div>
          </Note>
          {auto.status !== 'CANCELLED' && auto.charge !== 'UNDER_REVIEW' && (
            <p className="t-sm c2">자동으로 다시 결제하지 않습니다.</p>
          )}
          <div className="row g8 wrap">
            {steps.map(({ label, to, state }, i) => (
              <Button
                key={label}
                kind={i === 0 ? 'pri' : undefined}
                size="lg"
                to={to}
                state={state}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      </section>
    </Columns>
  );
}

/**
 * 자동 결제의 남은 시간. 조합 · 확정 금액 · 카드와 남은 시간을 보여 주고, 결제가 시작되기 전까지 멈출 수 있다.
 * - 결제는 서버가 한다. 이 화면은 상태를 다시 읽을 뿐이고 0초가 돼도 결제를 요청하지 않는다.
 * - 결제가 시작됐으면 결제 진행 화면으로 바꿔 넣는다. 완료 화면으로는 그 화면이 보낸다.
 * - 결제하지 않고 끝났으면 여기서 까닭을 알린다. 시작하지 못한 주문은 승인 전이라 결제 진행 화면이 받지 못한다.
 * - 서버가 기능을 닫았어도(available=false) 이미 켠 자동 결제는 보여 준다.
 */
export function AutoPayScreen({ searchKey }: { searchKey: SearchKey }) {
  const owner = useSignedInUser()?.userId;
  const { data, error } = useSearchAutoPayment(owner, searchKey, autoPayPoll);
  const stop = useStopAutoPayment(owner, searchKey);
  const auto = data?.autoPayment;
  const box = useRef<HTMLElement>(null);
  const ended = auto ? autoPayUnpaid(auto) : false;
  const gone = ended && !stop.isIdle;
  // 누른 [멈추기]가 사라지므로 초점을 결과로 옮긴다
  useEffect(() => {
    if (gone) box.current?.focus();
  }, [gone]);

  if (auto && (auto.status === 'PAYING' || auto.status === 'COMPLETED') && auto.checkoutId) {
    return (
      <Navigate
        to={payPaths.paying(auto.checkoutId, searchKey)}
        replace
        // 멈추기를 보냈는데 결제가 시작됐으면 멈추지 못한 것이다. 멈추기의 답이 상태보다 늦게 와도 알린다
        state={stop.isIdle ? undefined : STOP_TOO_LATE}
      />
    );
  }
  return (
    <PayShell tab={TAB} head={headOf(auto)} current={3}>
      {auto && data && <Announce auto={auto} clock={data} />}
      {error && data && !ended && (
        <div role="status">
          <Note tone="y" icon="warning--alt">
            {RECHECKING}
          </Note>
        </div>
      )}
      {auto && data ? (
        ended ? (
          <Result auto={auto} box={box} />
        ) : (
          <Waiting auto={auto} clock={data} stop={stop} />
        )
      ) : (
        <Lookup data={data} error={error} searchKey={searchKey} />
      )}
    </PayShell>
  );
}

/** 아직 끝나지 않았다: 준비 중 · 남은 시간을 세는 중 · 이 화면이 모르는 상태 */
function Waiting({
  auto,
  clock,
  stop,
}: {
  auto: AutoPayment;
  clock: ServerClock;
  stop: ReturnType<typeof useStopAutoPayment>;
}) {
  return (
    <Columns auto={auto}>
      <section className="pnl" aria-label="자동 결제">
        <div className="pnl-b g16">
          {auto.status === 'PREPARING' ? (
            <div className="g4">
              <div className="row g8">
                <Spinner />
                <span className="t-h3">{preparingText(auto)}</span>
              </div>
              <p className="t-sm c2">
                아직 시간을 세지 않습니다. 조합 안내 메일을 보낸 뒤부터 고른 시간을 셉니다.
              </p>
            </div>
          ) : auto.status === 'SCHEDULED' && auto.scheduledAt !== null ? (
            <Countdown auto={auto} clock={clock} />
          ) : (
            <div className="g8">
              <p className="t-md">
                자동 결제의 지금 상태를 여기에서 보여 줄 수 없습니다. 내 여행과 결제 내역에서 확인해
                주세요.
              </p>
              <div className="row g8 wrap">
                <Button to={routes.trips}>내 여행 보기</Button>
                <Button to={routes.payments}>결제 내역 보기</Button>
              </div>
            </div>
          )}
          {autoPayWaiting(auto) && <TestPaymentNote />}
          {auto.cancellable && (
            <Button
              kind="pri"
              size="lg"
              className="fill"
              disabled={stop.isPending}
              onClick={() => stop.mutate(auto.autoPaymentId)}
            >
              {stop.isPending ? '멈추는 중' : '자동 결제 멈추기'}
            </Button>
          )}
          {stop.isError && (
            <p className="t-sm cbad" role="alert">
              {stopFailureText(stop.error)}
            </p>
          )}
          {auto.cancellable && (
            <span className="t-xs c3">
              멈추면 결제하지 않습니다. 조합은 남아 있어 직접 결제할 수 있습니다. 다른 조합을
              고르거나 수정 요청을 보내도 자동 결제는 멈춥니다.
            </span>
          )}
        </div>
      </section>
      {auto.status === 'SCHEDULED' && <Picked searchKey={auto} />}
    </Columns>
  );
}

/** 보여 줄 자동 결제가 없다: 불러오는 중 · 불러오지 못함 · 켜지 않은 검색 · 없는 검색 */
function Lookup({
  data,
  error,
  searchKey,
}: {
  data: AutoPaymentState | undefined;
  error: Error | null;
  searchKey: SearchKey;
}) {
  if (data) {
    return (
      <OrderNotice text="이 검색에는 자동 결제를 켜지 않았습니다.">
        <Button to={searchPaths.results(searchKey)}>검색 결과로</Button>
      </OrderNotice>
    );
  }
  if (checkoutGone(error)) {
    const message = error instanceof ApiError ? error.serverMessage : undefined;
    return <OrderNotice text={message ?? '자동 결제를 찾을 수 없습니다.'} />;
  }
  return (
    <section className="pnl">
      <div className="pnl-b">
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-md c2">
            {error ? RECHECKING : '자동 결제 상태를 불러오는 중입니다'}
          </span>
        </div>
      </div>
    </section>
  );
}
