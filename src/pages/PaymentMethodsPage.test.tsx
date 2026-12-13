import { startAuthentication } from '@simplewebauthn/browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { customerKeyOf } from '@/mocks/fixtures/payment';
import { session } from '@/shared/auth/session';
import { openCardWindow } from '@/shared/lib/toss';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { server } from '@/test/server';
import { PaymentMethodsPage } from './PaymentMethodsPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/shared/lib/toss', () => ({ openCardWindow: vi.fn() }));
vi.mock('@simplewebauthn/browser');

let passkey: ReturnType<typeof installFakePasskey>;
beforeEach(() => {
  passkey = installFakePasskey();
  vi.mocked(openCardWindow).mockReset();
});

/** 결제수단 관리 화면을 앱(router.tsx)처럼 RequireSession 으로 감싸 올린다. search 는 주소의 쿼리 */
function renderPage(search = '') {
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
    { initialEntries: [routes.paymentMethods + search] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return Object.assign(client, { router });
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

describe('카드 등록', () => {
  /** 로그인하고 패스키를 하나 등록해 둔다 */
  function signInWithPasskey() {
    const { userId } = signInMock();
    mockDb.addPasskey({
      userId,
      credentialId: 'cred-1',
      transports: ['internal'],
      backedUp: false,
    });
    return { userId, customerKey: customerKeyOf(userId) };
  }
  /** 등록창을 마치고 돌아온 주소의 쿼리 */
  const returnedWith = (authKey: string, customerKey: string) =>
    `?${new URLSearchParams({ card: 'success', authKey, customerKey }).toString()}`;

  const addButton = () => screen.findByRole('button', { name: '카드 등록' });
  const confirmButton = () => screen.findByRole('button', { name: '본인 확인하고 등록' });

  it('[카드 등록]은 내 고객 키로 등록창을 연다. 돌아올 곳은 이 화면이다', async () => {
    const { customerKey } = signInWithPasskey();
    vi.mocked(openCardWindow).mockReturnValue(new Promise(() => {}));
    renderPage();
    const button = await addButton();
    await waitFor(() => expect(button).toBeEnabled());

    await userEvent.click(button);

    const page = `${location.origin}${routes.paymentMethods}`;
    expect(openCardWindow).toHaveBeenCalledWith(
      { customerKey, successUrl: `${page}?card=success`, failUrl: `${page}?card=fail` },
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('button', { name: '등록창 여는 중' })).toBeDisabled();
    // 본인 확인은 등록창을 열기 전이 아니라 등록 직전에 한다
    expect(passkey.asserted).toBe(0);
  });

  it('등록창을 띄워 둔 채 화면을 떠나면 등록창을 닫는다', async () => {
    signInWithPasskey();
    vi.mocked(openCardWindow).mockReturnValue(new Promise(() => {}));
    const { router } = renderPage();
    const button = await addButton();
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    const signal = vi.mocked(openCardWindow).mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);

    await act(() => router.navigate(routes.login));

    expect(signal?.aborted).toBe(true);
  });

  it('등록창을 닫으면 취소했다고 알리고, 다시 열 수 있다', async () => {
    signInWithPasskey();
    vi.mocked(openCardWindow).mockRejectedValue({ code: 'USER_CANCEL' });
    renderPage();
    const button = await addButton();
    await waitFor(() => expect(button).toBeEnabled());

    await userEvent.click(button);

    expect(await screen.findByText('카드 등록을 취소했습니다.')).toBeInTheDocument();
    expect(await addButton()).toBeEnabled();
  });

  it('패스키가 없으면 등록창을 열 수 없고, 패스키 등록 화면으로 안내한다', async () => {
    signInMock();
    renderPage();

    expect(await screen.findByRole('link', { name: '패스키 등록하러 가기' })).toHaveAttribute(
      'href',
      routes.passkeys,
    );
    expect(await addButton()).toBeDisabled();
  });

  it('패스키를 쓸 수 없는 브라우저면 알리고 등록창을 열지 못하게 한다', async () => {
    installFakePasskey({ supported: false });
    signInWithPasskey();
    renderPage();
    expect(await addButton()).toBeDisabled();
    expect(screen.getByText(/패스키를 지원하지 않습니다/)).toBeInTheDocument();
  });

  it('등록창에서 돌아오면 주소의 키를 지우고, 본인 확인 뒤 카드를 등록해 목록에 보여 준다', async () => {
    const { customerKey } = signInWithPasskey();
    const { router } = renderPage(returnedWith('check_1', customerKey));

    const button = await confirmButton();
    expect(router.state.location.search).toBe('');
    // 클릭하기 전에는 패스키 창을 띄우지 않는다
    expect(passkey.asserted).toBe(0);
    await userEvent.click(button);

    expect(await screen.findByText('카드를 등록했습니다.')).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('체크카드');
    expect(passkey.asserted).toBe(1);
    expect(await addButton()).toBeEnabled();
  });

  /** 지금부터 카드 목록 조회를 실패시킨다. 돌려주는 함수를 부르면 다시 성공한다 */
  function failList() {
    let failing = true;
    server.use(
      http.get('*/payment-methods', () =>
        failing
          ? HttpResponse.json(failure('COMMON400', '잘못된 요청입니다.'), { status: 400 })
          : undefined,
      ),
    );
    return () => {
      failing = false;
    };
  }

  it('등록한 뒤 목록을 다시 불러오지 못해도 등록한 카드를 보여 준다', async () => {
    const { customerKey } = signInWithPasskey();
    renderPage(returnedWith('check_1', customerKey));
    expect(await screen.findByText('등록된 카드가 없습니다')).toBeInTheDocument();
    const recover = failList();

    await userEvent.click(await confirmButton());

    expect(await screen.findByText('카드를 등록했습니다.')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '최신 카드 목록을 불러오지 못했습니다',
    );
    expect(screen.getByRole('listitem')).toHaveTextContent('체크카드');
    expect(screen.queryByText('등록된 카드가 없습니다')).not.toBeInTheDocument();

    recover();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('등록 결과도 새 목록도 받지 못하면 카드가 없다고 하지 않고, 목록을 다시 불러올 수 있게 한다', async () => {
    const { userId, customerKey } = signInWithPasskey();
    renderPage(returnedWith('a', customerKey));
    expect(await screen.findByText('등록된 카드가 없습니다')).toBeInTheDocument();
    const recover = failList();
    // 서버에는 등록됐지만 응답이 오지 않았다
    server.use(
      http.post('*/payment-methods', () => {
        mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
        return HttpResponse.error();
      }),
    );

    await userEvent.click(await confirmButton());

    expect(await screen.findByText(/카드가 등록됐는지 확인하지 못했습니다/)).toBeInTheDocument();
    expect(await screen.findByText(/최신 카드 목록을 불러오지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByText('등록된 카드가 없습니다')).not.toBeInTheDocument();

    recover();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('목업카드 ···· 4821')).toBeInTheDocument();
  });

  it('패스키 창을 닫아도 받은 값이 남아 있어 바로 다시 등록할 수 있다', async () => {
    const { customerKey } = signInWithPasskey();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    renderPage(returnedWith('a', customerKey));

    await userEvent.click(await confirmButton());
    expect(await screen.findByText('취소했습니다.')).toBeInTheDocument();
    await userEvent.click(await confirmButton());

    expect(await screen.findByText('카드를 등록했습니다.')).toBeInTheDocument();
  });

  it('등록이 거절되면 이유를 알리고 [카드 등록]부터 다시 하게 한다', async () => {
    const { customerKey } = signInWithPasskey();
    renderPage(returnedWith('fail_1', customerKey));

    await userEvent.click(await confirmButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('카드 등록이 승인되지 않았습니다');
    expect(await addButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: '본인 확인하고 등록' })).not.toBeInTheDocument();
  });

  it('등록창이 실패로 끝나면 코드로 이유를 알리고, 주소에 실려 온 문장은 보여 주지 않는다', async () => {
    signInWithPasskey();
    const { router } = renderPage('?card=fail&code=REJECT_CARD_COMPANY&message=주소의문장');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '카드사에서 카드 등록을 거절했습니다',
    );
    expect(screen.queryByText(/주소의문장/)).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });
});
