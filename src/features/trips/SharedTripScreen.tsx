import type { ReactNode } from 'react';
import { OpenLinkShell } from '@/app/layout/OpenLinkShell';
import { hotelMapUrl } from '@/features/places/placeView';
import { useSharedTrip } from '@/shared/api/queries/tripShare';
import type { SharedTrip } from '@/shared/api/tripShare';
import { Note } from '@/shared/ui/Status';
import { Itinerary } from './Itinerary';
import { LoadFailed, Loading } from './LoadNotice';
import { TripFrame } from './TripFrame';
import { periodText } from './tripView';

const SharedShell = ({ children }: { children: ReactNode }) => (
  <OpenLinkShell title="공유받은 일정">{children}</OpenLinkShell>
);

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
  const { data, isError, isFetching, refetch } = useSharedTrip(token);
  const retry = () => void refetch();
  if (data === null) {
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
