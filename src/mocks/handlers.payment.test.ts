import type { Schemas } from '@/shared/api/client';
import { env } from '@/shared/lib/env';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { customerKeyOf } from './fixtures/payment';
import { randomBase64Url } from './fixtures/passkey';
import { handlers } from './handlers';

interface Reply<T = Schemas['PaymentMethodList']> {
  status: number;
  code: string;
  result?: T;
}

/** Mock API 에서 결제수단 목록을 조회한다 */
async function list(token = session.get()?.accessToken): Promise<Reply> {
  const response = await fetch(`${env.apiBaseUrl}/payment-methods`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { ...((await response.json()) as Omit<Reply, 'status'>), status: response.status };
}

it.each(['/account/payment-methods', '/account/passkeys'])(
  '이름이 API 와 같은 화면 주소(%s)는 가로채지 않는다',
  async (path) => {
    const request = new Request(`http://localhost:5173${path}`);
    const matched = await Promise.all(handlers.map((h) => h.test({ request })));
    expect(matched).not.toContain(true);
  },
);

describe('Mock 결제수단 목록 (GET /payment-methods)', () => {
  it('로그인하지 않았으면 401 COMMON401', async () => {
    expect(await list()).toMatchObject({ status: 401, code: 'COMMON401' });
  });

  it('카드가 없으면 빈 배열이고, 고객 키는 다시 조회해도 같다', async () => {
    signInMock();

    const first = await list();
    expect(first).toMatchObject({ status: 200, code: 'COMMON200' });
    expect(first.result?.paymentMethods).toEqual([]);
    expect(first.result?.customerKey).toMatch(/^tp_cus_/);
    expect((await list()).result?.customerKey).toBe(first.result?.customerKey);
  });

  it('내 카드만 최근 등록 순으로 주고, 삭제한 카드는 뺀다', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    const me = signInMock();
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '1111', linkedToMandate: true });
    mockDb.addPaymentMethod({ userId: other.userId, cardLast4: '2222' });
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '3333', status: 'DELETED' });
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '4444', cardType: 'CHECK' });

    const cards = (await list()).result?.paymentMethods ?? [];

    expect(cards.map((c) => c.cardLast4)).toEqual(['4444', '1111']);
    expect(cards[0]).toMatchObject({ cardType: 'CHECK', linkedToMandate: false });
    expect(cards[1]).toMatchObject({ cardType: 'CREDIT', linkedToMandate: true });
    expect(cards[0]).not.toHaveProperty('userId');
  });
});

/** 로그인한 사람에게 패스키를 하나 만들어 준다 */
function signInWithPasskey() {
  const { userId } = signInMock();
  const { passkeyId } = mockDb.addPasskey({
    userId,
    credentialId: 'cred-1',
    transports: ['internal'],
    backedUp: false,
  });
  return { userId, passkeyId, customerKey: customerKeyOf(userId) };
}

/** 재확인을 마친 것처럼 토큰을 만든다 */
function grant(
  { userId, passkeyId }: { userId: number; passkeyId: number },
  action = 'PAYMENT_METHOD_REGISTER',
  targetId?: string,
) {
  const token = randomBase64Url();
  mockDb.saveStepUpGrant(token, {
    userId,
    passkeyId,
    action,
    targetId,
    expiresAt: Date.now() + 60_000,
  });
  return token;
}

const outcome = (reply: { status: number; code: string }) => `${reply.status} ${reply.code}`;

describe('Mock 결제수단 등록 (POST /payment-methods)', () => {
  async function register(
    body: unknown,
    stepUp?: string,
  ): Promise<Reply<Schemas['PaymentMethod']>> {
    const token = session.get()?.accessToken;
    const response = await fetch(`${env.apiBaseUrl}/payment-methods`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(stepUp && { 'X-Step-Up-Token': stepUp }),
      },
      body: JSON.stringify(body),
    });
    const reply = (await response.json()) as Omit<Reply<Schemas['PaymentMethod']>, 'status'>;
    return { ...reply, status: response.status };
  }

  it('등록하면 201 로 카드를 주고, 목록 맨 앞에 나온다. 인증 키는 응답에 없다', async () => {
    const me = signInWithPasskey();
    mockDb.addPaymentMethod({ userId: me.userId });

    const reply = await register({ authKey: 'hello', customerKey: me.customerKey }, grant(me));

    expect(outcome(reply)).toBe('201 COMMON201');
    expect(reply.result).toMatchObject({
      cardCompany: '목업카드',
      cardType: 'CREDIT',
      // 백엔드 Mock PG 처럼 자바 "hello".hashCode() = 99162322 의 끝 4자리
      cardLast4: '2322',
      status: 'ACTIVE',
      linkedToMandate: false,
    });
    expect(reply.result).not.toHaveProperty('authKey');
    expect((await list()).result?.paymentMethods[0]).toEqual(reply.result);
  });

  it('check_ 로 시작하는 인증 키는 체크카드로 등록된다', async () => {
    const me = signInWithPasskey();
    const reply = await register({ authKey: 'check_1', customerKey: me.customerKey }, grant(me));
    expect(reply.result?.cardType).toBe('CHECK');
  });

  it.each([
    ['fail_1', '422 PAYMENT422_3'],
    ['timeout_1', '504 PAYMENT504_1'],
    ['error_1', '502 PAYMENT502_1'],
  ])('인증 키 %s 는 %s 이고 카드가 생기지 않는다', async (authKey, expected) => {
    const me = signInWithPasskey();
    expect(outcome(await register({ authKey, customerKey: me.customerKey }, grant(me)))).toBe(
      expected,
    );
    expect(mockDb.paymentMethodsOf(me.userId)).toEqual([]);
  });

  it('이미 쓴 인증 키는 422 PAYMENT422_3', async () => {
    const me = signInWithPasskey();
    const body = { authKey: 'once', customerKey: me.customerKey };
    expect(outcome(await register(body, grant(me)))).toBe('201 COMMON201');
    expect(outcome(await register(body, grant(me)))).toBe('422 PAYMENT422_3');
    expect(mockDb.paymentMethodsOf(me.userId)).toHaveLength(1);
  });

  it('내 고객 키가 아니면 400 PAYMENT400_1', async () => {
    const me = signInWithPasskey();
    const body = { authKey: 'a', customerKey: customerKeyOf(me.userId + 1) };
    expect(outcome(await register(body, grant(me)))).toBe('400 PAYMENT400_1');
  });

  it('로그인과 패스키 재확인이 필요하다', async () => {
    const body = { authKey: 'a', customerKey: 'b' };
    expect(outcome(await register(body))).toBe('401 COMMON401');

    signInMock();
    expect(outcome(await register(body))).toBe('403 PASSKEY403_1');

    const me = signInWithPasskey();
    expect(outcome(await register(body))).toBe('403 PASSKEY403_2');
    expect(outcome(await register(body, grant(me, 'PAYMENT_METHOD_DELETE')))).toBe(
      '403 PASSKEY403_3',
    );
  });

  it('본문이 틀리면 COMMON400_1 이고, 재확인 토큰은 쓰지 않은 채로 남는다', async () => {
    const me = signInWithPasskey();
    const stepUp = grant(me);

    const blank = await register({ authKey: ' ' }, stepUp);
    expect(outcome(blank)).toBe('400 COMMON400_1');
    const long = await register({ authKey: 'a'.repeat(301), customerKey: 'b'.repeat(65) }, stepUp);
    expect(outcome(long)).toBe('400 COMMON400_1');

    const body = { authKey: 'a'.repeat(300), customerKey: me.customerKey };
    expect(outcome(await register(body, stepUp))).toBe('201 COMMON201');
    // 재확인 토큰은 한 번만 쓸 수 있다
    expect(outcome(await register({ ...body, authKey: 'b' }, stepUp))).toBe('403 PASSKEY403_3');
  });
});

describe('Mock 결제수단 삭제 (DELETE /payment-methods/{paymentMethodId})', () => {
  async function remove(paymentMethodId: number, stepUp?: string): Promise<Reply<undefined>> {
    const token = session.get()?.accessToken;
    const response = await fetch(`${env.apiBaseUrl}/payment-methods/${paymentMethodId}`, {
      method: 'DELETE',
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(stepUp && { 'X-Step-Up-Token': stepUp }),
      },
    });
    const reply = (await response.json()) as Omit<Reply<undefined>, 'status'>;
    return { ...reply, status: response.status };
  }
  /** 이 카드를 지우겠다고 받은 재확인 토큰 */
  const grantDelete = (me: Parameters<typeof grant>[0], paymentMethodId: number) =>
    grant(me, 'PAYMENT_METHOD_DELETE', String(paymentMethodId));

  it('삭제하면 200 이고 result 가 없으며, 그 카드만 목록에서 빠진다. 다시 삭제하면 404', async () => {
    const me = signInWithPasskey();
    const kept = mockDb.addPaymentMethod({ userId: me.userId });
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId: me.userId });

    const reply = await remove(paymentMethodId, grantDelete(me, paymentMethodId));

    expect(outcome(reply)).toBe('200 COMMON200');
    expect(reply).not.toHaveProperty('result');
    expect((await list()).result?.paymentMethods.map((m) => m.paymentMethodId)).toEqual([
      kept.paymentMethodId,
    ]);
    expect(outcome(await remove(paymentMethodId, grantDelete(me, paymentMethodId)))).toBe(
      '404 PAYMENT404_2',
    );
  });

  it('결제 권한에 묶인 카드는 409 PAYMENT409_1 이고 그대로 남는다', async () => {
    const me = signInWithPasskey();
    const { paymentMethodId } = mockDb.addPaymentMethod({
      userId: me.userId,
      linkedToMandate: true,
    });
    expect(outcome(await remove(paymentMethodId, grantDelete(me, paymentMethodId)))).toBe(
      '409 PAYMENT409_1',
    );
    expect(mockDb.paymentMethodsOf(me.userId)).toHaveLength(1);
  });

  it('남의 카드는 없는 카드와 같이 404 PAYMENT404_2', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId: other.userId });
    const me = signInWithPasskey();
    expect(outcome(await remove(paymentMethodId, grantDelete(me, paymentMethodId)))).toBe(
      '404 PAYMENT404_2',
    );
    expect(mockDb.paymentMethodsOf(other.userId)).toHaveLength(1);
  });

  it('로그인과, 그 카드를 지우겠다고 받은 재확인 토큰이 필요하다', async () => {
    expect(outcome(await remove(1))).toBe('401 COMMON401');

    const { userId } = signInMock();
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId });
    expect(outcome(await remove(paymentMethodId))).toBe('403 PASSKEY403_1');

    const me = signInWithPasskey();
    expect(outcome(await remove(paymentMethodId))).toBe('403 PASSKEY403_2');
    for (const token of [grant(me), grantDelete(me, paymentMethodId + 1)]) {
      expect(outcome(await remove(paymentMethodId, token))).toBe('403 PASSKEY403_3');
    }
    expect(mockDb.paymentMethodsOf(userId)).toHaveLength(1);
  });
});
