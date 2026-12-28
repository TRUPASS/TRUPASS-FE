// 검색 API (팀 Notion "엔드포인트" DB 의 B1 · B2): 시작 → 진행 상태 폴링 → 취소 · 검색 조건 · 선택한 조합.
// 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록(B3)은 FE 가 배포본 결과 화면에 맞춰 먼저 적은 계약이다(openapi/trupass.yaml).
// 금액은 모두 백엔드가 계산한 값이다. 여기서도, 화면에서도 더하거나 빼지 않는다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetchAs } from '@/shared/auth/authFetch';
import { session } from '@/shared/auth/session';
import { ApiError, apiClient, unwrapResult, type Schemas } from '../client';
import { queryKeys } from './keys';

export type CreateSearchBody = Schemas['CreateSearchBody'];
export type AutoPaymentRequest = Schemas['AutoPaymentRequest'];
export type SearchStatus = Schemas['SearchStatus'];
export type SearchProgressStep = Schemas['SearchProgressStep'];
export type SearchStarted = Schemas['SearchStarted'];
export type SearchProgress = Schemas['SearchProgress'];
export type SearchQuestion = Schemas['SearchQuestion'];
export type AnswerSearchBody = Schemas['AnswerSearchBody'];
export type SearchActivity = Schemas['SearchActivity'];
export type SearchVersion = Schemas['SearchVersion'];
export type SearchCondition = Schemas['SearchCondition'];
export type Combination = Schemas['Combination'];
export type SearchOffers = Schemas['SearchOffers'];
export type OfferFlight = Schemas['OfferFlight'];
export type OfferStay = Schemas['OfferStay'];
export type OfferAddon = Schemas['OfferAddon'];
export type AiPicks = Schemas['AiPicks'];
export type AiPick = Schemas['AiPick'];
export type AiPickStay = Schemas['AiPickStay'];
export type Alternative = Schemas['Alternative'];
export type AlternativeFlight = Schemas['AlternativeFlight'];
export type FlightLeg = Schemas['FlightLeg'];
export type ChangeCombinationBody = Schemas['ChangeCombinationBody'];
export type SearchVersionSummary = Schemas['SearchVersionSummary'];
export type DestinationInfo = Schemas['DestinationInfo'];
export type RecentSearch = Schemas['RecentSearch'];

/** 검색 한 건의 한 버전 (주소의 searchId · versionNo) */
export interface SearchKey {
  searchId: number;
  versionNo: number;
}

/** 진행 상태를 다시 묻는 간격 (계약 권장 1–2초) */
export const SEARCH_POLL_MS = 1500;

/** 진행 중일 때만 다시 묻는다. 끝났거나(COMPLETED · FAILED · CANCELED) 답을 기다리거나(NEEDS_INPUT) 아직 모르면 멈춘다 */
export function searchPollInterval(status: SearchStatus | undefined): number | false {
  return status === 'IN_PROGRESS' ? SEARCH_POLL_MS : false;
}

/** 4xx 는 다시 보내도 결과가 같으므로 바로 실패로 둔다. 연결 문제나 5xx 만 한 번 더 보낸다 */
export function retryOnce(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 1;
}

/** 공통 응답에서 result 를 꺼낸다. 성공 응답인데 result 가 없으면 계약과 다르므로 실패로 본다 */
export function resultOf<T extends { result?: unknown }>(res: {
  data?: T;
  error?: unknown;
  response: Response;
}): NonNullable<T['result']> {
  const result = unwrapResult(res);
  if (result === undefined || result === null) throw new ApiError(res.response.status, res.data);
  return result as NonNullable<T['result']>;
}

const path = ({ searchId, versionNo }: SearchKey) => ({
  params: { path: { searchId, versionNo } },
});

/**
 * 검색을 시작한다. 자동 결제를 켰으면 켠 사람(owner)의 토큰으로만 보낸다.
 * 서버가 자동 결제를 켤 수 없다고 하면 검색도 시작되지 않는다. autoPayment 를 빼고 다시 보내지 않는다.
 */
export function useCreateSearch() {
  const client = useQueryClient();
  return useMutation({
    // 연결이 끊겼으면 나중에 보내려고 미뤄 두지 않고 바로 실패로 알린다. 자리를 뜬 뒤에 자동 결제가 켜지면 안 된다
    networkMode: 'always',
    mutationFn: async ({ owner, ...body }: CreateSearchBody & { owner?: number }) =>
      resultOf(
        await apiClient.POST('/searches', {
          body,
          ...(owner !== undefined && { fetch: authFetchAs(owner) }),
        }),
      ),
    // 켜졌거나, 켤 수 없는 까닭이 생겼거나, 응답을 받지 못했다. 지금 상태를 다시 읽는다
    onSettled: (_started, error, { autoPayment }) => {
      if (!autoPayment) return;
      void client.invalidateQueries({ queryKey: queryKeys.autoPayments });
      if (error) void client.invalidateQueries({ queryKey: queryKeys.recentSearches });
    },
  });
}

export async function fetchSearchProgress(key: SearchKey): Promise<SearchProgress> {
  return resultOf(
    await apiClient.GET('/searches/{searchId}/versions/{versionNo}/progress', path(key)),
  );
}

/** 검색 중 화면이 폴링한다. 진행 중이면 1.5초마다 다시 묻고, 끝난 상태가 오면 멈춘다 */
export function useSearchProgress(
  searchId: number,
  versionNo: number,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.searchProgress(searchId, versionNo),
    queryFn: () => fetchSearchProgress({ searchId, versionNo }),
    enabled,
    // 화면을 다시 열면 들고 있던 값 대신 지금 상태를 먼저 묻는다
    staleTime: 0,
    retry: retryOnce,
    refetchInterval: (query) => searchPollInterval(query.state.data?.status),
  });
}

/**
 * 되묻기 질문에 답한다 (NEEDS_INPUT). 받으면 같은 버전이 다시 진행 중이 되므로 진행 상태를 그렇게 바꿔 두고 폴링을 잇는다.
 * 그 사이 로그아웃했으면 들고 있던 진행 상태가 비어 있어 아무것도 넣지 않는다.
 */
export function useAnswerSearch(key: SearchKey) {
  const client = useQueryClient();
  const queryKey = queryKeys.searchProgress(key.searchId, key.versionNo);
  return useMutation({
    mutationFn: async (body: AnswerSearchBody) =>
      resultOf(
        await apiClient.POST('/searches/{searchId}/versions/{versionNo}/answers', {
          ...path(key),
          body,
        }),
      ),
    onSuccess: async ({ status, progressStep }) => {
      // 답하기 전에 보낸 조회가 늦게 와서 질문 화면으로 되돌리지 않게 한다
      await client.cancelQueries({ queryKey });
      client.setQueryData<SearchProgress>(
        queryKey,
        (old) => old && { ...old, status, progressStep, questions: [] },
      );
      void client.invalidateQueries({ queryKey });
    },
  });
}

export function useCancelSearch() {
  return useMutation({
    mutationFn: async (key: SearchKey) =>
      resultOf(await apiClient.POST('/searches/{searchId}/versions/{versionNo}/cancel', path(key))),
  });
}

/** 결과 화면의 요청 표: 이 버전의 문장과 검색에 적용한 조건 (결제 확인 화면은 성인 수를 읽는다) */
export function useSearchVersion(
  searchId: number,
  versionNo: number,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.searchVersion(searchId, versionNo),
    queryFn: async () =>
      resultOf(
        await apiClient.GET(
          '/searches/{searchId}/versions/{versionNo}',
          path({ searchId, versionNo }),
        ),
      ),
    enabled,
    retry: retryOnce,
  });
}

/** 결과 화면의 [선택한 조합]과 아래 고정 바. 검색이 끝나기 전이면 404(COMBINATION404_1)다 */
export function useCombination(
  searchId: number,
  versionNo: number,
  { staleTime }: { staleTime?: number } = {},
) {
  return useQuery({
    queryKey: queryKeys.combination(searchId, versionNo),
    queryFn: async () =>
      resultOf(
        await apiClient.GET(
          '/searches/{searchId}/versions/{versionNo}/combination',
          path({ searchId, versionNo }),
        ),
      ),
    retry: retryOnce,
    ...(staleTime !== undefined && { staleTime }),
  });
}

/**
 * 결과 목록이 항공권마다 숙소 목록을 담은 모양인가. 백엔드가 이 계약으로 바꾸기 전의 응답(평평한 flights · stays)이 오면
 * 화면이 깨지지 않게 불러오지 못한 것으로 둔다.
 */
function isRankedOffers(o: SearchOffers): boolean {
  return (
    Array.isArray(o.flights) &&
    o.flights.every(
      (f) => Array.isArray(f.stays) && Array.isArray(f.addons) && Array.isArray(f.tags),
    )
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 추가 선택 한 줄로 그리고 고를 수 있는가: 고를 id · 금액 · 이름이 있어야 한다 */
function isUsableAddon(a: unknown): a is OfferAddon {
  return (
    isRecord(a) &&
    typeof a.addonId === 'number' &&
    typeof a.amount === 'number' &&
    typeof a.label === 'string'
  );
}

/** 추가 선택 목록이고, 그 안의 항목을 모두 그리고 고를 수 있는가 */
const isUsableAddons = (value: unknown): boolean =>
  Array.isArray(value) && value.every(isUsableAddon);

/** 숙소 카드로 그리고 고를 수 있는가: 고를 id · 금액이 있고, 추가 선택도 모두 그릴 수 있어야 한다 */
function isUsableStay(s: unknown): s is OfferStay {
  return (
    isRecord(s) &&
    typeof s.stayOfferId === 'number' &&
    typeof s.priceAmount === 'number' &&
    isUsableAddons(s.addons)
  );
}

/** 시간표 한 줄로 그릴 수 있는 편인가: 출발 · 도착 시각(공항 현지 시각)이 있어야 한다 */
function isUsableLeg(l: unknown): l is FlightLeg {
  return isRecord(l) && typeof l.departingAt === 'string' && typeof l.arrivingAt === 'string';
}

/**
 * 더 본 항공권을 줄로 그리고 고를 수 있는가. 화면은 펼치기 전에 좌석 등급 · 시간표 · 추가 선택을 미리 바꿔 두므로
 * 그 값이 있어야 한다(오는 편은 없어도 되지만 있으면 시각이 있어야 한다). 고르면 그 항공권의 1순위 숙소를 함께 고르므로
 * 숙소가 하나는 있어야 하고, 그 숙소들은 표식(tags)까지 그대로 그린다.
 */
function isUsableMoreFlight(f: unknown): f is OfferFlight {
  return (
    isRecord(f) &&
    typeof f.flightOfferId === 'number' &&
    typeof f.priceAmount === 'number' &&
    typeof f.airlineCode === 'string' &&
    typeof f.cabinClass === 'string' &&
    isUsableLeg(f.outbound) &&
    (f.inbound == null || isUsableLeg(f.inbound)) &&
    isUsableAddons(f.addons) &&
    Array.isArray(f.stays) &&
    f.stays.length > 0 &&
    f.stays.every((s) => isUsableStay(s) && Array.isArray(s.tags))
  );
}

/** 목록이면 쓸 수 있는 항목만, 목록이 아니면(없거나 null) 빈 목록 */
function usableItems<T>(value: unknown, usable: (item: unknown) => item is T): T[] {
  return Array.isArray(value) ? value.filter(usable) : [];
}

/**
 * 더 본 항공권 · 숙소(moreFlights · moreStays)는 추천 결과에 덧붙는 목록이다. 없거나 null 이면 빈 목록으로 두고,
 * 그릴 수 없는 항목(null, 고를 id · 금액 · 목록 · 시각 · 좌석 등급이 빠진 것, 깨진 추가 선택이 든 것)은 뺀다.
 * 화면은 두 목록을 펼치기 전에 미리 바꿔 두므로, 더 본 목록이 깨져 와도 추천 결과(flights)는 그대로 보이게 하려는 것이다.
 * 추천 결과는 건드리지 않고, 항공권마다의 moreStays 만 같은 기준으로 고른다.
 */
export function withUsableMore(offers: SearchOffers): SearchOffers {
  const withMoreStays = (f: OfferFlight): OfferFlight => ({
    ...f,
    moreStays: usableItems(f.moreStays, isUsableStay),
  });
  return {
    ...offers,
    flights: offers.flights.map(withMoreStays),
    moreFlights: usableItems(offers.moreFlights, isUsableMoreFlight).map(withMoreStays),
  };
}

/** 카드에 그대로 적는 글. 글이 아니면 없는 것으로 본다 (글만 깨졌다고 조합을 버리지 않는다) */
const textOrNull = (v: unknown) => (typeof v === 'string' ? v : null);

/** 조합 카드의 숙소로 그리고 고를 수 있는가: 고를 id · 이름 · 금액과 숙박 날짜가 있어야 한다 */
function isUsablePickStay(s: unknown): s is AiPickStay {
  return (
    isRecord(s) &&
    typeof s.stayOfferId === 'number' &&
    typeof s.hotelName === 'string' &&
    typeof s.source === 'string' &&
    typeof s.priceAmount === 'number' &&
    typeof s.checkIn === 'string' &&
    typeof s.checkOut === 'string'
  );
}

/** 취소 규정이 글이 아니면 비워, 화면이 환불 여부(refundable)로 대신 적게 한다 */
const withCancelText = (s: AiPickStay): AiPickStay => ({
  ...s,
  cancelPolicy: textOrNull(s.cancelPolicy),
});

const isUsablePick = (p: unknown): p is AiPick =>
  isRecord(p) &&
  typeof p.flightOfferId === 'number' &&
  typeof p.totalAmount === 'number' &&
  isUsablePickStay(p.stay);

/** 취향 반영 조합(aiPicks)도 덧붙는 목록이다. 없거나 null 이면 null 로 두고, 그릴 수 없는 조합은 뺀다 */
export function withUsablePicks(offers: SearchOffers): SearchOffers {
  const picks = offers.aiPicks;
  return {
    ...offers,
    aiPicks: isRecord(picks)
      ? {
          ...picks,
          summary: textOrNull(picks.summary),
          combinations: usableItems(picks.combinations, isUsablePick).map((p) => ({
            ...p,
            title: textOrNull(p.title),
            reason: textOrNull(p.reason),
            stay: withCancelText(p.stay),
          })),
        }
      : null,
  };
}

/** 대안을 카드로 그리고 고를 수 있는가: 항공권과 숙소 정보가 모두 대안 안에 있어야 한다 */
const isUsableAlternative = (a: unknown): a is Alternative =>
  isRecord(a) &&
  typeof a.title === 'string' &&
  typeof a.totalAmount === 'number' &&
  isUsablePickStay(a.stay) &&
  isRecord(a.flight) &&
  typeof a.flight.flightOfferId === 'number' &&
  typeof a.flight.priceAmount === 'number' &&
  typeof a.flight.cabinClass === 'string' &&
  typeof a.flight.source === 'string' &&
  isUsableLeg(a.flight.outbound) &&
  (a.flight.inbound == null || isUsableLeg(a.flight.inbound));

/** 날짜를 바꾼 대안(alternatives)도 덧붙는 목록이다. 없거나 null 이면 빈 목록으로 두고, 그릴 수 없는 대안은 뺀다 */
export function withUsableAlternatives(offers: SearchOffers): SearchOffers {
  return {
    ...offers,
    alternativesNotice: textOrNull(offers.alternativesNotice),
    alternatives: usableItems(offers.alternatives, isUsableAlternative).map((a) => ({
      ...a,
      flight: {
        ...a.flight,
        airlineCode: textOrNull(a.flight.airlineCode),
        airlineName: textOrNull(a.flight.airlineName) ?? '',
      },
      stay: withCancelText(a.stay),
    })),
  };
}

/** 결과 화면의 항공권 표: 항공권 순위 목록과 항공권마다의 숙소 순위 목록 */
export function useSearchOffers(
  searchId: number,
  versionNo: number,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.searchOffers(searchId, versionNo),
    queryFn: async () => {
      const offers = resultOf(
        await apiClient.GET(
          '/searches/{searchId}/versions/{versionNo}/offers',
          path({ searchId, versionNo }),
        ),
      );
      if (!isRankedOffers(offers)) {
        throw new ApiError(422, {
          isSuccess: false,
          code: 'OFFERS_SHAPE',
          message: '항공권 목록을 아직 이 화면에서 보여 줄 수 없습니다.',
        });
      }
      return withUsableAlternatives(withUsablePicks(withUsableMore(offers)));
    },
    enabled,
    retry: retryOnce,
  });
}

/**
 * 항공권 · 숙소 · 추가 선택을 고르면 보낸다. 서버가 다시 계산한 조합으로 [선택한 조합]과 아래 합계 바를 바꾼다.
 * 보낸 뒤 로그아웃했거나 다른 사람으로 바뀌었으면 앞 사람의 조합을 다시 넣지 않게 받은 값을 버린다.
 */
export function useChangeCombination({ searchId, versionNo }: SearchKey) {
  const client = useQueryClient();
  return useMutation({
    onMutate: () => ({ userId: session.get()?.user.userId }),
    mutationFn: async (body: ChangeCombinationBody) =>
      resultOf(
        await apiClient.PUT('/searches/{searchId}/versions/{versionNo}/combination', {
          ...path({ searchId, versionNo }),
          body,
        }),
      ),
    onSuccess: (combination, _body, sent) => {
      if (sent.userId !== session.get()?.user.userId) return;
      client.setQueryData(queryKeys.combination(searchId, versionNo), combination);
      // 숙소가 바뀌면 예전 추천은 쓰지 않는다. 추천 장소 화면을 열 때 다시 묻는다 (hotel.current 확인)
      client.removeQueries({ queryKey: queryKeys.places(searchId, versionNo) });
    },
  });
}

/** 결과 화면 오른쪽 [검색 기록]: 이 검색의 버전 목록 (최신이 맨 앞) */
export function useSearchHistory(searchId: number, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.searchHistory(searchId),
    queryFn: async () =>
      resultOf(
        await apiClient.GET('/searches/{searchId}/versions', {
          params: { path: { searchId } },
        }),
      ),
    enabled,
    // 다시 검색할 때마다 버전이 늘어나므로 화면을 열 때마다 다시 묻는다
    staleTime: 0,
    retry: retryOnce,
  });
}

/** 새 검색 화면에 보이는 최근 검색 줄 수 */
export const RECENT_SEARCH_LIMIT = 5;

/** 새 검색 화면의 [최근 검색]: 내 검색을 최근에 한 것부터. 검색마다 한 줄이고 versionNo 는 다시 열 버전이다 */
export function useRecentSearches({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.recentSearches,
    queryFn: async () =>
      resultOf(
        await apiClient.GET('/searches', { params: { query: { limit: RECENT_SEARCH_LIMIT } } }),
      ),
    enabled,
    // 검색을 새로 하거나 다시 하면 목록이 바뀌므로 화면을 열 때마다 다시 묻는다
    staleTime: 0,
    retry: retryOnce,
  });
}

/** 수정 요청 독: 적은 문장으로 다시 검색한다. 응답의 versionNo 로 검색 중 화면에 간다 */
export function useReviseSearch(searchId: number) {
  return useMutation({
    mutationFn: async (revisionRequest: string) =>
      resultOf(
        await apiClient.POST('/searches/{searchId}/versions', {
          params: { path: { searchId } },
          body: { revisionRequest },
        }),
      ),
  });
}
