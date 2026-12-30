// 검색 API 목 응답. 필드 이름 · null · 공통 응답 형식 · 조건 라벨과 값의 모양을 계약(팀 Notion "엔드포인트" DB, B1 · B2)과
// 백엔드 develop 의 SearchResDTO · SearchConditionBuilder 에 맞춘다.
// 진행 상태는 검색을 시작한 뒤 흐른 시간으로 정한다. 금액은 모두 아래에 고정값으로 적는다 (목에서도 합계를 계산하지 않는다).
import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import {
  aiPicksOf,
  alternativesOf,
  combinationFor,
  DEFAULT_SELECTION,
  moreFlightsOf,
  offerFlightsOf,
  type MockSelection,
} from './offers';

type SearchStatus = Schemas['SearchStatus'];
type SearchProgressStep = Schemas['SearchProgressStep'];
type SearchCondition = Schemas['SearchCondition'];
type DestinationInfo = Schemas['DestinationInfo'];

/**
 * 검색 목 시나리오 (?mockScenario= 로 고른다. 검색을 시작할 때 정해져 그 검색 내내 쓴다)
 * - searchFailed: 문장 해석 중 몇 초 뒤 FAILED (failureReason: 지원하지 않는 도시)
 * - askBack: 문장에서 목적지 · 날짜 · 인원을 찾지 못함. askBack 을 보냈으면 질문하고(NEEDS_INPUT), 아니면 FAILED
 * - searchSlow: 숙소 검색에서 멈춰 3분이 넘도록 IN_PROGRESS
 * - skipStay: FLIGHT 다음 STAY 를 건너뛰고 바로 SUMMARY
 * - noBudget: 예산을 말하지 않음 (budgetAmount · budgetGap 이 null)
 * - overBudget: 예산을 넘음 (budgetGap 이 음수)
 * - alternatives: 예산 안 조합이 없어 날짜를 바꾼 대안이 있다 (항공권 2건, 대안 2개)
 * - rateLimited: 검색을 시작하면 429
 * - moreOffers: 결과 목록에 더 본 항공권 · 숙소(moreFlights · moreStays)가 있다
 * - aiFailed: AI 추천 조합을 만들지 못함 (aiPicks.status 가 FAILED)
 * - placesUnsupported: 장소 추천을 지원하지 않는 도시 (POST …/places 가 422 PLACE422_1)
 * - placesNoData: 장소 데이터가 없는 도시 (POST …/places 가 404 PLACE404_1)
 * - placesNoCoords: 숙소 좌표가 없음 (조합의 latitude · longitude 가 null, POST …/places 가 422 PLACE422_2)
 * - placesBusy: 장소 추천을 만드는 중 (POST …/places 가 409 PLACE409_1)
 * - placesLimit: 오늘 장소 추천 횟수를 다 씀 (POST …/places 가 429 PLACE429_1)
 */
export const SEARCH_SCENARIOS = [
  'searchFailed',
  'askBack',
  'searchSlow',
  'skipStay',
  'noBudget',
  'overBudget',
  'alternatives',
  'rateLimited',
  'moreOffers',
  'aiFailed',
  'placesUnsupported',
  'placesNoData',
  'placesNoCoords',
  'placesBusy',
  'placesLimit',
] as const;
export type SearchScenario = (typeof SEARCH_SCENARIOS)[number];

export function parseSearchScenario(value: string | null | undefined): SearchScenario | undefined {
  const v = value?.toLowerCase();
  return SEARCH_SCENARIOS.find((s) => s.toLowerCase() === v);
}

/** 목 서버에 남는 검색 한 건 */
export interface MockSearch {
  searchId: number;
  versionNo: number;
  userId: number;
  flightSentence: string;
  staySentence: string;
  experienceSentence: string;
  scenario?: SearchScenario;
  /** 검색할 때 회원 정보에 여행 관심사가 있었는가 (취향 반영 추천) */
  hasInterests?: boolean;
  /** 이 버전을 만든 수정 요청 문장 (v2 부터) */
  revisionRequest?: string | null;
  /** 시작한 시각 (epoch ms) */
  startedAt: number;
  /** 부족한 조건을 되물어 달라고 했는가 (POST /searches 의 askBack) */
  askBack?: boolean;
  /** 질문에 답한 시각 (epoch ms). 여기부터 항공편 검색을 이어 간다. 시작한 시각은 바뀌지 않는다 */
  answeredAt?: number;
  /** 취소한 시각 (epoch ms) */
  canceledAt?: number;
  /** 결과 화면에서 고른 조합. 없으면 기본 조합(1순위 항공권 + 그 항공권의 1순위 숙소) */
  selection?: MockSelection;
  /** 조합을 바꾼 시각 (epoch ms) */
  selectedAt?: number;
}

// 시간표 (시작 뒤 ms): 기본은 0–2초 문장 해석, 2–5초 항공, 5–7초 숙소, 7–9초 결과 정리, 그 뒤 완료.
// 단계마다 폴링 간격(1.5초)보다 길게 두어 기본 시나리오에서는 네 단계가 모두 보인다. 건너뛰는 경우는 skipStay 로 본다.
export const SEARCH_TIMELINE = { parsed: 2000, flight: 5000, stay: 7000, done: 9000, failed: 3000 };

/** 질문하고 답을 기다리는 시간 (백엔드 UnansweredSearchExpirer) */
export const ANSWER_LIMIT_MS = 30 * 60 * 1000;

interface Phase {
  status: SearchStatus;
  step: SearchProgressStep;
  /** 끝난 시각 (epoch ms). 진행 중이면 없다 */
  endedAt?: number;
}

/** 시간표의 0초. 질문에 답했으면 답한 때가 문장 해석이 끝난 때다 */
const clockOf = (s: MockSearch) =>
  s.answeredAt === undefined ? s.startedAt : s.answeredAt - SEARCH_TIMELINE.parsed;

/** 문장에서 조건을 찾지 못해 멈춘 검색 (askBack 시나리오, 답하기 전). 되묻지 않으면 바로 실패다 */
function askingPhase(s: MockSearch, t: number): Phase {
  const asked = SEARCH_TIMELINE.parsed;
  if (t < asked) return { status: 'IN_PROGRESS', step: 'PARSING' };
  if (!s.askBack) return { status: 'FAILED', step: 'PARSING', endedAt: s.startedAt + asked };
  const until = asked + ANSWER_LIMIT_MS;
  return t < until
    ? { status: 'NEEDS_INPUT', step: 'PARSING' }
    : { status: 'FAILED', step: 'PARSING', endedAt: s.startedAt + until };
}

function naturalPhase(s: MockSearch, at: number): Phase {
  const start = clockOf(s);
  const t = at - start;
  const T = SEARCH_TIMELINE;
  // 수정 요청(v2~)은 앞 버전의 조건을 이어받아 묻지 않는다
  if (s.scenario === 'askBack' && s.versionNo === 1 && s.answeredAt === undefined) {
    return askingPhase(s, t);
  }
  if (s.scenario === 'searchFailed') {
    return t < T.failed
      ? { status: 'IN_PROGRESS', step: 'PARSING' }
      : { status: 'FAILED', step: 'PARSING', endedAt: s.startedAt + T.failed };
  }
  if (t < T.parsed) return { status: 'IN_PROGRESS', step: 'PARSING' };
  if (t < T.flight) return { status: 'IN_PROGRESS', step: 'FLIGHT' };
  if (s.scenario === 'searchSlow') return { status: 'IN_PROGRESS', step: 'STAY' };
  if (s.scenario !== 'skipStay' && t < T.stay) return { status: 'IN_PROGRESS', step: 'STAY' };
  if (t < T.done) return { status: 'IN_PROGRESS', step: 'SUMMARY' };
  return { status: 'COMPLETED', step: 'SUMMARY', endedAt: start + T.done };
}

/** now 시점의 상태. 취소했으면 취소한 때의 단계에 멈춘다 */
export function searchPhase(s: MockSearch, now: number): Phase {
  if (s.canceledAt !== undefined) {
    return { status: 'CANCELED', step: naturalPhase(s, s.canceledAt).step, endedAt: s.canceledAt };
  }
  return naturalPhase(s, now);
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// 문장 해석이 끝나면 알게 되는 여행 조건 (목은 늘 같은 여행: 서울(인천) → 도쿄, 성인 2명 3박)
export const TRIP = {
  originCountry: '대한민국',
  destinationCountry: '일본',
  originCountryCode: 'KR',
  originCity: '서울',
  destinationCountryCode: 'JP',
  destinationCity: '도쿄',
  departDateFrom: '2026-12-18',
  departDateTo: '2026-12-18',
  returnDate: '2026-12-21',
  departTimeFrom: '06:00',
  departTimeTo: '12:00',
  adultCount: 2,
  nights: 3,
};
const UNKNOWN_TRIP: { [K in keyof typeof TRIP]: null } = {
  originCountry: null,
  destinationCountry: null,
  originCountryCode: null,
  originCity: null,
  destinationCountryCode: null,
  destinationCity: null,
  departDateFrom: null,
  departDateTo: null,
  returnDate: null,
  departTimeFrom: null,
  departTimeTo: null,
  adultCount: null,
  nights: null,
};
const FLIGHT_OFFER_COUNT = 12;
const STAY_OFFER_COUNT = 24;
// 백엔드가 단계마다 주는 출처 이름 그대로
const PROVIDERS: Record<SearchProgressStep, string[]> = {
  PARSING: [],
  FLIGHT: ['Duffel(테스트)'],
  STAY: ['LiteAPI(샌드박스)'],
  SUMMARY: [],
};
// searchFailed 의 실패 이유 (백엔드 SEARCH422_1)
const FAILURE = { failureCode: 'SEARCH422_1', failureReason: '아직 지원하지 않는 도시입니다.' };
/** 답하면서 틀릴 수 있는 것과 실패 이유 (백엔드 SearchErrorCode 와 같은 문장) */
export const ANSWER_ERRORS = {
  SEARCH409_3: '답을 기다리는 검색이 아닙니다. 검색 상태를 다시 확인해 주세요.',
  SEARCH410_1: '답변을 기다리는 시간이 지났습니다. 다시 검색해 주세요.',
  SEARCH422_1: '아직 지원하지 않는 도시입니다.',
  SEARCH422_2: '출발 날짜를 알 수 없습니다. 날짜를 함께 적어 주세요.',
  SEARCH422_3: '여행 날짜가 올바르지 않습니다(지난 날짜이거나 돌아오는 날이 더 빠름).',
  SEARCH422_4: '목적지를 알 수 없습니다. 가고 싶은 도시를 적어 주세요.',
  SEARCH422_5: '출발지와 목적지가 같습니다.',
  SEARCH422_6: '한 번에 9명까지 검색할 수 있습니다.',
} as const;
export type AnswerError = keyof typeof ANSWER_ERRORS;

function failureOf(s: MockSearch) {
  if (s.scenario !== 'askBack') return FAILURE;
  const failureCode: AnswerError = s.askBack ? 'SEARCH410_1' : 'SEARCH422_4';
  return { failureCode, failureReason: ANSWER_ERRORS[failureCode] };
}

/** 고를 수 있는 도시 (백엔드 CityCatalog). 목 검색의 출발지는 서울이다 */
const CITIES: [code: string, name: string][] = [
  ['PUS', '부산'],
  ['CJU', '제주'],
  ['OSA', '오사카'],
  ['TYO', '도쿄'],
  ['FUK', '후쿠오카'],
  ['SPK', '삿포로'],
  ['NGO', '나고야'],
  ['BKK', '방콕'],
  ['TPE', '타이베이'],
  ['HKG', '홍콩'],
  ['SIN', '싱가포르'],
  ['DAD', '다낭'],
];
const DAY_MS = 86_400_000;
const NO_CHOICE = {
  destinationCityCode: null,
  departureDate: null,
  returnDate: null,
  travelers: null,
};

/** 되묻는 질문 세 개. 날짜는 금요일에 떠나는 2박 3일이다 (백엔드 SearchQuestionPlanner) */
function questionsAt(now: number): Schemas['SearchQuestion'][] {
  const today = Date.parse(seoulDate(now));
  const weekday = new Date(today).getUTCDay();
  const friday = today + ((5 - weekday + 7) % 7 || 7) * DAY_MS;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  // 이번 주(월요일부터)의 금요일이 아니면 다음 주말부터다
  const first = weekday >= 1 && weekday <= 4 ? 0 : 1;
  const weekend = (ahead: number) => {
    const weeks = first + ahead;
    const from = friday + ahead * 7 * DAY_MS;
    return {
      ...NO_CHOICE,
      label: weeks === 0 ? '이번 주말' : weeks === 1 ? '다음 주말' : `${weeks}주 뒤 주말`,
      departureDate: day(from),
      returnDate: day(from + 2 * DAY_MS),
    };
  };
  return [
    {
      kind: 'DESTINATION',
      text: '어느 도시로 여행하세요?',
      choices: CITIES.map(([code, label]) => ({ ...NO_CHOICE, label, destinationCityCode: code })),
    },
    { kind: 'DATES', text: '언제 여행하세요?', choices: [0, 1, 4].map(weekend) },
    {
      kind: 'TRAVELERS',
      text: '몇 명이 여행하세요?',
      choices: [1, 2, 3, 4].map((n) => ({ ...NO_CHOICE, label: `${n}명`, travelers: n })),
    },
  ];
}

/** 답을 검사한다. 백엔드와 같은 순서로 보고, 검색할 수 있으면 null */
export function answerError(a: Schemas['AnswerSearchBody'], now: number): AnswerError | null {
  if (a.destinationCityCode === 'SEL') return 'SEARCH422_5';
  if (a.destinationCityCode && !CITIES.some(([code]) => code === a.destinationCityCode)) {
    return 'SEARCH422_1';
  }
  if (!a.destinationCityCode) return 'SEARCH422_4';
  if (!a.departureDate) return 'SEARCH422_2';
  if (a.departureDate < seoulDate(now)) return 'SEARCH422_3';
  if (a.returnDate && a.returnDate <= a.departureDate) return 'SEARCH422_3';
  return a.travelers && a.travelers > 9 ? 'SEARCH422_6' : null;
}

const parsed = (p: Phase) => p.step !== 'PARSING';
const flightFound = (p: Phase) =>
  p.step === 'STAY' || p.step === 'SUMMARY' || p.status === 'COMPLETED';
const stayFound = (p: Phase) => p.step === 'SUMMARY' || p.status === 'COMPLETED';

/** 아직 진행 중인 검색인가 (한 사람이 동시에 하나만 돌릴 수 있다: SEARCH409_1) */
export const searchRunning = (s: MockSearch, now: number) =>
  searchPhase(s, now).status === 'IN_PROGRESS';

// 단계마다 남기는 한 일: [시작 뒤 ms, 문장]. 백엔드 SearchRunner · BudgetAlternativeFinder 와 같은 문장이다
const ACTIVITIES: [ms: number, text: string][] = [
  [0, '문장에서 여행 조건을 찾는 중입니다.'],
  [SEARCH_TIMELINE.parsed, '도쿄, 12월 18일부터 12월 21일까지 항공과 숙소를 찾는 중입니다.'],
  [
    SEARCH_TIMELINE.flight,
    `항공편 ${FLIGHT_OFFER_COUNT}개를 찾았습니다. 숙소를 확인하는 중입니다.`,
  ],
  [SEARCH_TIMELINE.stay, `숙소 ${STAY_OFFER_COUNT}개를 찾았습니다.`],
];
const ALTERNATIVE_ACTIVITIES: [ms: number, text: string][] = [
  [SEARCH_TIMELINE.stay, '예산 안 조합이 없어 날짜를 바꿔도 되는지 확인하는 중입니다.'],
  [SEARCH_TIMELINE.stay + 500, '하루 일찍 떠나는 일정과 하루 늦게 떠나는 일정을 찾는 중입니다.'],
  [SEARCH_TIMELINE.stay + 1000, '1박 줄인 일정을 찾는 중입니다.'],
  [SEARCH_TIMELINE.stay + 1500, '날짜를 바꿔 예산 안 조합 2개를 찾았습니다.'],
];

/** now 까지 한 일. 실패 · 취소하거나 멈춘 검색은 그때까지 한 일만 있다 */
function activitiesOf(s: MockSearch, now: number): Schemas['SearchActivity'][] {
  const phase = searchPhase(s, now);
  const until = Math.min(now, phase.endedAt ?? now);
  const clock = clockOf(s);
  const reached = (ms: number) =>
    ms === 0 ||
    (ms < SEARCH_TIMELINE.flight && parsed(phase)) ||
    (ms < SEARCH_TIMELINE.stay && flightFound(phase)) ||
    stayFound(phase);
  const resumed: typeof ACTIVITIES =
    s.answeredAt === undefined
      ? []
      : [[SEARCH_TIMELINE.parsed, '답해 주신 조건으로 검색을 이어 갑니다.']];
  const [first, ...rest] = ACTIVITIES;
  return [
    first!,
    ...resumed,
    ...rest,
    ...(s.scenario === 'alternatives' ? ALTERNATIVE_ACTIVITIES : []),
  ]
    .map(([ms, text]) => ({ ms, text, time: (ms === 0 ? s.startedAt : clock) + ms }))
    .filter(({ ms, time }) => time <= until && reached(ms))
    .map(({ text, time }) => ({ text, at: new Date(time).toISOString() }));
}

export function progressOf(s: MockSearch, now: number): Schemas['SearchProgress'] {
  const phase = searchPhase(s, now);
  return {
    searchId: s.searchId,
    versionNo: s.versionNo,
    status: phase.status,
    progressStep: phase.step,
    flightSentence: s.flightSentence,
    staySentence: s.staySentence,
    experienceSentence: s.experienceSentence,
    revisionRequest: s.revisionRequest ?? null,
    ...(parsed(phase) ? TRIP : UNKNOWN_TRIP),
    flightOfferCount: flightFound(phase) ? FLIGHT_OFFER_COUNT : null,
    stayOfferCount: stayFound(phase) ? STAY_OFFER_COUNT : null,
    providerNames: phase.status === 'IN_PROGRESS' ? PROVIDERS[phase.step] : [],
    ...(phase.status === 'FAILED' ? failureOf(s) : { failureCode: null, failureReason: null }),
    startedAt: iso(s.startedAt),
    completedAt: phase.endedAt === undefined ? null : iso(phase.endedAt),
    questions: phase.status === 'NEEDS_INPUT' ? questionsAt(now) : [],
    activities: activitiesOf(s, now),
  };
}

// 예산: 시나리오마다 고정값. 조합마다의 budgetGap 은 offers.ts 의 표에 미리 적어 둔다
type BudgetKind = 'normal' | 'over' | 'none';
type Budget = { kind: BudgetKind; budgetAmount: number | null; text: string };
const BUDGETS: Record<BudgetKind, Budget> = {
  normal: { kind: 'normal', budgetAmount: 1600000, text: '1,600,000원' },
  over: { kind: 'over', budgetAmount: 800000, text: '800,000원' },
  none: { kind: 'none', budgetAmount: null, text: '제한 없음' },
};
const budgetOf = ({ scenario }: MockSearch) =>
  BUDGETS[
    scenario === 'overBudget' || scenario === 'alternatives'
      ? 'over'
      : scenario === 'noBudget'
        ? 'none'
        : 'normal'
  ];

// 수정 요청 뒤(v2 부터)에 바뀌는 숙소 조건과 바뀐 점 요약 (목은 문장을 해석하지 않고 늘 같은 결과를 준다)
const REVISED_STAY = '우에노역 도보 5분 이내';
const CHANGE_SUMMARY =
  '항공권마다 보여 주는 숙소를 우에노역 도보 5분 이내로 바꿨습니다. 항공권 3건과 우에노 스테이 인은 그대로 두었습니다.';

const RETURN_NOTE = '돌아오는 날을 적지 않아 숙박 일수(3박)로 정했습니다.';

/** 요청 표 조건. 백엔드 SearchConditionBuilder 와 같은 라벨 · 순서 · 값 모양이다 (예산은 항공 쪽에 있다) */
function conditionsOf(s: MockSearch): SearchCondition[] {
  const rows: Omit<SearchCondition, 'conditionId' | 'sortOrder' | 'changed'>[] = [
    { category: 'FLIGHT', label: '출발지', value: '서울(SEL)', note: null },
    { category: 'FLIGHT', label: '도착지', value: '도쿄(TYO)', note: null },
    { category: 'FLIGHT', label: '가는 날', value: '2026.12.18 (금)', note: null },
    { category: 'FLIGHT', label: '오는 날', value: '2026.12.21 (월)', note: RETURN_NOTE },
    { category: 'FLIGHT', label: '출발 시간대', value: '오전 06:00–12:00', note: null },
    { category: 'FLIGHT', label: '인원', value: '성인 2명', note: null },
    { category: 'FLIGHT', label: '예산', value: budgetOf(s).text, note: null },
    { category: 'STAY', label: '숙박', value: '3박', note: null },
    { category: 'STAY', label: '리뷰 점수', value: '제한 없음', note: null },
    {
      category: 'STAY',
      label: '숙소 선호',
      value: s.versionNo >= 2 ? REVISED_STAY : '미술관 근처, 조용한 곳',
      note: '추천 이유에 반영합니다.',
    },
    {
      category: 'EXPERIENCE',
      label: '여행 목적',
      value: '미술관과 건축물 탐방',
      note: '체험 검색은 아직 하지 않습니다. 추천 이유에만 반영합니다.',
    },
  ];
  return rows.map((row, i) => ({
    conditionId: i + 1,
    sortOrder: i + 1,
    changed: s.versionNo >= 2 && row.label === '숙소 선호',
    ...row,
  }));
}

/** 목적지 여행 정보 (외교부 여행경보 · 무비자 일수). 목 검색의 도착지는 일본이다 */
export const DESTINATION = {
  countryCode: 'JP',
  countryName: '일본',
  advisoryLevel: 3,
  advisoryLabel: '여행경보 일부 지역 3단계 출국권고',
  advisoryTone: 'INFO',
  visaFreeDays: 90,
  visaLabel: '무비자 90일',
  checkedAt: '2026-11-28T01:30:00Z',
} as const satisfies DestinationInfo;

export function versionOf(s: MockSearch, now: number): Schemas['SearchVersion'] {
  const phase = searchPhase(s, now);
  const known = parsed(phase);
  return {
    searchId: s.searchId,
    versionNo: s.versionNo,
    latest: true,
    status: phase.status,
    flightSentence: s.flightSentence,
    staySentence: s.staySentence,
    experienceSentence: s.experienceSentence,
    revisionRequest: s.revisionRequest ?? null,
    changeSummary: s.versionNo >= 2 && known ? CHANGE_SUMMARY : null,
    conditions: known ? conditionsOf(s) : [],
    notices: known ? [RETURN_NOTE] : [],
    adultCount: known ? TRIP.adultCount : null,
    nights: known ? TRIP.nights : null,
    budgetAmount: known ? budgetOf(s).budgetAmount : null,
    priceCheckedAt: phase.status === 'COMPLETED' && phase.endedAt ? iso(phase.endedAt) : null,
    startedAt: iso(s.startedAt),
    completedAt: phase.endedAt === undefined ? null : iso(phase.endedAt),
    destinationInfo: known ? DESTINATION : null,
  };
}

/** 결과 화면의 [선택한 조합]: 고른 조합(없으면 기본 조합)과 미리 적어 둔 그 금액. 검색이 끝나지 않았으면 null */
export function combinationOf(s: MockSearch, now: number): Schemas['Combination'] | null {
  const phase = searchPhase(s, now);
  if (phase.status !== 'COMPLETED' || phase.endedAt === undefined) return null;
  const at = iso(s.selectedAt ?? phase.endedAt);
  const c = combinationFor(s, s.selection ?? DEFAULT_SELECTION, budgetOf(s), at);
  // 숙소 좌표를 받지 못한 경우
  if (c && s.scenario === 'placesNoCoords') {
    return { ...c, stay: { ...c.stay, latitude: null, longitude: null } };
  }
  return c;
}

/** 백엔드의 테스트 데이터 안내 (결과 목록의 dataNotice) */
export const DATA_NOTICE =
  '항공은 Duffel 테스트 모드, 숙소는 LiteAPI 샌드박스 데이터라 가격이 실제 판매가가 아닙니다.';

/** AI 추천을 만들지 못했을 때의 안내 (백엔드 notices 와 같은 문장) */
const AI_FAILED_NOTE = 'AI 추천을 만들지 못해 가격과 평점 등으로 고른 기본 추천만 보여 드립니다.';

/** 결과 목록: 검색이 끝나기 전에는 항공권이 비어 있다 (더 본 항공권은 moreOffers 시나리오에만 있다) */
export function offersOf(s: MockSearch, now: number): Schemas['SearchOffers'] {
  const phase = searchPhase(s, now);
  const done = phase.status === 'COMPLETED' && phase.endedAt !== undefined;
  return {
    searchId: s.searchId,
    versionNo: s.versionNo,
    status: phase.status,
    adultCount: TRIP.adultCount,
    nights: TRIP.nights,
    budgetAmount: budgetOf(s).budgetAmount,
    currency: 'KRW',
    priceCheckedAt: done ? iso(phase.endedAt!) : null,
    dataNotice: DATA_NOTICE,
    notices: s.scenario === 'aiFailed' ? [RETURN_NOTE, AI_FAILED_NOTE] : [RETURN_NOTE],
    flights: done ? offerFlightsOf(s) : [],
    moreFlights: done ? moreFlightsOf(s) : [],
    aiPicks: done ? aiPicksOf(s, budgetOf(s).kind) : null,
    ...(done ? alternativesOf(s) : { alternatives: [], alternativesNotice: null }),
  };
}

/** 검색 기록 한 줄 */
export function versionSummaryOf(s: MockSearch, now: number): Schemas['SearchVersionSummary'] {
  const phase = searchPhase(s, now);
  return {
    versionNo: s.versionNo,
    status: phase.status,
    revisionRequest: s.revisionRequest ?? null,
    startedAt: iso(s.startedAt),
    completedAt: phase.endedAt === undefined ? null : iso(phase.endedAt),
  };
}

/**
 * 최근 검색 (GET /searches). 백엔드와 같은 규칙이다: 검색마다 한 줄이고, 다시 열 버전은 COMPLETED · IN_PROGRESS · NEEDS_INPUT 인 버전 중
 * 가장 최신이다. 그런 버전이 없는 검색(실패 · 취소만 있는 검색)은 뺀다. 최근에 시작한 것부터 limit 건
 */
export function recentSearchesOf(
  searches: MockSearch[],
  now: number,
  limit: number,
): Schemas['RecentSearch'][] {
  const reopen = new Map<number, MockSearch>();
  for (const s of searches) {
    const { status } = searchPhase(s, now);
    if (status === 'FAILED' || status === 'CANCELED') continue;
    const picked = reopen.get(s.searchId);
    if (!picked || picked.versionNo < s.versionNo) reopen.set(s.searchId, s);
  }
  return [...reopen.values()]
    .sort((a, b) => b.startedAt - a.startedAt || b.searchId - a.searchId)
    .slice(0, limit)
    .map((s) => {
      const phase = searchPhase(s, now);
      // 문장 해석이 끝나기 전에는 목적지 · 일정 · 인원을 모른다
      const trip = parsed(phase) ? TRIP : UNKNOWN_TRIP;
      return {
        searchId: s.searchId,
        versionNo: s.versionNo,
        status: phase.status,
        flightSentence: s.flightSentence,
        staySentence: s.staySentence,
        experienceSentence: s.experienceSentence,
        destinationText: trip.destinationCity,
        departureDate: trip.departDateFrom,
        returnDate: trip.returnDate,
        nights: trip.nights,
        adultCount: trip.adultCount,
        searchedAt: iso(s.startedAt),
      };
    });
}
