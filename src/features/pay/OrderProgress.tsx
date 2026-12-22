import type { CheckoutDraft, CheckoutProgress } from '@/shared/api/checkout';
import { formatMoney } from '@/shared/lib/format';
import { Status } from '@/shared/ui/Status';
import { collectOf, sellersOf, stepCount, type SellerStage, type StepView } from './progress';

const STAGES: readonly [SellerStage, string][] = [
  ['HOLD', '확보'],
  ['PAY', '결제'],
  ['CONFIRM', '확정'],
];

const Stage = ({ view }: { view: StepView | null }) =>
  view ? <Status tone={view.tone}>{view.text}</Status> : <span className="t-sm c3">-</span>;

/**
 * 주문의 진행 상황: 내 카드 결제와 판매자별 확보 → 결제 → 확정이 어디까지 갔는지 보여 준다.
 * 진행률은 성공한 단계 수다. 좁은 화면에서는 표가 판매자마다 묶음으로 쌓인다.
 */
export function OrderProgress({
  progress,
  draft,
}: {
  progress: CheckoutProgress;
  /** 이 탭에서 만든 초안. 상품 이름과 항목별 금액은 여기에만 있다 */
  draft: CheckoutDraft | null;
}) {
  const { done, all } = stepCount(progress);
  const collect = collectOf(progress);
  const running = progress.status === 'IN_PROGRESS';
  return (
    <section className="pnl" aria-labelledby="pay-progress-h">
      <div className="pnl-h jb">
        <h2 id="pay-progress-h" className="t-h3">
          판매자별 진행 상황
        </h2>
        <span className="t-sm c2 num" role="status">
          {running
            ? `${all}단계 중 ${done}단계 완료`
            : progress.status === 'COMPENSATING'
              ? '되돌리는 중'
              : '모두 되돌림'}
        </span>
      </div>
      {running && (
        <div className="pnl-b pnl-bar">
          <div
            className="prog"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={all}
            aria-valuenow={done}
            aria-valuetext={`${all}단계 중 ${done}단계 완료`}
            aria-label="결제 진행"
          >
            <i style={{ width: `${all > 0 ? (done / all) * 100 : 0}%` }} />
          </div>
        </div>
      )}
      <table className="vt pt-t">
        <thead>
          <tr>
            <th scope="col">판매자와 상품</th>
            {STAGES.map(([stage, name]) => (
              <th key={stage} scope="col">
                {name}
              </th>
            ))}
            {draft && (
              <th scope="col" className="tr">
                금액
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sellersOf(progress, draft).map((seller) => (
            <tr key={seller.merchantId}>
              <th scope="row">
                <span className="t-md w6">{seller.name}</span>
              </th>
              {STAGES.map(([stage, name]) => (
                <td key={stage} data-l={name}>
                  <Stage view={seller.stages[stage]} />
                </td>
              ))}
              {draft && (
                <td className="tr t-md num w5">
                  {seller.amount === null ? '-' : formatMoney(seller.amount, draft.currency)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {collect && (
        <div className="addon">
          <span className="t-md w6">내 카드 결제</span>
          <span className="grow">
            <Status tone={collect.tone}>{collect.text}</Status>
          </span>
          <span className="t-md num w5">
            {formatMoney(progress.totalAmount, progress.currency)}
          </span>
        </div>
      )}
    </section>
  );
}
