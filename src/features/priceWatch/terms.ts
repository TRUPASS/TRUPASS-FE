// 조건부 자동 결제 폼의 값과 검증. 백엔드(PriceWatchReqDTO.Terms · PriceWatchPolicy)와 같은 규칙을 보내기 전에 먼저 본다.
import { dotted } from '@/features/mandate/labels';
import { parseAmount } from '@/features/mandate/terms';
import type { Schemas } from '@/shared/api/client';
import { formatKrw } from '@/shared/lib/format';
import { isCalendarDate } from '@/shared/lib/seoulDate';

export const INTERVALS = [12, 24] as const;
export type IntervalHours = (typeof INTERVALS)[number];

/** 폼에 적힌 값. 목표가는 칸에 보이는 글자("820,000") 그대로다 */
export interface WatchDraft {
  target: string;
  /** 'YYYY-MM-DD' */
  deadline: string;
  interval: IntervalHours;
  /** 검색할 시간대의 시작 시각 (한국 시간 0~23). 12시간 간격이면 12시간 뒤에도 검색한다 */
  hour: number;
  waitMinutes: number;
  nightAgreed: boolean;
  agreed: boolean;
}

export type WatchField = 'target' | 'deadline' | 'night' | 'travelers' | 'agreed';
export type WatchErrors = Partial<Record<WatchField, string>>;

/** 검사에 걸리면 커서를 옮길 자리의 id */
export const FIELD_ID: Record<WatchField, string> = {
  target: 'pw-target',
  deadline: 'pw-deadline',
  night: 'pw-night',
  travelers: 'pw-travelers',
  agreed: 'pw-agreed',
};

const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** 고를 수 있는 기한: 내일부터 30일 안, 출발일 전날까지. 출발이 가까워 고를 날이 없으면 null */
export function deadlineRange(today: string, departureDate: string) {
  const min = plusDays(today, 1);
  const last = plusDays(today, 30);
  const before = plusDays(departureDate, -1);
  const max = before < last ? before : last;
  return min <= max ? { min, max } : null;
}

const hourText = (hour: number) =>
  hour < 12 ? `오전 ${hour}시대` : `오후 ${hour === 12 ? 12 : hour - 12}시대`;

/** 시간대 목록. 12시간 간격이면 "오전 9시대 · 오후 9시대" 열두 개, 24시간이면 스물네 개 */
export const hourOptions = (interval: IntervalHours): string[] =>
  Array.from({ length: interval }, (_, hour) =>
    interval === 12 ? `${hourText(hour)} · ${hourText(hour + 12)}` : hourText(hour),
  );

/** 밤(23시~8시)에 검색하는 때가 있는가 */
export function needsNight({ interval, hour }: Pick<WatchDraft, 'interval' | 'hour'>): boolean {
  const first = hour % interval;
  const hours = interval === 12 ? [first, first + 12] : [first];
  return hours.some((h) => h >= 23 || h < 8);
}

type Terms = Pick<
  Schemas['PriceWatchSigningBody'],
  | 'targetAmount'
  | 'deadline'
  | 'intervalHours'
  | 'checkHour'
  | 'waitMinutes'
  | 'nightPaymentAgreed'
  | 'personalInfoAgreed'
>;

/** 폼의 값을 검사한다. 모두 맞으면 서버로 보낼 조건을, 아니면 칸별 에러를 돌려준다. total: 지금 고른 조합의 합계 */
export function readWatchDraft(
  draft: WatchDraft,
  { total, range }: { total: number; range: { min: string; max: string } },
): { terms: Terms } | { errors: WatchErrors } {
  const errors: WatchErrors = {};
  const targetAmount = parseAmount(draft.target);
  const night = needsNight(draft);
  if (targetAmount === null) errors.target = '1원 이상의 금액을 숫자로 입력해 주세요.';
  else if (targetAmount >= total) {
    errors.target = `지금 합계 ${formatKrw(total)}보다 낮게 적어 주세요. 지금 가격이 괜찮으면 바로 결제할 수 있습니다.`;
  }
  if (!isCalendarDate(draft.deadline)) errors.deadline = '기한을 골라 주세요.';
  else if (draft.deadline < range.min || draft.deadline > range.max) {
    errors.deadline = `${dotted(range.min)}부터 ${dotted(range.max)} 사이로 골라 주세요.`;
  }
  if (night && !draft.nightAgreed) {
    errors.night = '밤에도 결제하는 데 동의하거나 다른 시간대를 골라 주세요.';
  }
  if (!draft.agreed) errors.agreed = '항공사와 숙소에 여행자 정보를 제공하는 데 동의해 주세요.';
  if (targetAmount === null || Object.keys(errors).length > 0) return { errors };
  return {
    terms: {
      targetAmount,
      deadline: draft.deadline,
      intervalHours: draft.interval,
      checkHour: draft.hour,
      waitMinutes: draft.waitMinutes,
      nightPaymentAgreed: night && draft.nightAgreed,
      personalInfoAgreed: true,
    },
  };
}
