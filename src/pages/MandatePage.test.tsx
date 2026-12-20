import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startAuthentication } from '@simplewebauthn/browser';
import { getResponse, http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { handlers } from '@/mocks/handlers';
import type { Mandate } from '@/shared/api/mandate';
import type { PaymentMethodList } from '@/shared/api/paymentMethod';
import { queryKeys } from '@/shared/api/queries/keys';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { MandatePage } from './MandatePage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');

beforeEach(() => {
  installFakePasskey();
});

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        path: routes.mandate,
        element: (
          <RequireSession>
            <MandatePage />
          </RequireSession>
        ),
      },
      { path: routes.login, element: <p>로그인 화면</p> },
      { path: routes.checkout, element: <p>결제 확인 화면</p> },
      { path: routes.places, element: <p>장소 화면</p> },
    ],
    { initialEntries: [routes.mandate] },
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client };
}

/** 로그인하고 패스키와 카드(끝 4자리)를 등록해 둔다 */
function ready(...cards: string[]) {
  const { userId } = signInMock();
  const { passkeyId } = mockDb.addPasskey({
    userId,
    credentialId: 'cred-1',
    transports: ['internal'],
    backedUp: false,
  });
  const added = cards.map((cardLast4) => mockDb.addPaymentMethod({ userId, cardLast4 }));
  return { userId, passkeyId, cards: added };
}

const reviewButton = () => screen.findByRole('button', { name: '서명할 내용 확인' });
const signButton = () => screen.findByRole('button', { name: '패스키로 서명하고 등록' });
const side = () => within(screen.getByRole('complementary'));

/** 서명 준비 요청의 본문을 모은다 */
function captureRequests() {
  const bodies: unknown[] = [];
  server.use(
    http.post('*/mandates/signing-options', async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

describe('결제 권한 등록', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', () => {
    renderPage();
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  it('서버가 만든 권한 증명서를 보여 준 뒤에야 서명할 수 있다', async () => {
    ready('4821');
    renderPage();
    const button = await reviewButton();
    expect(side().getByText('미리보기')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /서명하고 등록/ })).not.toBeInTheDocument();

    // 폼에 적은 값이 아니라 서버가 준 값을 보여 주는지 보려고, 서버가 카드사 이름을 다르게 주게 한다
    const card = mockDb.paymentMethodsOf(1)[0] ?? null;
    if (card) card.cardCompany = '서버카드';
    await userEvent.click(button);

    expect(await signButton()).toBeInTheDocument();
    expect(side().getByText('권한 증명서')).toBeInTheDocument();
    expect(side().getByText('서버카드 ···· 4821')).toBeInTheDocument();
    expect(side().getByText('2,000,000원')).toBeInTheDocument();
    expect(side().getByText('항공권, 숙소')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '서명할 내용' })).toHaveFocus();
    // 확인하는 동안에는 폼을 고칠 수 없다
    expect(screen.getByLabelText('1회 결제 한도')).toBeDisabled();
  });

  it('[내용 수정]을 누르면 다시 고칠 수 있고, 고친 값으로 새 증명서를 받는다', async () => {
    ready('4821');
    const bodies = captureRequests();
    renderPage();
    await userEvent.click(await reviewButton());
    await userEvent.click(await screen.findByRole('button', { name: '내용 수정' }));
    expect(screen.queryByRole('button', { name: /서명하고 등록/ })).not.toBeInTheDocument();

    const per = screen.getByLabelText('1회 결제 한도');
    await userEvent.clear(per);
    await userEvent.type(per, '300000');
    await userEvent.click(screen.getByRole('checkbox', { name: '체험 · 입장권' }));
    await userEvent.click(screen.getByRole('radio', { name: '6개월' }));
    expect(per).toHaveValue('300,000');
    await userEvent.click(await reviewButton());

    await signButton();
    expect(side().getByText('300,000원')).toBeInTheDocument();
    expect(bodies[1]).toMatchObject({
      perPaymentLimit: 300_000,
      allowExperience: true,
      termType: 'SIX_MONTHS',
    });
  });

  it('최근 등록한 카드를 먼저 고르고, [변경]으로 다른 카드를 고를 수 있다', async () => {
    const { cards } = ready('1111', '2222');
    const bodies = captureRequests();
    renderPage();
    await reviewButton();
    expect(side().getByText('목업카드 ···· 2222')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '결제수단 변경' }));
    await userEvent.click(screen.getByRole('radio', { name: /1111/ }));
    expect(side().getByText('목업카드 ···· 1111')).toBeInTheDocument();
    await userEvent.click(await reviewButton());

    await signButton();
    expect(bodies).toMatchObject([{ paymentMethodId: cards[0]?.paymentMethodId }]);
  });

  it('값이 잘못됐으면 보내지 않고 칸에 이유를 적으며, 고치면 지운다', async () => {
    ready('4821');
    const bodies = captureRequests();
    renderPage();
    const button = await reviewButton();
    const month = screen.getByLabelText('월 누적 한도');
    await userEvent.clear(month);
    await userEvent.type(month, '1000');
    const error = '월 누적 한도는 1회 결제 한도 이상이어야 합니다.';
    expect(screen.queryByText(error)).not.toBeInTheDocument();

    await userEvent.click(button);
    expect(screen.getByText(error)).toBeInTheDocument();
    expect(month).toHaveFocus();
    expect(month).toHaveAccessibleDescription(error);
    expect(bodies).toEqual([]);

    await userEvent.clear(month);
    await userEvent.type(month, '5000000');
    expect(screen.queryByText(error)).not.toBeInTheDocument();
  });

  it('유효기간을 직접 정하려면 날짜를 적어야 한다', async () => {
    ready('4821');
    renderPage();
    const button = await reviewButton();
    await userEvent.click(screen.getByRole('radio', { name: '직접 입력' }));
    await userEvent.click(button);
    expect(screen.getByText('유효기간이 끝나는 날짜를 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByLabelText('유효기간이 끝나는 날짜')).toHaveFocus();
  });

  it('카드가 없으면 카드 등록으로 안내한다', async () => {
    ready();
    renderPage();
    expect(await screen.findByRole('link', { name: '카드 등록하러 가기' })).toHaveAttribute(
      'href',
      routes.paymentMethods,
    );
    expect(screen.queryByRole('button', { name: '서명할 내용 확인' })).not.toBeInTheDocument();
  });

  it('패스키가 없으면 패스키 등록으로 안내하고 진행을 막는다', async () => {
    const { userId } = signInMock();
    mockDb.addPaymentMethod({ userId });
    renderPage();
    expect(await screen.findByRole('link', { name: '패스키 등록하러 가기' })).toHaveAttribute(
      'href',
      routes.passkeys,
    );
    expect(await reviewButton()).toBeDisabled();
  });

  it('패스키를 지원하지 않는 브라우저면 알리고 진행을 막는다', async () => {
    installFakePasskey({ supported: false });
    ready('4821');
    renderPage();
    expect(await screen.findByText(/패스키를 지원하지 않습니다/)).toBeInTheDocument();
    expect(await reviewButton()).toBeDisabled();
  });

  it('그사이 카드가 삭제됐으면 알리고 남은 카드로 다시 진행하게 한다', async () => {
    const { cards } = ready('1111', '2222');
    renderPage();
    const button = await reviewButton();
    mockDb.deletePaymentMethod(cards[1]?.paymentMethodId ?? 0);

    await userEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent('선택한 카드를 찾을 수 없습니다');
    await waitFor(() => expect(side().getByText('목업카드 ···· 1111')).toBeInTheDocument());
    await userEvent.click(await reviewButton());
    expect(await signButton()).toBeInTheDocument();
  });

  it('카드를 불러오지 못하면 다시 시도할 수 있다', async () => {
    ready('4821');
    let failing = true;
    server.use(
      http.get('*/payment-methods', () =>
        failing
          ? HttpResponse.json(failure('COMMON400', '잘못된 요청입니다.'), { status: 400 })
          : undefined,
      ),
    );
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('카드를 불러오지 못했습니다');
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await reviewButton()).toBeEnabled();
  });

  it('패스키로 서명하면 결제 권한을 등록하고 결제 확인으로 넘어간다', async () => {
    const { userId, cards } = ready('1111', '2222');
    const { client } = renderPage();
    await userEvent.click(await reviewButton());
    // 등록한 뒤 목록을 다시 불러오지 못해도 연결된 카드가 맞게 보여야 한다
    server.use(http.get('*/payment-methods', () => HttpResponse.error()));
    await userEvent.click(await signButton());

    expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
    expect(mockDb.mandatesOf(userId)).toMatchObject([
      { status: 'ACTIVE', paymentMethodId: cards[1]?.paymentMethodId },
    ]);
    expect(client.getQueryData<Mandate>(queryKeys.myMandate)).toMatchObject({
      paymentMethod: { paymentMethodId: cards[1]?.paymentMethodId },
      status: 'ACTIVE',
    });
    const list = client.getQueryData<PaymentMethodList>(queryKeys.paymentMethods);
    expect(list?.paymentMethods.map((m) => [m.cardLast4, m.linkedToMandate])).toEqual([
      ['2222', true],
      ['1111', false],
    ]);
  });

  it('패스키 창을 닫으면 등록하지 않고, 같은 증명서에 다시 서명할 수 있다', async () => {
    const { userId } = ready('4821');
    const bodies = captureRequests();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    renderPage();
    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('취소했습니다.');
    expect(mockDb.mandatesOf(userId)).toEqual([]);

    await userEvent.click(await signButton());
    expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
    expect(bodies).toHaveLength(1);
  });

  it('취소가 아닌 이유로 패스키 서명에 실패하면 서명할 내용 확인부터 다시 하게 한다', async () => {
    const { userId } = ready('4821');
    const bodies = captureRequests();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('SecurityError'));
    renderPage();
    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mockDb.mandatesOf(userId)).toEqual([]);
    expect(
      screen.queryByRole('button', { name: '패스키로 서명하고 등록' }),
    ).not.toBeInTheDocument();
    expect(side().getByText('미리보기')).toBeInTheDocument();

    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());
    expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
    expect(bodies).toHaveLength(2);
  });

  it('서명 요청이 만료됐으면 알리고, 적은 값 그대로 서명할 내용 확인부터 다시 하게 한다', async () => {
    const { userId } = ready('4821');
    renderPage();
    const per = await screen.findByLabelText('1회 결제 한도');
    await userEvent.clear(per);
    await userEvent.type(per, '300000');
    await userEvent.click(await reviewButton());
    const button = await signButton();
    mockDb.takeSigningRequest(userId);
    await userEvent.click(button);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('서명할 수 있는 시간이 지났습니다');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(side().getByText('미리보기')).toBeInTheDocument();
    expect(screen.getByLabelText('1회 결제 한도')).toHaveValue('300,000');

    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());
    expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
    expect(mockDb.mandatesOf(userId)).toMatchObject([{ document: { perPaymentLimit: 300_000 } }]);
  });

  it('등록하는 동안에는 다시 누르거나 고칠 수 없고, 화면을 떠나면 결제 확인으로 데려가지 않는다', async () => {
    const { userId } = ready('4821');
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post('*/mandates', async () => {
        await held;
        return undefined;
      }),
    );
    const { router } = renderPage();
    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());

    expect(await screen.findByRole('button', { name: '서명 확인 중' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '내용 수정' })).toBeDisabled();

    await act(() => router.navigate(routes.places));
    release();
    await waitFor(() => expect(mockDb.mandatesOf(userId)).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByText('장소 화면')).toBeInTheDocument();
  });

  it('먼저 등록한 권한의 응답이 늦게 와도 카드 연결은 마지막에 등록한 카드를 따른다', async () => {
    const { userId, cards } = ready('1111', '2222');
    // 첫 등록(2222)은 서버에서 처리하고 응답만 늦게 보낸다
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(
        '*/mandates',
        async ({ request }) => {
          const response = await getResponse(handlers, request);
          await held;
          return response;
        },
        { once: true },
      ),
    );
    const { router, client } = renderPage();
    await userEvent.click(await reviewButton());
    await userEvent.click(await signButton());
    await waitFor(() => expect(mockDb.mandatesOf(userId)).toHaveLength(1));

    // 응답을 기다리다 화면을 떠났다가 돌아와 다른 카드(1111)로 다시 등록한다
    await act(() => router.navigate(routes.places));
    await act(() => router.navigate(routes.mandate));
    await userEvent.click(await screen.findByRole('button', { name: '결제수단 변경' }));
    await userEvent.click(screen.getByRole('radio', { name: /1111/ }));
    await userEvent.click(await reviewButton());
    // 늦게 온 응답 뒤에 목록을 다시 불러오지 못하면 받아 둔 목록이 그대로 남는다
    server.use(http.get('*/payment-methods', () => HttpResponse.error()));
    await userEvent.click(await signButton());
    expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();

    release();
    await waitFor(() =>
      expect(mockDb.mandatesOf(userId)[0]?.paymentMethodId).toBe(cards[0]?.paymentMethodId),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    const list = client.getQueryData<PaymentMethodList>(queryKeys.paymentMethods);
    expect(list?.paymentMethods.map((m) => [m.cardLast4, m.linkedToMandate])).toEqual([
      ['2222', false],
      ['1111', true],
    ]);
  });
});
