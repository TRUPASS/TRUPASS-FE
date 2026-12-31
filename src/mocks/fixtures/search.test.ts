import {
  ANSWER_LIMIT_MS,
  answerError,
  combinationOf,
  DESTINATION,
  parseSearchScenario,
  progressOf,
  recentSearchesOf,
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

  it('한 일(activities)은 흐른 시간만큼 쌓이고, 멈춘 뒤에는 늘지 않는다', () => {
    const texts = (s: MockSearch, ms: number) =>
      progressOf(s, s.startedAt + ms).activities!.map((a) => a.text);
    const s = search();
    expect([0, T.parsed, T.flight, T.stay, T.done].map((ms) => texts(s, ms).length)).toEqual([
      1, 2, 3, 4, 4,
    ]);
    expect(texts(search('alternatives'), T.done).at(-1)).toBe(
      '날짜를 바꿔 예산 안 조합 2개를 찾았습니다.',
    );
    expect(texts(search('searchFailed'), T.done)).toHaveLength(1);
    expect(texts(search('searchSlow'), T.done)).toHaveLength(3);
    const canceled = search(undefined, { canceledAt: 1_800_000_000_000 + T.parsed + 500 });
    expect(texts(canceled, T.done)).toHaveLength(2);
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

  it('검색 조건: 문장 해석 뒤에 생기고, 구간은 백엔드 SearchConditionBuilder 와 같은 모양이다', () => {
    const s = search();
    expect(versionOf(s, s.startedAt).conditions).toEqual([]);
    const done = versionOf(s, s.startedAt + T.done);
    expect(done).toMatchObject({ latest: true, status: 'COMPLETED', budgetAmount: 1600000 });
    expect(done.conditions.map((c) => `${c.category}:${c.label}`)).toEqual([
      'FLIGHT:구간',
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
    expect(done.conditions[0]?.value).toBe('인천, 김포 → 도쿄 (나리타, 하네다)');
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

describe('검색 목: 최근 검색', () => {
  const START = 1_800_000_000_000;
  const NOW = START + 10 * 60 * 1000;
  const keys = (list: MockSearch[], now = NOW, limit = 5) =>
    recentSearchesOf(list, now, limit).map((r) => `${r.searchId}-${r.versionNo}:${r.status}`);

  it('검색마다 한 줄이고, 다시 열 버전은 COMPLETED · IN_PROGRESS 인 버전 중 가장 최신이다', () => {
    const list = [
      // 검색 1: v1 완료, v2 취소 → v1
      search(undefined, { searchId: 1, versionNo: 1, startedAt: START }),
      search(undefined, { searchId: 1, versionNo: 2, startedAt: START + 60_000, canceledAt: NOW }),
      // 검색 2: v1 완료, v2 진행 중 → v2
      search(undefined, { searchId: 2, versionNo: 1, startedAt: START + 1000 }),
      search(undefined, { searchId: 2, versionNo: 2, startedAt: NOW - 100 }),
      // 검색 3: v1 완료, v2 실패 → v1
      search(undefined, { searchId: 3, versionNo: 1, startedAt: START + 2000 }),
      search('searchFailed', { searchId: 3, versionNo: 2, startedAt: START + 90_000 }),
    ];
    expect(keys(list)).toEqual(['2-2:IN_PROGRESS', '3-1:COMPLETED', '1-1:COMPLETED']);
  });

  it('실패 · 취소한 버전만 있는 검색은 빼고, 그만큼 다음 검색으로 limit 을 채운다', () => {
    const list = [
      search('searchFailed', { searchId: 4, startedAt: START + 4000 }),
      search(undefined, { searchId: 3, startedAt: START + 3000, canceledAt: START + 3500 }),
      search(undefined, { searchId: 2, startedAt: START + 2000 }),
      search(undefined, { searchId: 1, startedAt: START + 1000 }),
    ];
    expect(keys(list, NOW, 2)).toEqual(['2-1:COMPLETED', '1-1:COMPLETED']);
    expect(keys(list, NOW, 1)).toEqual(['2-1:COMPLETED']);
  });

  it('최근에 시작한 것부터, 시작한 때가 같으면 searchId 가 큰 것부터다', () => {
    const list = [
      search(undefined, { searchId: 1, startedAt: START }),
      search(undefined, { searchId: 2, startedAt: START }),
      search(undefined, { searchId: 3, startedAt: START - 1000 }),
    ];
    expect(keys(list)).toEqual(['2-1:COMPLETED', '1-1:COMPLETED', '3-1:COMPLETED']);
  });

  it('문장과 검색한 때를 그대로 주고, 목적지 · 일정 · 인원은 문장 해석 뒤에 생긴다', () => {
    const s = search();
    expect(recentSearchesOf([s], s.startedAt + 100, 5)).toEqual([
      {
        searchId: 3,
        versionNo: 1,
        status: 'IN_PROGRESS',
        flightSentence: '12월 18일 인천에서 도쿄',
        staySentence: '미술관 근처 호텔 3박',
        experienceSentence: '미술관 위주',
        destinationText: null,
        departureDate: null,
        returnDate: null,
        nights: null,
        adultCount: null,
        searchedAt: '2027-01-15T08:00:00Z',
      },
    ]);
    expect(recentSearchesOf([s], s.startedAt + T.done, 5)[0]).toMatchObject({
      status: 'COMPLETED',
      destinationText: '도쿄',
      departureDate: '2026-12-18',
      returnDate: '2026-12-21',
      nights: 3,
      adultCount: 2,
    });
  });
});

describe('검색 목: 부족한 조건 되묻기', () => {
  const asked = search('askBack', { askBack: true });
  const now = asked.startedAt + T.parsed;

  it('askBack 을 보냈으면 답을 기다리고, 30분이 지나면 실패한다', () => {
    expect(steps(asked, [0, T.parsed, T.parsed + ANSWER_LIMIT_MS])).toEqual([
      'IN_PROGRESS:PARSING',
      'NEEDS_INPUT:PARSING',
      'FAILED:PARSING',
    ]);
    expect(progressOf(asked, now).questions!.map((q) => q.kind)).toEqual([
      'DESTINATION',
      'DATES',
      'TRAVELERS',
    ]);
    expect(progressOf(asked, now + ANSWER_LIMIT_MS)).toMatchObject({
      failureCode: 'SEARCH410_1',
      questions: [],
    });
  });

  it('보내지 않았으면 묻지 않고 실패한다', () => {
    expect(progressOf(search('askBack'), now)).toMatchObject({
      status: 'FAILED',
      failureCode: 'SEARCH422_4',
    });
  });

  it('답하면 답한 때부터 항공편 검색을 이어 간다. 시작한 시각은 그대로다', () => {
    const answeredAt = now + 60_000;
    const s = { ...asked, answeredAt };
    expect(searchPhase(s, answeredAt)).toMatchObject({ status: 'IN_PROGRESS', step: 'FLIGHT' });
    const done = answeredAt + T.done - T.parsed;
    expect(searchPhase(s, done).status).toBe('COMPLETED');
    expect(progressOf(s, done).startedAt).toBe(progressOf(asked, now).startedAt);
    expect(progressOf(s, answeredAt).activities!.map((a) => a.text)).toContain(
      '답해 주신 조건으로 검색을 이어 갑니다.',
    );
  });

  it('날짜 선택지는 금요일에 떠나는 2박 3일이다', () => {
    for (let d = 0; d < 7; d += 1) {
      const at = now + d * 86_400_000;
      const s = search('askBack', { askBack: true, startedAt: at - T.parsed });
      const { choices } = progressOf(s, at).questions![1]!;
      expect(choices.map((c) => new Date(c.departureDate!).getUTCDay())).toEqual([5, 5, 5]);
      expect(Date.parse(choices[0]!.departureDate!)).toBeGreaterThan(at);
    }
  });

  it('답은 백엔드와 같은 코드로 거절한다', () => {
    const good = { destinationCityCode: 'TYO', departureDate: '2027-02-05' };
    expect(answerError(good, now)).toBeNull();
    expect(answerError({ ...good, destinationCityCode: 'XXX' }, now)).toBe('SEARCH422_1');
    expect(answerError({ destinationCityCode: 'TYO' }, now)).toBe('SEARCH422_2');
    expect(answerError({ ...good, returnDate: '2027-02-05' }, now)).toBe('SEARCH422_3');
    expect(answerError({ departureDate: '2027-02-05' }, now)).toBe('SEARCH422_4');
    expect(answerError({ ...good, destinationCityCode: 'SEL' }, now)).toBe('SEARCH422_5');
    expect(answerError({ ...good, travelers: 10 }, now)).toBe('SEARCH422_6');
  });
});
