import { Link } from 'react-router';
import { searchPaths } from '@/features/search/searchRef';
import { useCombination } from '@/shared/api/queries/searches';
import type { TripDetail, TripPlaces, TripSummary } from '@/shared/api/trips';
import { AddToCalendar } from './AddToCalendar';
import { CancelNotice } from './CancelNotice';
import { shownStatus, type CancelStage } from './cancelStage';
import { Itinerary } from './Itinerary';
import { LoadFailed, Loading } from './LoadNotice';
import { ShareTrip } from './ShareTrip';
import { TripFrame } from './TripFrame';
import { TripStatusBadge } from './TripStatusBadge';
import { periodText, whenText } from './tripView';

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
  // 자유 일정이 없는 여행(1박)은 체크인 줄에 추천 장소를 둔다
  const hasFree = detail?.schedule.some((day) => day.items.includes('FREE')) ?? false;
  const placesLink = detail && (
    <PlacesLink places={detail.places} hotelName={detail.stay.hotelName} />
  );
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
        <Itinerary
          schedule={detail.schedule}
          flight={detail.flight}
          stay={detail.stay}
          atCheckIn={!hasFree && placesLink}
          onFreeDay={placesLink}
        />
      ) : (
        <div className="pnl-b">
          {failed ? (
            <LoadFailed text="여행 일정을 불러오지 못했습니다." retry={retry} busy={busy} />
          ) : (
            <Loading text="여행 일정을 불러오는 중입니다" />
          )}
        </div>
      )}
      {status === 'CONFIRMED' && (
        <>
          <AddToCalendar trip={summary} />
          <ShareTrip trip={summary} />
        </>
      )}
    </TripFrame>
  );
}
