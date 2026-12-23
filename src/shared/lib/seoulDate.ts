// 한국 날짜 계산. 결제 권한의 유효기간은 사용자의 기기가 아니라 한국 날짜를 따른다.

/** 이 시각(ms)의 한국 날짜 'YYYY-MM-DD'. 한국은 서머타임이 없어 늘 UTC+9 다 */
export const seoulDate = (now: number) =>
  new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * start('YYYY-MM-DD')에 시작해 months 달 동안인 기간의 마지막 날: months 달 뒤의 하루 전이다.
 * 그 달에 없는 날이면 말일로 본다 (8월 31일의 6개월 뒤는 2월 말일).
 */
export function lastDayOfTerm(start: string, months: number): string {
  const [year = 0, month = 1, day = 1] = start.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  const end = new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay) - 1));
  return end.toISOString().slice(0, 10);
}

/** 달력에 있는 'YYYY-MM-DD' 인가 */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
