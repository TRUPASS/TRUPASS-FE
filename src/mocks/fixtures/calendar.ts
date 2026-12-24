// Mock 여행 일정 캘린더 파일 (백엔드 TripCalendar). 항공편은 시각이 있는 일정, 숙소는 체크아웃 날까지 종일 일정이다.
// 예약번호 · 이름 · 금액은 넣지 않는다. 목 서버는 공항의 시간대를 몰라 시각을 현지 시각 그대로 적는다
// (백엔드도 시간대를 모르는 공항이면 그렇게 한다).
import type { Schemas } from '@/shared/api/client';
import { plusDays } from './trips';

const digits = (at: string) => at.replace(/[-:]/g, '');
const airport = (name: string | null | undefined, code: string) => name ?? code;

export const calendarNameOf = (orderNo: string) => `trupass-${orderNo}.ics`;

export function calendarOf(
  { summary, flight, stay }: Pick<Schemas['TripDetail'], 'summary' | 'flight' | 'stay'>,
  now: number,
): string {
  const event = (kind: string, title: string, when: string[]) => [
    'BEGIN:VEVENT',
    `UID:trip-${summary.tripId}-${kind}@trupass`,
    `DTSTAMP:${digits(new Date(now).toISOString().slice(0, 19))}Z`,
    ...when,
    // 목 예약은 모두 테스트 예약이다. 글자 값의 구분 글자는 앞에 \ 를 붙인다
    `SUMMARY:(테스트) ${title.replace(/[\\;,]/g, '\\$&')}`,
    'END:VEVENT',
  ];
  const fly = (kind: string, leg: Schemas['TripFlightLeg']) =>
    event(
      kind,
      `${[flight.airlineName, leg.flightNo].filter(Boolean).join(' ')} ${airport(leg.originName, leg.origin)} → ${airport(leg.destinationName, leg.destination)}`,
      [`DTSTART:${digits(leg.departingAt)}`, `DTEND:${digits(leg.arrivingAt)}`],
    );
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trupass//Trip//KO',
    'CALSCALE:GREGORIAN',
    ...fly('outbound', flight.outbound),
    ...(flight.inbound ? fly('inbound', flight.inbound) : []),
    ...event('stay', `숙소: ${stay.hotelName}`, [
      `DTSTART;VALUE=DATE:${digits(stay.checkIn)}`,
      `DTEND;VALUE=DATE:${digits(plusDays(stay.checkOut, 1))}`,
      'TRANSP:TRANSPARENT',
    ]),
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${line}\r\n`).join('');
}
