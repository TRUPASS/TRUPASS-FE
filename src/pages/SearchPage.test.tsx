import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { withNotice } from '@/features/search/notice';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { MockSearch } from '@/mocks/fixtures/search';
import { createHandlers } from '@/mocks/handlers';
import { session, sessionFrom } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { PROMPTS } from '@/shared/sample/data';
import { EXAMPLES, examplePrompts } from '@/shared/sample/examples';
import { signInMock } from '@/test/mockSession';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
// 검색 중 화면으로 넘어간 뒤의 지구본(canvas)은 이 테스트에서 보지 않는다
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

// 이 파일에서 보여 줄 예시 벌을 미리 정해 둔다 (무작위에 흔들리지 않게). 다섯째 벌 = 방콕
const BANGKOK = EXAMPLES[4]!;
examplePrompts(() => 0.45, { getItem: () => null, setItem: () => {} });

afterEach(() => {
  vi.useRealTimers();
  for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
  server.events.removeAllListeners();
});

const input = (i: number) => screen.getByRole('textbox', { name: PROMPTS[i]!.q });
const FLIGHT = '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명';
const STAY = '미술관 근처 조용한 호텔 3박';
const EXP = '미술관과 건축물 탐방';

/** 세 칸에 적고(빈 문자열이면 건너뛴다) 마지막 칸에서 엔터를 누른다 */
async function search(flight = FLIGHT, stay = STAY, exp = EXP) {
  for (const [i, text] of [flight, stay, exp].entries()) {
    if (text) await userEvent.type(input(i), text);
  }
  await userEvent.click(input(2));
  await userEvent.keyboard('{Enter}');
}

describe('새 검색 (API)', () => {
  it('입력칸을 시안 문장으로 미리 채우지 않고, 적어 둔 문장만 다시 채운다', () => {
    prompts.put('flight', '1월 9일 부산에서 오사카');
    renderSearchApp('/search');

    expect(input(0)).toHaveValue('1월 9일 부산에서 오사카');
    expect(input(1)).toHaveValue('');
    expect(input(2)).toHaveValue('');
    // 예시는 빈 칸에 연하게만 보인다
    expect(input(1)).toHaveAttribute('placeholder', BANGKOK.stay.ph);
  });

  it('검색 출처에 실제로 조회하는 곳과 테스트 환경의 요금이라는 안내를 적는다', () => {
    renderSearchApp('/search');
    const box = screen.getByRole('heading', { name: '검색 출처' }).parentElement!;
    expect(within(box).getByText('Duffel')).toBeInTheDocument();
    expect(within(box).getByText('LiteAPI')).toBeInTheDocument();
    expect(box).toHaveTextContent('테스트 환경의 요금이라 실제 요금과 다를 수 있습니다');
    expect(box).not.toHaveTextContent(/트립닷컴|익스피디아|부킹닷컴|호텔스닷컴|제휴/);
  });

  it('고른 예시 한 벌을 세 입력칸과 "예시" 칩에 보여 주고, 칩을 누르면 체험 칸에 채운다', async () => {
    renderSearchApp('/search');

    expect(input(0)).toHaveAttribute('placeholder', BANGKOK.flight.ph);
    expect(input(1)).toHaveAttribute('placeholder', BANGKOK.stay.ph);
    expect(input(2)).toHaveAttribute('placeholder', BANGKOK.exp.ph);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(
      expect.arrayContaining(BANGKOK.exp.egs),
    );
    // 다른 벌(도쿄)의 칩은 없다
    expect(screen.queryByRole('button', { name: PROMPTS[2]!.egs[0] })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: BANGKOK.exp.egs[1] }));
    expect(input(2)).toHaveValue(BANGKOK.exp.egs[1]);
  });

  it('마지막 칸에서 엔터를 누르면 문장 세 개로 POST /searches 를 보내고 검색 중 화면으로 간다', async () => {
    const user = signInMock();
    const router = renderSearchApp('/search');
    await search();

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=1'));
    expect(mockDb.findSearch(1)).toMatchObject({
      userId: user.userId,
      flightSentence: FLIGHT,
      staySentence: STAY,
      experienceSentence: EXP,
      // 부족한 조건은 실패로 끝내지 않고 되묻게 한다
      askBack: true,
    });
  });

  it('숙소 · 체험은 비워도 검색한다 (빈 문자열로 보낸다)', async () => {
    signInMock();
    const router = renderSearchApp('/search');
    await userEvent.type(input(0), FLIGHT);
    await userEvent.keyboard('{Enter}'); // 숙소 칸으로
    await userEvent.keyboard('{Enter}'); // 비운 채 체험 칸으로
    await userEvent.keyboard('{Enter}'); // 비운 채 검색

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=1'));
    expect(mockDb.findSearch(1)).toMatchObject({
      flightSentence: FLIGHT,
      staySentence: '',
      experienceSentence: '',
    });
  });

  it('항공 문장이 비었으면 보내지 않고 안내한 뒤 항공 칸으로 커서를 옮긴다', async () => {
    signInMock();
    const router = renderSearchApp('/search');
    await search('', '', EXP);

    expect(await screen.findByRole('alert')).toHaveTextContent('항공 문장을 적어 주세요.');
    expect(input(0)).toHaveFocus();
    expect(where(router)).toBe('/search');
    expect(mockDb.findSearch(1)).toBeUndefined();
  });

  it('보내는 중에는 다시 보내지 않는다', async () => {
    signInMock();
    let calls = 0;
    server.use(
      http.post('*/searches', async () => {
        calls += 1;
        await delay(200);
        return HttpResponse.json({
          isSuccess: true,
          code: 'COMMON200',
          message: '성공했습니다.',
          result: {
            searchId: 5,
            versionNo: 1,
            status: 'IN_PROGRESS',
            progressStep: 'PARSING',
            startedAt: '2026-11-10T05:01:55Z',
          },
        });
      }),
    );
    const router = renderSearchApp('/search');
    await userEvent.type(input(0), FLIGHT);
    await userEvent.click(input(2));
    await userEvent.keyboard('{Enter}{Enter}{Enter}');

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=5&versionNo=1'));
    expect(calls).toBe(1);
  });

  it('하루 검색 횟수를 넘으면(429) 백엔드 문장을 보여 주고 적은 문장은 그대로 둔다', async () => {
    signInMock();
    server.use(...createHandlers({ searchScenario: 'rateLimited' }));
    const router = renderSearchApp('/search');
    await search(FLIGHT, '', '현지 시장과 골목 식당');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '오늘 검색할 수 있는 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
    );
    expect(where(router)).toBe('/search');
    expect(input(0)).toHaveValue(FLIGHT);
    expect(input(2)).toHaveValue('현지 시장과 골목 식당');
  });

  it('이미 진행 중인 검색이 있으면(409) 백엔드 문장을 보여 준다', async () => {
    const user = signInMock();
    mockDb.createSearch({
      userId: user.userId,
      flightSentence: '부산에서 오사카',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now(),
    });
    renderSearchApp('/search');
    await search();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이미 진행 중인 검색이 있습니다. 끝나거나 취소한 뒤 다시 시작해 주세요.',
    );
  });

  it('로그인 전이면 적은 문장을 남겨 두고 로그인으로 보낸다', async () => {
    const router = renderSearchApp('/search');
    await search();

    expect(await screen.findByText('로그인 화면', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(where(router)).toBe('/login?from=search');
    expect(prompts.get()).toMatchObject({ flight: FLIGHT, stay: STAY, exp: EXP });
  });

  it('토큰을 바꿔도 401 이면(로그인이 풀림) 로그인으로 보낸다', async () => {
    session.set(
      sessionFrom(
        {
          accessToken: 'expired',
          accessTokenExpiresIn: 1800,
          refreshToken: 'revoked',
          refreshTokenExpiresIn: 1_209_600,
        },
        { userId: 1, email: 'traveler@example.com', name: '여행자', pictureUrl: null },
      ),
    );
    const router = renderSearchApp('/search');
    await search();

    expect(await screen.findByText('로그인 화면', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(where(router)).toBe('/login?from=search');
    expect(session.get()).toBeNull();
  });

  it('로그인이 남아 있는데도 401 이면 오가며 돌지 않게 문구만 보인다', async () => {
    signInMock();
    server.use(
      http.post('*/searches', () =>
        HttpResponse.json(failure('COMMON401_1', '인증 정보가 올바르지 않습니다.'), {
          status: 401,
        }),
      ),
      http.post('*/auth/refresh', () =>
        HttpResponse.json(
          {
            isSuccess: true,
            code: 'COMMON200',
            message: '성공했습니다.',
            result: {
              accessToken: 'next',
              accessTokenExpiresIn: 1800,
              refreshToken: 'next-r',
              refreshTokenExpiresIn: 1_209_600,
            },
          },
          { status: 200 },
        ),
      ),
    );
    const router = renderSearchApp('/search');
    await search();

    expect(await screen.findByRole('alert')).toHaveTextContent('인증 정보가 올바르지 않습니다.');
    expect(where(router)).toBe('/search');
  });

  it('로그인하고 돌아오면(?start=1) 적어 둔 문장으로 곧바로 검색을 시작한다', async () => {
    signInMock();
    prompts.put('flight', '1월 9일 부산에서 오사카, 성인 2명');
    prompts.put('stay', '난바역 근처 깔끔한 호텔 2박');
    prompts.put('exp', '먹거리 위주, 유니버설 하루');
    const router = renderSearchApp('/search?start=1');

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=1'));
    expect(mockDb.findSearch(1)).toMatchObject({
      flightSentence: '1월 9일 부산에서 오사카, 성인 2명',
      staySentence: '난바역 근처 깔끔한 호텔 2박',
      experienceSentence: '먹거리 위주, 유니버설 하루',
    });
  });

  it('검색이 실패해 돌아오면 그 이유를 보여 준다', async () => {
    renderSearchApp({
      pathname: '/search',
      state: withNotice({ tone: 'fail', text: '아직 지원하지 않는 도시입니다.' }),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('아직 지원하지 않는 도시입니다.');
  });
});

describe('새 검색: 최근 검색', () => {
  // 한국 시각으로는 다음 날(2026.12.03 01:30)이다
  const NOW = Date.parse('2026-12-02T16:30:00Z');
  const EMPTY = '아직 검색 내역이 없습니다. 검색한 조건은 여기에 남아 다시 불러올 수 있습니다.';
  const MINUTE = 60_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); // 시각만 고정한다. 타이머는 그대로 둔다
    vi.setSystemTime(NOW);
  });

  /** 내 검색 하나를 만든다. ago 는 시작한 지 지난 시간(ms): 10초가 넘으면 끝난 검색이다 */
  function searched(userId: number, ago: number, change: Partial<MockSearch> = {}) {
    return mockDb.createSearch({
      userId,
      flightSentence: FLIGHT,
      staySentence: STAY,
      experienceSentence: EXP,
      startedAt: Date.now() - ago,
      ...change,
    });
  }
  /** [최근 검색] 칸 */
  const box = () => screen.getByRole('heading', { name: '최근 검색' }).parentElement!;
  const rows = () => within(box()).queryAllByRole('link');
  const hrefs = () => rows().map((a) => a.getAttribute('href'));
  /** 최근 검색(GET /searches) 요청의 주소를 모은다 */
  function spyRecent() {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (request.method === 'GET' && url.pathname.endsWith('/searches')) asked.push(url.search);
    });
    return asked;
  }

  it('끝난 검색은 목적지와 일정 · 인원 · 검색한 날을 보이고, 누르면 그 결과 화면을 다시 연다', async () => {
    const user = signInMock();
    searched(user.userId, MINUTE);
    const router = renderSearchApp('/search');

    await waitFor(() => expect(rows()).toHaveLength(1));
    const [row] = rows();
    expect(row).toHaveAttribute('href', '/results?searchId=1&versionNo=1');
    expect(within(row!).getByText('도쿄')).toBeInTheDocument();
    expect(
      within(row!).getByText('12.18 (금) ~ 12.21 (월) · 3박 · 성인 2명 · 2026.12.03 검색'),
    ).toBeInTheDocument();
    expect(within(row!).queryByText('검색 중')).not.toBeInTheDocument();
    expect(within(box()).queryByText(EMPTY)).not.toBeInTheDocument();

    await userEvent.click(row!);
    expect(await screen.findByRole('region', { name: '선택한 조합' })).toBeInTheDocument();
    expect(where(router)).toBe('/results?searchId=1&versionNo=1');
  });

  it('답을 기다리는 검색은 [답변 필요]로 보이고, 누르면 결과가 아니라 질문 화면을 연다', async () => {
    const user = signInMock();
    searched(user.userId, MINUTE, { scenario: 'askBack', askBack: true });
    renderSearchApp('/search');

    await waitFor(() => expect(hrefs()).toEqual(['/search/progress?searchId=1&versionNo=1']));
    expect(within(rows()[0]!).getByText('답변 필요')).toBeInTheDocument();
    await userEvent.click(rows()[0]!);
    expect(await screen.findByText('어느 도시로 여행하세요?')).toBeInTheDocument();
  });

  it('검색마다 한 줄이고 최근에 한 검색이 위다. 다시 검색한 버전이 있으면 그 버전으로 연다', async () => {
    const user = signInMock();
    const first = searched(user.userId, 30 * MINUTE);
    searched(user.userId, 20 * MINUTE);
    mockDb.reviseSearch(first.searchId, {
      revisionRequest: '숙소를 우에노역에서 걸어서 5분 안쪽으로',
      startedAt: Date.now() - MINUTE,
    });
    // 취소한 버전은 다시 열지 않는다 (검색 2 는 버전 1 로 연다)
    mockDb.reviseSearch(2, { revisionRequest: '더 싼 숙소로', startedAt: Date.now() - 5 * MINUTE });
    mockDb.updateSearch(2, 2, { canceledAt: Date.now() - 4 * MINUTE });
    renderSearchApp('/search');

    await waitFor(() =>
      expect(hrefs()).toEqual([
        '/results?searchId=1&versionNo=2',
        '/results?searchId=2&versionNo=1',
      ]),
    );
  });

  it('진행 중인 검색은 "검색 중"을 붙이고 검색 중 화면으로 연다. 문장 해석 전이면 항공 문장을 보인다', async () => {
    const user = signInMock();
    searched(user.userId, 0);
    renderSearchApp('/search');

    await waitFor(() => expect(rows()).toHaveLength(1));
    const [row] = rows();
    expect(row).toHaveAttribute('href', '/search/progress?searchId=1&versionNo=1');
    expect(within(row!).getByText(FLIGHT)).toBeInTheDocument();
    expect(within(row!).getByText('검색 중')).toBeInTheDocument();
    // 아직 모르는 일정 · 인원은 빼고 검색한 날만 적는다
    expect(within(row!).getByText('2026.12.03 검색')).toBeInTheDocument();
  });

  it('다섯 건까지만 보인다 (limit=5 로 묻는다)', async () => {
    const user = signInMock();
    for (let i = 6; i >= 1; i -= 1) searched(user.userId, i * MINUTE);
    const asked = spyRecent();
    renderSearchApp('/search');

    await waitFor(() =>
      expect(hrefs()).toEqual([6, 5, 4, 3, 2].map((id) => `/results?searchId=${id}&versionNo=1`)),
    );
    expect(asked).toEqual(['?limit=5']);
  });

  it('검색이 없거나 실패 · 취소한 검색뿐이면 안내 문구를 그대로 둔다. 남의 검색은 보이지 않는다', async () => {
    const user = signInMock();
    searched(user.userId, MINUTE, { canceledAt: Date.now() - MINUTE / 2 });
    searched(user.userId, MINUTE, { scenario: 'searchFailed' });
    searched(user.userId + 1, MINUTE);
    const asked = spyRecent();
    renderSearchApp('/search');

    expect(await within(box()).findByText(EMPTY)).toBeInTheDocument();
    expect(asked).toHaveLength(1);
    expect(rows()).toHaveLength(0);
  });

  it('로그인 전이면 묻지 않고 안내 문구를 둔다', async () => {
    const asked = spyRecent();
    renderSearchApp('/search');

    expect(within(box()).getByText(EMPTY)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(asked).toEqual([]);
  });

  it('받는 동안에는 빈 목록 문구 대신 불러오는 중이라고 한다 (빈 문구는 빈 배열일 때만)', async () => {
    signInMock();
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get('*/searches', async () => {
        await answered;
        return HttpResponse.json(ok([]));
      }),
    );
    renderSearchApp('/search');

    expect(await within(box()).findByText('최근 검색을 불러오고 있습니다.')).toBeInTheDocument();
    expect(within(box()).queryByText(EMPTY)).not.toBeInTheDocument();
    answer();
    expect(await within(box()).findByText(EMPTY)).toBeInTheDocument();
  });

  it('불러오지 못하면 그렇게 알린다', async () => {
    signInMock();
    server.use(
      http.get('*/searches', () =>
        HttpResponse.json(failure('COMMON400', '잘못된 요청입니다.'), { status: 400 }),
      ),
    );
    renderSearchApp('/search');

    expect(
      await within(box()).findByText('최근 검색을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'),
    ).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
  });

  it('받아 둔 빈 목록이 있어도 다시 받다가 실패하면 실패를 알린다', async () => {
    signInMock();
    const router = renderSearchApp('/search', { staleTime: 30_000 });
    expect(await within(box()).findByText(EMPTY)).toBeInTheDocument();

    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    server.use(
      http.get('*/searches', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류입니다.'), { status: 500 }),
      ),
    );
    await router.navigate('/search');
    await screen.findByRole('heading', { name: '최근 검색' });

    await waitFor(
      () =>
        expect(
          within(box()).getByText('최근 검색을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'),
        ).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(within(box()).queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('다른 화면에 다녀오면 받아 둔 목록을 그대로 두지 않고 다시 받는다', async () => {
    const user = signInMock();
    // 앱처럼 받은 값을 30초 동안 다시 묻지 않는 설정
    const router = renderSearchApp('/search', { staleTime: 30_000 });
    expect(await within(box()).findByText(EMPTY)).toBeInTheDocument();

    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    searched(user.userId, MINUTE);
    await router.navigate('/search');

    await waitFor(() => expect(hrefs()).toEqual(['/results?searchId=1&versionNo=1']));
  });
});

describe('새 검색: 결제 권한', () => {
  const box = () =>
    screen.getByRole('heading', { name: '결제 권한' }).closest('.hb') as HTMLElement;

  /** 카드를 두고 그 카드로 결제 권한을 등록해 둔다 */
  function registered(userId: number, validUntil = '2099-12-20') {
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId });
    return mockDb.addMandate(
      {
        userId,
        paymentMethodId,
        termType: 'CUSTOM',
        document: {
          holderName: '여행자',
          email: 'traveler@example.com',
          cardCompany: '목업카드',
          cardLast4: '4821',
          perPaymentLimit: 2_000_000,
          monthlyLimit: 5_000_000,
          allowedItems: ['FLIGHT', 'STAY'],
          validFrom: '2026-12-01',
          validUntil,
          approvalMode: 'PASSKEY_EVERY_PAYMENT',
        },
        signedPayload: '{}',
      },
      Date.now(),
    );
  }

  it('등록하지 않았으면 미등록과 [지금 등록]을 보여 준다', async () => {
    signInMock();
    renderSearchApp('/search');
    expect(await within(box()).findByText('미등록')).toBeInTheDocument();
    expect(within(box()).getByRole('link', { name: '지금 등록' })).toHaveAttribute(
      'href',
      '/pay/mandate',
    );
  });

  it('등록했으면 한도와 유효기간을 보여 주고 [지금 등록]은 없다', async () => {
    const user = signInMock();
    registered(user.userId);
    renderSearchApp('/search');
    expect(await within(box()).findByText('등록됨')).toBeInTheDocument();
    expect(box()).toHaveTextContent('1회 2,000,000원 · 월 5,000,000원 · 2099.12.20까지');
    expect(within(box()).queryByRole('link', { name: '지금 등록' })).toBeNull();
  });

  it('유효기간이 지났으면 미등록으로 본다', async () => {
    const user = signInMock();
    registered(user.userId, '2020-01-01');
    renderSearchApp('/search');
    expect(await within(box()).findByText('미등록')).toBeInTheDocument();
  });

  it('확인하는 동안과 확인하지 못했을 때는 미등록이라고 하지 않는다', async () => {
    signInMock();
    server.use(
      http.get('*/mandates/me', async () => {
        await delay(50);
        return HttpResponse.error();
      }),
    );
    renderSearchApp('/search');
    expect(within(box()).getByText('확인 중')).toBeInTheDocument();
    expect(
      await within(box()).findByText(
        '결제 권한을 확인하지 못했습니다. 잠시 후 다시 열어 주세요.',
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    expect(within(box()).queryByText('미등록')).toBeNull();
  });

  it('받아 둔 값이 미등록이어도 다시 확인하지 못했으면 미등록이라고 하지 않는다', async () => {
    signInMock();
    const router = renderSearchApp('/search');
    expect(await within(box()).findByText('미등록')).toBeInTheDocument();

    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    server.use(http.get('*/mandates/me', () => HttpResponse.error()));
    await router.navigate('/search');
    await screen.findByRole('heading', { name: '결제 권한' });

    expect(
      await within(box()).findByText(
        '결제 권한을 확인하지 못했습니다. 잠시 후 다시 열어 주세요.',
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    expect(within(box()).queryByText('미등록')).toBeNull();
    expect(within(box()).queryByRole('link', { name: '지금 등록' })).toBeNull();
  });

  it('받아 둔 권한이 있어도 다시 확인하지 못했으면 등록됨이라고 하지 않는다', async () => {
    const user = signInMock();
    registered(user.userId);
    const router = renderSearchApp('/search');
    expect(await within(box()).findByText('등록됨')).toBeInTheDocument();

    await router.navigate('/pay/mandate');
    expect(await screen.findByText('결제 권한 화면')).toBeInTheDocument();
    server.use(http.get('*/mandates/me', () => HttpResponse.error()));
    await router.navigate('/search');
    await screen.findByRole('heading', { name: '결제 권한' });

    expect(
      await within(box()).findByText(
        '결제 권한을 확인하지 못했습니다. 잠시 후 다시 열어 주세요.',
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    expect(within(box()).queryByText('등록됨')).toBeNull();
  });
});
