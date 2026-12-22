import { Link } from 'react-router';
import { searchPaths } from '@/features/search/searchRef';
import type {
  TripDetail,
  TripLeg,
  TripPlaces,
  TripScheduleType,
  TripSummary,
} from '@/shared/api/trips';
import { Note } from '@/shared/ui/Status';
import { LoadFailed, Loading } from './LoadNotice';
import { TripDay, TripEvent } from './TripDay';
import { TripFrame } from './TripFrame';
import { TripStatusBadge } from './TripStatusBadge';
import { dayText, periodText, roomText, tripLegView, whenText } from './tripView';

const codeText = (bookingNo: string | null) =>
  bookingNo === null ? undefined : `예약번호 ${bookingNo}`;

/** 추천 장소로 가는 길. 받아 둔 추천이 없으면 새로 찾으러 간다 */
function PlacesLink({ places }: { places: TripPlaces }) {
  return (
    <Link className="lnk w5" to={searchPaths.places(places)}>
      {places.count > 0 ? `추천 장소 ${places.count}곳 보기` : '추천 장소 찾기'}
    </Link>
  );
}

/** 일정 한 줄. 종류만 오므로 자세한 값은 항공 · 숙소 · 장소에서 읽는다 */
function Event({
  type,
  trip,
  showPlaces,
}: {
  type: TripScheduleType;
  trip: TripDetail;
  /** 자유 일정이 없는 여행(1박)은 체크인 줄에 추천 장소를 둔다 */
  showPlaces: boolean;
}) {
  const { flight, stay, places } = trip;
  const fly = (leg: TripLeg) => {
    const { time, route, sub } = tripLegView(leg, flight);
    return <TripEvent time={time} title={route} sub={sub} code={codeText(flight.bookingNo)} />;
  };
  switch (type) {
    case 'OUTBOUND_FLIGHT':
      return fly(flight.outbound);
    case 'INBOUND_FLIGHT':
      return flight.inbound && fly(flight.inbound);
    case 'CHECK_IN':
      return (
        <TripEvent
          time="체크인"
          title={stay.hotelName}
          sub={
            <>
              {[stay.address, roomText(stay)].filter(Boolean).join(', ')}
              {showPlaces && (
                <>
                  {'. '}
                  <PlacesLink places={places} />
                </>
              )}
            </>
          }
          code={codeText(stay.bookingNo)}
        />
      );
    case 'CHECK_OUT':
      return <TripEvent time="체크아웃" title={stay.hotelName} />;
    case 'FREE':
      return <TripEvent time="종일" title="자유 일정" sub={<PlacesLink places={places} />} />;
  }
}

/**
 * 예약한 여행 한 건. 요약은 목록에서 받은 값으로 먼저 보여 주고, 일정은 상세를 받으면 그린다.
 * 체크인 · 체크아웃 시각과 문서는 서버에 없어 적지 않는다.
 */
export function BookedTrip({
  summary,
  detail,
  failed,
  busy,
  retry,
}: {
  summary: TripSummary;
  detail: TripDetail | undefined;
  /** 상세를 불러오지 못했다. 앞서 받은 상세가 있으면 그대로 보여 주고 그 사실을 알린다 */
  failed: boolean;
  busy: boolean;
  retry: () => void;
}) {
  const hasFree = detail?.schedule.some((day) => day.items.includes('FREE')) ?? false;
  return (
    <TripFrame
      title={summary.title}
      badge={<TripStatusBadge status={summary.status} />}
      when={whenText(summary)}
      facts={[
        ['기간', periodText(summary)],
        ['인원', `성인 ${summary.travelerCount}명`],
        ['주문번호', summary.orderNo],
      ]}
    >
      {summary.status === 'UNDER_REVIEW' && (
        <div className="pnl-b">
          <Note tone="y" icon="warning--alt">
            이 여행의 결제가 취소되어 운영자가 확인하고 있습니다. 예약은 확인이 끝날 때까지 확정으로
            보지 않습니다.
          </Note>
        </div>
      )}
      {detail && failed && (
        <div className="pnl-b">
          <LoadFailed
            text="최신 일정을 불러오지 못해 앞서 받은 일정을 보여 줍니다."
            retry={retry}
            busy={busy}
          />
        </div>
      )}
      {detail ? (
        <ol className="tl" aria-label="날짜별 일정">
          {detail.schedule.map((day, i) => (
            <TripDay key={day.date} date={dayText(day)} first={i === 0}>
              {day.items.map((type) => (
                <Event
                  key={type}
                  type={type}
                  trip={detail}
                  showPlaces={!hasFree && type === 'CHECK_IN'}
                />
              ))}
            </TripDay>
          ))}
        </ol>
      ) : (
        <div className="pnl-b">
          {failed ? (
            <LoadFailed text="여행 일정을 불러오지 못했습니다." retry={retry} busy={busy} />
          ) : (
            <Loading text="여행 일정을 불러오는 중입니다" />
          )}
        </div>
      )}
    </TripFrame>
  );
}
