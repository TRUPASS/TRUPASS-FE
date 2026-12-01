import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { mockDb } from '@/mocks/db';
import { combinationOf } from '@/mocks/fixtures/search';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { queryKeys } from './keys';
import { sameStay, useRecommendPlaces, type PlaceRecommendation } from './places';
import { useChangeCombination } from './searches';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const KEY = { searchId: 1, versionNo: 1 };

/** 로그인하고 끝난 검색 하나를 만든다 (기본 숙소: 우에노 스테이 인, stayOfferId 201) */
function searchDone() {
  const user = signInMock();
  return mockDb.createSearch({
    userId: user.userId,
    flightSentence: '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명',
    staySentence: '미술관 근처 조용한 호텔 3박, 160만원 이내',
    experienceSentence: '미술관과 건축물 탐방',
    startedAt: Date.now() - 60_000,
  });
}

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useRecommendPlaces(KEY), { wrapper });
  return { client, recommend: () => result.current.mutateAsync(undefined) };
}

describe('추천 장소 새로 만들기 (useRecommendPlaces)', () => {
  it('받아 둔 조합의 숙소와 같으면 GET 값을 바꾼다', async () => {
    const search = searchDone();
    const { client, recommend } = setup();
    client.setQueryData(queryKeys.combination(1, 1), combinationOf(search, Date.now()));
    const got = await recommend();
    expect(got.hotel).toMatchObject({ stayOfferId: 201, current: true });
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual(got);
  });

  it('요청을 보낸 뒤 숙소를 바꿨으면(조합 캐시가 다른 숙소) 예전 숙소 추천을 넣지 않는다', async () => {
    const search = searchDone();
    const { client, recommend } = setup();
    const c = combinationOf(search, Date.now())!;
    client.setQueryData(queryKeys.combination(1, 1), {
      ...c,
      stay: { ...c.stay, stayOfferId: 203 },
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await recommend();
    expect(client.getQueryData(queryKeys.places(1, 1))).toBeUndefined();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.places(1, 1) });
  });

  it('진행 중인 GET(아직 없음 = null)이 늦게 돌아와도 새 추천을 덮지 않는다', async () => {
    const search = searchDone();
    const { client, recommend } = setup();
    client.setQueryData(queryKeys.combination(1, 1), combinationOf(search, Date.now()));
    // POST(200ms)보다 늦게 끝나는 GET
    const slow = client
      .fetchQuery({
        queryKey: queryKeys.places(1, 1),
        queryFn: () => new Promise<null>((r) => setTimeout(() => r(null), 400)),
      })
      .catch(() => undefined);
    const got = await recommend();
    await slow;
    await new Promise((r) => setTimeout(r, 300));
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual(got);
  });

  it('목: 만드는 동안 숙소를 바꾸면 돌려주는 추천의 hotel.current 가 false 다', async () => {
    searchDone();
    const { recommend } = setup();
    const pending = recommend();
    // 목이 조합을 읽고 만드는 중(200ms)일 때 숙소를 바꾼다
    await new Promise((r) => setTimeout(r, 80));
    mockDb.updateSearch(1, 1, {
      selection: { flightOfferId: 101, stayOfferId: 203, addonIds: [] },
      selectedAt: Date.now(),
    });
    const got = await pending;
    expect(got.hotel).toMatchObject({ stayOfferId: 201, current: false });
    expect(mockDb.findPlaces(1, 1)?.recommendation.hotel.current).toBe(false);
  });
});

describe('sameStay', () => {
  const rec = { hotel: { stayOfferId: 201 } } as Pick<PlaceRecommendation, 'hotel'>;
  it('조합의 숙소와 같을 때만 true', () => {
    expect(sameStay(rec, { stay: { stayOfferId: 201 } } as never)).toBe(true);
    expect(sameStay(rec, { stay: { stayOfferId: 203 } } as never)).toBe(false);
    expect(sameStay(rec, undefined)).toBe(false);
  });
});

describe('로그아웃 뒤 늦게 끝난 요청', () => {
  afterEach(() => server.events.removeAllListeners());

  /** 요청이 서버로 떠난 뒤(토큰은 이미 붙었다) 로그아웃한다 */
  function signOutWhenSent(method: string, path: string) {
    server.events.on('request:start', ({ request }) => {
      if (request.method === method && new URL(request.url).pathname.endsWith(path)) {
        session.clear();
      }
    });
  }

  function client() {
    const c = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={c}>{children}</QueryClientProvider>
    );
    return { c, wrapper };
  }

  it('조합 바꾸기가 로그아웃 뒤에 끝나면 앞 사람의 조합을 캐시에 넣지 않는다', async () => {
    searchDone();
    const { c, wrapper } = client();
    const { result } = renderHook(() => useChangeCombination(KEY), { wrapper });
    signOutWhenSent('PUT', '/combination');
    const got = await result.current.mutateAsync({
      flightOfferId: 101,
      stayOfferId: 203,
      addonIds: [],
    });
    expect(got.stay.stayOfferId).toBe(203);
    expect(c.getQueryData(queryKeys.combination(1, 1))).toBeUndefined();
  });

  it('같은 사람이면 조합 바꾸기 결과를 캐시에 넣는다', async () => {
    searchDone();
    const { c, wrapper } = client();
    const { result } = renderHook(() => useChangeCombination(KEY), { wrapper });
    await result.current.mutateAsync({ flightOfferId: 101, stayOfferId: 203, addonIds: [] });
    expect(c.getQueryData(queryKeys.combination(1, 1))).toMatchObject({
      stay: { stayOfferId: 203 },
    });
  });

  it('추천 만들기가 로그아웃 뒤에 끝나면 캐시에 넣지도, GET 을 다시 부르지도 않는다', async () => {
    const search = searchDone();
    const { client: c, recommend } = setup();
    c.setQueryData(queryKeys.combination(1, 1), combinationOf(search, Date.now()));
    const invalidate = vi.spyOn(c, 'invalidateQueries');
    signOutWhenSent('POST', '/places');
    await recommend();
    expect(c.getQueryData(queryKeys.places(1, 1))).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
