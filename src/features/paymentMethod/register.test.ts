import { startAuthentication } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { ok } from '@/mocks/fixtures/auth';
import { customerKeyOf } from '@/mocks/fixtures/payment';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { cardRegisterMessage } from './messages';
import { CardRegisterError, registerCard } from './register';

vi.mock('@simplewebauthn/browser');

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

/** 등록 요청(POST /payment-methods)이 나간 횟수를 센다 */
function countRegisterCalls() {
  const count = { value: 0 };
  const listen = ({ request }: { request: Request }) => {
    if (request.method === 'POST' && new URL(request.url).pathname === '/payment-methods') {
      count.value += 1;
    }
  };
  server.events.on('request:start', listen);
  onTestFinished(() => {
    server.events.removeListener('request:start', listen);
  });
  return count;
}

/** 실패한 등록의 "다시 보낼 수 있는가"와 화면에 보여 줄 문장 */
async function failureOf(run: Promise<unknown>) {
  const error = await run.then(
    () => {
      throw new Error('실패해야 하는데 성공했다');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CardRegisterError);
  return {
    canRetry: (error as CardRegisterError).canRetry,
    message: cardRegisterMessage(error),
  };
}

describe('카드 등록 (registerCard)', () => {
  it('패스키로 본인을 확인한 뒤 카드를 등록한다', async () => {
    const { userId, customerKey } = signInWithPasskey();
    const passkey = installFakePasskey();

    const card = await registerCard({ authKey: 'check_1', customerKey });

    expect(passkey.asserted).toBe(1);
    expect(card).toMatchObject({ cardCompany: '목업카드', cardType: 'CHECK' });
    expect(mockDb.paymentMethodsOf(userId).map((m) => m.paymentMethodId)).toEqual([
      card.paymentMethodId,
    ]);
  });

  it('패스키 창을 닫으면 등록 요청을 보내지 않고, 같은 인증 키로 다시 등록할 수 있다', async () => {
    const { customerKey } = signInWithPasskey();
    installFakePasskey();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    const calls = countRegisterCalls();

    expect(await failureOf(registerCard({ authKey: 'a', customerKey }))).toEqual({
      canRetry: true,
      message: '취소했습니다.',
    });
    expect(calls.value).toBe(0);

    await expect(registerCard({ authKey: 'a', customerKey })).resolves.toBeDefined();
  });

  it('패스키가 없으면 먼저 등록하라고 안내한다', async () => {
    const { userId } = signInMock();
    installFakePasskey();
    const registration = { authKey: 'a', customerKey: customerKeyOf(userId) };

    expect(await failureOf(registerCard(registration))).toEqual({
      canRetry: true,
      message: '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.',
    });
  });

  it('서버가 재확인 토큰을 거절해도(PASSKEY403_3) 같은 인증 키로 다시 등록할 수 있다', async () => {
    const { customerKey } = signInWithPasskey();
    installFakePasskey();
    server.use(
      http.post(
        '*/payment-methods',
        () =>
          HttpResponse.json(
            { isSuccess: false, code: 'PASSKEY403_3', message: '' },
            { status: 403 },
          ),
        { once: true },
      ),
    );

    expect(await failureOf(registerCard({ authKey: 'a', customerKey }))).toEqual({
      canRetry: true,
      message: '본인 확인이 만료되었거나 유효하지 않습니다.',
    });
    await expect(registerCard({ authKey: 'a', customerKey })).resolves.toBeDefined();
  });

  it.each([
    ['fail_1', '카드 등록이 승인되지 않았습니다'],
    ['error_1', '결제사 서버에 오류가 발생했습니다'],
    ['timeout_1', '결제사 응답 시간이 초과됐습니다'],
    ['', '카드 등록 정보가 올바르지 않습니다'],
  ])(
    '등록이 거절되면(인증 키 "%s") 이유를 알리고 등록창부터 다시 하게 한다',
    async (authKey, text) => {
      const { customerKey } = signInWithPasskey();
      installFakePasskey();
      const calls = countRegisterCalls();

      const failure = await failureOf(registerCard({ authKey, customerKey }));

      expect(failure.canRetry).toBe(false);
      expect(failure.message).toContain(text);
      // 자동으로 다시 보내지 않는다
      expect(calls.value).toBe(1);
    },
  );

  it('내 고객 키가 아니면(PAYMENT400_1) 처음부터 다시 하라고 안내한다', async () => {
    signInWithPasskey();
    installFakePasskey();
    const { canRetry, message } = await failureOf(
      registerCard({ authKey: 'a', customerKey: 'tp_cus_other' }),
    );
    expect(canRetry).toBe(false);
    expect(message).toContain('처음부터 다시 진행해 주세요');
  });

  it.each([
    ['응답이 오지 않음', () => HttpResponse.error()],
    ['카드 정보가 빠진 성공 응답', () => HttpResponse.json(ok() as object, { status: 201 })],
  ])('등록됐는지 알 수 없으면 카드 목록을 확인하라고 안내한다: %s', async (_name, respond) => {
    const { customerKey } = signInWithPasskey();
    installFakePasskey();
    server.use(http.post('*/payment-methods', respond));

    const failure = await failureOf(registerCard({ authKey: 'a', customerKey }));

    expect(failure.canRetry).toBe(false);
    expect(failure.message).toContain('카드가 등록됐는지 확인하지 못했습니다');
  });
});
