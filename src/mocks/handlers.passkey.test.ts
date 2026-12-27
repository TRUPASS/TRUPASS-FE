import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { env } from '@/shared/lib/env';
import { fakeAssertion, fakeAttestation, type FakeCredential } from '@/test/fakePasskey';
import { mockDb } from './db';

const T0 = Date.parse('2026-12-02T03:04:05Z');
const HOUR = 60 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

interface Reply {
  status: number;
  code: string;
  message: string;
  isSuccess: boolean;
  result?: unknown;
}

/** Mock API 를 부른다. token 은 access token, stepUp 은 재확인 토큰 */
async function call(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  { token, stepUp, body }: { token?: string; stepUp?: string; body?: unknown } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (stepUp !== undefined) headers['X-Step-Up-Token'] = stepUp;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${env.apiBaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = (await response.json()) as Omit<Reply, 'status'>;
  return { ...parsed, status: response.status };
}

/** "상태 코드" 한 줄 (예: "403 PASSKEY403_3") */
const outcome = (reply: Reply) => `${reply.status} ${reply.code}`;

async function login(account = 'traveler'): Promise<string> {
  const reply = await call('POST', '/auth/google', { body: { idToken: `mock:${account}` } });
  return (reply.result as { tokens: { accessToken: string } }).tokens.accessToken;
}

async function registrationOptions(token: string, stepUp?: string) {
  const reply = await call('POST', '/passkeys/registration/options', { token, stepUp });
  return (reply.result as { publicKey: PublicKeyCredentialCreationOptionsJSON }).publicKey;
}

/** 패스키를 등록한다 (패스키가 이미 있으면 stepUp 이 필요하다) */
async function register(token: string, credential: FakeCredential, stepUp?: string) {
  const publicKey = await registrationOptions(token, stepUp);
  return call('POST', '/passkeys/registration/verify', {
    token,
    body: { credential: fakeAttestation(publicKey, credential) },
  });
}

async function stepUpOptions(token: string, action: string, targetId?: string) {
  const reply = await call('POST', '/step-up/options', { token, body: { action, targetId } });
  return (reply.result as { publicKey: PublicKeyCredentialRequestOptionsJSON }).publicKey;
}

/** 재확인을 마친다. 성공하면 재확인 토큰, 거절되면 "상태 코드" */
async function stepUp(token: string, action: string, targetId: string | undefined, id: string) {
  const publicKey = await stepUpOptions(token, action, targetId);
  const reply = await call('POST', '/step-up/verify', {
    token,
    body: { credential: fakeAssertion(publicKey, id) },
  });
  return reply.isSuccess ? (reply.result as { stepUpToken: string }).stepUpToken : outcome(reply);
}

/** 패스키 두 개(cred-1, cred-2)를 가진 사람. cred-2 는 hoursLater 시간 뒤에 등록한다 */
async function withTwoPasskeys(hoursLater = 0) {
  await register(await login(), { id: 'cred-1' });
  vi.setSystemTime(T0 + hoursLater * HOUR);
  // access token 은 30분짜리라 시각을 옮긴 뒤에는 다시 로그인한다 (같은 계정이면 같은 사용자다)
  const token = await login();
  const added = await register(
    token,
    { id: 'cred-2' },
    await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-1'),
  );
  expect(added.status).toBe(201);
  return token;
}

/** 객체 안 어디에도 null 이 없는가 */
function hasNull(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== 'object') return false;
  return Object.values(value).some(hasNull);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); // 시각만 바꾼다. 타이머는 그대로 둔다 (MSW 의 지연이 돌아야 한다)
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Mock API 의 패스키 · 재확인 (백엔드 계약과 같은 코드 · 상태 · 응답 모양)', () => {
  it('로그인하지 않았으면 401 이다', async () => {
    expect(outcome(await call('GET', '/passkeys'))).toBe('401 COMMON401');
    expect(
      outcome(await call('POST', '/step-up/options', { body: { action: 'USER_WITHDRAW' } })),
    ).toBe('401 COMMON401');
  });

  it('등록 옵션은 브라우저에 그대로 넘길 수 있는 모양이다 (null 없음, RP ID 는 이 페이지의 호스트)', async () => {
    const token = await login();

    const reply = await call('POST', '/passkeys/registration/options', { token });

    expect(reply).toMatchObject({ status: 200, isSuccess: true });
    const { publicKey, expiresIn } = reply.result as {
      publicKey: PublicKeyCredentialCreationOptionsJSON;
      expiresIn: number;
    };
    expect(expiresIn).toBe(300);
    expect(publicKey).toMatchObject({
      rp: { id: location.hostname, name: 'Trupass' },
      user: { name: 'traveler@example.com' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      excludeCredentials: [],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      attestation: 'none',
    });
    expect(publicKey.challenge).toMatch(TOKEN);
    expect(hasNull(publicKey)).toBe(false);
  });

  it('등록하면 201 과 패스키 한 건을 주고, 목록에 등록 순으로 나온다', async () => {
    const token = await login();
    expect((await call('GET', '/passkeys', { token })).result).toEqual({ passkeys: [] });

    const created = await register(token, {
      id: 'cred-1',
      transports: ['internal', 'hybrid'],
      backedUp: true,
    });

    // 201 은 백엔드처럼 COMMON201 로 답한다
    expect(created).toMatchObject({
      status: 201,
      isSuccess: true,
      code: 'COMMON201',
      message: '생성했습니다.',
    });
    expect(created.result).toEqual({
      passkeyId: 1,
      createdAt: '2026-12-02T03:04:05.000Z',
      lastUsedAt: null,
      transports: ['internal', 'hybrid'],
      backedUp: true,
    });
    expect((await call('GET', '/passkeys', { token })).result).toEqual({
      passkeys: [created.result],
    });
  });

  it('transports 는 인증기가 알려 주지 않아도 항상 배열이다', async () => {
    const token = await login();
    const publicKey = await registrationOptions(token);
    const credential = fakeAttestation(publicKey, { id: 'cred-1' });
    delete credential.response.transports;

    const created = await call('POST', '/passkeys/registration/verify', {
      token,
      body: { credential },
    });

    expect(created.result).toMatchObject({ transports: [], backedUp: false });
    // 재확인 옵션의 allowCredentials 에도 배열로 실린다
    const options = await stepUpOptions(token, 'USER_WITHDRAW');
    expect(options.allowCredentials).toEqual([
      { type: 'public-key', id: 'cred-1', transports: [] },
    ]);
    expect(hasNull(options)).toBe(false);
  });

  it('등록 verify: challenge 는 한 번만 쓸 수 있고(PASSKEY400_1), 5분이 지나도 쓸 수 없다', async () => {
    const token = await login();
    const publicKey = await registrationOptions(token);
    const body = { credential: fakeAttestation(publicKey, { id: 'cred-1' }) };

    expect((await call('POST', '/passkeys/registration/verify', { token, body })).status).toBe(201);
    expect(outcome(await call('POST', '/passkeys/registration/verify', { token, body }))).toBe(
      '400 PASSKEY400_1',
    );

    const other = await login('other');
    const late = await registrationOptions(other);
    vi.setSystemTime(T0 + 5 * 60 * 1000);
    expect(
      outcome(
        await call('POST', '/passkeys/registration/verify', {
          token: other,
          body: { credential: fakeAttestation(late, { id: 'cred-9' }) },
        }),
      ),
    ).toBe('400 PASSKEY400_1');
  });

  it('등록 verify: 인증기 응답이 틀리면 PASSKEY400_2, credential 이 없으면 COMMON400_1 이다', async () => {
    const token = await login();
    const verify = (credential: unknown) =>
      call('POST', '/passkeys/registration/verify', { token, body: { credential } });

    expect(outcome(await verify(undefined))).toBe('400 COMMON400_1');

    // response 가 없다
    await registrationOptions(token);
    expect(outcome(await verify({ id: 'cred-1', type: 'public-key' }))).toBe('400 PASSKEY400_2');

    // clientDataJSON 이 문자열이 아니다
    await registrationOptions(token);
    expect(outcome(await verify({ id: 'cred-1', response: { clientDataJSON: 7 } }))).toBe(
      '400 PASSKEY400_2',
    );

    // 다른 challenge 로 만든 응답이다
    const publicKey = await registrationOptions(token);
    const forged = fakeAttestation({ ...publicKey, challenge: 'x'.repeat(43) }, { id: 'cred-1' });
    expect(outcome(await verify(forged))).toBe('400 PASSKEY400_2');

    // 인증(get) 응답을 등록에 보냈다
    const again = await registrationOptions(token);
    expect(outcome(await verify(fakeAssertion(again, 'cred-1')))).toBe('400 PASSKEY400_2');
  });

  it('등록 verify: 모양이 틀린 요청은 challenge 를 소모하지 않는다. 내용이 틀린 요청은 소모한다', async () => {
    const token = await login();
    const verify = (credential: unknown) =>
      call('POST', '/passkeys/registration/verify', { token, body: { credential } });

    // 진행 중인 challenge 가 없어도 모양부터 본다
    expect(outcome(await verify({ id: 'cred-1', response: {} }))).toBe('400 PASSKEY400_2');

    // 필드가 빠진 응답을 보낸 뒤에도 같은 challenge 로 올바른 응답을 보낼 수 있다
    const publicKey = await registrationOptions(token);
    const credential = fakeAttestation(publicKey, { id: 'cred-1' });
    expect(outcome(await verify({ ...credential, response: { attestationObject: 'oA' } }))).toBe(
      '400 PASSKEY400_2',
    );
    expect((await verify(credential)).status).toBe(201);

    // 모양은 맞지만 풀 수 없는 clientDataJSON 은 challenge 를 꺼낸 뒤에 걸린다: 그 challenge 는 끝이다
    const other = await login('other');
    const verifyOther = (body: unknown) =>
      call('POST', '/passkeys/registration/verify', { token: other, body: { credential: body } });
    const next = fakeAttestation(await registrationOptions(other), { id: 'cred-2' });
    expect(
      outcome(await verifyOther({ ...next, response: { ...next.response, clientDataJSON: '!' } })),
    ).toBe('400 PASSKEY400_2');
    expect(outcome(await verifyOther(next))).toBe('400 PASSKEY400_1');
  });

  it('이미 등록된 인증기는 PASSKEY409_1, 10개를 채우면 PASSKEY409_2 다', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });

    const grant = () => stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-1');
    expect(outcome(await register(token, { id: 'cred-1' }, await grant()))).toBe(
      '409 PASSKEY409_1',
    );

    for (let n = 2; n <= 10; n += 1) {
      expect((await register(token, { id: `cred-${n}` }, await grant())).status).toBe(201);
    }
    expect(
      outcome(
        await call('POST', '/passkeys/registration/options', { token, stepUp: await grant() }),
      ),
    ).toBe('409 PASSKEY409_2');
  });

  describe('예전 카드', () => {
    /** 카드 한 장을 결제 권한에 연결해 둔다. left 는 지금 남은 카드 수와 결제 권한을 서버에 묻는다 */
    async function withCard(token: string) {
      const { userId } = (await call('GET', '/users/me', { token })).result as { userId: number };
      const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
      mockDb.addMandate(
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
            validFrom: '2026-12-01',
            validUntil: '2027-12-01',
            approvalMode: 'PASSKEY_EVERY_PAYMENT',
          },
          signedPayload: '{}',
        },
        T0,
      );
      const left = async () => {
        const cards = (await call('GET', '/payment-methods', { token })).result;
        const mandate = (await call('GET', '/mandates/me', { token })).result;
        return {
          cards: (cards as { paymentMethods: unknown[] }).paymentMethods.length,
          mandate: (mandate as { registered: boolean }).registered,
        };
      };
      return { userId, left };
    }
    const remove = async (token: string, passkeyId: number) =>
      call('DELETE', `/passkeys/${passkeyId}`, {
        token,
        stepUp: await stepUp(
          token,
          'PASSKEY_DELETE',
          String(passkeyId),
          mockDb.findPasskey(passkeyId)!.credentialId,
        ),
      });
    const add = async (token: string, id: string, by: string) =>
      register(token, { id }, await stepUp(token, 'PASSKEY_REGISTER', undefined, by));

    it('패스키가 하나도 없는 회원이 새로 등록할 때만 카드를 지우고 결제 권한을 폐기한다', async () => {
      const token = await login();
      await register(token, { id: 'cred-1' });
      const { left } = await withCard(token);

      // 이미 있을 때 더 등록하거나, 마지막 패스키를 지울 때는 그대로다
      expect((await add(token, 'cred-2', 'cred-1')).status).toBe(201);
      expect(await left()).toEqual({ cards: 1, mandate: true });
      expect((await remove(token, 1)).status).toBe(200);
      expect((await remove(token, 2)).status).toBe(200);
      expect(await left()).toEqual({ cards: 1, mandate: true });

      expect((await register(token, { id: 'cred-3' })).status).toBe(201);
      expect(await left()).toEqual({ cards: 0, mandate: false });
    });

    it('등록을 시작한 뒤 패스키가 생겼거나 모두 없어졌으면 PASSKEY400_1 이고 카드는 그대로다', async () => {
      const token = await login();
      const { userId, left } = await withCard(token);
      const verify = (options: PublicKeyCredentialCreationOptionsJSON, id: string) =>
        call('POST', '/passkeys/registration/verify', {
          token,
          body: { credential: fakeAttestation(options, { id }) },
        });

      // 첫 패스키로 시작했는데 다른 기기에서 먼저 등록했다
      const first = await registrationOptions(token);
      mockDb.addPasskey({
        userId,
        credentialId: 'cred-1',
        transports: ['internal'],
        backedUp: false,
      });
      expect(outcome(await verify(first, 'cred-2'))).toBe('400 PASSKEY400_1');

      // 하나 더 등록하려고 시작했는데 마지막 패스키가 지워졌다
      const more = await registrationOptions(
        token,
        await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-1'),
      );
      mockDb.deletePasskey(1);
      expect(outcome(await verify(more, 'cred-2'))).toBe('400 PASSKEY400_1');
      expect(await left()).toEqual({ cards: 1, mandate: true });
    });
  });

  it('패스키가 있으면 추가 등록에 재확인 토큰이 필요하다: 없으면 PASSKEY403_2, 틀리면 PASSKEY403_3', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const options = (stepUp?: string) =>
      call('POST', '/passkeys/registration/options', { token, stepUp });

    expect(outcome(await options())).toBe('403 PASSKEY403_2');
    expect(outcome(await options('not-a-token'))).toBe('403 PASSKEY403_3');
    expect(outcome(await options('a'.repeat(43)))).toBe('403 PASSKEY403_3');
    // 다른 동작으로 받은 토큰
    expect(outcome(await options(await stepUp(token, 'USER_WITHDRAW', undefined, 'cred-1')))).toBe(
      '403 PASSKEY403_3',
    );
    // 5분이 지난 토큰
    const expired = await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-1');
    vi.setSystemTime(T0 + 5 * 60 * 1000);
    expect(outcome(await options(expired))).toBe('403 PASSKEY403_3');
  });

  it('재확인 토큰은 43자이고 한 번만 쓸 수 있다', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const publicKey = await stepUpOptions(token, 'PASSKEY_REGISTER');
    const verified = await call('POST', '/step-up/verify', {
      token,
      body: { credential: fakeAssertion(publicKey, 'cred-1') },
    });

    expect(verified).toMatchObject({ status: 200, isSuccess: true });
    const { stepUpToken, expiresIn } = verified.result as {
      stepUpToken: string;
      expiresIn: number;
    };
    expect(stepUpToken).toMatch(TOKEN);
    expect(expiresIn).toBe(300);

    const first = await call('POST', '/passkeys/registration/options', {
      token,
      stepUp: stepUpToken,
    });
    const second = await call('POST', '/passkeys/registration/options', {
      token,
      stepUp: stepUpToken,
    });
    expect(first.status).toBe(200);
    expect(outcome(second)).toBe('403 PASSKEY403_3');

    // 재확인에 쓴 시각이 목록에 남는다
    const list = (await call('GET', '/passkeys', { token })).result as {
      passkeys: { lastUsedAt: string | null }[];
    };
    expect(list.passkeys[0]?.lastUsedAt).toBe('2026-12-02T03:04:05.000Z');
  });

  it('재확인 options: 본문이 규칙에 맞지 않으면 COMMON400_1, 패스키가 없으면 PASSKEY403_1, 지울 대상이 없으면 PASSKEY404_1 이다', async () => {
    const token = await login();
    const options = (body: unknown) => call('POST', '/step-up/options', { token, body });

    expect(outcome(await options({ action: 'USER_WITHDRAW' }))).toBe('403 PASSKEY403_1');

    await register(token, { id: 'cred-1' });
    expect(outcome(await options({}))).toBe('400 COMMON400_1');
    expect(outcome(await options({ action: 'TRANSFER' }))).toBe('400 COMMON400_1');
    // 대상이 있는 동작에는 targetId 가 있어야 하고, 없는 동작에는 넣지 않는다
    expect(outcome(await options({ action: 'PASSKEY_DELETE' }))).toBe('400 COMMON400_1');
    expect(outcome(await options({ action: 'PASSKEY_DELETE', targetId: 1 }))).toBe(
      '400 COMMON400_1',
    );
    expect(outcome(await options({ action: 'PASSKEY_DELETE', targetId: '01' }))).toBe(
      '400 COMMON400_1',
    );
    expect(outcome(await options({ action: 'USER_WITHDRAW', targetId: '1' }))).toBe(
      '400 COMMON400_1',
    );
    expect(outcome(await options({ action: 'PASSKEY_DELETE', targetId: '99' }))).toBe(
      '404 PASSKEY404_1',
    );

    const reply = await options({ action: 'USER_WITHDRAW', targetId: null });
    expect(reply).toMatchObject({ status: 200, isSuccess: true });
    expect(reply.result).toMatchObject({
      publicKey: {
        rpId: location.hostname,
        userVerification: 'required',
        allowCredentials: [{ type: 'public-key', id: 'cred-1', transports: ['internal'] }],
      },
      expiresIn: 300,
    });
  });

  it('재확인 verify: challenge 는 한 번만 쓸 수 있고(PASSKEY400_1), 내 패스키가 아니거나 등록 응답이면 PASSKEY400_2 다', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const verify = (credential: unknown) =>
      call('POST', '/step-up/verify', { token, body: { credential } });

    const publicKey = await stepUpOptions(token, 'USER_WITHDRAW');
    const credential = fakeAssertion(publicKey, 'cred-1');
    expect((await verify(credential)).status).toBe(200);
    expect(outcome(await verify(credential))).toBe('400 PASSKEY400_1');

    expect(await stepUp(token, 'USER_WITHDRAW', undefined, 'cred-unknown')).toBe(
      '400 PASSKEY400_2',
    );

    // 재확인 challenge 로 만든 등록 응답(webauthn.create)은 받지 않는다
    const again = await stepUpOptions(token, 'USER_WITHDRAW');
    const created = fakeAttestation(
      { challenge: again.challenge } as PublicKeyCredentialCreationOptionsJSON,
      { id: 'cred-1' },
    );
    expect(outcome(await verify(created))).toBe('400 PASSKEY400_2');

    // 남의 패스키로는 확인할 수 없다
    const other = await login('other');
    await register(other, { id: 'cred-other' });
    expect(await stepUp(token, 'USER_WITHDRAW', undefined, 'cred-other')).toBe('400 PASSKEY400_2');
  });

  it('재확인 verify: 모양이 틀린 요청은 challenge 를 소모하지 않는다', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const verify = (credential: unknown) =>
      call('POST', '/step-up/verify', { token, body: { credential } });

    // 진행 중인 challenge 가 없어도 모양부터 본다
    expect(outcome(await verify({ id: 'cred-1', response: {} }))).toBe('400 PASSKEY400_2');

    const publicKey = await stepUpOptions(token, 'USER_WITHDRAW');
    const credential = fakeAssertion(publicKey, 'cred-1');
    expect(outcome(await verify({ ...credential, response: { signature: 'AQID' } }))).toBe(
      '400 PASSKEY400_2',
    );
    expect((await verify(credential)).status).toBe(200);
  });

  it('삭제: 재확인 토큰이 그 패스키를 지우겠다고 받은 것이어야 한다 (targetId 가 다르면 PASSKEY403_3)', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const remove = (id: number, stepUp?: string) =>
      call('DELETE', `/passkeys/${id}`, { token, stepUp });

    expect(outcome(await remove(1))).toBe('403 PASSKEY403_2');
    // 다른 패스키(없는 99번은 options 에서 막히므로 1번)를 지우겠다고 받은 토큰으로 2번을 지우려 한다
    expect(outcome(await remove(2, await stepUp(token, 'PASSKEY_DELETE', '1', 'cred-1')))).toBe(
      '403 PASSKEY403_3',
    );
    // 다른 동작으로 받은 토큰
    expect(
      outcome(await remove(1, await stepUp(token, 'USER_WITHDRAW', undefined, 'cred-1'))),
    ).toBe('403 PASSKEY403_3');

    const deleted = await remove(1, await stepUp(token, 'PASSKEY_DELETE', '1', 'cred-1'));
    expect(deleted).toMatchObject({ status: 200, isSuccess: true });
    expect(deleted.result).toBeUndefined();
    expect((await call('GET', '/passkeys', { token })).result).toEqual({ passkeys: [] });
    // 패스키가 없는 사람이 헤더 없이 부르면 PASSKEY403_1 이다
    expect(outcome(await remove(1))).toBe('403 PASSKEY403_1');
  });

  it('남의 패스키는 지울 수 없다 (PASSKEY404_1)', async () => {
    const token = await login();
    await register(token, { id: 'cred-1' });
    const other = await login('other');
    await register(other, { id: 'cred-other' });

    expect(
      outcome(
        await call('POST', '/step-up/options', {
          token,
          body: { action: 'PASSKEY_DELETE', targetId: '2' },
        }),
      ),
    ).toBe('404 PASSKEY404_1');
  });

  it('방금 등록한 패스키로는 먼저 등록한 패스키를 지울 수 없다 (PASSKEY403_5). 자기 자신은 지울 수 있다', async () => {
    const token = await withTwoPasskeys();

    // 고를 수 있는 패스키에서도 빠진다
    const options = await stepUpOptions(token, 'PASSKEY_DELETE', '1');
    expect(options.allowCredentials?.map((c) => c.id)).toEqual(['cred-1']);
    expect(await stepUp(token, 'PASSKEY_DELETE', '1', 'cred-2')).toBe('403 PASSKEY403_5');
    // 목록은 그대로다. 승인은 거절됐어도 인증은 된 것이라, 그 패스키를 쓴 시각은 남는다 (cred-1 은 추가 등록 때 썼다)
    const list = (await call('GET', '/passkeys', { token })).result as {
      passkeys: { passkeyId: number; lastUsedAt: string | null }[];
    };
    expect(list.passkeys.map((p) => p.passkeyId)).toEqual([1, 2]);
    expect(list.passkeys[1]?.lastUsedAt).toBe('2026-12-02T03:04:05.000Z');

    // 먼저 등록한 패스키로는 나중 것을 지울 수 있고, 새 패스키도 자기 자신은 지울 수 있다
    expect(await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-1')).toMatch(TOKEN);
    const self = await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-2');
    expect(self).toMatch(TOKEN);
    expect((await call('DELETE', '/passkeys/2', { token, stepUp: self })).status).toBe(200);
  });

  it('등록한 지 72시간이 지난 패스키는 먼저 등록한 패스키의 삭제도 승인한다', async () => {
    await withTwoPasskeys(1); // cred-2 는 T0 + 1시간에 등록했다

    // 71시간 뒤: 아직 승인할 수 없다
    vi.setSystemTime(T0 + 72 * HOUR);
    expect(await stepUp(await login(), 'PASSKEY_DELETE', '1', 'cred-2')).toBe('403 PASSKEY403_5');

    // 72시간 뒤: 승인할 수 있다
    vi.setSystemTime(T0 + 73 * HOUR);
    const token = await login();
    const options = await stepUpOptions(token, 'PASSKEY_DELETE', '1');
    expect(options.allowCredentials?.map((c) => c.id)).toEqual(['cred-1', 'cred-2']);
    const grant = await stepUp(token, 'PASSKEY_DELETE', '1', 'cred-2');
    expect((await call('DELETE', '/passkeys/1', { token, stepUp: grant })).status).toBe(200);
  });

  it('토큰을 받는 데 쓴 패스키가 그사이 지워졌으면 그 토큰은 쓸 수 없다 (PASSKEY403_3)', async () => {
    const token = await withTwoPasskeys();
    // cred-2 로 추가 등록 토큰을 받아 둔 뒤, cred-1 로 cred-2 를 지운다
    const held = await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-2');
    const grant = await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-1');
    expect((await call('DELETE', '/passkeys/2', { token, stepUp: grant })).status).toBe(200);

    expect(
      outcome(await call('POST', '/passkeys/registration/options', { token, stepUp: held })),
    ).toBe('403 PASSKEY403_3');
  });

  it('지운 패스키의 번호는 다시 쓰지 않는다: 받아 둔 토큰이 나중에 등록한 패스키에 통하지 않는다', async () => {
    const token = await withTwoPasskeys();
    // cred-2(2번)로 추가 등록 토큰을, cred-1 로 2번을 지우겠다는 토큰을 두 개 받아 둔다
    const heldByDeleted = await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-2');
    const heldForDeleted = await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-1');
    const grant = await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-1');
    expect((await call('DELETE', '/passkeys/2', { token, stepUp: grant })).status).toBe(200);

    // 가장 큰 번호를 지운 뒤 새로 등록해도 2번을 다시 쓰지 않는다
    const added = await register(
      token,
      { id: 'cred-3' },
      await stepUp(token, 'PASSKEY_REGISTER', undefined, 'cred-1'),
    );
    expect(added.result).toMatchObject({ passkeyId: 3 });

    // 지운 패스키로 받은 토큰은 쓸 수 없고, 2번을 지우겠다던 토큰은 새 패스키를 지우지 못한다
    expect(
      outcome(
        await call('POST', '/passkeys/registration/options', { token, stepUp: heldByDeleted }),
      ),
    ).toBe('403 PASSKEY403_3');
    expect(outcome(await call('DELETE', '/passkeys/2', { token, stepUp: heldForDeleted }))).toBe(
      '404 PASSKEY404_1',
    );
    const list = (await call('GET', '/passkeys', { token })).result as {
      passkeys: { passkeyId: number }[];
    };
    expect(list.passkeys.map((p) => p.passkeyId)).toEqual([1, 3]);
  });

  it('패스키를 지우면 진행 중이던 등록 · 재확인 challenge 도 버린다 (PASSKEY400_1)', async () => {
    const token = await withTwoPasskeys();
    const pending = await stepUpOptions(token, 'USER_WITHDRAW');
    const grant = await stepUp(token, 'PASSKEY_DELETE', '2', 'cred-1');
    // 지우기 직전에 재확인을 하나 더 시작해 둔다
    const open = await stepUpOptions(token, 'USER_WITHDRAW');
    expect(pending.challenge).not.toBe(open.challenge);
    await call('DELETE', '/passkeys/2', { token, stepUp: grant });

    expect(
      outcome(
        await call('POST', '/step-up/verify', {
          token,
          body: { credential: fakeAssertion(open, 'cred-1') },
        }),
      ),
    ).toBe('400 PASSKEY400_1');
  });
});
