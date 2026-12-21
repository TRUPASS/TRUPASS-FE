import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { LoginPage } from '@/pages/LoginPage';
import { session } from '@/shared/auth/session';
import { renderWithQuery } from '@/test/render';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

describe('Mock 로그인 (VITE_USE_MOCK=true)', () => {
  it('디자인의 버튼으로 Mock API 에 로그인한다. 회원 정보 입력을 마칠 때까지는 다시 로그인해도 회원 정보 입력으로 간다', async () => {
    const open = () => {
      const router = createMemoryRouter(
        [
          { path: routes.login, element: <LoginPage /> },
          { path: routes.signup, element: <p>회원 정보 입력 화면</p> },
          { path: routes.search, element: <p>새 검색 화면</p> },
        ],
        { initialEntries: [routes.login] },
      );
      return renderWithQuery(<RouterProvider router={router} />);
    };

    const first = open();
    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));
    expect(
      await screen.findByText('회원 정보 입력 화면', {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    first.unmount();

    // 입력을 마치지 않고 나갔다가 다시 로그인했다: 이미 가입한 계정(newUser = false)이어도 회원 정보 입력으로 간다
    session.clear();
    const second = open();
    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));
    expect(
      await screen.findByText('회원 정보 입력 화면', {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    second.unmount();

    // 회원 정보 입력을 마친 뒤로는 새 검색으로 간다
    mockDb.completeProfile(session.get()!.user.userId);
    session.clear();
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Google 계정으로 계속하기' }));
    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
  });
});
