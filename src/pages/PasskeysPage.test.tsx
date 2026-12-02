import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startAuthentication } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clearOnSignOut } from '@/app/clearOnSignOut';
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
