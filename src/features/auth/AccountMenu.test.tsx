import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { RouterProvider as DomRouterProvider } from 'react-router/dom';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { ok } from '@/mocks/fixtures/auth';
import { SignupPage } from '@/pages/SignupPage';
import { RequireSession } from './RequireSession';
import { session, sessionFrom } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { renderWithQuery } from '@/test/render';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'google' }));

const USER = { userId: 3, email: 'harim@example.com', name: '김하림', pictureUrl: null };
function signIn() {
  session.set(
    sessionFrom(
      {
        accessToken: 'a',
        accessTokenExpiresIn: 1800,
        refreshToken: 'refresh-3',
        refreshTokenExpiresIn: 1_209_600,
      },
      USER,
    ),
  );
}

// 상단의 종이 읽지 않은 알림 수를 묻는다. 여기서 쓰는 토큰은 목 서버가 모르는 것이라 답을 정해 준다
beforeEach(() => {
  server.use(
    http.get('*/notifications/unread-count', () => HttpResponse.json(ok({ unreadCount: 0 }))),
  );
});

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: routes.landing, element: <p>랜딩</p> },
      { path: routes.login, element: <p>로그인 화면</p> },
      { path: routes.search, element: <AppHeader on="새 검색" /> },
      { path: routes.signup, element: <SignupPage /> },
      { path: routes.paymentMethods, element: <p>결제수단 화면</p> },
      { path: routes.passkeys, element: <p>패스키 화면</p> },
      { path: routes.trips, element: <p>내 여행 화면</p> },
      { path: routes.payments, element: <p>결제 내역 화면</p> },
    ],
    { initialEntries: [path] },
  );
  renderWithQuery(<RouterProvider router={router} />);
}

describe('계정 메뉴 · 로그인이 필요한 화면', () => {
  it('로그인하지 않았으면 상단 바에 [로그인]을 둔다', () => {
    renderAt(routes.search);
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute('href', routes.login);
  });

  it('로그인했으면 이름을 보여 주고, 메뉴의 [로그아웃]은 refresh token 을 폐기하고 랜딩으로 간다', async () => {
    let revoked = '';
    server.use(
      http.post('*/auth/logout', async ({ request }) => {
        revoked = ((await request.json()) as { refreshToken: string }).refreshToken;
        return HttpResponse.json({ isSuccess: true, code: 'COMMON200', message: '성공했습니다.' });
      }),
    );
    signIn();
    renderAt(routes.search);

    const account = screen.getByRole('button', { name: '김하림님 계정 메뉴' });
    expect(account).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(account);
    expect(screen.getByText('harim@example.com')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));

    expect(await screen.findByText('랜딩')).toBeInTheDocument();
    await waitFor(() => expect(revoked).toBe('refresh-3'));
    expect(session.get()).toBeNull();
  });

  it('메뉴의 [결제수단 관리]는 결제수단 관리 화면으로 간다', async () => {
    signIn();
    renderAt(routes.search);

    await userEvent.click(screen.getByRole('button', { name: '김하림님 계정 메뉴' }));
    await userEvent.click(screen.getByRole('button', { name: '결제수단 관리' }));

    expect(await screen.findByText('결제수단 화면')).toBeInTheDocument();
  });

  it('메뉴의 [패스키 관리]는 패스키 관리 화면으로 간다 (로그인은 그대로다)', async () => {
    signIn();
    renderAt(routes.search);

    await userEvent.click(screen.getByRole('button', { name: '김하림님 계정 메뉴' }));
    await userEvent.click(screen.getByRole('button', { name: '패스키 관리' }));

    expect(await screen.findByText('패스키 화면')).toBeInTheDocument();
    expect(session.get()?.user.userId).toBe(3);
  });

  it.each([
    ['내 여행', '내 여행 화면'],
    ['결제 내역', '결제 내역 화면'],
  ])('상단 메뉴가 없는 모바일을 위해 계정 메뉴에도 [%s]이 있다', async (name, shown) => {
    signIn();
    renderAt(routes.search);

    await userEvent.click(screen.getByRole('button', { name: '김하림님 계정 메뉴' }));
    await userEvent.click(screen.getByRole('button', { name }));

    expect(await screen.findByText(shown)).toBeInTheDocument();
  });

  it('메뉴는 Esc 로 닫히고 초점이 계정 단추로 돌아온다', async () => {
    signIn();
    renderAt(routes.search);
    const account = screen.getByRole('button', { name: '김하림님 계정 메뉴' });

    await userEvent.click(account);
    await userEvent.keyboard('{Escape}');

    expect(account).toHaveAttribute('aria-expanded', 'false');
    expect(account).toHaveFocus();
  });

  it('회원 정보 입력은 로그인해야 볼 수 있다', () => {
    renderAt(routes.signup);
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  it('회원 정보 입력은 로그인한 Google 계정의 이메일과 이름을 채워 둔다', () => {
    signIn();
    renderAt(routes.signup);

    expect(screen.getByLabelText('이메일')).toHaveValue('harim@example.com');
    expect(screen.getByLabelText('닉네임')).toHaveValue('김하림');
    expect(screen.getAllByText('harim@example.com').length).toBeGreaterThan(0);
  });

  it.each([
    ['계정 메뉴', routes.travelers],
    ['회원 정보 입력 화면의 [로그아웃]', routes.signup],
  ])(
    '로그인이 필요한 화면에서 %s 로 로그아웃해도 로그인 화면으로 튀지 않고 랜딩으로 간다',
    async (_, path) => {
      // Mock API 가 받아 주는 토큰으로 로그인한다 (화면이 보내는 요청이 401 로 세션을 끝내지 않게)
      signInMock({ sub: 'harim', email: 'harim@example.com', name: '김하림' }, { profile: false });
      const router = createMemoryRouter(
        [
          { path: routes.landing, element: <p>랜딩</p> },
          { path: routes.login, element: <p>로그인 화면</p> },
          {
            path: routes.travelers,
            element: (
              <RequireSession>
                <AppHeader />
              </RequireSession>
            ),
          },
          { path: routes.signup, element: <SignupPage /> },
        ],
        { initialEntries: [path] },
      );
      // 앱(App.tsx)처럼 react-router/dom 의 RouterProvider 로 그린다. 이동을 미뤄 그리는 사이 로그인 상태가 먼저 지워져
      // 로그인 화면으로 튀는 경합은 jsdom 에서 재현되지 않아 브라우저로 확인했다(useLogout 의 flushSync). 여기서는 도착 화면만 본다
      renderWithQuery(<DomRouterProvider router={router} />);

      if (path === routes.signup) {
        await userEvent.click(await screen.findByRole('button', { name: '로그아웃' }));
      } else {
        await userEvent.click(screen.getByRole('button', { name: '김하림님 계정 메뉴' }));
        await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));
      }

      await waitFor(() => expect(session.get()).toBeNull());
      expect(await screen.findByText('랜딩')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(routes.landing);
    },
  );
});
