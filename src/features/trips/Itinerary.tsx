import { Fragment, type ReactNode } from 'react';
import type { TripDay as Day, TripFlight, TripLeg, TripStay } from '@/shared/api/trips';
import { TripDay, TripEvent } from './TripDay';
import { dayText, roomText, tripLegView } from './tripView';

interface ItineraryProps {
  schedule: Day[];
  /** 공유받은 일정에는 좌석 등급 · 예약번호가 없다 */
  flight: Pick<TripFlight, 'airlineName' | 'outbound' | 'inbound'> & Partial<TripFlight>;
  /** 공유받은 일정에는 객실 · 조식 · 예약번호가 없다 */
  stay: Pick<TripStay, 'hotelName' | 'address'> &
    (Pick<TripStay, 'roomType' | 'breakfastIncluded' | 'bookingNo'> | { bookingNo?: undefined });
  /** 체크인 줄의 설명 아래에 두는 링크 */
  atCheckIn?: ReactNode;
  /** 자유 일정 줄에 두는 링크 */
  onFreeDay?: ReactNode;
}

const codeText = (bookingNo: string | null | undefined) =>
  bookingNo ? `예약번호 ${bookingNo}` : undefined;

/** 날짜별 일정. 서버는 날마다 일의 종류만 주므로 자세한 값은 항공 · 숙소에서 읽는다 */
export function Itinerary({ schedule, flight, stay, atCheckIn, onFreeDay }: ItineraryProps) {
  const fly = (leg: TripLeg) => {
    const { time, route, sub } = tripLegView(leg, flight);
    return <TripEvent time={time} title={route} sub={sub} code={codeText(flight.bookingNo)} />;
  };
  const about = [stay.address, 'roomType' in stay && roomText(stay)].filter(Boolean).join(', ');
  const events: Record<Day['items'][number], () => ReactNode> = {
    OUTBOUND_FLIGHT: () => fly(flight.outbound),
    INBOUND_FLIGHT: () => flight.inbound && fly(flight.inbound),
    CHECK_IN: () => (
      <TripEvent
        time="체크인"
        title={stay.hotelName}
        sub={
          <>
            {about}
            {about && atCheckIn && <br />}
            {atCheckIn}
          </>
        }
        code={codeText(stay.bookingNo)}
      />
    ),
    CHECK_OUT: () => <TripEvent time="체크아웃" title={stay.hotelName} />,
    FREE: () => <TripEvent time="종일" title="자유 일정" sub={onFreeDay} />,
  };
  return (
    <ol className="tl" aria-label="날짜별 일정">
      {schedule.map((day, i) => (
        <TripDay key={day.date} date={dayText(day)} first={i === 0}>
          {day.items.map((type) => (
            <Fragment key={type}>{events[type]()}</Fragment>
          ))}
        </TripDay>
      ))}
    </ol>
  );
}
