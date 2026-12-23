import { isCalendarDate, lastDayOfTerm, seoulDate } from './seoulDate';

describe('한국 날짜', () => {
  it('UTC 로는 전날이어도 한국 날짜로 적는다', () => {
    expect(seoulDate(Date.parse('2026-11-30T14:59:59Z'))).toBe('2026-11-30');
    expect(seoulDate(Date.parse('2026-11-30T15:00:00Z'))).toBe('2026-12-01');
  });

  it.each([
    ['2026-11-10', 12, '2027-11-09'],
    ['2026-12-01', 6, '2027-05-31'],
    ['2026-08-31', 6, '2027-02-27'],
    ['2028-02-29', 12, '2029-02-27'],
  ])('%s 부터 %i개월이면 %s 까지다', (start, months, end) => {
    expect(lastDayOfTerm(start, months)).toBe(end);
  });

  it('달력에 없는 날짜와 다른 형식은 거른다', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    for (const wrong of ['2027-02-29', '2027-13-01', '2027-1-1', '', null]) {
      expect(isCalendarDate(wrong)).toBe(false);
    }
  });
});
