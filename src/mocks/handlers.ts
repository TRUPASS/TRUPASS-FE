import { delay, http, HttpResponse, type JsonBodyType } from 'msw';
import type { Schemas } from '@/shared/api/client';
import { MOCK_SCENARIO_PARAM } from '@/shared/api/client';
import { mockDb, type MockUser } from './db';
import {
  ACCESS_TTL_S,
  REFRESH_TTL_S,
  ROTATE_MIN_S,
  SESSION_TTL_S,
  accountFromIdToken,
  failure,
  ok,
} from './fixtures/auth';
import { buildCheckoutSnapshot, parseMockScenario, type MockScenario } from './fixtures/checkout';
import { packageOptionsFixture } from './fixtures/packages';
import { selectionError, type MockSelection } from './fixtures/offers';
import { PLACE_SCENARIO_ERRORS, placeRecommendationFor } from './fixtures/places';
import {
  combinationOf,
  offersOf,
  parseSearchScenario,
  progressOf,
  searchPhase,
  searchRunning,
  versionOf,
  versionSummaryOf,
  type MockSearch,
  type SearchScenario,
} from './fixtures/search';

// baseUrl(호스트)에 상관없이 매칭되도록 `*` 를 앞에 둔다.
const api = (path: string) => `*${path}`;

function scenarioFrom(request: Request): MockScenario | undefined {
  return parseMockScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM));
}

// Mock 토큰은 사용자와 만료 시각을 그대로 담는다 (서버 쪽 저장 없이 검사할 수 있게).
// refresh token 에는 세션이 끝나는 시각도 담는다: 토큰을 바꿔도 세션 끝은 미뤄지지 않는다
let tokenSeq = 0;
function issueTokens(user: MockUser, sessionEndsAt = Date.now() + SESSION_TTL_S * 1000) {
  const now = Date.now();
  tokenSeq += 1;
  // 백엔드처럼 남은 시간은 세션 끝을 넘지 않는다 (access token 은 최소 1초)
  const sessionExpiresIn = Math.max(0, Math.floor((sessionEndsAt - now) / 1000));
  const accessTokenExpiresIn = Math.max(1, Math.min(ACCESS_TTL_S, sessionExpiresIn));
  const refreshTokenExpiresIn = Math.min(REFRESH_TTL_S, sessionExpiresIn);
  return {
    tokenType: 'Bearer',
    accessToken: `mock-access.${user.userId}.${now + accessTokenExpiresIn * 1000}.${tokenSeq}`,
    accessTokenExpiresIn,
    refreshToken: `mock-refresh.${user.userId}.${now + refreshTokenExpiresIn * 1000}.${tokenSeq}.${sessionEndsAt}`,
    refreshTokenExpiresIn,
    sessionExpiresIn,
  };
}

/**
 * 'mock-refresh.<userId>.<만료>.<번호>.<세션 끝>' 을 읽는다. 형식이 틀렸으면 null. 만료됐는지는 부르는 쪽이 본다
 * (만료와 폐기는 에러 코드가 다르다). 세션 끝이 없는 토큰은 토큰 만료를 세션 끝으로 본다.
 */
function readRefreshToken(token: string) {
  const [prefix, userId, expiresAt, , sessionEndsAt] = token.split('.');
  const id = Number(userId);
  const until = Number(expiresAt);
  if (prefix !== 'mock-refresh' || !Number.isInteger(id) || !Number.isFinite(until)) return null;
  const ends = Number(sessionEndsAt ?? expiresAt);
  return { userId: id, expiresAt: until, sessionEndsAt: Number.isFinite(ends) ? ends : until };
}

/** 'mock-access.<userId>.<만료>.<번호>' 을 읽는다. 형식이 틀렸거나 만료됐으면 null */
function readToken(token: string, kind: 'access' | 'refresh'): number | null {
  const [prefix, userId, expiresAt] = token.split('.');
  if (prefix !== `mock-${kind}` || Number(expiresAt) <= Date.now()) return null;
  const id = Number(userId);
  return Number.isInteger(id) ? id : null;
}

function me(user: MockUser) {
  return {
    userId: user.userId,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
  };
}

const json = (body: JsonBodyType, status = 200) => HttpResponse.json(body, { status });

/** 로그인한 사람. 토큰이 없거나 틀렸으면 백엔드와 같은 401 응답을 돌려준다 */
function signedInUser(request: Request): MockUser | Response {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return json(failure('COMMON401', '인증이 필요합니다.'), 401);
  }
  const userId = readToken(header.slice('Bearer '.length), 'access');
  if (userId === null) {
    return json(failure('COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.'), 401);
  }
  return mockDb.findUser(userId) ?? json(failure('USER404_1', '사용자를 찾을 수 없습니다.'), 404);
}

const SENTENCE_FIELDS = ['flightSentence', 'staySentence', 'experienceSentence'] as const;
const SENTENCE_MAX = 500;

/**
 * 검색 문장 검사. 백엔드(SearchReqDTO.Start)와 같은 규칙과 메시지다: 항공 문장은 @NotBlank,
 * 숙소 · 체험 문장은 @NotNull(빈 문자열은 된다), 셋 다 @Size(max = 500)
 */
function sentenceErrors(body: unknown): Record<string, string> | null {
  const errors: Record<string, string> = {};
  const record = (body ?? {}) as Record<string, unknown>;
  for (const field of SENTENCE_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string') errors[field] = '널이어서는 안됩니다';
    else if (field === 'flightSentence' && !value.trim()) errors[field] = '공백일 수 없습니다';
    else if (value.length > SENTENCE_MAX)
      errors[field] = `크기가 0에서 ${SENTENCE_MAX} 사이여야 합니다`;
  }
  return Object.keys(errors).length ? errors : null;
}

/** 주소의 검색 · 버전을 찾는다. 없거나 내 검색이 아니면 404 */
function ownSearch(
  request: Request,
  params: Record<string, string | readonly string[] | undefined>,
): MockSearch | Response {
  const user = signedInUser(request);
  if (user instanceof Response) return user;
  const latest = mockDb.findSearch(Number(params.searchId));
  if (!latest || latest.userId !== user.userId) {
    return json(failure('SEARCH404_1', '검색을 찾을 수 없습니다.'), 404);
  }
  if (params.versionNo === undefined) return latest;
  const search = mockDb.findSearch(latest.searchId, Number(params.versionNo));
  return search ?? json(failure('SEARCH404_2', '검색 버전을 찾을 수 없습니다.'), 404);
}

const IN_PROGRESS = json.bind(
  null,
  failure('SEARCH409_1', '이미 진행 중인 검색이 있습니다. 끝나거나 취소한 뒤 다시 시작해 주세요.'),
  409,
);

/** 조합 바꾸기 본문: 숫자 id 만 받는다 */
function selectionFrom(body: unknown): MockSelection | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const ids = b.addonIds ?? [];
  if (typeof b.flightOfferId !== 'number' || typeof b.stayOfferId !== 'number') return null;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'number')) return null;
  return { flightOfferId: b.flightOfferId, stayOfferId: b.stayOfferId, addonIds: ids as number[] };
}

/** 장소 수정 요청 최대 길이 */
const PLACE_REQUEST_MAX = 300;

/** 장소 추천을 새로 만드는 데 걸리는 시간. 실제로는 10~30초, 목은 화면에서 기다리는 모습이 보일 만큼만 */
const PLACES_MS = import.meta.env.MODE === 'test' ? 200 : 2500;

/** 이 검색의 장소 시나리오. 주소의 mockScenario 가 먼저, 없으면 검색을 시작할 때의 시나리오 */
function placeScenarioOf(request: Request, search: MockSearch) {
  const scenario =
    parseSearchScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM)) ??
    search.scenario;
  return scenario && scenario in PLACE_SCENARIO_ERRORS
    ? (scenario as keyof typeof PLACE_SCENARIO_ERRORS)
    : undefined;
}

const NO_COMBINATION = json.bind(
  null,
  failure('COMBINATION404_1', '선택한 조합이 없습니다. 검색이 끝난 뒤 다시 확인해 주세요.'),
  404,
);

const COMBINATION_ERRORS = {
  COMBINATION400_1: '선택할 수 없는 항공권입니다.',
  COMBINATION400_2: '이 항공권과 함께 고를 수 없는 숙소입니다.',
  COMBINATION400_3: '고를 수 없는 추가 선택입니다.',
} as const;

export function createHandlers({
  forceScenario,
  searchScenario,
}: { forceScenario?: MockScenario; searchScenario?: SearchScenario } = {}) {
  return [
    // ── 로그인 (백엔드 AuthController 와 같은 규칙) ──
    http.post(api('/auth/google'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { idToken?: string } | null;
      if (!body?.idToken?.trim()) {
        return json(
          failure('COMMON400_1', '입력값이 올바르지 않습니다.', { idToken: '공백일 수 없습니다' }),
          400,
        );
      }
      const account = accountFromIdToken(body.idToken);
      if (!account) return json(failure('AUTH401_1', 'Google 인증 정보가 올바르지 않습니다.'), 401);
      if (!account.emailVerified) {
        return json(failure('AUTH401_2', 'Google 계정 이메일이 인증되지 않았습니다.'), 401);
      }
      await delay();
      const { user, newUser } = mockDb.signIn(account);
      return json(ok({ tokens: issueTokens(user), user: me(user), newUser }));
    }),

    http.post(api('/auth/refresh'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { refreshToken?: string } | null;
      const token = body?.refreshToken ?? '';
      const read = readRefreshToken(token);
      const user = read ? mockDb.findUser(read.userId) : undefined;
      // 모르는 토큰이거나 이미 쓴(폐기된) 토큰. 백엔드처럼 만료보다 먼저 본다
      if (!read || !user || mockDb.refreshTokenUsed(token)) {
        return json(failure('AUTH401_3', 'refresh token이 올바르지 않습니다.'), 401);
      }
      // 세션 만료: 오래 쓰지 않아 토큰이 만료됐거나, 세션 절대 만료가 지났거나 곧 지난다.
      // 만료로 거절한 토큰은 쓴 것으로 치지 않는다 (다시 보내도 같은 답이다)
      const now = Date.now();
      if (read.expiresAt <= now || read.sessionEndsAt - now < ROTATE_MIN_S * 1000) {
        return json(failure('AUTH401_4', '세션이 만료되었습니다. 다시 로그인해 주세요.'), 401);
      }
      mockDb.useRefreshToken(token);
      return json(ok(issueTokens(user, read.sessionEndsAt)));
    }),

    http.post(api('/auth/logout'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { refreshToken?: string } | null;
      if (body?.refreshToken) mockDb.useRefreshToken(body.refreshToken);
      return json(ok());
    }),

    http.get(api('/users/me'), ({ request }) => {
      const user = signedInUser(request);
      return user instanceof Response ? user : json(ok(me(user)));
    }),

    // ── 검색 (계약: 팀 Notion "엔드포인트" DB, B1 · B2). 진행 상태는 시작한 뒤 흐른 시간으로 정한다 ──
    http.post(api('/searches'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const scenario =
        searchScenario ??
        parseSearchScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM));
      // 한 사람이 동시에 하나만 돌릴 수 있다
      if (mockDb.searchesOf(user.userId).some((s) => searchRunning(s, Date.now()))) {
        return IN_PROGRESS();
      }
      if (scenario === 'rateLimited') {
        return json(
          failure(
            'SEARCH429_1',
            '오늘 검색할 수 있는 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
          ),
          429,
        );
      }
      const body = (await request.json().catch(() => null)) as Record<string, string> | null;
      const errors = sentenceErrors(body);
      if (errors || !body) {
        return json(failure('COMMON400_1', '입력값이 올바르지 않습니다.', errors ?? {}), 400);
      }
      await delay();
      const search = mockDb.createSearch({
        userId: user.userId,
        flightSentence: body.flightSentence!,
        staySentence: body.staySentence!,
        experienceSentence: body.experienceSentence!,
        scenario,
        startedAt: Date.now(),
      });
      const { status, progressStep, startedAt } = progressOf(search, search.startedAt);
      return json(
        ok({
          searchId: search.searchId,
          versionNo: search.versionNo,
          status,
          progressStep,
          startedAt,
        }),
      );
    }),

    http.get(api('/searches/:searchId/versions/:versionNo/progress'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(progressOf(search, Date.now())));
    }),

    http.post(
      api('/searches/:searchId/versions/:versionNo/cancel'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        if (searchPhase(search, now).status !== 'IN_PROGRESS') {
          return json(failure('SEARCH409_2', '이미 끝난 검색입니다.'), 409);
        }
        await delay();
        mockDb.updateSearch(search.searchId, search.versionNo, { canceledAt: now });
        return json(
          ok({ searchId: search.searchId, versionNo: search.versionNo, status: 'CANCELED' }),
        );
      },
    ),

    http.get(api('/searches/:searchId/versions/:versionNo/combination'), ({ request, params }) => {
      const search = ownSearch(request, params);
      if (search instanceof Response) return search;
      const combination = combinationOf(search, Date.now());
      return combination
        ? json(ok(combination))
        : json(
            failure(
              'COMBINATION404_1',
              '선택한 조합이 없습니다. 검색이 끝난 뒤 다시 확인해 주세요.',
            ),
            404,
          );
    }),

    // ── 장소 추천: 가장 최근 추천(GET)과 새로 만들기(POST, 오래 걸린다) ──
    http.get(api('/searches/:searchId/versions/:versionNo/places'), ({ request, params }) => {
      const search = ownSearch(request, params);
      if (search instanceof Response) return search;
      const combination = combinationOf(search, Date.now());
      if (!combination) return NO_COMBINATION();
      const saved = mockDb.findPlaces(search.searchId, search.versionNo);
      if (!saved) return json(failure('PLACE404_2', '아직 만든 장소 추천이 없습니다.'), 404);
      const r = saved.recommendation;
      // 추천을 만든 뒤 숙소를 바꿨으면 current 가 false 다
      return json(
        ok({
          ...r,
          hotel: { ...r.hotel, current: r.hotel.stayOfferId === combination.stay.stayOfferId },
        }),
      );
    }),

    http.post(
      api('/searches/:searchId/versions/:versionNo/places'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        const combination = combinationOf(search, now);
        if (!combination) return NO_COMBINATION();
        const body = (await request.json().catch(() => null)) as {
          revisionRequest?: unknown;
        } | null;
        const text = body?.revisionRequest;
        if (text != null && (typeof text !== 'string' || text.length > PLACE_REQUEST_MAX)) {
          return json(
            failure('COMMON400_1', '입력값이 올바르지 않습니다.', {
              revisionRequest: `크기가 0에서 ${PLACE_REQUEST_MAX} 사이여야 합니다`,
            }),
            400,
          );
        }
        const scenario = placeScenarioOf(request, search);
        if (scenario) {
          const [status, code, message] = PLACE_SCENARIO_ERRORS[scenario];
          return json(failure(code, message), status);
        }
        await delay(PLACES_MS);
        const saved = mockDb.findPlaces(search.searchId, search.versionNo);
        const revisions = [...(saved?.revisions ?? [])];
        if (typeof text === 'string' && text.trim()) revisions.push(text.trim());
        const recommendation = placeRecommendationFor(
          search,
          combination,
          (saved?.recommendation.recommendationNo ?? 0) + 1,
          revisions,
          now,
        );
        if (!recommendation) {
          const [status, code, message] = PLACE_SCENARIO_ERRORS.placesNoCoords;
          return json(failure(code, message), status);
        }
        // 만드는 동안 숙소를 바꿨으면(PUT …/combination) 이 추천은 예전 숙소 기준이다. GET 처럼 current 를 지금 조합으로 정한다
        const latest = combinationOf(
          mockDb.findSearch(search.searchId, search.versionNo) ?? search,
          Date.now(),
        );
        const current = latest?.stay.stayOfferId === recommendation.hotel.stayOfferId;
        const made = { ...recommendation, hotel: { ...recommendation.hotel, current } };
        mockDb.savePlaces(search.searchId, search.versionNo, { recommendation: made, revisions });
        return json(ok(made));
      },
    ),

    // ── 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록 (FE 가 배포본 결과 화면에 맞춰 적은 계약) ──
    http.get(api('/searches/:searchId/versions/:versionNo/offers'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(offersOf(search, Date.now())));
    }),

    http.put(
      api('/searches/:searchId/versions/:versionNo/combination'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        if (searchPhase(search, now).status !== 'COMPLETED') {
          return json(
            failure('COMBINATION409_1', '검색이 끝난 뒤에 조합을 바꿀 수 있습니다.'),
            409,
          );
        }
        const pick = selectionFrom(await request.json().catch(() => null));
        if (!pick) return json(failure('COMMON400_1', '입력값이 올바르지 않습니다.'), 400);
        const code = selectionError(search, pick);
        if (code) return json(failure(code, COMBINATION_ERRORS[code]), 400);
        await delay(150);
        const saved = mockDb.updateSearch(search.searchId, search.versionNo, {
          selection: pick,
          selectedAt: now,
        });
        return json(ok(combinationOf(saved ?? search, now)));
      },
    ),

    http.get(api('/searches/:searchId/versions'), ({ request, params }) => {
      const latest = ownSearch(request, params);
      if (latest instanceof Response) return latest;
      const now = Date.now();
      return json(ok(mockDb.versionsOf(latest.searchId).map((s) => versionSummaryOf(s, now))));
    }),

    http.post(api('/searches/:searchId/versions'), async ({ request, params }) => {
      const latest = ownSearch(request, params);
      if (latest instanceof Response) return latest;
      if (mockDb.searchesOf(latest.userId).some((s) => searchRunning(s, Date.now()))) {
        return IN_PROGRESS();
      }
      const body = (await request.json().catch(() => null)) as { revisionRequest?: unknown } | null;
      const text = body?.revisionRequest;
      if (typeof text !== 'string' || !text.trim() || text.length > SENTENCE_MAX) {
        return json(
          failure('COMMON400_1', '입력값이 올바르지 않습니다.', {
            revisionRequest:
              typeof text === 'string' && text.trim()
                ? `크기가 0에서 ${SENTENCE_MAX} 사이여야 합니다`
                : '공백일 수 없습니다',
          }),
          400,
        );
      }
      await delay();
      const search = mockDb.reviseSearch(latest.searchId, {
        revisionRequest: text.trim(),
        startedAt: Date.now(),
      });
      if (!search) return json(failure('SEARCH404_1', '검색을 찾을 수 없습니다.'), 404);
      const { status, progressStep, startedAt } = progressOf(search, search.startedAt);
      return json(
        ok({
          searchId: search.searchId,
          versionNo: search.versionNo,
          status,
          progressStep,
          startedAt,
        }),
      );
    }),

    http.get(api('/searches/:searchId/versions/:versionNo'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(versionOf(search, Date.now())));
    }),

    http.post(api('/api/trip-requests'), async ({ request }) => {
      const body = (await request.json()) as Schemas['CreateTripRequestBody'];
      if (!body?.message?.trim()) {
        return HttpResponse.json({ message: 'message is required' }, { status: 400 });
      }
      await delay();
      return HttpResponse.json<Schemas['CreateTripRequestResponse']>(
        { requestId: mockDb.nextId('req') },
        { status: 201 },
      );
    }),

    http.get(api('/api/trip-requests/:requestId/packages'), async () => {
      await delay();
      return HttpResponse.json<Schemas['PackageOption'][]>(packageOptionsFixture);
    }),

    http.post(api('/api/checkouts'), async ({ request }) => {
      const body = (await request.json()) as Schemas['CreateCheckoutBody'];
      const checkoutId = mockDb.nextId('chk');
      mockDb.saveCheckout(checkoutId, {
        packageId: body.packageId,
        scenario: forceScenario ?? scenarioFrom(request) ?? 'SUCCESS',
        ticks: 0,
      });
      await delay();
      return HttpResponse.json<Schemas['CreateCheckoutResponse']>({ checkoutId }, { status: 201 });
    }),

    http.post(api('/api/checkouts/:checkoutId/mandate'), async () => {
      // TODO: 패스키 서명 형식이 정해지면 body 를 검증한다.
      await delay();
      return new HttpResponse(null, { status: 204 });
    }),

    http.get(api('/api/checkouts/:checkoutId'), ({ params, request }) => {
      const checkoutId = String(params.checkoutId);
      // 직접 URL 로 들어온 경우(새로고침 등)에도 동작하도록 없으면 만든다.
      const checkout =
        mockDb.getCheckout(checkoutId) ??
        mockDb.saveCheckout(checkoutId, { packageId: 'unknown', scenario: 'SUCCESS', ticks: 0 });

      // ?mockScenario= 로 언제든 시나리오를 바꿀 수 있다.
      checkout.scenario = forceScenario ?? scenarioFrom(request) ?? checkout.scenario;
      const snapshot = buildCheckoutSnapshot(checkout.scenario, checkout.ticks);
      checkout.ticks += 1;

      return HttpResponse.json<Schemas['CheckoutStatusResponse']>(snapshot);
    }),
  ];
}

export const handlers = createHandlers();
