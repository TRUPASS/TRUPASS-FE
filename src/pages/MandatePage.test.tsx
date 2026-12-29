import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startAuthentication } from '@simplewebauthn/browser';
import { getResponse, http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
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

function renderPage({
  myMandate,
  state,
  search = '?searchId=1&versionNo=1',
}: { myMandate?: Mandate; state?: unknown; search?: string } = {}) {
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
      { path: routes.search, element: <p>새 검색 화면</p> },
    ],
    { initialEntries: [{ pathname: routes.mandate, search, state }] },
  );
  const client = new QueryClient();
  // 다른 화면에서 받아 둔 내 결제 권한
  if (myMandate) client.setQueryData(queryKeys.myMandate, myMandate);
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

const reviewButton = (options?: { timeout: number }) =>
  screen.findByRole('button', { name: '서명할 내용 확인' }, options);
const signButton = () => screen.findByRole('button', { name: '패스키로 서명하고 등록' });
const side = () => within(screen.getByRole('complementary'));

/** 받아 둔 것처럼 넣어 둘 내 결제 권한 */
const MANDATE: Mandate = {
  mandateId: 9,
  mandateNo: 'TP-M-26122109',
  holderName: '여행자',
  paymentMethod: { paymentMethodId: 9, cardCompany: '목업카드', cardLast4: '9999' },
  perPaymentLimit: 2_000_000,
  monthlyLimit: 5_000_000,
  allowFlight: true,
  allowStay: true,
  allowExperience: false,
  termType: 'ONE_YEAR',
  validFrom: '2026-12-21',
  validUntil: '2099-12-20',
  approvalMode: 'PASSKEY_EVERY_PAYMENT',
  status: 'ACTIVE',
  signedAt: '2026-12-21T00:00:00Z',
  revokedAt: null,
  monthlyUsedAmount: 0,
};

/** 이 카드로 결제 권한을 등록해 둔다 (Mock 서버에 바로 넣는다) */
function signedMandate(userId: number, paymentMethodId: number) {
  return mockDb.addMandate(
    {
      userId,
      paymentMethodId,
      termType: 'ONE_YEAR',
      document: {
        holderName: '여행자',
        email: 'traveler@example.com',
        cardCompany: '목업카드',
        cardLast4: '4821',
        perPaymentLimit: 2_000_000,
        monthlyLimit: 5_000_000,
        allowedItems: ['FLIGHT', 'STAY'],
        validFrom: '2026-12-21',
        validUntil: '2099-12-20',
        approvalMode: 'PASSKEY_EVERY_PAYMENT',
      },
      signedPayload: '{}',
    },
    Date.now(),
  );
}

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

  it('등록하는 사이 다른 계정으로 바뀌면 앞 계정의 권한을 받아 둔 값에 쓰지 않는다', async () => {
    const { userId } = ready('4821');
    // 등록은 서버에서 처리하고 응답만 늦게 보낸다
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

    // 응답을 기다리는 사이 다른 계정으로 바뀌고, 그 계정의 값을 받았다
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId: other.userId });
    await act(() => client.resetQueries());
    await waitFor(() => expect(client.getQueryData(queryKeys.myMandate)).toBeNull());
    await waitFor(() =>
      expect(client.getQueryData<PaymentMethodList>(queryKeys.paymentMethods)).toBeDefined(),
    );

    // 등록 뒤에 다시 불러오지 못하면 받아 둔 값이 그대로 남는다
    server.use(
      http.get('*/mandates/me', () => HttpResponse.error()),
      http.get('*/payment-methods', () => HttpResponse.error()),
    );
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(client.getQueryData(queryKeys.myMandate)).toBeNull();
    const list = client.getQueryData<PaymentMethodList>(queryKeys.paymentMethods);
    expect(list?.paymentMethods.map((m) => [m.paymentMethodId, m.linkedToMandate])).toEqual([
      [paymentMethodId, false],
    ]);
    expect(router.state.location.pathname).toBe(routes.mandate);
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
    // (돌아왔을 때는 서버가 아직 첫 등록을 보여 주지 않아 등록 화면이 열린다)
    server.use(
      http.get('*/mandates/me', () => HttpResponse.json(ok({ registered: false, mandate: null })), {
        once: true,
      }),
    );
    await act(() => router.navigate(routes.places));
    await act(() => router.navigate(`${routes.mandate}?searchId=1&versionNo=1`));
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
    expect(client.getQueryData<Mandate>(queryKeys.myMandate)?.paymentMethod.cardLast4).toBe('1111');
  });

  describe('자동 결제 승인 방식', () => {
    const AUTO = { name: /3~7분 뒤 자동 결제/ };

    it('서버가 연 회원에게만 보이고, 기본 선택은 패스키다', async () => {
      ready('4821');
      renderPage();
      expect(await screen.findByRole('radio', AUTO)).not.toBeChecked();
      expect(screen.getByRole('radio', { name: /매 결제마다 패스키/ })).toBeChecked();
      expect(screen.queryByText(/버튼을 누르지 않아도|테스트 결제/)).not.toBeInTheDocument();
    });

    it.each([
      [
        '열지 않음',
        () => HttpResponse.json(ok({ serverTime: '2026-12-25T00:00:00Z', available: false })),
      ],
      ['조회 실패', () => HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 })],
    ])('%s: 보이지 않고 오류도 알리지 않으며, 등록은 그대로 된다', async (_, answer) => {
      ready('4821');
      let answered = false;
      server.use(
        http.get('*/auto-payments/me', () => {
          answered = true;
          return answer();
        }),
      );
      renderPage();
      const user = userEvent.setup();
      await user.click(await reviewButton());
      await signButton();
      await waitFor(() => expect(answered).toBe(true));
      expect(screen.queryByRole('radio', AUTO)).not.toBeInTheDocument();
      expect(screen.queryByText('서버 오류')).not.toBeInTheDocument();
    });

    it('고르면 버튼 없이 결제된다는 것을 알리고, 그 승인 방식으로 서명한다', async () => {
      ready('4821');
      const bodies = captureRequests();
      renderPage();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', AUTO));
      const note = await screen.findByText(/검색할 때 자동 결제를 켠 경우에만/);
      expect(note).toHaveTextContent('버튼을 누르지 않아도 등록한 카드로 결제됩니다.');
      expect(note).toHaveTextContent(
        '3~7분(검색할 때 고릅니다) 안에 화면이나 메일에서 멈출 수 있습니다',
      );
      expect(note).toHaveTextContent('직접 결제할 때는 패스키로 본인을 확인합니다');
      expect(
        screen.getByText(
          '지금은 테스트 결제입니다. 카드에서 돈이 빠지지 않고 실제로 예약되지 않습니다.',
        ),
      ).toBeInTheDocument();

      await user.click(await reviewButton());
      await signButton();
      expect(bodies).toEqual([expect.objectContaining({ approvalMode: 'AUTO_AFTER_NOTICE' })]);
      expect(side().getByText(/3~7분 뒤 자동 결제/)).toBeInTheDocument();
    });

    it('서명하기 전에 자동 결제가 닫히면 받아 둔 증명서를 버리고, 되돌린 승인 방식을 알린다', async () => {
      ready('4821');
      const bodies = captureRequests();
      const { client } = renderPage();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', AUTO));
      await user.click(await reviewButton());
      await signButton();

      server.use(
        http.get('*/auto-payments/me', () =>
          HttpResponse.json(ok({ serverTime: '2026-12-25T00:00:00Z', available: false })),
        ),
      );
      await act(() => client.invalidateQueries({ queryKey: queryKeys.autoPayments }));
      expect(await screen.findByText(/지금은 자동 결제를 고를 수 없어/)).toBeInTheDocument();
      expect(screen.queryByRole('radio', AUTO)).not.toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /매 결제마다 패스키/ })).toBeChecked();

      // 다시 받은 증명서는 되돌린 승인 방식이다
      await user.click(await reviewButton());
      await signButton();
      expect(bodies.map((b) => (b as { approvalMode: string }).approvalMode)).toEqual([
        'AUTO_AFTER_NOTICE',
        'PASSKEY_EVERY_PAYMENT',
      ]);
    });

    it('항공권이나 숙소를 허용하지 않으면 서명할 내용을 묻기 전에 막는다', async () => {
      ready('4821');
      const bodies = captureRequests();
      renderPage();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', AUTO));
      await user.click(screen.getByRole('checkbox', { name: '숙소' }));
      await user.click(await reviewButton());
      expect(
        screen.getByText('자동 결제를 하려면 항공권과 숙소를 모두 허용해야 합니다.'),
      ).toBeInTheDocument();
      expect(bodies).toEqual([]);
    });
  });

  describe('이미 결제 권한이 있을 때', () => {
    /** 패스키 · 카드를 두고 그 카드로 결제 권한을 등록해 둔다 */
    function registered() {
      const { userId, cards } = ready('4821');
      signedMandate(userId, cards[0]!.paymentMethodId);
    }

    it('결제 확인에서 한도 때문에 막혀 왔으면(MANDATE_AGAIN) 건너뛰지 않고 다시 등록하게 한다', async () => {
      const { userId, cards } = ready('4821');
      signedMandate(userId, cards[0]!.paymentMethodId);
      const { router } = renderPage({ state: MANDATE_AGAIN });
      expect(await reviewButton()).toBeInTheDocument();
      expect(screen.getByText(/지금 쓰는 결제 권한을 대신합니다/)).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(routes.mandate);
    });

    it('등록 화면을 건너뛰고 결제 확인으로 간다', async () => {
      registered();
      const { router } = renderPage();
      expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
      // 뒤로 가도 등록 화면으로 돌아오지 않게 주소를 바꿔 간다
      expect(router.state.historyAction).toBe('REPLACE');
    });

    it('받아 둔 값이 있어도 화면을 열 때 다시 물어보고 정한다', async () => {
      ready('4821');
      const { client } = renderPage({ myMandate: MANDATE });
      expect(await reviewButton()).toBeInTheDocument();
      expect(client.getQueryData(queryKeys.myMandate)).toBeNull();
    });

    it('확인하는 동안에는 폼을 그리지 않는다', async () => {
      registered();
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(
        http.get('*/mandates/me', async () => {
          await held;
          return undefined;
        }),
      );
      renderPage();
      expect(await screen.findByText('결제 권한을 확인하는 중입니다')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '서명할 내용 확인' })).not.toBeInTheDocument();
      release();
      expect(await screen.findByText('결제 확인 화면')).toBeInTheDocument();
    });

    it('정한 뒤에 다른 탭에서 등록해도 쓰던 화면을 떠나지 않는다', async () => {
      const { userId, cards } = ready('4821');
      const { client } = renderPage();
      expect(await reviewButton()).toBeInTheDocument();
      signedMandate(userId, cards[0]!.paymentMethodId);
      await act(() => client.invalidateQueries({ queryKey: queryKeys.myMandate }));
      await waitFor(() => expect(client.getQueryData(queryKeys.myMandate)).not.toBeNull());
      expect(screen.getByRole('button', { name: '서명할 내용 확인' })).toBeInTheDocument();
    });

    it('결제할 조합 없이 왔으면 결제 확인 대신 새 검색으로 간다', async () => {
      const { userId, cards } = ready('4821');
      signedMandate(userId, cards[0]!.paymentMethodId);
      const { router } = renderPage({ search: '' });
      expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(routes.search);
    });

    it('받아 둔 권한이 있어도 다시 확인하지 못했으면 건너뛰지 않고 등록하게 둔다', async () => {
      ready('4821');
      server.use(http.get('*/mandates/me', () => HttpResponse.error()));
      const { client } = renderPage({ myMandate: MANDATE });
      expect(await reviewButton({ timeout: 4000 })).toBeEnabled();
      expect(screen.queryByText('결제 확인 화면')).not.toBeInTheDocument();
      // 조회 실패는 받아 둔 값을 지우지 않는다. 그래도 그 값으로 건너뛰지 않는다
      expect(client.getQueryData(queryKeys.myMandate)).toEqual(MANDATE);
    });

    it('확인하지 못했으면 등록할 수 있게 둔다', async () => {
      ready('4821');
      server.use(http.get('*/mandates/me', () => HttpResponse.error()));
      renderPage();
      expect(await reviewButton({ timeout: 4000 })).toBeEnabled();
    });
  });
});
