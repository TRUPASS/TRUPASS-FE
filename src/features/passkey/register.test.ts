import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { STEP_UP_HEADER } from '@/shared/api/passkey';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { PasskeyRegisterError, completeRegistration, prepareRegistration } from './register';

vi.mock('@simplewebauthn/browser');

const fail = (status: number, code: string) =>
  HttpResponse.json({ isSuccess: false, code, message: code }, { status });

/** 서버로 나간 요청을 차례로 적는다. 재확인 토큰 헤더도 함께 모은다 */
function recordCalls() {
  const calls: string[] = [];
  const stepUpTokens: (string | null)[] = [];
  const listen = ({ request }: { request: Request }) => {
    calls.push(`${request.method} ${new URL(request.url).pathname}`);
    stepUpTokens.push(request.headers.get(STEP_UP_HEADER));
  };
  server.events.on('request:start', listen);
  onTestFinished(() => {
    server.events.removeListener('request:start', listen);
  });
  return { calls, stepUpTokens };
}

/** 로그인하고 패스키를 n개 등록해 둔다 (cred-1, cred-2 …) */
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

/** 등록이 끝나지 못한 이유 (PasskeyRegisterError 의 reason) */
const reasonOf = (run: Promise<unknown>) =>
  run.then(
    () => {
      throw new Error('실패해야 하는데 성공했다');
    },
    (error: unknown) => (error instanceof PasskeyRegisterError ? error.reason : error),
  );

describe('패스키 등록 (prepareRegistration · completeRegistration)', () => {
  it('패스키가 없으면 본인 확인 없이 옵션을 받아 생성 창 하나로 등록한다', async () => {
    const user = signInWithPasskeys(0);
    const passkey = installFakePasskey();
    const { calls, stepUpTokens } = recordCalls();

    const created = await completeRegistration(await prepareRegistration(false));

    expect(calls).toEqual([
      'POST /passkeys/registration/options',
      'POST /passkeys/registration/verify',
    ]);
    expect(stepUpTokens).toEqual([null, null]);
    expect(passkey).toMatchObject({ created: 1, asserted: 0 });
    expect(created).toMatchObject({ passkeyId: 1, lastUsedAt: null, transports: ['internal'] });
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
  });

  it('패스키가 있으면 먼저 본인을 확인하고, 받은 토큰을 옵션 요청의 헤더에 싣는다', async () => {
    const user = signInWithPasskeys(1);
    const passkey = installFakePasskey();
    const { calls, stepUpTokens } = recordCalls();

    // 첫 클릭: 본인 확인 창 하나
    const options = await prepareRegistration(true);
    expect(calls).toEqual([
      'POST /step-up/options',
      'POST /step-up/verify',
      'POST /passkeys/registration/options',
    ]);
    expect(stepUpTokens[2]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(passkey).toMatchObject({ created: 0, asserted: 1 });
    // 이미 등록한 패스키는 다시 만들지 않게 옵션에 실려 온다
    expect(options.excludeCredentials?.map((c) => c.id)).toEqual(['cred-1']);

    // 둘째 클릭: 생성 창 하나
    passkey.next = { id: 'cred-new', transports: ['usb'] };
    await completeRegistration(options);
    expect(passkey).toMatchObject({ created: 1, asserted: 1 });
    expect(mockDb.passkeysOf(user.userId).map((p) => p.credentialId)).toEqual([
      'cred-1',
      'cred-new',
    ]);
  });

  it('방금 로그인한 상태가 아니면(PASSKEY403_4) relogin 이고 생성 창을 띄우지 않는다', async () => {
    signInWithPasskeys(0);
    const passkey = installFakePasskey();
    server.use(http.post('*/passkeys/registration/options', () => fail(403, 'PASSKEY403_4')));

    expect(await reasonOf(prepareRegistration(false))).toBe('relogin');
    expect(passkey.created).toBe(0);
  });

  it('이미 10개면(PASSKEY409_2) limit 이다', async () => {
    signInWithPasskeys(10);
    installFakePasskey();

    expect(await reasonOf(prepareRegistration(true))).toBe('limit');
  });

  it('본인 확인 기능이 꺼져 있으면(PASSKEY503_2) unavailable 이다', async () => {
    signInWithPasskeys(0);
    installFakePasskey();
    server.use(http.post('*/passkeys/registration/options', () => fail(503, 'PASSKEY503_2')));

    expect(await reasonOf(prepareRegistration(false))).toBe('unavailable');
  });

  it.each([
    ['PAYMENT502_1', 502],
    ['PAYMENT504_1', 504],
  ])('결제사가 예전 카드를 지우지 못하면(%s) old-cards 다', async (code, status) => {
    signInWithPasskeys(0);
    installFakePasskey();
    server.use(http.post('*/passkeys/registration/verify', () => fail(status, code)));

    expect(await reasonOf(completeRegistration(await prepareRegistration(false)))).toBe(
      'old-cards',
    );
  });

  it('이미 등록된 인증기면 already-registered 다 (브라우저가 막았을 때도, 서버가 PASSKEY409_1 을 줬을 때도)', async () => {
    const user = signInWithPasskeys(1);
    const passkey = installFakePasskey();

    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('InvalidStateError'));
    expect(await reasonOf(completeRegistration(await prepareRegistration(true)))).toBe(
      'already-registered',
    );

    passkey.next = { id: 'cred-1' };
    expect(await reasonOf(completeRegistration(await prepareRegistration(true)))).toBe(
      'already-registered',
    );
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
  });

  it('생성 창을 닫으면 cancelled, 추가 등록의 본인 확인 창을 닫아도 cancelled 다', async () => {
    const user = signInWithPasskeys(1);
    installFakePasskey();

    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    expect(await reasonOf(completeRegistration(await prepareRegistration(true)))).toBe('cancelled');

    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    expect(await reasonOf(prepareRegistration(true))).toBe('cancelled');
    expect(startRegistration).toHaveBeenCalledTimes(1);
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(1);
  });

  it('패스키를 쓸 수 없는 브라우저면 unsupported 이고 서버를 부르지 않는다', async () => {
    signInWithPasskeys(0);
    installFakePasskey({ supported: false });
    const { calls } = recordCalls();

    expect(await reasonOf(prepareRegistration(false))).toBe('unsupported');
    expect(calls).toEqual([]);
  });

  it('그사이 패스키가 모두 지워졌으면(PASSKEY403_1) no-passkey 다', async () => {
    signInWithPasskeys(0);
    installFakePasskey();

    expect(await reasonOf(prepareRegistration(true))).toBe('no-passkey');
  });
});
