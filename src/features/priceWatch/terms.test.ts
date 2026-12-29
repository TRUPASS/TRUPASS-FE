import { deadlineRange, hourOptions, needsNight, readWatchDraft, type WatchDraft } from './terms';

const DRAFT: WatchDraft = {
  target: '820,000',
  deadline: '2026-12-10',
  interval: 12,
  hour: 9,
  waitMinutes: 3,
  nightAgreed: false,
  agreed: true,
};
const AT = { total: 909_000, range: { min: '2026-12-02', max: '2026-12-17' } };

describe('deadlineRange', () => {
  it('내일부터 30일 안이고 출발 전날까지다. 고를 날이 없으면 null', () => {
    expect(deadlineRange('2026-12-01', '2027-02-18')).toEqual({
      min: '2026-12-02',
      max: '2026-12-31',
    });
    expect(deadlineRange('2026-12-01', '2026-12-18')?.max).toBe('2026-12-17');
    expect(deadlineRange('2026-12-16', '2026-12-18')).toEqual({
      min: '2026-12-17',
      max: '2026-12-17',
    });
    expect(deadlineRange('2026-12-17', '2026-12-18')).toBeNull();
  });
});

describe('시간대', () => {
  it('12시간 간격은 두 시각을 함께, 24시간 간격은 하나씩 고른다', () => {
    expect(hourOptions(12)).toHaveLength(12);
    expect(hourOptions(12)[9]).toBe('오전 9시대 · 오후 9시대');
    expect(hourOptions(12)[0]).toBe('오전 0시대 · 오후 12시대');
    expect(hourOptions(24)).toHaveLength(24);
    expect(hourOptions(24)[21]).toBe('오후 9시대');
  });

  it('23시부터 8시 전까지 검색하는 때가 있으면 동의가 필요하다', () => {
    const night = (interval: 12 | 24) =>
      Array.from({ length: interval }, (_, hour) => hour).filter((hour) =>
        needsNight({ interval, hour }),
      );
    expect(night(24)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 23]);
    expect(night(12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 11]);
  });
});

describe('readWatchDraft', () => {
  it('모두 맞으면 보낼 조건을 준다', () => {
    expect(readWatchDraft(DRAFT, AT)).toEqual({
      terms: {
        targetAmount: 820_000,
        deadline: '2026-12-10',
        intervalHours: 12,
        checkHour: 9,
        waitMinutes: 3,
        nightPaymentAgreed: false,
        personalInfoAgreed: true,
      },
    });
  });

  it('목표가가 지금 합계 이상이거나, 기한이 벗어나거나, 동의가 빠졌으면 칸별로 알린다', () => {
    expect(
      readWatchDraft(
        { ...DRAFT, target: '909000', deadline: '2026-12-18', hour: 2, agreed: false },
        AT,
      ),
    ).toEqual({
      errors: {
        target:
          '지금 합계 909,000원보다 낮게 적어 주세요. 지금 가격이 괜찮으면 바로 결제할 수 있습니다.',
        deadline: '2026.12.02부터 2026.12.17 사이로 골라 주세요.',
        night: '밤에도 결제하는 데 동의하거나 다른 시간대를 골라 주세요.',
        agreed: '항공사와 숙소에 여행자 정보를 제공하는 데 동의해 주세요.',
      },
    });
  });
});
