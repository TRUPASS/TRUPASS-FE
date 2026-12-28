import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startRegistration } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { passkeyError, RESETS_PER_DAY, type PasskeyErrorCode } from '@/mocks/fixtures/passkey';
import { queryKeys } from '@/shared/api/queries/keys';
import { nextAsk } from '@/shared/api/queries/passkeyReset';
import { session } from '@/shared/auth/session';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { PasskeysPage } from './PasskeysPage';

vi.mock('@simplewebauthn/browser');
vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ASK = '패스키를 모두 잃어버렸나요?';

beforeEach(() => {
  installFakePasskey();
});

/** 패스키 하나와 카드 하나를 가진 사람으로 로그인한다. waited 를 주면 그만큼 전부터 끝낼 수 있던 초기화 요청을 둔다 */
function signIn({ passkeys = 1, waited }: { passkeys?: number; waited?: number } = {}) {
  const user = signInMock();
  const { userId } = user;
  for (let i = 1; i <= passkeys; i += 1) {
    mockDb.addPasskey({
      userId,
      credentialId: `cred-${i}`,
      transports: ['internal'],
      backedUp: false,
    });
  }
  mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
  if (waited !== undefined) {
    const availableAt = Date.now() - waited;
    mockDb.addPasskeyReset({
      userId,
      requestedAt: availableAt - 3 * DAY,
      availableAt,
      expiresAt: availableAt + 7 * DAY,
    });
  }
  return user;
}

function openPasskeys() {
  const client = newQueryClient();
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
    ],
    { initialEntries: [routes.passkeys] },
  );
  renderWithQuery(<RouterProvider router={router} />, client);
  onTestFinished(clearOnSignOut(client));
  return { client, router };
}

const panel = () => screen.findByRole('region', { name: '패스키 초기화' });
const click = async (name: string) =>
  userEvent.click(await within(await panel()).findByRole('button', { name }));
const agree = async () => userEvent.click(within(await panel()).getByRole('checkbox'));
/** 요청까지 한 번에 */
async function ask() {
  await click(ASK);
  await agree();
  await click('초기화 요청');
}
const refuse = (path: string, body: object, status: number) =>
  server.use(http.post(`*/passkeys/reset${path}`, () => HttpResponse.json(body, { status })));

const refuseWith = (path: string, code: PasskeyErrorCode) => {
  const { status, message } = passkeyError(code);
  refuse(path, failure(code, message), status);
};

describe('패스키 초기화', () => {
  it('기다리는 시간과 사라지는 것을 알리고, 확인해야 요청할 수 있다', async () => {
    signIn();
    openPasskeys();
    await click(ASK);
    const box = await panel();
    expect(box).toHaveTextContent('72시간을 기다린 뒤');
    expect(box).toHaveTextContent('등록한 패스키와 카드가 모두 지워지고 결제 권한이 폐기');
    expect(box).toHaveTextContent('패스키로 한 번이라도 인증하면 요청은 저절로 취소됩니다');
    expect(within(box).getByRole('button', { name: '초기화 요청' })).toBeDisabled();

    await agree();
    await click('초기화 요청');
    expect(await within(box).findByRole('status')).toHaveTextContent(
      /\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}부터 초기화할 수 있습니다/,
    );
    expect(within(box).getByRole('heading')).toHaveFocus();
    // 기다리는 동안에는 끝내는 버튼이 없고, 메일을 보냈다고 단정하지 않는다
    expect(within(box).queryByRole('button', { name: '패스키 초기화' })).toBeNull();
    expect(box).not.toHaveTextContent('메일');
    expect(mockDb.passkeysOf(session.get()!.user.userId)).toHaveLength(1);
  });

  it('요청을 취소하면 다시 요청할 수 있다', async () => {
    signIn();
    openPasskeys();
    await ask();
    await click('요청 취소');
    expect(await screen.findByText('초기화 요청을 취소했습니다.')).toBeInTheDocument();
    expect(within(await panel()).getByRole('button', { name: ASK })).toBeInTheDocument();
  });

  it('때가 되면 확인받고 끝낸 뒤, 첫 패스키 등록으로 잇는다', async () => {
    const user = signIn({ waited: HOUR });
    openPasskeys();
    const box = await panel();
    expect(await within(box).findByRole('status')).toHaveTextContent('지금 초기화할 수 있습니다');
    expect(within(box).getByRole('button', { name: '패스키 초기화' })).toBeDisabled();
    await agree();
    await click('패스키 초기화');

    expect(await screen.findByText(/패스키를 초기화했습니다/)).toHaveTextContent(
      '카드가 지워지고 결제 권한이 폐기됐습니다',
    );
    await waitFor(() => expect(screen.getByRole('button', { name: '패스키 등록' })).toHaveFocus());
    expect(screen.queryByRole('region', { name: '패스키 초기화' })).toBeNull();
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(0);
    expect(mockDb.paymentMethodsOf(user.userId)).toHaveLength(0);
  });

  describe('끝낸 뒤 새로 등록하기 전의 카드 안내', () => {
    const oldCards = /^예전에 등록한 카드가 있으면/;
    const registerButton = () => screen.findByRole('button', { name: '패스키 등록' });
    async function reset() {
      const user = signIn({ waited: HOUR });
      openPasskeys();
      await agree();
      await click('패스키 초기화');
      await registerButton();
      return user;
    }
    async function removeLast() {
      await userEvent.click(await screen.findByRole('button', { name: '삭제' }));
      await userEvent.click(screen.getByRole('button', { name: '삭제 확인' }));
      expect(await screen.findByText('패스키를 삭제했습니다.')).toBeInTheDocument();
    }

    it('카드가 이미 지워졌으므로 알리지 않는다. 등록을 취소해도 같다', async () => {
      await reset();
      expect(screen.queryByText(oldCards)).toBeNull();
      expect(await registerButton()).not.toHaveAccessibleDescription();

      vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
      await userEvent.click(await registerButton());
      expect(await screen.findByText('취소했습니다.')).toBeInTheDocument();
      expect(screen.queryByText(oldCards)).toBeNull();
    });

    it('새로 등록한 패스키를 지우면, 그사이 카드를 등록했을 수 있으므로 다시 알린다', async () => {
      await reset();
      await userEvent.click(await registerButton());
      expect(await screen.findByText('패스키를 등록했습니다.')).toBeInTheDocument();

      await removeLast();
      expect(screen.getByText(oldCards)).toBeInTheDocument();
      expect(await registerButton()).toHaveAccessibleDescription(oldCards);
    });

    it('다른 기기에서 등록한 패스키를 이 화면이 늦게 알았어도, 그것을 지우면 다시 알린다', async () => {
      const { userId } = await reset();
      mockDb.addPasskey({
        userId,
        credentialId: 'cred-elsewhere',
        transports: ['hybrid'],
        backedUp: false,
      });
      mockDb.addPaymentMethod({ userId, cardLast4: '1234' });
      // 이 화면의 빈 목록은 낡았다. 등록이 거절된 뒤 목록을 다시 읽어 그 패스키가 보인다
      await userEvent.click(await registerButton());

      await removeLast();
      expect(mockDb.paymentMethodsOf(userId)).toHaveLength(1);
      expect(screen.getByText(oldCards)).toBeInTheDocument();
      expect(await registerButton()).toHaveAccessibleDescription(oldCards);
    });
  });

  it('확인한 뒤 다른 요청으로 바뀌었으면 다시 확인받는다', async () => {
    const { userId } = signIn({ waited: HOUR });
    const { client } = openPasskeys();
    await agree();
    expect(screen.getByRole('button', { name: '패스키 초기화' })).toBeEnabled();
    const availableAt = Date.now() - 1000;
    mockDb.addPasskeyReset({
      userId,
      requestedAt: availableAt - 3 * DAY,
      availableAt,
      expiresAt: availableAt + 7 * DAY,
    });
    await client.invalidateQueries({ queryKey: queryKeys.passkeyReset(userId) });
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: '패스키 초기화' })).getByRole('checkbox'),
      ).not.toBeChecked(),
    );
    expect(screen.getByRole('button', { name: '패스키 초기화' })).toBeDisabled();
  });

  it('끝낸 뒤 목록을 다시 읽지 못해도 지워진 패스키를 보여 주지 않는다', async () => {
    signIn({ waited: HOUR });
    openPasskeys();
    await agree();
    server.use(
      http.get('*/passkeys', () =>
        HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
      ),
    );
    await click('패스키 초기화');
    expect(await screen.findByText(/패스키를 초기화했습니다/, {}, { timeout: 4000 })).toBeVisible();
    expect(screen.getByText('패스키 목록을 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.queryByText('이 기기 또는 동기화된 패스키')).toBeNull();
  });

  it.each([
    ['request', '', '초기화 요청'],
    ['complete', '/complete', '패스키 초기화'],
  ])(
    '%s: 로그인한 지 오래됐으면 다시 로그인하게 하고 이 화면으로 돌아온다',
    async (kind, path, name) => {
      signIn(kind === 'complete' ? { waited: HOUR } : {});
      const { router } = openPasskeys();
      refuseWith(path, 'PASSKEY403_7');
      if (kind === 'request') await click(ASK);
      await agree();
      await click(name);
      const alert = await within(await panel()).findByRole('alert');
      expect(alert).toHaveTextContent('다시 로그인한 뒤 패스키를 초기화해 주세요');
      await userEvent.click(within(alert).getByRole('button', { name: '다시 로그인' }));
      expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
      expect(router.state.location.search).toBe(`?returnTo=${encodeURIComponent(routes.passkeys)}`);
    },
  );

  it.each([
    ['PASSKEY429_1', '하루 뒤에 다시 시도해 주세요'],
    ['PASSKEY503_3', '지금은 패스키 초기화를 할 수 없습니다'],
    ['PASSKEY503_4', '안내 메일을 보내지 못했습니다'],
  ] as const)('요청이 %s 로 거절되면 까닭을 알린다', async (code, text) => {
    signIn();
    openPasskeys();
    refuseWith('', code);
    await ask();
    expect(await within(await panel()).findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText(/부터 초기화할 수 있습니다/)).toBeNull();
  });

  it('카드를 지우지 못했으면 패스키가 그대로라고 알리고 다시 누를 수 있게 둔다', async () => {
    signIn({ waited: HOUR });
    openPasskeys();
    refuse('/complete', failure('PAYMENT502_1', '결제사 문구'), 502);
    await agree();
    await click('패스키 초기화');
    const alert = await within(await panel()).findByRole('alert');
    expect(alert).toHaveTextContent('카드를 지우지 못해 초기화를 끝내지 못했습니다');
    expect(alert).toHaveTextContent('패스키는 그대로 남아 있습니다');
    await waitFor(async () =>
      expect(within(await panel()).getByRole('button', { name: '패스키 초기화' })).toBeEnabled(),
    );
  });

  it('끝내기의 응답을 받지 못하면 끝났다고 하지 않고 지금 상태를 다시 읽는다', async () => {
    const user = signIn({ waited: HOUR });
    openPasskeys();
    server.use(
      http.post('*/passkeys/reset/complete', () => {
        for (const p of mockDb.passkeysOf(user.userId)) mockDb.deletePasskey(p.passkeyId);
        mockDb.closePasskeyReset(user.userId);
        return HttpResponse.error();
      }),
    );
    await agree();
    await click('패스키 초기화');
    expect(await within(await panel()).findByRole('alert')).toHaveTextContent(
      '초기화가 끝났는지 확인하지 못했습니다',
    );
    expect(await screen.findByText('등록된 패스키가 없습니다')).toBeInTheDocument();
    expect(screen.queryByText(/패스키를 초기화했습니다/)).toBeNull();
  });

  it('요청의 답도 지금 상태도 받지 못하면, 보이는 것이 앞서 받은 상태라고 알리고 다시 읽을 수 있게 한다', async () => {
    const user = signIn({ waited: HOUR });
    openPasskeys();
    let down = true;
    server.use(
      http.delete('*/passkeys/reset', () => {
        mockDb.closePasskeyReset(user.userId);
        return HttpResponse.error();
      }),
    );
    await panel();
    server.use(http.get('*/passkeys/reset', () => (down ? HttpResponse.error() : undefined)));
    await click('요청 취소');
    const stale = '최신 상태를 불러오지 못해 앞서 받은 상태를 보여 줍니다.';
    expect(await screen.findByText(stale, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/요청을 취소했는지 확인하지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByText('초기화 요청을 취소했습니다.')).toBeNull();
    down = false;
    await click('다시 시도');
    expect(await screen.findByRole('button', { name: ASK })).toBeInTheDocument();
    expect(screen.queryByText(stale)).toBeNull();
  });

  it('등록된 패스키가 없으면 두지 않는다', async () => {
    signIn({ passkeys: 0 });
    const seen = vi.fn();
    server.events.on('response:mocked', ({ request }) => {
      if (request.url.endsWith('/passkeys/reset')) seen();
    });
    openPasskeys();
    expect(await screen.findByText('등록된 패스키가 없습니다')).toBeInTheDocument();
    await waitFor(() => expect(seen).toHaveBeenCalled());
    expect(screen.queryByText(ASK)).toBeNull();
    server.events.removeAllListeners();
  });

  describe('이 서버에서 초기화를 열지 않았으면', () => {
    const closed = (status: 'NONE' | 'WAITING' | 'READY') => {
      const at = (ms: number) =>
        status === 'NONE' ? null : new Date(Date.now() + ms).toISOString();
      const wait = status === 'READY' ? -HOUR : HOUR;
      const result = {
        available: false,
        status,
        requestedAt: at(wait - 3 * DAY),
        availableAt: at(wait),
        expiresAt: at(wait + 7 * DAY),
      };
      server.use(http.get('*/passkeys/reset', () => HttpResponse.json(ok(result))));
    };

    it('버튼을 두지 않는다', async () => {
      signIn();
      closed('NONE');
      openPasskeys();
      expect(await screen.findByText('1 / 10개')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: '패스키 초기화' })).toBeNull();
    });

    it.each(['WAITING', 'READY'] as const)('%s 인 요청은 취소만 할 수 있다', async (status) => {
      signIn();
      closed(status);
      openPasskeys();
      const box = await panel();
      expect(await within(box).findByText(/지금은 패스키 초기화를 할 수 없습니다/)).toBeVisible();
      expect(within(box).queryByRole('checkbox')).toBeNull();
      expect(
        within(box)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual(['요청 취소']);
    });
  });

  it('모르는 상태가 오면 끝낼 수 있다고도 요청이 없다고도 하지 않고, 목록은 그대로 보여 준다', async () => {
    signIn();
    server.use(
      http.get('*/passkeys/reset', () =>
        HttpResponse.json(ok({ available: true, status: 'PAUSED' })),
      ),
    );
    openPasskeys();
    const box = await panel();
    expect(await within(box).findByText(/초기화의 상태를 알 수 없습니다/)).toBeInTheDocument();
    expect(within(box).queryByRole('button')).toBeNull();
    expect(screen.getByText('1 / 10개')).toBeInTheDocument();
  });

  it('상태를 불러오지 못하면 패스키 목록은 그대로 두고 다시 시도하게 한다', async () => {
    signIn();
    server.use(
      http.get(
        '*/passkeys/reset',
        () => HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
        { once: true },
      ),
      http.get(
        '*/passkeys/reset',
        () => HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
        { once: true },
      ),
    );
    openPasskeys();
    const again = await screen.findByRole('button', { name: '다시 시도' }, { timeout: 4000 });
    expect(screen.getByText('1 / 10개')).toBeInTheDocument();
    await userEvent.click(again);
    expect(await screen.findByRole('button', { name: ASK })).toBeInTheDocument();
  });

  it('패스키로 인증하면 요청이 취소된 것을 바로 보여 준다', async () => {
    signIn();
    openPasskeys();
    await ask();
    expect(await screen.findByText(/부터 초기화할 수 있습니다/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '패스키 추가' }));
    expect(await screen.findByText(/본인 확인을 마쳤습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/부터 초기화할 수 있습니다/)).toBeNull());
    expect(screen.getByRole('button', { name: ASK })).toBeInTheDocument();
  });

  it('다른 탭에서 계정이 바뀌었으면 앞 사람의 초기화를 끝내지 않고, 앞 사람의 상태도 보여 주지 않는다', async () => {
    const user = signIn({ waited: HOUR });
    openPasskeys();
    await agree();
    signInMockElsewhere(
      { sub: 'other', email: 'other@example.com', name: '다른 사람' },
      { notify: false },
    );
    await click('패스키 초기화');
    await waitFor(() => expect(screen.queryByText(/지금 초기화할 수 있습니다/)).toBeNull());
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
    expect(screen.queryByText(/패스키를 초기화했습니다/)).toBeNull();
  });

  it('목 서버도 하루에 세 번까지만 요청을 받는다', async () => {
    signIn();
    openPasskeys();
    for (let i = 0; i < RESETS_PER_DAY; i += 1) {
      await ask();
      await click('요청 취소');
      await screen.findByText('초기화 요청을 취소했습니다.');
    }
    await ask();
    expect(await within(await panel()).findByRole('alert')).toHaveTextContent(
      '초기화 요청이 많습니다',
    );
  }, 15_000);
});

describe('초기화 상태를 다시 묻는 때', () => {
  const waiting = (left: number) => ({
    available: true,
    status: 'WAITING' as const,
    requestedAt: new Date(0).toISOString(),
    availableAt: new Date(left).toISOString(),
    expiresAt: new Date(left + DAY).toISOString(),
  });
  it('끝낼 수 있게 되는 때와 기한이 지나는 때에 맞춰 묻는다', () => {
    expect(nextAsk(undefined, 0)).toBe(false);
    expect(nextAsk({ available: true, status: 'NONE' }, 0)).toBe(false);
    expect(nextAsk(waiting(60_000), 0)).toBe(61_000);
    // 멀었으면 10분마다, 기기의 시계가 빨라 이미 지난 것처럼 보여도 10초에 한 번만
    expect(nextAsk(waiting(3 * DAY), 0)).toBe(600_000);
    expect(nextAsk(waiting(0), HOUR)).toBe(10_000);
    const ready = { ...waiting(0), status: 'READY' as const };
    const end = Date.parse(ready.expiresAt);
    expect(nextAsk(ready, end - 60_000)).toBe(61_000);
    expect(nextAsk(ready, 0)).toBe(600_000);
  });
});
