import { cardName } from '@/features/paymentMethod/card';
import { PaySummary } from '@/features/pay/PaySummary';
import { stampText } from '@/features/search/progressText';
import type { TripDetail } from '@/shared/api/trips';
import { formatMoney } from '@/shared/lib/format';

const NAME = { FLIGHT: '항공권', STAY: '숙소', EXPERIENCE: '체험' } as const;

/** 예약한 여행의 결제 요약 */
export function TripPaySummary({ trip }: { trip: TripDetail }) {
  const { payment, summary } = trip;
  return (
    <PaySummary
      total={formatMoney(payment.totalAmount, payment.currency)}
      items={payment.items.map(({ category, title, amount }) => ({
        name: category ? NAME[category] : title,
        amount: formatMoney(amount, payment.currency),
      }))}
      card={cardName(payment)}
      paidAt={stampText(payment.paidAt)}
      orderNo={summary.orderNo}
    />
  );
}
