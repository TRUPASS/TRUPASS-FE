import type { ReactNode } from 'react';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { ApiError } from '@/shared/api/client';
import { TRIP_NONE, useTrip, useTrips } from '@/shared/api/queries/trips';
import type { MyTrips, TripDetail, TripSummary } from '@/shared/api/trips';
import { Button } from '@/shared/ui/Button';
import { BookedTrip } from './BookedTrip';
import { LoadFailed, Loading } from './LoadNotice';
import { TripPaySummary } from './TripPaySummary';
import { TripRows } from './TripRows';

const NO_PAST = '아직 다녀온 여행이 없습니다. 다녀온 여행은 일정과 함께 여기에 남습니다.';

/** 내 여행 화면들의 틀: 상단 바, 제목, 본문, 푸터 */
function TripsShell({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <>
      <title>내 여행 | Trupass</title>
      <AppHeader on="내 여행" />
      <main className="main">
        <div className="cx g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">내 여행</h1>
              {note}
            </div>
            <p className="t-md c2 mw720">예약한 여행의 일정을 한곳에서 확인합니다.</p>
          </div>
          {children}
        </div>
      </main>
      <AppFooter />
    </>
  );
}

/** 안내 한 칸 */
const Box = ({ children }: { children: ReactNode }) => (
  <section className="pnl">
    <div className="pnl-b g12">{children}</div>
  </section>
);

/** 왼쪽에 여행, 오른쪽에 그 여행의 결제 요약과 다음에 갈 곳 */
function Columns({ trip, children }: { trip: TripDetail | undefined; children: ReactNode }) {
  return (
    <div className="two">
      <div className="two-m">{children}</div>
      <aside className="two-r">
        {trip && <TripPaySummary trip={trip} />}
        <Button kind="pri" size="lg" className="fill" to={routes.search}>
          새 검색
        </Button>
      </aside>
    </div>
  );
}

/** 여행이 있을 때: 첫 번째 다가오는 여행은 일정까지, 나머지는 한 줄씩 */
function Trips({ upcoming, past, receivedAt }: MyTrips & { receivedAt: number }) {
  const [first, ...rest] = upcoming;
  const query = useTrip(first?.tripId ?? null);
  // 상세를 목록보다 나중에 받았으면 상태와 남은 날은 상세의 것이 최신이다
  const newer = query.data && query.dataUpdatedAt >= receivedAt ? query.data.summary : first;
  return (
    <Columns trip={query.data}>
      {first ? (
        <BookedTrip
          summary={newer ?? first}
          detail={query.data}
          failed={query.isError}
          busy={query.isFetching}
          retry={() => void query.refetch()}
        />
      ) : (
        <Box>
          <p className="t-md c2">다가오는 여행이 없습니다.</p>
        </Box>
      )}
      {rest.length > 0 && <TripRows title="다른 다가오는 여행" trips={rest} />}
      <TripRows title="지난 여행" trips={past} empty={NO_PAST} />
    </Columns>
  );
}

const upcomingNote = (upcoming: TripSummary[]) =>
  upcoming.length > 0 && <span className="t-sm c3 fn">{`다가오는 여행 ${upcoming.length}건`}</span>;

/** 로그인한 사람의 내 여행. 예약이 끝난 여행만 나온다 */
export function TripsScreen() {
  const { data, dataUpdatedAt, isError, isFetching, refetch } = useTrips();
  const retry = () => void refetch();
  if (!data) {
    return (
      <TripsShell>
        <Box>
          {isError ? (
            <LoadFailed text="내 여행을 불러오지 못했습니다." retry={retry} busy={isFetching} />
          ) : (
            <Loading text="내 여행을 불러오는 중입니다" />
          )}
        </Box>
      </TripsShell>
    );
  }
  const none = data.upcoming.length === 0 && data.past.length === 0;
  return (
    <TripsShell note={upcomingNote(data.upcoming)}>
      {isError && (
        <LoadFailed
          text="최신 내용을 불러오지 못해 앞서 받은 여행을 보여 줍니다."
          retry={retry}
          busy={isFetching}
        />
      )}
      {none ? (
        <Box>
          <p className="t-md">아직 예약한 여행이 없습니다.</p>
          <p className="t-sm c3">결제를 마친 여행은 일정과 함께 여기에 나옵니다.</p>
          <div className="row">
            <Button kind="pri" to={routes.search}>
              새 검색
            </Button>
          </div>
        </Box>
      ) : (
        <Trips {...data} receivedAt={dataUpdatedAt} />
      )}
    </TripsShell>
  );
}

/** 로그인한 사람의 여행 한 건 (/trips/:tripId) */
export function TripScreen({ tripId }: { tripId: number | null }) {
  const { data, error, isError, isFetching, refetch } = useTrip(tripId);
  const none = tripId === null || (error instanceof ApiError && error.code === TRIP_NONE);
  const back = (
    <Button kind="txt" to={routes.trips}>
      내 여행 목록
    </Button>
  );
  const retry = () => void refetch();
  if (none || !data) {
    return (
      <TripsShell note={back}>
        <Box>
          {none ? (
            <LoadFailed text="여행을 찾을 수 없습니다. 예약이 끝난 여행만 볼 수 있습니다." />
          ) : isError ? (
            <LoadFailed text="여행 일정을 불러오지 못했습니다." retry={retry} busy={isFetching} />
          ) : (
            <Loading text="여행 일정을 불러오는 중입니다" />
          )}
        </Box>
      </TripsShell>
    );
  }
  return (
    <TripsShell note={back}>
      {isError && (
        <LoadFailed
          text="최신 내용을 불러오지 못해 앞서 받은 일정을 보여 줍니다."
          retry={retry}
          busy={isFetching}
        />
      )}
      <Columns trip={data}>
        <BookedTrip
          summary={data.summary}
          detail={data}
          failed={false}
          busy={false}
          retry={retry}
        />
      </Columns>
    </TripsShell>
  );
}
