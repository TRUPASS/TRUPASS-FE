import { Link } from 'react-router';
import { searchPaths } from '@/features/search/searchRef';
import { useCombination } from '@/shared/api/queries/searches';
import type {
  TripDetail,
  TripLeg,
  TripPlaces,
  TripScheduleType,
  TripSummary,
} from '@/shared/api/trips';
import { AddToCalendar } from './AddToCalendar';
import { CancelNotice } from './CancelNotice';
import { shownStatus, type CancelStage } from './cancelStage';
import { LoadFailed, Loading } from './LoadNotice';
import { TripDay, TripEvent } from './TripDay';
import { TripFrame } from './TripFrame';
import { TripStatusBadge } from './TripStatusBadge';
import { dayText, periodText, roomText, tripLegView, whenText } from './tripView';

const codeText = (bookingNo: string | null) =>
  bookingNo === null ? undefined : `예약번호 ${bookingNo}`;

/**
 * 추천 장소로 가는 길. 받아 둔 추천이 없으면 새로 찾으러 간다.
 * 추천 장소 화면은 검색에서 지금 고른 숙소를 기준으로 한다. 예약한 뒤 다른 숙소로 바꿨으면 예약한 숙소의 장소가 아니므로
 * 보내지 않는다. 다른 탭에서 바꿨을 수 있어 받아 둔 조합은 믿지 않고, 화면을 연 뒤 새로 확인한 것만 쓴다.
 * 여행에는 숙소 번호가 없어 이름으로 견준다(둘 다 같은 숙소 후보에서 온 이름이다).
 */
function PlacesLink({ places, hotelName }: { places: TripPlaces; hotelName: string }) {
  const {
    data: picked,
    isError,
    isFetchedAfterMount,
  } = useCombination(places.searchId, places.versionNo, { staleTime: 0 });
  if (isError) return '추천 장소를 확인하지 못했습니다';
  if (!picked || !isFetchedAfterMount) return null;
  if (picked.stay.hotelName !== hotelName) {
    return '검색에서 다른 숙소로 바꿔 이 숙소의 추천 장소는 볼 수 없습니다';
  }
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
  const link = <PlacesLink places={places} hotelName={stay.hotelName} />;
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
                  <br />
                  {link}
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
      return <TripEvent time="종일" title="자유 일정" sub={link} />;
  }
}

/**
 * 예약한 여행 한 건. 요약은 목록에서 받은 값으로 먼저 보여 주고, 일정은 상세를 받으면 그린다.
 * 체크인 · 체크아웃 시각은 서버에 없어 적지 않는다. 문서는 문서함(TripDocBox)에서 따로 읽는다.
 */
export function BookedTrip({
  trip: summary,
  detail,
  stage,
  failed,
  busy,
  retry,
}: {
  trip: TripSummary;
  detail: TripDetail | undefined;
  /** 예약 취소 · 운영자 확인. 없으면 null */
  stage: CancelStage | null;
  /** 상세를 불러오지 못했다. 앞서 받은 상세가 있으면 그대로 보여 주고 그 사실을 알린다 */
  failed: boolean;
  busy: boolean;
  retry: () => void;
}) {
  const status = shownStatus(stage, summary.status);
  const hasFree = detail?.schedule.some((day) => day.items.includes('FREE')) ?? false;
  return (
    <TripFrame
      title={summary.title}
      badge={<TripStatusBadge status={status} />}
      when={whenText(summary)}
      facts={[
        ['기간', periodText(summary)],
        ['인원', `성인 ${summary.travelerCount}명`],
        ['주문번호', summary.orderNo],
      ]}
    >
      {stage && <CancelNotice stage={stage} currency={summary.currency} />}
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
      {status === 'CONFIRMED' && <AddToCalendar trip={summary} />}
    </TripFrame>
  );
}
