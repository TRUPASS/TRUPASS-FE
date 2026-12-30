// 조건부 자동 결제의 지금 모습을 흐른 시간으로 정하는 규칙 (백엔드 PriceWatchSchedule · PriceWatchPolicy · PriceWatchStore).
// MSW 와 흐름 검사의 가짜 백엔드(scripts/flow)가 함께 쓴다. Node 가 타입만 지우고 읽으므로 값은 import 하지 않는다.
// 다시 검색한 합계는 지어낸 값이고 목표가에는 닿지 않는다. 목표가에 닿은 뒤(BUYING)의 화면은 테스트가 응답을 덮어써서 본다.
import type { Schemas } from '@/shared/api/client';

type View = Schemas['PriceWatch'];
type Terms = Schemas['PriceWatchTerms'];

/** 목 서버에 남는 한 건. 시각은 epoch ms */
export interface MockPriceWatch {
  priceWatchId: number;
  userId: number;
  terms: Terms;
  /** 걸 때의 합계. 회차마다의 합계를 이 값으로 지어낸다 */
  baseAmount: number;
  createdAt: number;
  /** 사용자가 멈춘 때 */
  cancelledAt: number | null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;
/** 기한으로 정할 수 있는 마지막 날까지 */
export const MAX_DAYS = 30;
/** 다시 검색하는 데 걸리는 시간 */
export const ROUND_MS = 20_000;

/** 한국 날짜의 0시 */
const midnight = (date: string) => Date.parse(`${date}T00:00:00Z`) - KST;
const seoulDay = (at: number) => new Date(at + KST).toISOString().slice(0, 10);
export const deadlineEnd = (deadline: string) => midnight(deadline) + DAY;

/** 하루 중 검색하는 시각. 12시간 간격이면 12시간 뒤에도 검색한다 */
export function checkTimesOf(intervalHours: number, checkHour: number, minute: number): string[] {
  const first = checkHour % intervalHours;
  const hours = intervalHours === 24 ? [first] : [first, first + 12];
  return hours.map((h) => `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
}

/** 밤(23시~8시)에 검색하는 때가 있는가 */
export const atNight = (checkTimes: readonly string[]) =>
  checkTimes.some((time) => time >= '23:00' || time < '08:00');

/** 내일부터 30일 안, 출발일 전날까지 */
export function deadlineAllowed(deadline: string, departureDate: string, now: number): boolean {
  return (
    deadline > seoulDay(now) &&
    deadline <= seoulDay(now + MAX_DAYS * DAY) &&
    deadline < departureDate
  );
}

/** at 뒤의 가장 가까운 회차 */
function nextAfter(checkTimes: readonly string[], at: number): number {
  const today = midnight(seoulDay(at));
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return Math.min(
    ...[today, today + DAY]
      .flatMap((day) => checkTimes.map((time) => day + minutes(time) * 60_000))
      .filter((round) => round > at),
  );
}

// 회차마다 처음 합계에서 이만큼(%) 달라진다
const SWINGS = [-2, 1, -4, -3, 0];

/** n번째 회차(1부터)의 합계. 목표가보다는 늘 비싸다 */
const amountOf = ({ baseAmount, terms }: MockPriceWatch, n: number) =>
  Math.max(
    terms.targetAmount + 1000,
    Math.round((baseAmount * (100 + SWINGS[(n - 1) % SWINGS.length]!)) / 100_00) * 100,
  );

/** 기한이 지나 끝났다는 알림. 사용자가 멈춘 것은 null */
export function expiredNotice({ terms, cancelledAt }: MockPriceWatch, now: number) {
  const end = deadlineEnd(terms.deadline);
  if (cancelledAt !== null || now < end) return null;
  return {
    type: 'PRICE_WATCH_ENDED' as const,
    subject: `${terms.destination} 조건부 자동 결제`,
    checkoutId: null,
    searchId: terms.searchId,
    createdAt: end,
  };
}

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());

/** API 가 주는 모양. now 까지 일어났어야 할 회차를 모두 적는다 */
export function priceWatchView(watch: MockPriceWatch, now: number): View {
  const { terms, createdAt, cancelledAt, priceWatchId } = watch;
  const end = deadlineEnd(terms.deadline);
  const until = Math.min(now, cancelledAt ?? now, end);
  let count = 0;
  let last: number | null = null;
  let next = nextAfter(terms.checkTimes, createdAt);
  while (next <= until && next < end) {
    count += 1;
    last = next;
    next = nextAfter(terms.checkTimes, next);
  }
  const running = last !== null && until - last < ROUND_MS;
  const done = running ? count - 1 : count;
  const amounts = Array.from({ length: done }, (_, i) => amountOf(watch, i + 1));
  const checkedAt = running ? (done > 0 ? last! - terms.intervalHours * HOUR : null) : last;
  const status =
    cancelledAt !== null
      ? 'CANCELLED'
      : now >= end
        ? 'EXPIRED'
        : running
          ? 'SEARCHING'
          : 'WATCHING';
  const active = status === 'WATCHING' || status === 'SEARCHING';
  return {
    destination: terms.destination,
    departureDate: terms.departureDate,
    returnDate: terms.returnDate ?? null,
    targetAmount: terms.targetAmount,
    currency: terms.currency,
    deadline: terms.deadline,
    intervalHours: terms.intervalHours,
    checkTimes: terms.checkTimes,
    waitMinutes: terms.waitMinutes,
    nightPaymentAgreed: terms.nightPaymentAgreed,
    priceWatchId,
    status,
    reason: cancelledAt !== null ? 'USER' : null,
    sourceSearchId: terms.searchId,
    sourceVersionNo: terms.versionNo,
    roundCount: count,
    lastAmount: amounts.at(-1) ?? null,
    lowestAmount: amounts.length ? Math.min(...amounts) : null,
    lastCheckedAt: iso(checkedAt === null ? null : checkedAt + ROUND_MS),
    // 백엔드처럼 기다리는 동안에만 주고, 기한보다 늦추지 않는다
    nextCheckAt: status === 'WATCHING' ? iso(Math.min(next, end)) : null,
    roundSearchId: null,
    active,
    createdAt: new Date(createdAt).toISOString(),
    finishedAt: active ? null : iso(cancelledAt ?? end),
  };
}
