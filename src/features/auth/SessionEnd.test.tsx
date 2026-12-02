import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { onTestFinished } from 'vitest';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { LoginPage } from '@/pages/LoginPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { logout } from '@/shared/api/auth';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { server } from '@/test/server';
import { SessionEndGate } from './SessionEndGate';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

const PATH = '/results?searchId=1&versionNo=1';
const TO_LOGIN = `/login?returnTo=${encodeURIComponent(PATH)}`;
const EXPIRED = '세션이 만료되었습니다. 다시 로그인해 주세요.';
const REVOKED = '로그인 정보가 더 이상 유효하지 않습니다. 다시 로그인해 주세요.';

/** 앱(router.tsx)처럼 화면들을 SessionEndGate 아래에 둔다. visits 는 옮겨 간 주소를 차례로 모은 것 */
function open(entry: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        element: <SessionEndGate />,
        children: [
          { path: routes.landing, element: <p>랜딩 화면</p> },
          { path: routes.login, element: <LoginPage /> },
          { path: routes.signup, element: <p>회원 정보 입력 화면</p> },
          { path: routes.search, element: <p>새 검색 화면</p> },
          { path: routes.results, element: <ResultsPage /> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  const visits: string[] = [];
  onTestFinished(
    router.subscribe(({ location }) => {
      const at = location.pathname + location.search;
      if (visits.at(-1) !== at) visits.push(at);
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  onTestFinished(clearOnSignOut(client));
  return { router, visits };
}

const where = ({ router }: ReturnType<typeof open>) =>
  router.state.location.pathname + router.state.location.search;
const go = (app: ReturnType<typeof open>, to: string) => act(() => app.router.navigate(to));

/** 로그인하고, 목 서버에 끝난 검색 하나를 만든다 */
function searchDone() {
  const user = signInMock();
  mockDb.createSearch({
    userId: user.userId,
    flightSentence: '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명',
    staySentence: '미술관 근처 조용한 호텔 3박, 160만원 이내',
    experienceSentence: '미술관과 건축물 탐방',
    startedAt: Date.now() - 60_000,
  });
}
const resultsShown = () => screen.findByRole('region', { name: '선택한 조합' });
const loginShown = () => screen.findByRole('heading', { name: 'Google 계정으로 시작합니다' });

/** 화면에 오류 문구(role=alert)가 한 번이라도 그려졌는지 본다 */
function watchAlerts() {
  const seen: string[] = [];
  const watch = new MutationObserver(() => {
    document.querySelectorAll('[role="alert"]').forEach((el) => seen.push(el.textContent ?? ''));
  });
  watch.observe(document.body, { childList: true, subtree: true });
  onTestFinished(() => watch.disconnect());
  return seen;
}

/** 다른 탭이 저장소를 바꾼 것처럼 storage 이벤트를 보낸다 */
const fromOtherTab = (change: () => void) =>
  act(() => {
    change();
    window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
  });

describe('세션이 끝났을 때', () => {
  it('보던 화면의 요청이 세션 만료로 실패하면 로그인 화면으로 한 번만 보내고 이유를 알린다. 오류 문구는 보이지 않는다', async () => {
    searchDone();
    // access token 이 만료돼 토큰을 바꾸러 가는데, 서버가 세션 만료로 답한다
    session.set({ ...session.get()!, accessExpiresAt: Date.now() - 1000 });
    server.use(
      http.post('*/auth/refresh', () =>
        Response.json(failure('AUTH401_4', '세션이 만료되었습니다. 다시 로그인해 주세요.'), {
          status: 401,
        }),
      ),
    );
    const alerts = watchAlerts();

    const app = open(PATH);

    expect(await screen.findByText(EXPIRED)).toBeInTheDocument();
    expect(app.visits).toEqual([TO_LOGIN]);
    expect(alerts).toEqual([]);
  });

  it('다시 로그인하면 보던 화면으로 돌아온다', async () => {
    searchDone();
    const app = open(PATH);
    await resultsShown();

    act(() => session.end('expired'));
    expect(await screen.findByText(EXPIRED)).toBeInTheDocument();
    expect(where(app)).toBe(TO_LOGIN);

    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));

    await resultsShown();
    expect(where(app)).toBe(PATH);
    expect(app.visits).toEqual([TO_LOGIN, PATH]);
  });

  it('토큰이 폐기돼 끝났을 때도 로그인 화면으로 보내고, 만료와 다른 말로 알린다', async () => {
    searchDone();
    const app = open(PATH);
    await resultsShown();

    act(() => session.end('revoked'));

    expect(await screen.findByText(REVOKED)).toBeInTheDocument();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
    expect(where(app)).toBe(TO_LOGIN);
  });

  it('다른 탭에서 로그아웃하면 로그인 화면으로 보내지 않고, 만료 안내도 띄우지 않는다', async () => {
    searchDone();
    const app = open(PATH);
    await resultsShown();

    fromOtherTab(() => {
      localStorage.setItem('tp.auth.end', 'signed-out');
      localStorage.removeItem('tp.auth');
    });
    await waitFor(() => expect(session.get()).toBeNull());
    expect(where(app)).toBe(PATH);

    await go(app, routes.login);
    await loginShown();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(app.visits).toEqual([routes.login]);
  });

  it('직접 로그아웃하면 만료 안내를 띄우지 않는다', async () => {
    signInMock();
    const app = open(routes.landing);

    await act(() => logout());
    await go(app, routes.login);

    await loginShown();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('다른 탭에서 세션이 만료됐으면 이 탭도 로그인 화면으로 가서 이유를 알린다', async () => {
    searchDone();
    const app = open(PATH);
    await resultsShown();

    fromOtherTab(() => {
      localStorage.setItem('tp.auth.end', 'expired');
      localStorage.removeItem('tp.auth');
    });

    expect(await screen.findByText(EXPIRED)).toBeInTheDocument();
    expect(where(app)).toBe(TO_LOGIN);
  });

  it('만료로 로그인 화면에 와 있는 동안 다른 탭에서 다시 로그인하면, 이 탭도 보던 화면으로 돌아온다', async () => {
    searchDone();
    const app = open(PATH);
    await resultsShown();
    fromOtherTab(() => {
      localStorage.setItem('tp.auth.end', 'expired');
      localStorage.removeItem('tp.auth');
    });
    expect(await screen.findByText(EXPIRED)).toBeInTheDocument();

    // 다른 탭에서 같은 계정으로 다시 로그인했다 (이 탭의 버튼은 누르지 않았다)
    act(() => {
      signInMockElsewhere({ sub: 'traveler', email: 'traveler@example.com', name: '여행자' });
    });

    await resultsShown();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
    expect(where(app)).toBe(PATH);
    expect(app.visits).toEqual([TO_LOGIN, PATH]);
  });

  it('다른 탭에서 로그인해도, 적어 둔 문장으로 검색을 시작하는 경로에서는 따라가지 않는다', async () => {
    signInMock(); // 이미 가입한 계정
    session.clear();
    prompts.put('flight', '크리스마스 전에 부산에서 오사카');
    onTestFinished(() => prompts.put('flight', ''));
    const entry = `${routes.login}?from=search`;
    const app = open(entry);
    await loginShown();

    act(() => {
      signInMockElsewhere({ sub: 'traveler', email: 'traveler@example.com', name: '여행자' });
    });
    await waitFor(() => expect(session.get()).not.toBeNull());

    // 이 탭에서 버튼을 누르지 않았다: 검색(POST /searches)을 시작하는 새 검색 화면으로 넘어가지 않는다
    expect(where(app)).toBe(entry);
    expect(app.visits).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));
    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
    expect(where(app)).toBe(`${routes.search}?start=1`);
  });

  it('다른 탭에서 로그인해도, 돌아갈 경로가 검색을 시작하는 주소면 따라가지 않는다 (다른 쿼리가 섞여 있어도)', async () => {
    signInMock();
    session.clear();
    const entry = `${routes.login}?returnTo=${encodeURIComponent('/search?x=1&start=1')}`;
    const app = open(entry);
    await loginShown();

    act(() => {
      signInMockElsewhere({ sub: 'traveler', email: 'traveler@example.com', name: '여행자' });
    });
    await waitFor(() => expect(session.get()).not.toBeNull());

    expect(where(app)).toBe(entry);
    expect(app.visits).toEqual([]);
  });

  it('로그인 없이 볼 수 있는 화면에서는 내보내지 않는다. 안내는 로그인 화면을 열 때 한 번만 보인다', async () => {
    signInMock();
    const app = open(routes.landing);

    act(() => session.end('expired'));
    expect(screen.getByText('랜딩 화면')).toBeInTheDocument();
    expect(app.visits).toEqual([]);

    await go(app, routes.login);
    expect(await screen.findByText(EXPIRED)).toBeInTheDocument();

    // 다른 화면에 다녀와 로그인 화면을 다시 열면 뜨지 않는다
    await go(app, routes.landing);
    await go(app, routes.login);
    await loginShown();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
  });
});

describe('로그인한 뒤 돌아갈 경로 (returnTo)', () => {
  it.each(['//evil.example', 'https://evil.example/results', '/\\evil.example', '/login'])(
    '%s 로는 가지 않고 새 검색 화면으로 간다',
    async (value) => {
      signInMock(); // 이미 가입한 계정
      session.clear();
      const app = open(`${routes.login}?returnTo=${encodeURIComponent(value)}`);

      await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));

      expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
      expect(where(app)).toBe(routes.search);
    },
  );

  it('처음 온 계정은 돌아갈 경로가 있어도 회원 정보 입력부터 거친다', async () => {
    const app = open(TO_LOGIN);

    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));

    expect(
      await screen.findByText('회원 정보 입력 화면', {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    expect(where(app)).toBe(routes.signup);
    // 로그인 상태가 된 것만 보고 돌아갈 경로로 먼저 보내지 않는다
    expect(app.visits).toEqual([routes.signup]);
  });

  it('이미 로그인한 채로 열면 곧바로 돌아갈 경로로 보낸다', async () => {
    searchDone();
    const app = open(TO_LOGIN);

    await resultsShown();
    expect(where(app)).toBe(PATH);
  });
});
