import {
  combinationOf,
  DESTINATION,
  parseSearchScenario,
  progressOf,
  SEARCH_TIMELINE as T,
  searchPhase,
  versionOf,
  type MockSearch,
} from './search';

const search = (
  scenario?: MockSearch['scenario'],
  change: Partial<MockSearch> = {},
): MockSearch => ({
  searchId: 3,
  versionNo: 1,
  userId: 1,
  flightSentence: '12월 18일 인천에서 도쿄',
  staySentence: '미술관 근처 호텔 3박',
  experienceSentence: '미술관 위주',
  scenario,
  startedAt: 1_800_000_000_000,
  ...change,
});
const steps = (s: MockSearch, times: number[]) =>
  times.map((ms) => {
    const { status, step } = searchPhase(s, s.startedAt + ms);
    return `${status}:${step}`;
  });

describe('검색 목: 진행 상태', () => {
  it('기본: 문장 해석 → 항공 → 숙소 → 결과 정리 → 완료 순서로 경과 시간에 따라 바뀐다', () => {
    expect(steps(search(), [0, T.parsed, T.flight, T.stay, T.done])).toEqual([
      'IN_PROGRESS:PARSING',
      'IN_PROGRESS:FLIGHT',
      'IN_PROGRESS:STAY',
      'IN_PROGRESS:SUMMARY',
      'COMPLETED:SUMMARY',
    ]);
  });

  it('skipStay: 항공 다음 숙소 단계 없이 바로 결과 정리로 간다', () => {
    expect(steps(search('skipStay'), [T.parsed, T.flight, T.stay, T.done])).toEqual([
      'IN_PROGRESS:FLIGHT',
      'IN_PROGRESS:SUMMARY',
      'IN_PROGRESS:SUMMARY',
      'COMPLETED:SUMMARY',
    ]);
  });

  it('searchSlow: 숙소 단계에서 멈춰 3분이 지나도 진행 중이다', () => {
    expect(steps(search('searchSlow'), [T.flight, 4 * 60 * 1000])).toEqual([
      'IN_PROGRESS:STAY',
      'IN_PROGRESS:STAY',
    ]);
  });

  it('searchFailed: 문장 해석 중 몇 초 뒤 FAILED 가 되고 실패 이유를 준다', () => {
    const s = search('searchFailed');
    expect(steps(s, [0, T.failed])).toEqual(['IN_PROGRESS:PARSING', 'FAILED:PARSING']);
    expect(progressOf(s, s.startedAt + T.failed)).toMatchObject({
      failureCode: 'SEARCH422_1',
      failureReason: '아직 지원하지 않는 도시입니다.',
      providerNames: [],
    });
  });

  it('취소하면 취소한 때의 단계에서 CANCELED 로 멈춘다', () => {
    const s = search(undefined, { canceledAt: 1_800_000_000_000 + T.parsed + 500 });
    expect(steps(s, [T.done + 1000])).toEqual(['CANCELED:FLIGHT']);
  });

  it('문장 해석이 끝나기 전에는 나라 · 날짜 · 인원이 모두 null 이고, 끝나면 채워진다', () => {
    const s = search();
    const before = progressOf(s, s.startedAt + 100);
    expect(before).toMatchObject({
      status: 'IN_PROGRESS',
      progressStep: 'PARSING',
      originCountryCode: null,
      destinationCountryCode: null,
      destinationCity: null,
      departDateFrom: null,
      departTimeFrom: null,
      adultCount: null,
      nights: null,
      flightOfferCount: null,
      stayOfferCount: null,
      revisionRequest: null,
      providerNames: [],
      failureCode: null,
      failureReason: null,
      completedAt: null,
    });
    const flying = progressOf(s, s.startedAt + T.parsed);
    expect(flying).toMatchObject({
      progressStep: 'FLIGHT',
      originCountry: '대한민국',
      originCountryCode: 'KR',
      originCity: '서울',
      destinationCountry: '일본',
      destinationCountryCode: 'JP',
      destinationCity: '도쿄',
      departDateFrom: '2026-12-18',
      departDateTo: '2026-12-18',
      returnDate: '2026-12-21',
      departTimeFrom: '06:00',
      departTimeTo: '12:00',
      adultCount: 2,
      nights: 3,
      flightOfferCount: null,
      providerNames: ['Duffel(테스트)'],
    });
    expect(progressOf(s, s.startedAt + T.flight)).toMatchObject({
      flightOfferCount: 12,
      stayOfferCount: null,
      providerNames: ['LiteAPI(샌드박스)'],
    });
    expect(progressOf(s, s.startedAt + T.stay).stayOfferCount).toBe(24);
    expect(progressOf(s, s.startedAt + T.done).completedAt).toBe('2027-01-15T08:00:09Z');
  });
});

describe('검색 목: 조건과 조합', () => {
  it('조합은 검색이 끝나기 전에는 없고, 끝나면 fixture 의 금액을 그대로 준다', () => {
    const s = search();
    expect(combinationOf(s, s.startedAt + T.stay)).toBeNull();
    expect(combinationOf(s, s.startedAt + T.done)).toMatchObject({
      flightAmount: 596400,
      stayAmount: 312600,
      addonAmount: 0,
      totalAmount: 909000,
      budgetAmount: 1600000,
      budgetGap: 691000,
      currency: 'KRW',
      addons: [],
    });
  });

  it('예산 없음 · 예산 초과 시나리오', () => {
    const none = search('noBudget');
    expect(combinationOf(none, none.startedAt + T.done)).toMatchObject({
      budgetAmount: null,
      budgetGap: null,
    });
    const over = search('overBudget');
    expect(combinationOf(over, over.startedAt + T.done)).toMatchObject({
      budgetAmount: 800000,
      budgetGap: -109000,
    });
  });

  it('검색 조건: 문장 해석 뒤에 생기고, 라벨 · 순서는 백엔드 SearchConditionBuilder 와 같다', () => {
    const s = search();
    expect(versionOf(s, s.startedAt).conditions).toEqual([]);
    const done = versionOf(s, s.startedAt + T.done);
    expect(done).toMatchObject({ latest: true, status: 'COMPLETED', budgetAmount: 1600000 });
    expect(done.conditions.map((c) => `${c.category}:${c.label}`)).toEqual([
      'FLIGHT:출발지',
      'FLIGHT:도착지',
      'FLIGHT:가는 날',
      'FLIGHT:오는 날',
      'FLIGHT:출발 시간대',
      'FLIGHT:인원',
      'FLIGHT:예산',
      'STAY:숙박',
      'STAY:리뷰 점수',
      'STAY:숙소 선호',
      'EXPERIENCE:여행 목적',
    ]);
    expect(done.notices).toHaveLength(1);
  });

  it('여행 정보(destinationInfo)는 문장 해석 뒤에 생기고, 그 전에는 null 이다', () => {
    const s = search();
    expect(versionOf(s, s.startedAt + 100).destinationInfo).toBeNull();
    expect(versionOf(s, s.startedAt + T.parsed).destinationInfo).toEqual(DESTINATION);
    expect(versionOf(s, s.startedAt + T.done).destinationInfo).toMatchObject({
      countryCode: 'JP',
      countryName: '일본',
      advisoryTone: 'INFO',
      visaFreeDays: 90,
    });
  });

  it('예산을 말하지 않으면 budgetAmount 는 null 이고 예산 조건은 "제한 없음"이다', () => {
    const none = search('noBudget');
    const noBudget = versionOf(none, none.startedAt + T.done);
    expect(noBudget.budgetAmount).toBeNull();
    expect(noBudget.conditions.find((c) => c.label === '예산')?.value).toBe('제한 없음');
  });

  it('시나리오 이름은 대소문자를 가리지 않고, 모르는 이름은 없는 것으로 본다', () => {
    expect(parseSearchScenario('searchslow')).toBe('searchSlow');
    expect(parseSearchScenario('RATELIMITED')).toBe('rateLimited');
    expect(parseSearchScenario('SOLD_OUT')).toBeUndefined();
    expect(parseSearchScenario(null)).toBeUndefined();
  });
});
