import { useId } from 'react';
import { Link } from 'react-router';
import { useTripSummary } from '@/shared/api/queries/trips';
import type { TripSummary } from '@/shared/api/trips';
import { formatMoney } from '@/shared/lib/format';
import { cx } from '@/shared/lib/cx';
import { Icon } from '@/shared/ui/Icon';
import { tripPath } from './tripRef';
import { TripStatusBadge } from './TripStatusBadge';
import { periodText, whenText } from './tripView';

/** 여행 한 줄. 상세에서 더 새로 받은 상태가 있으면 그것을 적는다 */
function TripRow({ listed, first }: { listed: TripSummary; first: boolean }) {
  const trip = useTripSummary(listed.tripId) ?? listed;
  return (
    <Link className={cx('li trip-row', first && 'first')} to={tripPath(trip.tripId)}>
      <div className="g2 grow">
        <div className="row g10 wrap">
          <span className="t-md w6">{trip.title}</span>
          <TripStatusBadge status={trip.status} />
        </div>
        <span className="t-sm c2 num">
          {[periodText(trip), `성인 ${trip.travelerCount}명`].join(', ')}
        </span>
        <span className="t-sm c2">{`${trip.airlineName}, ${trip.hotelName}`}</span>
      </div>
      <div className="pr">
        <span className="t-md w6 num">{formatMoney(trip.totalAmount, trip.currency)}</span>
        {trip.phase !== 'PAST' && trip.status !== 'CANCELLED' && (
          <span className="t-xs c3 num">{whenText(trip)}</span>
        )}
      </div>
      <Icon name="chevron--right" size={20} className="c3" />
    </Link>
  );
}

/** 여행을 한 줄씩 요약한다. 누르면 그 여행의 일정으로 간다 */
export function TripRows({
  title,
  trips,
  empty,
}: {
  title: string;
  trips: TripSummary[];
  /** 여행이 없을 때의 안내 */
  empty?: string;
}) {
  const titleId = useId();
  return (
    <section className="pnl clip" aria-labelledby={titleId}>
      <div className="pnl-h jb">
        <h2 id={titleId} className="t-h3">
          {title}
        </h2>
        {trips.length > 0 && <span className="t-sm c3">{`${trips.length}건`}</span>}
      </div>
      {trips.map((trip, i) => (
        <TripRow key={trip.tripId} listed={trip} first={i === 0} />
      ))}
      {trips.length === 0 && empty && (
        <div className="pnl-b">
          <p className="t-sm c3">{empty}</p>
        </div>
      )}
    </section>
  );
}
