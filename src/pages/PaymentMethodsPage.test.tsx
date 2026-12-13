import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { session } from '@/shared/auth/session';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { server } from '@/test/server';
import { PaymentMethodsPage } from './PaymentMethodsPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

/** 결제수단 관리 화면을 앱(router.tsx)처럼 RequireSession 으로 감싸 올린다 */
function renderPage() {
  const client = new QueryClient();
  const router = createMemoryRouter(
    [
      {
        path: routes.paymentMethods,
        element: (
          <RequireSession>
            <PaymentMethodsPage />
          </RequireSession>
        ),
      },
      { path: routes.login, element: <p>로그인 화면</p> },
    ],
    { initialEntries: [routes.paymentMethods] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return client;
}

describe('결제수단 관리', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', () => {
    renderPage();
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  it('불러오는 중임을 알리고, 카드가 없으면 빈 상태를 보여 준다', async () => {
    signInMock();
    renderPage();

    expect(screen.getByRole('status')).toHaveTextContent('카드를 불러오는 중입니다');
    expect(await screen.findByText('등록된 카드가 없습니다')).toBeInTheDocument();
    expect(screen.getByText('0장')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('카드를 최근 등록 순으로 보여 주고, 결제 권한에 연결된 카드를 표시한다', async () => {
    const { userId } = signInMock();
    // 화면은 이 기기의 시간대로 날짜를 적으므로, 어느 시간대에서 돌려도 같도록 로컬 정오로 만든다
    const noon = (day: number) => new Date(2026, 11, day, 12).toISOString();
    mockDb.addPaymentMethod({
      userId,
      cardCompany: '한울카드',
      cardLast4: '4821',
      expiryMonth: 8,
      expiryYear: 2029,
      linkedToMandate: true,
      createdAt: noon(1),
    });
    mockDb.addPaymentMethod({
      userId,
      cardType: 'CHECK',
      cardLast4: '12**',
      expiryMonth: null,
      expiryYear: null,
      createdAt: noon(13),
    });
    renderPage();

    const [recent, linked, ...rest] = await screen.findAllByRole('listitem');
    expect(rest).toEqual([]);
    expect(recent).toHaveTextContent('목업카드 ···· 12**');
    // PG 가 유효기간을 주지 않았으면 적지 않는다
    expect(recent).toHaveTextContent('체크카드 · 등록 2026.12.13');
    expect(recent).not.toHaveTextContent('결제 권한에 연결됨');
    expect(linked).toHaveTextContent('한울카드 ···· 4821');
    expect(linked).toHaveTextContent('신용카드 · 유효기간 08/29 · 등록 2026.12.01');
    expect(linked).toHaveTextContent('결제 권한에 연결됨');
    expect(screen.getByText('2장')).toBeInTheDocument();
  });

  it('불러오지 못하면 알리고, [다시 시도]로 다시 불러온다', async () => {
    const { userId } = signInMock();
    mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
    // 4xx 는 자동으로 다시 보내지 않는다
    server.use(
      http.get(
        '*/payment-methods',
        () => HttpResponse.json(failure('COMMON400', '잘못된 요청입니다.'), { status: 400 }),
        { once: true },
      ),
    );
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('카드 목록을 불러오지 못했습니다.');
    expect(screen.queryByText('등록된 카드가 없습니다')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    expect(await screen.findByText('목업카드 ···· 4821')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('다른 탭에서 다른 사람으로 로그인하면 앞 사람의 카드를 지우고 새 사람의 카드를 보여 준다', async () => {
    const other = { sub: 'other', email: 'other@example.com', name: '다른 사람' };
    const { userId: otherId } = signInMock(other);
    const { userId } = signInMock();
    mockDb.addPaymentMethod({ userId, cardLast4: '1111' });
    mockDb.addPaymentMethod({ userId: otherId, cardLast4: '2222' });
    const stop = clearOnSignOut(renderPage());
    expect(await screen.findByText('목업카드 ···· 1111')).toBeInTheDocument();

    act(() => void signInMockElsewhere(other));

    expect(screen.queryByText('목업카드 ···· 1111')).not.toBeInTheDocument();
    expect(await screen.findByText('목업카드 ···· 2222')).toBeInTheDocument();
    stop();
  });

  it('같은 사람의 토큰만 바뀌면 보던 목록을 그대로 둔다', async () => {
    const { userId } = signInMock();
    mockDb.addPaymentMethod({ userId, cardLast4: '1111' });
    const stop = clearOnSignOut(renderPage());
    const card = await screen.findByText('목업카드 ···· 1111');

    act(() => session.set({ ...session.get()!, refreshToken: 'next-refresh' }));

    // 화면을 새로 만들지 않았으면 같은 요소가 남아 있다
    expect(screen.getByText('목업카드 ···· 1111')).toBe(card);
    stop();
  });
});
