import { cardName } from '@/features/paymentMethod/card';
import { stampText } from '@/features/search/progressText';
import type { CheckoutDraft, CheckoutProgress } from '@/shared/api/checkout';
import { formatMoney } from '@/shared/lib/format';
import { Kv } from '@/shared/ui/Status';

/** 승인 기록: 회원이 승인한 금액과 시각. 카드는 이 탭에서 만든 초안이 있을 때만 안다 */
export function OrderApproval({
  progress,
  draft,
  amount = true,
}: {
  progress: CheckoutProgress;
  draft?: CheckoutDraft | null;
  /** 승인 금액을 함께 적는가 */
  amount?: boolean;
}) {
  const approvedAt = stampText(progress.approvedAt);
  return (
    <section className="pnl">
      <div className="pnl-h">
        <h2 className="t-h3">승인 기록</h2>
      </div>
      <div className="pnl-b pnl-kv">
        {amount && (
          <Kv k="승인 금액" line={false}>
            <span className="num w5">{formatMoney(progress.totalAmount, progress.currency)}</span>
          </Kv>
        )}
        {approvedAt && (
          <Kv k="승인 시각" line={amount}>
            <span className="num">{approvedAt}</span>
          </Kv>
        )}
        {draft && <Kv k="결제수단">{cardName(draft.card)}</Kv>}
      </div>
    </section>
  );
}
