import { startAuthentication } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { ApiError } from '@/shared/api/client';
import { STEP_UP_HEADER, deletePasskey } from '@/shared/api/passkey';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { StepUpError, obtainStepUpToken, withStepUp } from './stepUp';

vi.mock('@simplewebauthn/browser');

const fail = (status: number, code: string) =>
  HttpResponse.json({ isSuccess: false, code, message: code }, { status });

/** 서버로 나간 요청을 차례로 적는다 ("POST /step-up/options"). 재확인 토큰 헤더도 함께 모은다 */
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

/** 던진 에러. 던지지 않았으면 테스트가 실패한다 */
const thrown = (run: Promise<unknown>) =>
  run.then(
    () => {
      throw new Error('실패해야 하는데 성공했다');
    },
    (error: unknown) => error,
  );

/** 재확인이 끝나지 못한 이유 (StepUpError 의 reason) */
async function reasonOf(run: Promise<unknown>) {
  const error = await thrown(run);
  return error instanceof StepUpError ? error.reason : error;
}

describe('재확인 (withStepUp · obtainStepUpToken)', () => {
  it('패스키로 본인을 확인하고, 받은 토큰을 민감한 요청의 X-Step-Up-Token 헤더에 싣는다', async () => {
    const user = signInWithPasskeys(1);
    const passkey = installFakePasskey();
    const { calls, stepUpTokens } = recordCalls();

    await withStepUp('PASSKEY_DELETE', 1, (stepUpToken) => deletePasskey(1, stepUpToken));

    expect(calls).toEqual(['POST /step-up/options', 'POST /step-up/verify', 'DELETE /passkeys/1']);
    expect(stepUpTokens.slice(0, 2)).toEqual([null, null]);
    expect(stepUpTokens[2]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(passkey.asserted).toBe(1);
    expect(mockDb.passkeysOf(user.userId)).toEqual([]);
  });

  it('등록된 패스키가 없으면(PASSKEY403_1) no-passkey 이고 패스키 창을 띄우지 않는다', async () => {
    signInWithPasskeys(0);
    const passkey = installFakePasskey();
    const send = vi.fn();

    expect(await reasonOf(withStepUp('PAYMENT_METHOD_REGISTER', undefined, send))).toBe(
      'no-passkey',
    );
    expect(passkey.asserted).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('패스키를 쓸 수 없는 브라우저면 unsupported 이고 서버를 부르지 않는다', async () => {
    signInWithPasskeys(1);
    installFakePasskey({ supported: false });
    const { calls } = recordCalls();

    expect(await reasonOf(obtainStepUpToken('USER_WITHDRAW'))).toBe('unsupported');
    expect(calls).toEqual([]);
  });

  it('패스키 창을 닫으면 cancelled 이고 verify 를 부르지 않는다', async () => {
    signInWithPasskeys(1);
    installFakePasskey();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    const { calls } = recordCalls();
    const send = vi.fn();

    expect(await reasonOf(withStepUp('USER_WITHDRAW', undefined, send))).toBe('cancelled');
    expect(calls).toEqual(['POST /step-up/options']);
    expect(send).not.toHaveBeenCalled();
  });

  it('verify 가 거절하면(PASSKEY400_1 · PASSKEY400_2) failed 다', async () => {
    signInWithPasskeys(1);
    const passkey = installFakePasskey();

    // 내 것이 아닌 패스키로 답했다
    passkey.use = 'cred-other';
    expect(await reasonOf(obtainStepUpToken('USER_WITHDRAW'))).toBe('failed');

    server.use(http.post('*/step-up/verify', () => fail(400, 'PASSKEY400_1')));
    expect(await reasonOf(obtainStepUpToken('USER_WITHDRAW'))).toBe('failed');
  });

  it('방금 등록한 패스키로 먼저 등록한 패스키를 지우려 하면(PASSKEY403_5) approver-too-new 이고 요청을 보내지 않는다', async () => {
    const user = signInWithPasskeys(2);
    const passkey = installFakePasskey();
    passkey.use = 'cred-2';
    const send = vi.fn();

    expect(await reasonOf(withStepUp('PASSKEY_DELETE', 1, send))).toBe('approver-too-new');
    expect(send).not.toHaveBeenCalled();
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(2);
  });

  it('본인 확인을 쓸 수 없으면(PASSKEY503_1 · PASSKEY503_2) 어느 단계에서든 unavailable 이다', async () => {
    signInWithPasskeys(1);
    installFakePasskey();

    // 민감한 요청이 받았을 때
    const send = () => Promise.reject(new ApiError(503, { code: 'PASSKEY503_1', message: '' }));
    expect(await reasonOf(withStepUp('USER_WITHDRAW', undefined, send))).toBe('unavailable');

    server.use(http.post('*/step-up/verify', () => fail(503, 'PASSKEY503_1')));
    expect(await reasonOf(obtainStepUpToken('USER_WITHDRAW'))).toBe('unavailable');

    server.use(http.post('*/step-up/options', () => fail(503, 'PASSKEY503_2')));
    expect(await reasonOf(obtainStepUpToken('USER_WITHDRAW'))).toBe('unavailable');
  });

  it('요청이 토큰을 거절당하면(PASSKEY403_3) failed 이고 다시 시도하지 않는다', async () => {
    const user = signInWithPasskeys(2);
    const passkey = installFakePasskey();
    // 1번을 지우겠다고 확인받은 토큰으로 2번을 지우려 한다
    const send = vi.fn((stepUpToken: string) => deletePasskey(2, stepUpToken));

    expect(await reasonOf(withStepUp('PASSKEY_DELETE', 1, send))).toBe('failed');
    expect(send).toHaveBeenCalledTimes(1);
    expect(passkey.asserted).toBe(1);
    expect(mockDb.passkeysOf(user.userId)).toHaveLength(2);
  });

  it('targetId 는 숫자를 줘도 문자열로 보낸다. 대상이 없는 동작이면 보내지 않는다', async () => {
    signInWithPasskeys(1);
    installFakePasskey();
    const bodies: unknown[] = [];
    server.use(
      // 본문만 적고 넘긴다 (응답은 Mock API 가 한다)
      http.post('*/step-up/options', async ({ request }) => {
        bodies.push(await request.clone().json());
      }),
    );

    await obtainStepUpToken('PASSKEY_DELETE', 1);
    await obtainStepUpToken('USER_WITHDRAW');

    expect(bodies).toEqual([
      { action: 'PASSKEY_DELETE', targetId: '1' },
      { action: 'USER_WITHDRAW' },
    ]);
  });

  it('요청의 그 밖의 에러(PASSKEY403_6 포함)는 그대로 다시 던진다', async () => {
    signInWithPasskeys(1);
    installFakePasskey();
    const relogin = new ApiError(403, { code: 'PASSKEY403_6', message: '' });
    const broken = new Error('네트워크 오류');

    expect(
      await thrown(withStepUp('USER_WITHDRAW', undefined, () => Promise.reject(relogin))),
    ).toBe(relogin);
    expect(await thrown(withStepUp('USER_WITHDRAW', undefined, () => Promise.reject(broken)))).toBe(
      broken,
    );
  });

  it('없는 패스키를 지우려 하면(PASSKEY404_1) 서버 에러를 그대로 던진다', async () => {
    signInWithPasskeys(1);
    const passkey = installFakePasskey();

    const error = await thrown(obtainStepUpToken('PASSKEY_DELETE', 99));

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('PASSKEY404_1');
    expect(passkey.asserted).toBe(0);
  });
});
