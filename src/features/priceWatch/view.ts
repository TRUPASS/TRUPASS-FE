// 조건부 자동 결제를 화면의 말로 바꾼다. 금액은 받은 값을 그대로 적는다.
import { dotted } from '@/features/mandate/labels';
import { reasonText } from '@/features/autoPay/result';
import { stampText } from '@/features/search/progressText';
import { searchPaths } from '@/features/search/searchRef';
import type { Schemas } from '@/shared/api/client';
import type { PriceWatch, PriceWatchStatus, PriceWatchTerms } from '@/shared/api/priceWatch';
import { formatMoney } from '@/shared/lib/format';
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

/** 검색 조건의 구간 "인천, 김포 → 도쿄 (나리타, 하네다)" 에서 목적지 "도쿄". 구간이 없거나 모양이 다르면 null */
export function destinationOf(
  conditions: readonly Pick<Schemas['SearchCondition'], 'label' | 'value'>[] | undefined,
): string | null {
  const to = conditions?.find((c) => c.label === '구간')?.value.split('→')[1];
  return to?.replace(/\(.*$/, '').trim() || null;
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

/** 목표가에 닿은 회차의 남은 시간 화면. 자동 결제는 그 회차 검색의 1버전에 걸린다 */
export const buyingPath = (roundSearchId: number) =>
  searchPaths.autoPay({ searchId: roundSearchId, versionNo: 1 });

/** 끝난 것이 어떻게 끝났는지 한 문장 */
export function endedText(watch: PriceWatch): string {
  const { status, reason, currency, lowestAmount } = watch;
  const day = (iso: string) => stampText(iso)?.slice(0, 10) ?? '';
  switch (status) {
    case 'COMPLETED':
      return `${day(watch.createdAt)}에 걸었고 ${day(watch.finishedAt ?? watch.createdAt)}에 결제했습니다.`;
    case 'EXPIRED':
      return lowestAmount === null
        ? '기한까지 목표가에 닿지 않았습니다.'
        : `기한까지 목표가에 닿지 않았습니다. 최저 ${formatMoney(lowestAmount, currency)}`;
    case 'CANCELLED':
      return reason === null || reason === 'USER' ? '화면에서 멈췄습니다.' : reasonText(reason);
    default:
      return reason === null ? '결제하지 않고 끝났습니다.' : reasonText(reason);
  }
}
