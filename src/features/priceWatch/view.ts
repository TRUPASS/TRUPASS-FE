// 조건부 자동 결제를 화면의 말로 바꾼다. 금액은 받은 값을 그대로 적는다.
import { dotted } from '@/features/mandate/labels';
import { stampText } from '@/features/search/progressText';
import type { PriceWatch, PriceWatchStatus, PriceWatchTerms } from '@/shared/api/priceWatch';
import { seoulDate } from '@/shared/lib/seoulDate';

export const WATCH_NAME = '조건부 자동 결제';

/** 진행 상태의 이름과 색 */
export const WATCH_STATUS: Record<
  PriceWatchStatus,
  { tone?: 'run' | 'ok' | 'warn'; text: string }
> = {
  WATCHING: { tone: 'run', text: '가격 확인 중' },
  SEARCHING: { tone: 'run', text: '다시 검색하는 중' },
  BUYING: { tone: 'run', text: '자동 결제 진행 중' },
  COMPLETED: { tone: 'ok', text: '결제 완료' },
  EXPIRED: { text: '기한 지남' },
  CANCELLED: { text: '멈춤' },
  FAILED: { tone: 'warn', text: '결제하지 못함' },
  UNKNOWN: { text: '상태 확인 필요' },
};

/** "2027.02.18 ~ 02.21". 해가 바뀌면 오는 날에도 해를 적는다 */
export function tripDates(from: string, to: string | null): string {
  if (!to || to === from) return dotted(from);
  return `${dotted(from)} ~ ${dotted(from.slice(0, 4) === to.slice(0, 4) ? to.slice(5) : to)}`;
}

/** "매일 09:17 · 21:17" */
export const timesText = ({ checkTimes }: Pick<PriceWatchTerms, 'checkTimes'>) =>
  `매일 ${checkTimes.join(' · ')}`;

/** 한국 시각 "01.03 21:17" */
export const shortStamp = (iso: string | null) => stampText(iso)?.slice(5);

/** 다음 확인. 기한 안에 남은 회차가 없으면 서버는 기한이 끝나는 때(다음 날 0시)를 준다. 그때는 검색하지 않고 끝낸다 */
export function nextText({
  status,
  nextCheckAt,
  deadline,
}: Pick<PriceWatch, 'status' | 'nextCheckAt' | 'deadline'>): string {
  if (status === 'SEARCHING') return '지금 확인하는 중';
  if (nextCheckAt === null || seoulDate(Date.parse(nextCheckAt)) > deadline) return '없음';
  return shortStamp(nextCheckAt) ?? '없음';
}
