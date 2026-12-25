import { useEffect, useState } from 'react';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import { ITEM_LABEL } from '@/features/mandate/labels';
import { cardName } from '@/features/paymentMethod/card';
import { searchPaths } from '@/features/search/searchRef';
import { routes } from '@/app/routes';
import type { CheckoutDraft } from '@/shared/api/checkout';
import type { SearchKey } from '@/shared/api/queries/searches';
import { cx } from '@/shared/lib/cx';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';
import type { CheckoutProblem } from './messages';
import { PAY_TRAVELERS_ID } from './PayTravelers';
import type { CheckoutFlow } from './useCheckoutFlow';

const two = (n: number) => String(n).padStart(2, '0');

/** 승인 마감까지 남은 시간. 1초마다 고친다 (스크린리더에는 바뀔 때마다 읽어 주지 않는다) */
function TimeLeft({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  return (
    <span className="t-sm w5 num" role="timer" aria-live="off">
      {`${Math.floor(left / 60)}분 ${two(left % 60)}초`}
    </span>
  );
}

/** 서버가 확정한 금액: 항목별 금액 · 합계 · 카드 · 승인 마감 */
function Confirmed({ draft }: { draft: CheckoutDraft }) {
  const money = (amount: number) => formatMoney(amount, draft.currency);
  return (
    <>
      <p className="vh" role="status">
        {`결제 금액이 확정됐습니다. 합계 ${money(draft.totalAmount)}`}
      </p>
      {draft.priceChanged && (
        <Note tone="y" icon="warning--alt">
          검색할 때와 금액이 달라졌습니다. 바뀐 금액을 확인한 뒤 승인해 주세요.
        </Note>
      )}
      {draft.travelers.some((t) => t.passportExpiresSoon) && (
        <Note tone="y" icon="warning--alt">
          여권 만료일이 가까운 여행자가 있습니다. 목적지의 입국 조건을 확인해 주세요.
        </Note>
      )}
      <div>
        {draft.items.map((item, i) => {
          const changed = item.amount !== item.searchedAmount;
          return (
            <div key={item.merchantId} className={cx('sl', i === 0 && 'first')}>
              <span className="k">{ITEM_LABEL[item.category]}</span>
              <div className="g2 grow">
                <span className="t-sm">{item.title}</span>
                {changed && (
                  <span className="t-xs w5 cwarn num">
                    {`검색할 때 ${money(item.searchedAmount)} → ${money(item.amount)}`}
                  </span>
                )}
              </div>
              <span className="t-sm num w5 fn">{money(item.amount)}</span>
            </div>
          );
        })}
      </div>
      <div className="hr" />
      <div className="row jb">
        <span className="t-md w6">합계</span>
        <span className="t-h2 num">{money(draft.totalAmount)}</span>
      </div>
      <div className="g2">
        <div className="row jb">
          <span className="t-sm c2">결제수단</span>
          <span className="t-sm w5">{cardName(draft.card)}</span>
        </div>
        <div className="row jb">
          <span className="t-sm c2">승인 마감까지</span>
          <TimeLeft until={draft.expiresAt} />
        </div>
      </div>
    </>
  );
}

/** 결제하지 못한 이유와 이어서 할 일 */
function Problem({
  problem,
  searchKey,
  locked,
  onRetry,
}: {
  problem: CheckoutProblem;
  searchKey: SearchKey;
  /** 아직 채우지 않은 것이 있어 다시 시도할 수 없다 (아래의 큰 버튼과 같다) */
  locked: boolean;
  onRetry: () => void;
}) {
  const { next } = problem;
  return (
    <div className="g8" role={problem.soft ? 'status' : 'alert'}>
      <Note tone={problem.soft ? '' : 'y'} icon={problem.soft ? 'information' : 'warning--alt'}>
        {problem.message}
      </Note>
      {next === 'travelers' && (
        <Button size="sm" onClick={() => document.getElementById(PAY_TRAVELERS_ID)?.focus()}>
          탑승객 · 투숙객 확인하기
        </Button>
      )}
      {next === 'results' && (
        <Button size="sm" to={searchPaths.results(searchKey)}>
          검색 결과로
        </Button>
      )}
      {next === 'mandate' && (
        // 유효한 권한이 있어도 건너뛰지 않고 새로 등록하게 한다
        <Button size="sm" to={searchPaths.mandate(searchKey)} state={MANDATE_AGAIN}>
          결제 권한 등록하기
        </Button>
      )}
      {next === 'passkeys' && (
        <Button size="sm" to={routes.passkeys}>
          패스키 등록하기
        </Button>
      )}
      {next === 'retry' && (
        <Button size="sm" icon="renew" disabled={locked} onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  );
}

const BUSY_LABEL = {
  quote: '금액을 확인하는 중',
  approve: '승인하는 중',
  check: '주문 상태를 확인하는 중',
  resume: '앞서 확인한 금액을 불러오는 중',
} as const;

/**
 * 결제 확인의 오른쪽 칸. [결제 금액 확인]으로 서버가 금액을 확정하면 항목별 금액 · 합계를 보여 주고, 그 뒤에만 승인할 수 있다.
 * 아직 채우지 않은 것(여행자 · 동의)이 있으면 버튼을 막고 이유를 적는다.
 */
export function OrderRail({
  flow,
  blockers,
  searchKey,
}: {
  flow: Omit<CheckoutFlow, 'quote' | 'approve'> & { quote: () => void; approve: () => void };
  /** 다음으로 넘어갈 수 없는 이유들 */
  blockers: string[];
  searchKey: SearchKey;
}) {
  const { draft, busy, problem, unsure } = flow;
  const locked = busy !== null || blockers.length > 0 || problem?.blocked === true;
  return (
    <aside className="two-r">
      <section className="pnl" aria-labelledby="pay-amount-h" aria-busy={busy !== null}>
        <div className="pnl-h jb">
          <h2 id="pay-amount-h" className="t-h3">
            결제 금액
          </h2>
          <span className="t-xs c3">{draft ? '판매자가 확정한 금액' : '금액 확인 전'}</span>
        </div>
        <div className="pnl-b g12">
          {draft ? (
            <Confirmed key={draft.checkoutId} draft={draft} />
          ) : (
            <p className="t-sm c2">
              항공사와 숙소에 지금 금액을 물어 결제 금액을 확정합니다. 이 단계에서는 결제되지
              않습니다.
            </p>
          )}
          {problem && (
            <Problem
              problem={problem}
              searchKey={searchKey}
              locked={locked}
              onRetry={draft ? flow.approve : flow.quote}
            />
          )}
          {blockers.length > 0 && !unsure && (
            <ul className="g4 t-sm c2" aria-label="결제하기 전에 할 일">
              {blockers.map((text) => (
                <li key={text}>{`· ${text}`}</li>
              ))}
            </ul>
          )}
          {busy ? (
            <Button kind="pri" size="lg" className="fill" disabled>
              <Spinner />
              {BUSY_LABEL[busy]}
            </Button>
          ) : unsure ? (
            <Button kind="pri" size="lg" className="fill" icon="renew" onClick={flow.recheck}>
              주문 상태 확인
            </Button>
          ) : draft ? (
            <Button
              kind="pri"
              size="lg"
              className="fill"
              icon={draft.passkeyRequired ? 'fingerprint-recognition' : undefined}
              iconSize={20}
              disabled={locked}
              onClick={flow.approve}
            >
              {draft.passkeyRequired ? '패스키로 승인하고 결제' : '승인하고 결제'}
            </Button>
          ) : (
            <Button kind="pri" size="lg" className="fill" disabled={locked} onClick={flow.quote}>
              결제 금액 확인
            </Button>
          )}
          <span className="t-xs c3">
            {draft
              ? '승인 한 번으로 판매자 2곳에 차례로 결제합니다. 한 곳이라도 실패하면 전부 취소하고 결제 전 상태로 되돌립니다.'
              : '금액을 확인한 뒤 승인해야 결제가 시작됩니다.'}
          </span>
        </div>
      </section>
    </aside>
  );
}
