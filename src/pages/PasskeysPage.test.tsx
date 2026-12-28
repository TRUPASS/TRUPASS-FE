import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { AppProviders } from '@/app/providers';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { RELOGIN_MESSAGE, UNSUPPORTED_MESSAGE } from '@/features/passkey/messages';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { passkeyError } from '@/mocks/fixtures/passkey';
import { session } from '@/shared/auth/session';
import { ceremonyError, installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { PasskeysPage } from './PasskeysPage';
import { PaymentMethodsPage } from './PaymentMethodsPage';

vi.mock('@simplewebauthn/browser');
vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

let passkey: FakePasskey;
beforeEach(() => {
  passkey = installFakePasskey();
});

/** 패스키 관리 화면을 앱(router.tsx)처럼 RequireSession 으로 감싸 올린다. 로그인 화면 · 랜딩은 글자 하나로 대신한다 */
function renderPasskeys() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: routes.passkeys,
        element: (
          <RequireSession>
            <PasskeysPage />
          </RequireSession>
        ),
      },
      { path: routes.login, element: <p>로그인 화면</p> },
      { path: routes.landing, element: <p>랜딩</p> },
    ],
    { initialEntries: [routes.passkeys] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  onTestFinished(clearOnSignOut(client));
  return router;
}

/** 로그인하고, 그 사람의 패스키를 n개(cred-1 …) 넣어 둔다 */
function signInWithPasskeys(n: number) {
  const user = signInMock();
  for (let i = 1; i <= n; i += 1) {
    mockDb.addPasskey({
      userId: user.userId,
      credentialId: `cred-${i}`,
      transports: ['internal'],
      backedUp: false,
    });
  }
  return user;
}

/** 목록에 보이는 패스키 줄 */
const rows = () => screen.queryAllByText(/^등록 \d{4}\.\d{2}\.\d{2} \d{2}:\d{2} · /);
const button = (name: string) => screen.getByRole('button', { name });

describe('패스키 관리', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', () => {
    renderPasskeys();
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  it('패스키가 없으면 [패스키 등록] 한 번으로 등록하고 목록에 보여 준다', async () => {
    const user = signInWithPasskeys(0);
    passkey.next = { id: 'cred-1', backedUp: true };
    renderPasskeys();

    expect(await screen.findByText('등록된 패스키가 없습니다')).toBeInTheDocument();
    expect(screen.getByText('0 / 10개')).toBeInTheDocument();
    await userEvent.click(button('패스키 등록'));

    expect(await screen.findByRole('status')).toHaveTextContent('패스키를 등록했습니다.');
    expect(passkey).toMatchObject({ created: 1, asserted: 0 });
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
    expect(
      screen.getByText(/^등록 \d{4}\.\d{2}\.\d{2} \d{2}:\d{2} · 사용 전$/),
    ).toBeInTheDocument();
    expect(screen.getByText('이 기기 또는 동기화된 패스키')).toBeInTheDocument();
    expect(screen.getByText('동기화됨')).toBeInTheDocument();
    expect(screen.getByText('1 / 10개')).toBeInTheDocument();
    expect(screen.queryByText('등록된 패스키가 없습니다')).not.toBeInTheDocument();
  });

  it('빈 목록이 낡았으면(그사이 다른 기기에서 등록) [패스키 등록]이 거절된 뒤 목록을 다시 불러와 추가 흐름으로 바뀐다', async () => {
    const user = signInWithPasskeys(0);
    renderPasskeys();
    expect(await screen.findByText('등록된 패스키가 없습니다')).toBeInTheDocument();

    // 화면이 떠 있는 동안 다른 탭 · 기기에서 패스키를 등록했다
    mockDb.addPasskey({
      userId: user.userId,
      credentialId: 'cred-elsewhere',
      transports: ['hybrid'],
      backedUp: false,
    });
    await userEvent.click(button('패스키 등록'));

    // 서버는 헤더 없는 등록을 PASSKEY403_2 로 거절한다. 패스키 창은 띄우지 않았다
    expect(await screen.findByRole('alert')).toHaveTextContent('본인 확인이 필요합니다.');
    expect(passkey).toMatchObject({ created: 0, asserted: 0 });
    // 목록을 다시 불러와, 다음에는 기존 패스키로 본인을 확인하는 [패스키 추가]로 진행한다
    expect(await screen.findByRole('button', { name: '패스키 추가' })).toBeEnabled();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText('등록된 패스키가 없습니다')).not.toBeInTheDocument();
  });

  it('[삭제] → [삭제 확인]을 누르면 패스키로 본인을 확인한 뒤 지운다', async () => {
    const user = signInWithPasskeys(1);
    renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
    // 한 번 더 묻는다. 아직 패스키 창은 뜨지 않았다
    expect(passkey.asserted).toBe(0);
    await userEvent.click(button('삭제 확인'));

    expect(await screen.findByRole('status')).toHaveTextContent('패스키를 삭제했습니다.');
    expect(passkey.asserted).toBe(1);
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(0);
    expect(screen.getByText('등록된 패스키가 없습니다')).toBeInTheDocument();
  });

  it('삭제를 묻는 중에 [취소]를 누르면 아무것도 하지 않는다', async () => {
    signInWithPasskeys(1);
    renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
    await userEvent.click(button('취소'));

    expect(button('삭제')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '삭제 확인' })).not.toBeInTheDocument();
    expect(passkey.asserted).toBe(0);
  });

  it('패스키 창을 닫으면 "취소했습니다."라고 알리고 목록은 그대로 둔다', async () => {
    const user = signInWithPasskeys(1);
    renderPasskeys();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));

    await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
    await userEvent.click(button('삭제 확인'));

    // 에러가 아니라 알림이다
    expect(await screen.findByRole('status')).toHaveTextContent('취소했습니다.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
    expect(button('삭제')).toBeEnabled();
  });

  it('방금 등록한 패스키로 먼저 등록한 패스키를 지우려 하면 안내하고 목록은 그대로 둔다 (PASSKEY403_5)', async () => {
    const user = signInWithPasskeys(2);
    renderPasskeys();

    await waitFor(() => expect(rows()).toHaveLength(2));
    passkey.use = 'cred-2';
    await userEvent.click(screen.getAllByRole('button', { name: '삭제' })[0]!);
    await userEvent.click(button('삭제 확인'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '최근에 등록한 패스키로는 다른 패스키를 삭제할 수 없습니다. 먼저 등록한 패스키로 확인해 주세요.',
    );
    expect(rows()).toHaveLength(2);
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(2);
  });

  it('방금 로그인한 상태가 아니면(PASSKEY403_4) 다시 로그인하도록 안내하고, 로그인 화면에 돌아올 경로를 붙여 보낸다', async () => {
    const { status, message } = passkeyError('PASSKEY403_4');
    server.use(
      http.post('*/passkeys/registration/options', () =>
        HttpResponse.json(failure('PASSKEY403_4', message), { status }),
      ),
    );
    signInWithPasskeys(0);
    const router = renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '패스키 등록' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(RELOGIN_MESSAGE);
    // 패스키 창은 띄우지 않았다
    expect(passkey.created).toBe(0);
    await userEvent.click(button('다시 로그인'));

    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    await waitFor(() =>
      expect(router.state.location.pathname + router.state.location.search).toBe(
        '/login?returnTo=%2Faccount%2Fpasskeys',
      ),
    );
    expect(session.get()).toBeNull();
  });

  it('패스키를 지원하지 않는 브라우저에서는 안내하고 버튼을 막는다', async () => {
    passkey = installFakePasskey({ supported: false });
    signInWithPasskeys(1);
    renderPasskeys();

    expect(await screen.findByRole('button', { name: '삭제' })).toBeDisabled();
    expect(screen.getByText(UNSUPPORTED_MESSAGE)).toBeInTheDocument();
    expect(button('패스키 추가')).toBeDisabled();
  });

  it('추가는 두 단계다: [패스키 추가]는 본인 확인만 하고, [새 패스키 만들기]에서 생성 창을 띄운다', async () => {
    const user = signInWithPasskeys(1);
    renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '패스키 추가' }));

    // 클릭 한 번에 패스키 창은 하나만 뜬다
    expect(
      await screen.findByText('본인 확인을 마쳤습니다. 새 패스키를 만들어 주세요.'),
    ).toBeInTheDocument();
    expect(passkey).toMatchObject({ asserted: 1, created: 0 });
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);

    passkey.next = { id: 'cred-2' };
    await userEvent.click(button('새 패스키 만들기'));

    expect(await screen.findByRole('status')).toHaveTextContent('패스키를 등록했습니다.');
    expect(passkey).toMatchObject({ asserted: 1, created: 1 });
    expect(rows()).toHaveLength(2);
    expect(screen.getByText('2 / 10개')).toBeInTheDocument();
    expect(button('패스키 추가')).toBeEnabled();
  });
});

const LAST_PASSKEY =
  '마지막 패스키입니다. 지운 뒤 패스키를 새로 등록하면, 등록한 카드가 삭제되고 결제 권한이 폐기됩니다.';

describe('마지막 패스키를 지우기 전의 안내', () => {
  it('하나 남은 패스키면 [삭제 확인]과 함께 보여 준다', async () => {
    signInWithPasskeys(1);
    renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
    expect(screen.getByText(LAST_PASSKEY)).toBeInTheDocument();
    // 스크린리더도 [삭제 확인]에서 함께 읽는다
    expect(button('삭제 확인')).toHaveAccessibleDescription(LAST_PASSKEY);

    await userEvent.click(button('취소'));
    expect(screen.queryByText(LAST_PASSKEY)).toBeNull();
  });

  it('패스키가 더 있으면 보여 주지 않는다. 하나를 지워 마지막 하나가 되면 보여 준다', async () => {
    signInWithPasskeys(2);
    renderPasskeys();

    await waitFor(() => expect(rows()).toHaveLength(2));
    await userEvent.click(screen.getAllByRole('button', { name: '삭제' })[1]!);
    expect(button('삭제 확인')).not.toHaveAccessibleDescription();
    expect(screen.queryByText(LAST_PASSKEY)).toBeNull();
    await userEvent.click(button('삭제 확인'));

    expect(await screen.findByText('패스키를 삭제했습니다.')).toBeInTheDocument();
    await userEvent.click(button('삭제'));
    expect(screen.getByText(LAST_PASSKEY)).toBeInTheDocument();
  });
});

const OLD_CARDS =
  '예전에 등록한 카드가 있으면, 패스키를 새로 등록할 때 카드가 삭제되고 결제 권한이 폐기됩니다.';

describe('패스키를 새로 등록하기 전의 안내', () => {
  it('패스키가 없으면 [패스키 등록]과 함께 보여 주고, 등록하면 없앤다. 카드가 있는지는 묻지 않는다', async () => {
    signInWithPasskeys(0);
    const asked: string[] = [];
    const listen = ({ request }: { request: Request }) => {
      asked.push(new URL(request.url).pathname);
    };
    server.events.on('request:start', listen);
    onTestFinished(() => {
      server.events.removeListener('request:start', listen);
    });
    renderPasskeys();

    const register = await screen.findByRole('button', { name: '패스키 등록' });
    expect(screen.getByText(OLD_CARDS)).toBeInTheDocument();
    // 스크린리더도 [패스키 등록]에서 함께 읽는다
    expect(register).toHaveAccessibleDescription(OLD_CARDS);
    expect(asked.filter((path) => path.includes('payment-methods'))).toEqual([]);

    await userEvent.click(register);
    expect(await screen.findByText('패스키를 등록했습니다.')).toBeInTheDocument();
    expect(screen.queryByText(OLD_CARDS)).toBeNull();
  });

  it('패스키가 있으면 보여 주지 않는다. 마지막 하나를 지우면 보여 준다', async () => {
    signInWithPasskeys(1);
    renderPasskeys();

    await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
    expect(screen.queryByText(OLD_CARDS)).toBeNull();
    await userEvent.click(button('삭제 확인'));

    expect(await screen.findByText('패스키를 삭제했습니다.')).toBeInTheDocument();
    expect(screen.getByText(OLD_CARDS)).toBeInTheDocument();
  });

  it('패스키가 없는지 아직 모르면(불러오는 중 · 실패) 보여 주지 않는다', async () => {
    signInWithPasskeys(0);
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(
        '*/passkeys',
        async () => {
          await waiting;
          return HttpResponse.json(failure('COMMON400', '오류'), { status: 400 });
        },
        { once: true },
      ),
    );
    renderPasskeys();

    expect(await screen.findByText('패스키를 불러오는 중입니다')).toBeInTheDocument();
    expect(screen.queryByText(OLD_CARDS)).toBeNull();
    answer();
    expect(await screen.findByText('패스키 목록을 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.queryByText(OLD_CARDS)).toBeNull();

    await userEvent.click(button('다시 시도'));
    expect(await screen.findByText(OLD_CARDS)).toBeInTheDocument();
  });
});

describe('새 패스키와 예전 카드', () => {
  /** 카드 화면에서 시작한다. 받아 둔 값을 앱처럼 30초 동안 쓰고, 돌려준 함수로 새로고침 없이 화면을 옮긴다 */
  function openCards() {
    const router = createMemoryRouter(
      [
        { path: routes.paymentMethods, Component: PaymentMethodsPage },
        { path: routes.passkeys, Component: PasskeysPage },
      ],
      { initialEntries: [routes.paymentMethods] },
    );
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    return (to: string) => act(() => router.navigate(to));
  }
  const card = (last4: string) => screen.queryByText(`목업카드 ···· ${last4}`);
  const press = async (name: string) =>
    userEvent.click(await screen.findByRole('button', { name }));

  it('마지막 패스키를 지우고 새로 등록하면, 새로고침하지 않고 돌아온 카드 화면에 지워진 카드가 없다', async () => {
    const { userId } = signInWithPasskeys(1);
    mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
    const go = openCards();
    expect(await screen.findByText('목업카드 ···· 4821')).toBeInTheDocument();

    await go(routes.passkeys);
    await press('삭제');
    await press('삭제 확인');
    // 카드는 패스키를 지울 때가 아니라 새로 등록할 때 없어진다
    expect(await screen.findByText('패스키를 삭제했습니다.')).toBeInTheDocument();
    expect(mockDb.paymentMethodsOf(userId)).toHaveLength(1);
    passkey.next = { id: 'cred-new' };
    await press('패스키 등록');
    expect(await screen.findByText('패스키를 등록했습니다.')).toBeInTheDocument();
    expect(mockDb.paymentMethodsOf(userId)).toHaveLength(0);

    await go(routes.paymentMethods);
    // 다시 읽는 동안에도 앞서 받은 카드를 보여 주지 않는다
    expect(card('4821')).toBeNull();
    expect(await screen.findByText('등록된 카드가 없습니다')).toBeInTheDocument();
  });

  it.each([
    ['PAYMENT502_1', 502],
    ['PAYMENT504_1', 504],
  ])(
    '예전 카드를 지우지 못하면(%s) 등록하지 않았다고 알리고, 그사이 지워진 카드도 다시 읽는다',
    async (code, status) => {
      const { userId } = signInWithPasskeys(0);
      const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '1111' });
      mockDb.addPaymentMethod({ userId, cardLast4: '2222' });
      let started = 0;
      server.use(
        http.post('*/passkeys/registration/options', () => {
          started += 1;
        }),
        // 한 장은 지우고 다음 장에서 실패했다
        http.post(
          '*/passkeys/registration/verify',
          () => {
            mockDb.deletePaymentMethod(paymentMethodId);
            return HttpResponse.json(failure(code, '결제사 문구'), { status });
          },
          { once: true },
        ),
      );
      const go = openCards();
      expect(await screen.findByText('목업카드 ···· 1111')).toBeInTheDocument();

      await go(routes.passkeys);
      await press('패스키 등록');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /^예전에 등록한 카드를 지우지 못해 패스키를 등록하지 않았습니다\. 잠시 뒤 다시 등록해 주세요\.$/,
      );
      expect(screen.getByText('0 / 10개')).toBeInTheDocument();
      await go(routes.paymentMethods);
      await waitFor(() => expect(card('1111')).toBeNull());
      expect(card('2222')).toBeInTheDocument();

      // 다시 누르면 등록 시작부터 새로 한다
      await go(routes.passkeys);
      await press('패스키 등록');
      expect(await screen.findByText('패스키를 등록했습니다.')).toBeInTheDocument();
      expect({ started, created: passkey.created }).toEqual({ started: 2, created: 2 });
      expect(mockDb.paymentMethodsOf(userId)).toHaveLength(0);
    },
  );

  it('첫 등록에서 패스키 창만 닫았으면 바뀐 것이 없으므로 다시 읽지 않는다', async () => {
    signInWithPasskeys(0);
    let read = 0;
    server.use(
      http.get('*/passkeys', () => {
        read += 1;
      }),
    );
    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    renderPasskeys();

    await press('패스키 등록');

    expect(await screen.findByRole('status')).toHaveTextContent('취소했습니다.');
    expect(button('패스키 등록')).toBeEnabled();
    expect(read).toBe(1);
  });

  it('패스키가 이미 있을 때 하나 더 등록하면 카드는 그대로다', async () => {
    const { userId } = signInWithPasskeys(1);
    mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
    const go = openCards();
    expect(await screen.findByText('목업카드 ···· 4821')).toBeInTheDocument();

    await go(routes.passkeys);
    await press('패스키 추가');
    passkey.next = { id: 'cred-new' };
    await press('새 패스키 만들기');
    expect(await screen.findByText('패스키를 등록했습니다.')).toBeInTheDocument();
    expect(mockDb.passkeysOf(userId)).toHaveLength(2);
    expect(mockDb.paymentMethodsOf(userId)).toHaveLength(1);

    await go(routes.paymentMethods);
    expect(card('4821')).toBeInTheDocument();
  });
});
