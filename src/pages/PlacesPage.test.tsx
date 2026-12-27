import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { mockDb } from '@/mocks/db';
import { placeMapInfoFor, placeRecommendationFor } from '@/mocks/fixtures/places';
import { combinationOf, type SearchScenario } from '@/mocks/fixtures/search';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));
// 이름으로 숙소 찾기(places 라이브러리). 기본은 아직 불러오지 않은 상태(null)
const maps = vi.hoisted(() => ({ lib: null as unknown }));
// Google 지도는 부르지 않는다. 지도 · 마커는 안에 든 것만 그린다
vi.mock('@vis.gl/react-google-maps', () => ({
  APIProvider: ({ children }: { children: ReactNode }) => children,
  Map: ({ children }: { children: ReactNode }) => children,
  AdvancedMarker: ({ children }: { children: ReactNode }) => children,
  AdvancedMarkerAnchorPoint: { CENTER: 'CENTER' },
  APILoadingStatus: { LOADED: 'LOADED', FAILED: 'FAILED', AUTH_FAILURE: 'AUTH_FAILURE' },
  useApiLoadingStatus: () => 'LOADED',
  useMap: () => null,
  useMapsLibrary: () => maps.lib,
}));

// 아직 답하지 않은 추천 만들기(POST …/places). 목 서버는 잠시 뒤에 답하면서 추천을 저장한다
const making = new Set<string>();

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-maps-key');
  making.clear();
  server.events.on('request:start', ({ request, requestId }) => {
    if (request.method === 'POST' && request.url.endsWith('/places')) making.add(requestId);
  });
  server.events.on('request:end', ({ requestId }) => void making.delete(requestId));
});

afterEach(async () => {
  vi.useRealTimers();
  // 끝나기 전에 다음 테스트로 넘어가면 그 테스트의 저장된 추천이 새 번호로 바뀐다
  await vi.waitFor(() => expect(making.size).toBe(0), { timeout: 5000 });
  maps.lib = null;
  vi.unstubAllEnvs();
  for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
  server.events.removeAllListeners();
});

/** 로그인하고 끝난 검색 하나를 만든다 */
function searchDone(scenario?: SearchScenario) {
  const user = signInMock();
  return mockDb.createSearch({
    userId: user.userId,
    flightSentence: '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명',
    staySentence: '미술관 근처 조용한 호텔 3박, 160만원 이내',
    experienceSentence: '미술관과 건축물 탐방',
    scenario,
    startedAt: Date.now() - 60_000,
  });
}

/** 장소 추천 요청(POST …/places)의 본문을 차례로 모은다 */
function spyRecommends() {
  const sent: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url.includes('/places')) {
      void request
        .clone()
        .json()
        .then((body: unknown) => sent.push(body));
    }
  });
  return sent;
}

/** 기본 숙소(우에노 스테이 인)로 만든 추천을 저장해 두고, 고른 숙소를 닛포리 타운 호텔로 바꿔 둔다 */
function staleSaved(scenario?: SearchScenario) {
  const search = searchDone(scenario);
  const now = Date.now();
  const recommendation = placeRecommendationFor(search, combinationOf(search, now)!, 1, [], now)!;
  mockDb.savePlaces(search.searchId, search.versionNo, { recommendation, revisions: [] });
  mockDb.updateSearch(search.searchId, search.versionNo, {
    selection: { flightOfferId: 101, stayOfferId: 203, addonIds: [] },
    selectedAt: now,
  });
  return recommendation;
}

/** 추천 GET(…/places) 요청을 센다 */
function spyPlaceGets() {
  const got: string[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'GET' && new URL(request.url).pathname.endsWith('/places')) {
      got.push(request.url);
    }
  });
  return got;
}

/** 추천 GET(…/places)을 붙잡아 두었다가 open() 을 부르면 원래 처리(mock 핸들러)로 넘긴다 */
function holdPlaceGets() {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let asked!: () => void;
  const started = new Promise<void>((r) => (asked = r));
  server.use(
    http.get('*/searches/:searchId/versions/:versionNo/places', async () => {
      asked();
      await gate;
    }),
  );
  return { started, open };
}

/** 지금 고른 숙소 기준의 추천을 저장해 둔다 (다른 요청이 다 만든 것처럼) */
function saveCurrent(search: ReturnType<typeof searchDone>, no = 1, revisions: string[] = []) {
  const now = Date.now();
  const s = { ...search, scenario: undefined };
  const recommendation = placeRecommendationFor(s, combinationOf(s, now)!, no, revisions, now)!;
  mockDb.savePlaces(search.searchId, search.versionNo, { recommendation, revisions });
}

const PATH = '/places?searchId=1&versionNo=1';
const STALE_BUSY = '숙소가 바뀌어 새 숙소 기준으로 장소를 다시 찾고 있습니다. 10~30초쯤 걸립니다.';
const summary = () => screen.findByRole('region', { name: '선택한 조합' });
const HOTEL_MAP = 'https://www.google.com/maps/search/?api=1&query=35.7126%2C139.7792';

describe('추천 장소 (API)', () => {
  it('결과 화면의 [추천 장소 보기]는 searchId · versionNo 를 들고 간다', async () => {
    searchDone();
    renderSearchApp('/results?searchId=1&versionNo=1');
    await summary();
    const links = await screen.findAllByRole('link', { name: '추천 장소 보기' });
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/places?searchId=1&versionNo=1');
    }
  });

  it('고른 숙소와 조합을 보이고, 추천이 없으면 한 번만 새로 만들어 장소 · 활동 · 출처를 채운다', async () => {
    searchDone();
    const sent = spyRecommends();
    const router = renderSearchApp(PATH);

    expect(
      await screen.findByRole('heading', { name: '숙소 주변을 살펴보세요' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        '고르신 숙소 우에노 스테이 인 주변의 지도와 후기 검색 결과를 정리했습니다.',
      ),
    ).toBeInTheDocument();
    const panel = await summary();
    expect(within(panel).getByText('909,000원')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: '이 조합으로 결제' })).toHaveAttribute(
      'href',
      '/pay/mandate?searchId=1&versionNo=1',
    );
    expect(within(panel).getByRole('link', { name: '항공권과 숙소 다시 선택' })).toHaveAttribute(
      'href',
      '/results?searchId=1&versionNo=1',
    );

    // 지도 링크는 숙소 좌표로 연다. 지도 그림 시안의 OSM 표기와 가짜 확대 버튼은 없다
    expect(screen.getByRole('link', { name: /Google 지도/ })).toHaveAttribute('href', HOTEL_MAP);
    expect(screen.queryByText('© OpenStreetMap contributors')).not.toBeInTheDocument();
    expect(document.querySelector('.map-ctl')).toBeNull();

    expect(screen.getByText('추천 장소를 찾고 있습니다. 10~30초쯤 걸립니다.')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{}]);

    // 지도: 숙소 하나와 번호 붙은 장소 9곳
    expect(document.querySelectorAll('.pin.am')).toHaveLength(10);
    expect(document.querySelector('.pin.h.am')).toHaveTextContent('우에노 스테이 인');
    // 장소 줄: 이름 · 현지 표기 · 요청과 맞는 점 · 거리, 후기 링크는 새 탭
    expect(screen.getAllByText('국립서양미술관').length).toBeGreaterThan(0);
    expect(screen.getByText('国立西洋美術館')).toBeInTheDocument();
    expect(screen.getAllByText('요청: 건축물 탐방').length).toBeGreaterThan(0);
    const [review] = screen.getAllByRole('link', { name: '본관 건축과 상설전 관람 후기' });
    expect(review).toHaveAttribute('target', '_blank');
    expect(review).toHaveAttribute('rel', 'noopener noreferrer');
    // 활동: 요청과 맞는 장소 3곳
    expect(screen.getByRole('heading', { name: '추천 활동 3건' })).toBeInTheDocument();
    // 출처와 데이터 안내
    expect(screen.getByRole('heading', { name: '검색 출처' })).toBeInTheDocument();
    expect(screen.getByText('Overture Maps')).toBeInTheDocument();
    expect(screen.getByText(/Overture Maps Foundation \(CDLA-Permissive-2\.0/)).toBeInTheDocument();

    // 다시 들어와도 이미 있는 추천은 다시 만들지 않는다
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);

    await userEvent.click(within(panel).getByRole('link', { name: '이 조합으로 결제' }));
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    expect(where(router)).toBe('/pay/mandate?searchId=1&versionNo=1');
  });

  it('새 검색 화면의 최근 검색 줄로 다시 열면, 저장된 추천을 그대로 보이고 장소 검색(POST)을 다시 하지 않는다', async () => {
    const search = searchDone();
    saveCurrent(search);
    const sent = spyRecommends();
    const gets = spyPlaceGets();
    // 새 브라우저 세션처럼 적어 둔 문장이 없다. 화면은 API 응답만으로 채운다
    expect(sessionStorage.getItem('tp.prompts.v2')).toBeNull();
    const router = renderSearchApp('/search');

    const heading = await screen.findByRole('heading', { name: '최근 검색' });
    await userEvent.click(await within(heading.parentElement!).findByRole('link'));
    const table = await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(
      within(table).getByText('12월 18일 인천에서 도쿄, 아침 출발. 성인 2명'),
    ).toBeInTheDocument();
    expect(where(router)).toBe('/results?searchId=1&versionNo=1');

    const [toPlaces] = await screen.findAllByRole('link', { name: '추천 장소 보기' });
    await userEvent.click(toPlaces!);
    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(where(router)).toBe(PATH);
    expect(within(await summary()).getByText('909,000원')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '수정 요청' })).toBeInTheDocument();

    await new Promise((r) => setTimeout(r, 300));
    expect(gets.length).toBeGreaterThan(0);
    expect(sent).toEqual([]);
  });

  it('수정 요청을 보내면 적은 문장으로 장소만 다시 찾는다', async () => {
    searchDone();
    const sent = spyRecommends();
    renderSearchApp(PATH);
    await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 });

    await userEvent.type(
      screen.getByRole('textbox', { name: '수정 요청' }),
      '저녁 식당은 조용한 곳으로',
    );
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));

    expect(
      await screen.findByText('바뀐 조건으로 장소를 다시 찾고 있습니다. 10~30초쯤 걸립니다.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByText('바뀐 조건으로 장소를 다시 찾고 있습니다. 10~30초쯤 걸립니다.'),
      ).not.toBeInTheDocument(),
    );
    expect(sent).toEqual([{}, { revisionRequest: '저녁 식당은 조용한 곳으로' }]);
    expect(mockDb.findPlaces(1, 1)?.revisions).toEqual(['저녁 식당은 조용한 곳으로']);
  });

  it.each([
    ['placesUnsupported', '이 도시는 아직 장소 추천을 지원하지 않습니다.'],
    ['placesNoData', '이 도시의 장소 데이터를 준비 중입니다.'],
    ['placesLimit', '오늘 받을 수 있는 장소 추천 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.'],
  ] as const)('%s: 패널 안에 안내하고, 지도와 조합은 그대로 보인다', async (scenario, text) => {
    searchDone(scenario);
    const sent = spyRecommends();
    renderSearchApp(PATH);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    // 다시 해도 같은 오류라 다시 찾기 버튼은 없다
    expect(within(alert).queryByRole('button', { name: '다시 찾기' })).not.toBeInTheDocument();
    expect(await summary()).toBeInTheDocument();
    expect(document.querySelector('.pin.h.am')).not.toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('추천을 만드는 중(PLACE409_1)이면 알리고, 눌러서 다시 찾을 수 있다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('장소 추천을 만들고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(1);
    const gets = spyPlaceGets();
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    // 다시 보내기 전에 GET 으로 끝났는지 먼저 봤다
    expect(gets.length).toBeGreaterThanOrEqual(1);
  });

  it('만드는 중(PLACE409_1)이면 POST 를 다시 보내지 않고, 잠시 뒤 GET 으로 끝난 추천을 받아 그린다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const search = searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    expect(await screen.findByRole('alert')).toHaveTextContent('장소 추천을 만들고 있습니다.');

    // 그사이 다른 요청이 추천을 다 만들었다
    saveCurrent(search);
    await vi.advanceTimersByTimeAsync(5000);

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it('만드는 중(PLACE409_1)일 때 다시 찾기를 누르면 GET 으로 먼저 보고, 끝났으면 POST 를 보내지 않는다', async () => {
    const search = searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    const alert = await screen.findByRole('alert');

    saveCurrent(search);
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);
  });

  it('다시 찾기의 GET 확인을 기다리는 사이 수정 요청을 보내면, 확인이 끝나도 이전 요청을 다시 보내지 않는다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(sent).toHaveLength(1));

    const held = holdPlaceGets();
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));
    await held.started;
    await userEvent.type(screen.getByRole('textbox', { name: '수정 요청' }), '건축물 더');
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    held.open();

    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}, { revisionRequest: '건축물 더' }]);
  });

  it('GET 확인 중에 다시 찾기를 한 번 더 눌러도 POST 는 한 번만 보낸다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(sent).toHaveLength(1));

    const held = holdPlaceGets();
    const again = within(alert).getByRole('button', { name: '다시 찾기' });
    await userEvent.click(again);
    await held.started;
    await userEvent.click(again);
    held.open();

    await waitFor(() => expect(sent).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}, {}]);
  });

  it('GET 확인 중에 화면을 떠나면 확인이 끝나도 POST 를 보내지 않는다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    const router = renderSearchApp(PATH);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(sent).toHaveLength(1));

    const held = holdPlaceGets();
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));
    await held.started;
    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    held.open();

    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}]);
  });

  it('GET 확인 중에 다른 계정으로 바뀌면 확인이 끝나도 앞 사람의 요청을 보내지 않는다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(sent).toHaveLength(1));

    const held = holdPlaceGets();
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));
    await held.started;
    signInMock({ sub: 'someone-else', email: 'other@example.com', name: '다른 사람' });
    held.open();

    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}]);
  });

  it('화면을 다시 열면 캐시에 남은 빈 추천이 아니라 다시 받은 GET 으로 새로 만들지 정한다', async () => {
    const search = searchDone('placesBusy');
    const sent = spyRecommends();
    // 앱처럼 받은 값을 30초 동안 캐시에 둔다
    const router = renderSearchApp(PATH, { staleTime: 30_000 });
    await screen.findByRole('alert');
    await waitFor(() => expect(sent).toHaveLength(1));

    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    // 떠나 있는 사이 앞서 보낸 요청이 추천을 다 만들었다
    saveCurrent(search);
    await router.navigate(PATH);

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);
  });

  it('수정 요청이 만드는 중(PLACE409_1)이면, 그사이 생긴 추천에 그 요청이 없을 때 오류를 지우지 않고 다시 찾기로 다시 보낸다', async () => {
    const search = searchDone('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    await screen.findByRole('alert');

    await userEvent.type(screen.getByRole('textbox', { name: '수정 요청' }), '건축물 더');
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    const alert = await screen.findByRole('alert');

    // 다른 요청(다른 탭 등)이 수정 요청 없이 추천을 다 만들었다
    saveCurrent(search);
    await userEvent.click(within(alert).getByRole('button', { name: '다시 찾기' }));

    // 새 추천은 그리되, 수정 요청은 빠뜨리지 않고 다시 보낸다
    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([{}, { revisionRequest: '건축물 더' }, { revisionRequest: '건축물 더' }]);
  });

  it('수정 요청이 만드는 중(PLACE409_1)이면, 그 요청이 적용된 추천이 생길 때까지 독의 안내를 지우지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const search = searchDone('placesBusy');
    saveCurrent(search);
    const sent = spyRecommends();
    renderSearchApp(PATH);
    await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 });

    await user.type(screen.getByRole('textbox', { name: '수정 요청' }), '건축물 더');
    await user.click(screen.getByRole('button', { name: '다시 검색' }));
    const busy = '장소 추천을 만들고 있습니다. 잠시 뒤 다시 시도해 주세요.';
    expect(await screen.findByText(busy)).toBeInTheDocument();

    // 수정 요청 없이 만든 추천이 먼저 생겼다: 끝난 것으로 보지 않는다
    const gets = spyPlaceGets();
    saveCurrent(search, 2);
    await vi.advanceTimersByTimeAsync(5000);
    await waitFor(() => expect(gets.length).toBeGreaterThanOrEqual(1));
    await vi.advanceTimersByTimeAsync(100);
    expect(screen.getByText(busy)).toBeInTheDocument();

    // 수정 요청까지 적용된 추천이 생기면 안내를 지운다
    saveCurrent(search, 3, ['건축물 더']);
    await vi.advanceTimersByTimeAsync(5000);
    await waitFor(() => expect(screen.queryByText(busy)).not.toBeInTheDocument());
    expect(sent).toEqual([{ revisionRequest: '건축물 더' }]);
  });

  it('숙소를 바꾼 뒤의 추천(hotel.current=false)이면 한 번만 새로 만들고, 그동안 지도에는 숙소만 둔다', async () => {
    staleSaved();
    const sent = spyRecommends();
    renderSearchApp(PATH);

    // 예전 숙소 기준의 목록 · 활동 · 출처는 그리지 않고, 같은 자리에 다시 찾는 중이라고 알린다
    expect(await screen.findByText(STALE_BUSY)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '맞춤 추천 장소' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '맞춤 추천 장소 9곳' })).not.toBeInTheDocument();
    expect(screen.queryByText('국립서양미술관')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '추천 활동' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '검색 출처' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('.pin.am')).toHaveLength(1);
    expect(document.querySelector('.pin.h.am')).toHaveTextContent('닛포리 타운 호텔');

    await waitFor(() => expect(screen.queryByText(STALE_BUSY)).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: '맞춤 추천 장소 9곳' })).toBeInTheDocument();
    expect(document.querySelectorAll('.pin.am')).toHaveLength(10);
    expect(mockDb.findPlaces(1, 1)?.recommendation.hotel.stayOfferId).toBe(203);
    // 새 추천은 current=true 라 다시 보내지 않는다
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}]);
  });

  it('숙소를 바꾼 뒤의 추천을 새로 만들지 못하면(하루 한도) 예전 목록 대신 안내만 두고 다시 보내지 않는다', async () => {
    staleSaved('placesLimit');
    const sent = spyRecommends();
    renderSearchApp(PATH);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('숙소가 바뀌어 새 숙소 기준으로 다시 찾아야 합니다.');
    expect(alert).toHaveTextContent(
      '오늘 받을 수 있는 장소 추천 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
    );
    expect(within(alert).queryByRole('button', { name: '다시 찾기' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '맞춤 추천 장소 9곳' })).not.toBeInTheDocument();
    // 숙소가 다른 추천이라 지도에는 숙소만 둔다
    expect(document.querySelectorAll('.pin.am')).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);
  });

  it('추천을 본 뒤 결과 화면에서 숙소를 바꾸고 돌아오면 예전 추천을 쓰지 않고 한 번 더 만든다', async () => {
    searchDone();
    const sent = spyRecommends();
    // 앱처럼 받은 값을 30초 동안 다시 묻지 않는 설정
    renderSearchApp(PATH, { staleTime: 30_000 });
    await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 });
    expect(sent).toEqual([{}]);

    await userEvent.click(
      within(await summary()).getByRole('link', { name: '항공권과 숙소 다시 선택' }),
    );
    await waitFor(() => expect(document.querySelectorAll('article.fo')).toHaveLength(3));
    const [first] = document.querySelectorAll<HTMLElement>('article.fo');
    await userEvent.click(within(first!).getByRole('radio', { name: /닛포리 타운 호텔/ }));
    expect(await within(await summary()).findByText('864,800원')).toBeInTheDocument();
    const [toPlaces] = screen.getAllByRole('link', { name: '추천 장소 보기' });
    await userEvent.click(toPlaces!);

    expect(await screen.findByText(STALE_BUSY)).toBeInTheDocument();
    expect(document.querySelectorAll('.pin.am')).toHaveLength(1);
    expect(document.querySelector('.pin.h.am')).toHaveTextContent('닛포리 타운 호텔');
    await waitFor(() => expect(screen.queryByText(STALE_BUSY)).not.toBeInTheDocument());
    expect(document.querySelectorAll('.pin.am')).toHaveLength(10);
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}, {}]);
  });

  it('수정 요청이 실패한 뒤 다시 찾기를 누르면 적은 문장 그대로 다시 보낸다', async () => {
    // 숙소를 바꾼 뒤의 추천이 있고, 새로 만들기는 늘 만드는 중(PLACE409_1)으로 실패한다
    staleSaved('placesBusy');
    const sent = spyRecommends();
    renderSearchApp(PATH);
    await screen.findByRole('button', { name: '다시 찾기' });
    expect(sent).toEqual([{}]);

    await userEvent.type(screen.getByRole('textbox', { name: '수정 요청' }), '비 오는 날 갈 곳');
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: '다시 찾기' }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      {},
      { revisionRequest: '비 오는 날 갈 곳' },
      { revisionRequest: '비 오는 날 갈 곳' },
    ]);
  });

  for (const [mode, label] of [
    ['switch', '다른 계정으로 바뀌면'],
    ['logout', '로그아웃하면'],
  ] as const) {
    it(`수정 요청이 실패한 뒤 ${label} 앞 사람의 다시 찾기를 지우고 그 문장을 보내지 않는다`, async () => {
      staleSaved('placesBusy');
      const sent = spyRecommends();
      renderSearchApp(PATH);
      await screen.findByRole('button', { name: '다시 찾기' });
      await userEvent.type(screen.getByRole('textbox', { name: '수정 요청' }), '비 오는 날 갈 곳');
      await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
      await waitFor(() => expect(sent).toHaveLength(2));
      await screen.findByRole('button', { name: '다시 찾기' });

      if (mode === 'switch') {
        signInMock({ sub: 'someone-else', email: 'other@example.com', name: '다른 사람' });
      } else {
        session.clear();
      }
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: '다시 찾기' })).not.toBeInTheDocument(),
      );
      await new Promise((r) => setTimeout(r, 300));
      expect(sent).toEqual([{}, { revisionRequest: '비 오는 날 갈 곳' }]);
    });
  }

  it('자동 생성이 실패한 뒤 다른 탭에서 다른 계정으로 바뀌면, 새 계정의 GET 을 받은 뒤에 한 번만 다시 만든다', async () => {
    searchDone('placesBusy');
    const sent = spyRecommends();
    // 추천 POST 를 누구 이름으로 보냈는지 모은다
    const senders: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && request.url.includes('/places')) {
        senders.push(request.headers.get('Authorization') ?? '');
      }
    });
    renderSearchApp(PATH);
    await screen.findByRole('button', { name: '다시 찾기' });
    // 같은 계정에서는 실패한 요청을 저절로 다시 보내지 않는다
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}]);

    // 새 계정도 이 검색을 볼 수 있고, 아직 추천이 없으며 새로 만들기는 성공한다고 둔다
    const other = { sub: 'someone-else', email: 'other@example.com', name: '다른 사람' };
    const { user } = mockDb.signIn(other);
    mockDb.updateSearch(1, 1, { userId: user.userId, scenario: undefined });
    const held = holdPlaceGets();
    signInMockElsewhere(other);
    await held.started;

    // 새 계정의 GET 을 받기 전에는 앞 계정 값으로 보내지 않는다
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}]);
    held.open();

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toEqual([{}, {}]);
    expect(senders[1]).toContain(`mock-access.${user.userId}.`);
  });

  it('추천에 적힌 숙소 좌표가 없어도(null) 조합의 좌표로 지도를 그린다', async () => {
    const search = searchDone();
    const now = Date.now();
    const r = placeRecommendationFor(search, combinationOf(search, now)!, 1, [], now)!;
    const recommendation = { ...r, hotel: { ...r.hotel, latitude: null, longitude: null } };
    mockDb.savePlaces(search.searchId, search.versionNo, { recommendation, revisions: [] });
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    renderSearchApp(PATH);

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    const ph = document.querySelector<HTMLElement>('.map-ph');
    expect(within(ph!).getByRole('link', { name: /Google 지도에서 보기/ })).toHaveAttribute(
      'href',
      HOTEL_MAP,
    );
  });

  it('조합과 추천 모두 숙소 좌표가 없으면(null) 숙소 이름과 도시로 찾는다', async () => {
    const searchByText = vi.fn().mockResolvedValue({
      places: [{ location: { lat: () => 35.7126, lng: () => 139.7792 } }],
    });
    maps.lib = { Place: { searchByText } };
    const search = searchDone('placesNoCoords');
    const now = Date.now();
    const r = placeRecommendationFor(
      { ...search, scenario: undefined },
      combinationOf({ ...search, scenario: undefined }, now)!,
      1,
      [],
      now,
    )!;
    const recommendation = { ...r, hotel: { ...r.hotel, latitude: null, longitude: null } };
    mockDb.savePlaces(search.searchId, search.versionNo, { recommendation, revisions: [] });
    renderSearchApp(PATH);

    expect(
      await screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(searchByText).toHaveBeenCalledTimes(1));
    expect(searchByText).toHaveBeenCalledWith(
      expect.objectContaining({ textQuery: '우에노 스테이 인 도쿄' }),
    );
  });

  it('숙소 좌표가 없고 지도 키가 있으면 도시를 안 뒤에 숙소 이름과 도시로 한 번만 찾는다', async () => {
    const searchByText = vi.fn().mockResolvedValue({
      places: [{ location: { lat: () => 35.7126, lng: () => 139.7792 } }],
    });
    maps.lib = { Place: { searchByText } };
    searchDone('placesNoCoords');
    renderSearchApp(PATH);

    await waitFor(() =>
      expect(document.querySelector('.pin.h.am')).toHaveTextContent('우에노 스테이 인'),
    );
    expect(searchByText).toHaveBeenCalledTimes(1);
    expect(searchByText).toHaveBeenCalledWith(
      expect.objectContaining({ textQuery: '우에노 스테이 인 도쿄' }),
    );
  });

  it('숙소 좌표가 없으면 안내하고, 키가 없으면 지도 대신 이름과 Google 지도 검색 링크를 둔다', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    searchDone('placesNoCoords');
    renderSearchApp(PATH);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '숙소 위치를 찾지 못해 주변 장소를 추천할 수 없습니다.',
    );
    const ph = document.querySelector<HTMLElement>('.map-ph');
    expect(ph).not.toBeNull();
    expect(within(ph!).getByText('우에노 스테이 인')).toBeInTheDocument();
    expect(within(ph!).getByRole('link', { name: /Google 지도에서 보기/ })).toHaveAttribute(
      'href',
      expect.stringContaining('query=%EC%9A%B0%EC%97%90%EB%85%B8'),
    );
  });

  it('지도 키가 없으면 같은 자리에 숙소 이름 · 주소와 좌표 링크를 둔다', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    searchDone();
    renderSearchApp(PATH);

    const ph = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.map-ph');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(ph).getByText('우에노 스테이 인')).toBeInTheDocument();
    expect(within(ph).getByText('도쿄도 다이토구 히가시우에노 3-18-1')).toBeInTheDocument();
    expect(within(ph).getByRole('link', { name: /Google 지도에서 보기/ })).toHaveAttribute(
      'href',
      HOTEL_MAP,
    );
    expect(document.querySelector('.pin.am')).toBeNull();
  });
});

describe('추천 장소 (시안)', () => {
  it('주소에 searchId · versionNo 가 없으면 시안 화면을 그대로 보인다', async () => {
    const sent = spyRecommends();
    renderSearchApp('/places');

    expect(
      await screen.findByRole('heading', { name: '숙소 주변을 살펴보세요' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '맞춤 추천 장소 9곳' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '추천 활동 3건' })).toBeInTheDocument();
    expect(screen.getAllByText('© OpenStreetMap contributors').length).toBeGreaterThan(0);
    expect(document.querySelector('.map-ctl')).not.toBeNull();
    expect(sent).toEqual([]);
  });
});

describe('평점과 실제 도보 시간 (Google Maps)', () => {
  const MAP_INFO = '*/searches/:searchId/versions/:versionNo/places/map-info';
  const NOTICE = '도보 경로는 베타 버전이며 보도나 보행자 길이 빠져 있을 수 있습니다.';
  /** 평점 · 도보 시간 GET(…/places/map-info)을 센다 */
  function spyMapInfo() {
    const got: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname.endsWith('/places/map-info')) got.push(request.url);
    });
    return got;
  }
  const settle = () => new Promise((r) => setTimeout(r, 200));
  const list = () =>
    screen.findByRole('heading', { name: '맞춤 추천 장소 9곳' }, { timeout: 3000 });
  /** 장소 목록의 그 번호 줄 */
  const row = (no: number) => within(document.getElementById(`place-${no}`)!);
  function savedPlaces() {
    const search = searchDone();
    saveCurrent(search);
    const saved = mockDb.findPlaces(1, 1)!.recommendation;
    const place = (no: number) => saved.groups.flatMap((g) => g.places).find((p) => p.no === no)!;
    const real = (no: number) => placeMapInfoFor(saved).places.find((p) => p.no === no)!;
    return { search, place, real };
  }

  it('추천을 띄운 뒤 한 번 불러, 찾은 값은 출처와 함께 적고 못 찾은 값은 어림값으로 둔다', async () => {
    const got = spyMapInfo();
    const { place, real } = savedPlaces();
    renderSearchApp(PATH);
    await list();
    const both = `${real(1).walk} (${real(1).distance})`;
    expect(await row(1).findByText(both)).toBeInTheDocument();

    // 1: 평점과 도보 시간. 어림값은 치우고, 평점은 그 장소의 Google 지도로 간다
    expect(row(1).queryByText(/도보 약/)).toBeNull();
    const rating = row(1).getByRole('link', { name: /^평점\s*4\.1/ });
    expect(rating).toHaveTextContent('4.1 (1,137명)');
    expect(rating).toHaveAttribute('href', 'https://maps.google.com/?cid=1001');
    expect(rating).toHaveAttribute('rel', 'noopener noreferrer');
    const by = row(1).getByText('Google Maps');
    expect(by).toHaveAttribute('translate', 'no');
    expect(by.parentElement).toContainElement(rating);
    // 2: 도보 시간만
    expect(row(2).getByText(`${real(2).walk} (${real(2).distance})`)).toBeInTheDocument();
    expect(row(2).queryByRole('link', { name: /평점/ })).toBeNull();
    // 3: 평점만. 도보 시간은 어림값이고 Google 값과 섞지 않는다
    const guess = row(3).getByText(`${place(3).walk} (${place(3).distance})`);
    expect(guess).toHaveTextContent(/^도보 약 \d+분/);
    expect(row(3).getByText('Google Maps').parentElement).not.toContainElement(guess);
    // 4: 못 찾은 곳. 출처도 적지 않는다
    expect(row(4).getByText(`${place(4).walk} (${place(4).distance})`)).toBeInTheDocument();
    expect(document.querySelector('#place-4 .g-facts')).toBeNull();

    // 도보 시간을 보여 주는 두 패널에 안내를 함께 적는다
    const panelOf = (name: string) =>
      within(screen.getByRole('heading', { name }).closest('section')!);
    expect(panelOf('맞춤 추천 장소 9곳').getByText(NOTICE)).toBeInTheDocument();
    expect(panelOf('추천 활동 3건').getByText(NOTICE)).toBeInTheDocument();
    expect(panelOf('추천 활동 3건').getByText(both)).toBeInTheDocument();

    await settle();
    expect(got).toHaveLength(1);
  });

  it('수정 요청으로 추천이 바뀌면 새 추천으로 한 번 더 부른다', async () => {
    const got = spyMapInfo();
    savedPlaces();
    renderSearchApp(PATH);
    await list();
    await waitFor(() => expect(got).toHaveLength(1));
    await userEvent.type(screen.getByRole('textbox', { name: '수정 요청' }), '건축물 더');
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await waitFor(() => expect(mockDb.findPlaces(1, 1)?.recommendation.recommendationNo).toBe(2));
    await waitFor(() => expect(got).toHaveLength(2));
    expect(await row(1).findByText('Google Maps')).toBeInTheDocument();
    await settle();
    expect(got).toHaveLength(2);
  });

  it('숙소가 바뀐 뒤의 추천으로는 부르지 않고, 새 추천을 받은 뒤에 부른다', async () => {
    staleSaved();
    const got = spyMapInfo();
    renderSearchApp(PATH);
    expect(await screen.findByText(STALE_BUSY)).toBeInTheDocument();
    expect(got).toEqual([]);
    await list();
    await waitFor(() => expect(got).toHaveLength(1));
  });

  it('화면을 다시 열어 추천을 다시 읽지 못하면, 캐시에 남은 추천으로 부르지 않는다', async () => {
    const got = spyMapInfo();
    const { place } = savedPlaces();
    const router = renderSearchApp(PATH);
    await list();
    await waitFor(() => expect(got).toHaveLength(1));
    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    let asked = 0;
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/places', () => {
        asked += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    await router.navigate(PATH);
    await list();
    // 한 번 더 시도하고도 실패할 때까지 본다
    await waitFor(() => expect(asked).toBe(2), { timeout: 4000 });
    await settle();
    expect(got).toHaveLength(1);
    expect(row(1).getByText(`${place(1).walk} (${place(1).distance})`)).toBeInTheDocument();
  });

  it('지도 키가 없으면(Google 지도를 그리지 않으면) 부르지 않는다', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    const got = spyMapInfo();
    const { place } = savedPlaces();
    renderSearchApp(PATH);
    await list();
    await settle();
    expect(got).toEqual([]);
    expect(row(1).getByText(`${place(1).walk} (${place(1).distance})`)).toBeInTheDocument();
  });

  it.each([
    ['실패하면', () => new HttpResponse(null, { status: 500 })],
    ['연결이 끊기면', () => HttpResponse.error()],
    ['모양이 다르면', () => HttpResponse.json({ isSuccess: true, result: { places: 1 } })],
  ])('%s 오류를 알리지 않고 어림값 그대로 둔다', async (_name, respond) => {
    server.use(http.get(MAP_INFO, respond));
    const got = spyMapInfo();
    const { place } = savedPlaces();
    renderSearchApp(PATH);
    await list();
    await waitFor(() => expect(got).toHaveLength(1));
    await settle();
    expect(got).toHaveLength(1);
    expect(row(1).getByText(`${place(1).walk} (${place(1).distance})`)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('다른 계정으로 바뀌면 앞 사람의 평점과 도보 시간을 남기지 않는다', async () => {
    const { real } = savedPlaces();
    renderSearchApp(PATH);
    await list();
    const text = `${real(1).walk} (${real(1).distance})`;
    await row(1).findByText(text);
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    await waitFor(() => expect(screen.queryByText(text)).toBeNull());
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
