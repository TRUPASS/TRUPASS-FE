import type { ReactNode } from 'react';
import { formatKrw } from '@/shared/lib/format';
import { PAY, REQ, U, V1 } from '@/shared/sample/data';
import { Kv } from '@/shared/ui/Status';

interface PaySummaryProps {
  /** 결제 금액. 서버가 준 합계를 그대로 쓴다 */
  total: string;
  /** 항목별 금액 (항공권 · 숙소) */
  items?: readonly { name: string; amount: string }[];
  /** 결제수단 */
  card: ReactNode;
  /** 결제한 시각. 모르면 줄을 두지 않는다 */
  paidAt?: string;
  orderNo: string;
}

/** 결제 요약: 결제 금액 · 결제수단 · 결제 일시 · 주문번호. 결제 완료와 내 여행의 오른쪽 칸이 함께 쓴다. */
export function PaySummary({ total, items = [], card, paidAt, orderNo }: PaySummaryProps) {
  return (
    <section className="pnl">
      <div className="pnl-h">
        <h2 className="t-h3">결제 요약</h2>
      </div>
      <div className="pnl-b pnl-kv">
        <Kv k="결제 금액" line={false}>
          <span className="t-h3 num">{total}</span>
        </Kv>
        {items.map(({ name, amount }, i) => (
          <Kv key={i} k={name}>
            <span className="num">{amount}</span>
          </Kv>
        ))}
        <Kv k="결제수단">{card}</Kv>
        {paidAt && (
          <Kv k="결제 일시">
            <span className="num">{paidAt}</span>
          </Kv>
        )}
        <Kv k="주문번호">{orderNo}</Kv>
      </div>
    </section>
  );
}

/** 예시 결제 요약 */
export function SamplePaySummary() {
  return (
    <PaySummary
      total={formatKrw(V1.total)}
      card={
        <>
          {U.card}
          <br />
          <span className="t-sm c2">일시불</span>
        </>
      }
      paidAt={PAY.at}
      orderNo={REQ.order}
    />
  );
}
