import { formatMoney } from '@/shared/lib/format';
import type { TripDetail, TripPaymentItem } from '@/shared/api/trips';
import { Icon } from '@/shared/ui/Icon';
import { TripStatusBadge } from './TripStatusBadge';
import { dayText, periodText, roomText, tripLegView } from './tripView';

const bookingText = (bookingNo: string | null) =>
  bookingNo && <span className="t-xs c3 num">{`예약번호 ${bookingNo}`}</span>;

/** 예약 내역: 예약한 항공권과 숙소, 판매자가 준 예약번호와 항목별 금액 */
export function TripBookings({ trip }: { trip: TripDetail }) {
  const { summary, flight, stay, payment } = trip;
  const { outbound, inbound } = flight;
  const price = (category: TripPaymentItem['category']) => {
    const item = payment.items.find((i) => i.category === category);
    return (
      <div className="pr">
        {item && <span className="t-h3 num">{formatMoney(item.amount, payment.currency)}</span>}
        <TripStatusBadge status={summary.status} />
      </div>
    );
  };
  const flightNos = [outbound.flightNo, inbound?.flightNo].filter(Boolean).join(' / ');
  return (
    <section className="pnl">
      <div className="pnl-h jb">
        <h2 className="t-h3">예약 내역</h2>
        <span className="t-sm c3">{`${periodText(summary)}, 성인 ${summary.travelerCount}명`}</span>
      </div>
      <div className="li first">
        <Icon name="plane" size={20} className="c2" />
        <div className="g2 grow">
          <span className="t-md w6">{`${flight.airlineName} ${flightNos}`.trim()}</span>
          <span className="t-sm c2">{tripLegView(outbound, flight).line}</span>
          {inbound && <span className="t-sm c2">{tripLegView(inbound, flight).line}</span>}
          {bookingText(flight.bookingNo)}
        </div>
        {price('FLIGHT')}
      </div>
      <div className="li">
        <Icon name="hotel" size={20} className="c2" />
        <div className="g2 grow">
          <span className="t-md w6">{stay.hotelName}</span>
          <span className="t-sm c2">
            {`${dayText({ date: stay.checkIn, endDate: stay.checkOut })}, ${stay.nights}박, ${roomText(stay)}`}
          </span>
          {stay.address && <span className="t-sm c2">{stay.address}</span>}
          {bookingText(stay.bookingNo)}
        </div>
        {price('STAY')}
      </div>
    </section>
  );
}
