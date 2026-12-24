// 내 여행 API 의 값을 화면의 글로 옮긴다. 항공 시각은 공항 현지 시각이라 시간대를 바꾸지 않고 문자열에서 그대로 읽는다.
import { cabinText, durationText, splitLocal } from '@/features/results/view';
import { shortDate } from '@/features/search/progressText';
import type { TripDay, TripFlight, TripLeg, TripStay, TripSummary } from '@/shared/api/trips';

/** "2026.11.10 (화)" */
export const yearDate = (date: string) => `${date.slice(0, 4)}.${shortDate(date)}`;

/** "2026.11.10 (화) ~ 11.13 (금)". 해를 넘기면 뒤에도 연도를 적는다 */
export function periodText({
  startDate,
  endDate,
}: Pick<TripSummary, 'startDate' | 'endDate'>): string {
  if (startDate === endDate) return yearDate(startDate);
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  return `${yearDate(startDate)} ~ ${sameYear ? shortDate(endDate) : yearDate(endDate)}`;
}

/** 여행까지 남은 날. 서버가 한국 날짜로 센 값이다. 취소한 여행은 남은 날을 세지 않는다 */
export function whenText({
  status,
  phase,
  daysUntilDeparture,
}: Pick<TripSummary, 'status' | 'phase' | 'daysUntilDeparture'>): string {
  if (status === 'CANCELLED') return '취소한 여행';
  if (phase === 'ONGOING') return '여행 중';
  if (phase === 'PAST') return '다녀온 여행';
  return `출발까지 ${daysUntilDeparture}일`;
}

/** 일정 한 칸의 날짜. 자유 일정은 이어진 날을 묶어 온다 */
export const dayText = ({ date, endDate }: Pick<TripDay, 'date' | 'endDate'>) =>
  date === endDate ? shortDate(date) : `${shortDate(date)} ~ ${shortDate(endDate)}`;

const airport = (name: string | null, code: string) => (name ? `${name} (${code})` : code);

/** 한 구간을 화면에 놓을 글로 */
export function tripLegView(
  leg: TripLeg,
  { airlineName, cabinClass }: Pick<TripFlight, 'airlineName'> & Partial<TripFlight>,
) {
  const dep = splitLocal(leg.departingAt);
  const arr = splitLocal(leg.arrivingAt);
  return {
    /** "09:05 → 11:30" */
    time: `${dep.time} → ${arr.time}`,
    /** "인천 (ICN) → 나리타 (NRT)". 이름을 모르면 공항 코드만 */
    route: `${airport(leg.originName, leg.origin)} → ${airport(leg.destinationName, leg.destination)}`,
    /** "대한항공 KE 703, 이코노미, 2시간 25분". 다른 날 도착하면 그 날짜도 적는다. 좌석 등급을 모르면(공유받은 일정) 뺀다 */
    sub: [
      [airlineName, leg.flightNo].filter(Boolean).join(' '),
      cabinClass && cabinText(cabinClass),
      durationText(leg.durationMinutes),
      leg.stops > 0 && `경유 ${leg.stops}회`,
      arr.date !== dep.date && `${shortDate(arr.date)} 도착`,
    ]
      .filter(Boolean)
      .join(', '),
    /** "11.10 (화) 09:05 인천 → 나리타" */
    line: `${shortDate(dep.date)} ${dep.time} ${leg.originName ?? leg.origin} → ${leg.destinationName ?? leg.destination}`,
  };
}

/** "스탠다드 더블, 조식 불포함". 객실 이름을 모르면 조식만 */
export const roomText = ({
  roomType,
  breakfastIncluded,
}: Pick<TripStay, 'roomType' | 'breakfastIncluded'>) =>
  [roomType, breakfastIncluded ? '조식 포함' : '조식 불포함'].filter(Boolean).join(', ');
