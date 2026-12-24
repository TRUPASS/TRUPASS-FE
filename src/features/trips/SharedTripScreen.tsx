import type { ReactNode } from 'react';
import { AppFooter } from '@/app/layout/AppFooter';
import { hotelMapUrl } from '@/features/places/placeView';
import { ApiError } from '@/shared/api/client';
import { SHARE_NONE, useSharedTrip } from '@/shared/api/queries/tripShare';
import type { SharedTrip } from '@/shared/api/tripShare';
import { Logo } from '@/shared/ui/Logo';
import { Note } from '@/shared/ui/Status';
import { Itinerary } from './Itinerary';
import { LoadFailed, Loading } from './LoadNotice';
import { TripFrame } from './TripFrame';
import { periodText } from './tripView';

/**
 * 공유받은 일정의 틀. 주소를 아는 사람은 누구나 일정을 보므로 주소가 밖으로 나가지 않게 한다.
 * - robots: 검색에 걸리지 않게 한다. index.html 의 것은 서비스를 열 때 빠지므로 여기에도 둔다
 * - referrer: 밖으로 나가는 링크와 요청에 주소를 싣지 않는다. 이 설정은 메타를 지워도 문서에 남아, 앱 안에서 넘어가면
 *   주소를 확인하는 Google 지도 · 로그인이 막힌다. 그래서 이 화면을 떠나는 링크는 문서를 새로 연다(reload)
 * - 받은 사람은 회원이 아닐 수 있어 메뉴와 계정 자리를 두지 않는다
 */
function SharedShell({ children }: { children: ReactNode }) {
  return (
    <>
      <title>공유받은 일정 | Trupass</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
      <header className="hdr jb">
        <Logo reload />
      </header>
      <main className="main">
        <div className="cx w680 g24">
          <h1 className="t-h1">공유받은 일정</h1>
          {children}
        </div>
      </main>
      <AppFooter sample={false} />
    </>
  );
}

const Box = ({ children }: { children: ReactNode }) => (
  <section className="pnl">
    <div className="pnl-b g12">{children}</div>
  </section>
);

function Shared({ trip }: { trip: SharedTrip }) {
  const { flight, stay } = trip;
  const map = hotelMapUrl(
    { name: stay.hotelName, lat: stay.latitude, lng: stay.longitude },
    trip.destinationName,
  );
  return (
    <>
      {trip.testBooking && (
        <Note tone="y" icon="warning--alt">
          <b className="w6">테스트 예약입니다.</b> 실제 항공권 · 숙소가 아니라 탑승 · 투숙에 쓸 수
          없습니다.
        </Note>
      )}
      <TripFrame
        title={trip.title}
        when={`${trip.nights}박`}
        facts={[
          ['기간', periodText(trip)],
          ...(trip.destinationName ? [['여행지', trip.destinationName] as const] : []),
          ['항공사', flight.airlineName],
        ]}
      >
        <Itinerary
          schedule={trip.schedule}
          flight={flight}
          stay={stay}
          atCheckIn={
            <a className="lnk w5" href={map} target="_blank" rel="noopener noreferrer">
              Google 지도에서 숙소 보기
            </a>
          }
        />
        <div className="pnl-f stack">
          <p className="t-sm c2">
            항공 시각은 공항 현지 시각입니다. 체크인 · 체크아웃 시각은 숙소에 확인해 주세요.
          </p>
        </div>
      </TripFrame>
    </>
  );
}

/** 공유받은 일정 (/shared/:token). 로그인 없이 열린다. 끊었는지 취소했는지 기간이 지났는지는 서버가 알려 주지 않는다 */
export function SharedTripScreen({ token }: { token: string }) {
  const { data, error, isError, isFetching, refetch } = useSharedTrip(token);
  const retry = () => void refetch();
  if (error instanceof ApiError && error.code === SHARE_NONE) {
    return (
      <SharedShell>
        <Box>
          <p className="t-md" role="alert">
            공유가 끝났거나 없는 일정입니다.
          </p>
        </Box>
      </SharedShell>
    );
  }
  if (!data) {
    return (
      <SharedShell>
        <Box>
          {isError ? (
            <LoadFailed text="일정을 불러오지 못했습니다." retry={retry} busy={isFetching} />
          ) : (
            <Loading text="일정을 불러오는 중입니다" />
          )}
        </Box>
      </SharedShell>
    );
  }
  return (
    <SharedShell>
      {isError && (
        <LoadFailed
          text="최신 내용을 확인하지 못해 앞서 받은 일정을 보여 줍니다."
          retry={retry}
          busy={isFetching}
        />
      )}
      <Shared trip={data} />
    </SharedShell>
  );
}
