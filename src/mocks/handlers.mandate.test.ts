import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { env } from '@/shared/lib/env';
import { fakeAssertion } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { mockDb, type MockMandate } from './db';
import { challengeOf, mandateView, validityOf } from './fixtures/mandate';

vi.mock('@simplewebauthn/browser');

type SigningBody = Schemas['MandateSigningBody'];
type Signing = Schemas['MandateSigning'];
type Mandate = Schemas['Mandate'];

/** 로그인한 사람에게 패스키와 카드를 하나씩 만들어 준다 */
function ready() {
  const { userId } = signInMock();
  mockDb.addPasskey({
    userId,
    credentialId: 'cred-1',
    transports: ['internal'],
    backedUp: false,
  });
  const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
  return { userId, paymentMethodId };
}

const bodyOf = (paymentMethodId: number, changes: Partial<SigningBody> = {}): SigningBody => ({
  paymentMethodId,
  perPaymentLimit: 300_000,
  monthlyLimit: 1_000_000,
  allowFlight: true,
  allowStay: true,
  allowExperience: false,
  termType: 'ONE_YEAR',
  approvalMode: 'PASSKEY_EVERY_PAYMENT',
  ...changes,
});

/** Mock API 에 요청한다. result 는 성공이면 응답 결과, 입력값 오류면 필드별 메시지다 */
async function call(method: string, path: string, body?: unknown) {
  const token = session.get()?.accessToken;
  const response = await fetch(`${env.apiBaseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  const { code, result } = (await response.json()) as { code: string; result?: unknown };
  return { outcome: `${response.status} ${code}`, result };
}

const prepare = (body: unknown) => call('POST', '/mandates/signing-options', body);
const register = (body: unknown) => call('POST', '/mandates', body);

/** 서명을 준비해 패스키(credentialId)로 서명한 등록 본문을 만든다 */
async function signed(paymentMethodId: number, changes?: Partial<SigningBody>, id = 'cred-1') {
  const signing = (await prepare(bodyOf(paymentMethodId, changes))).result as Signing;
  const options = signing.publicKey as unknown as Parameters<typeof fakeAssertion>[0];
  return { signingRequestId: signing.signingRequestId, credential: fakeAssertion(options, id) };
}

/** 카드 번호마다 결제 권한에 묶였는지 */
async function links() {
  const { result } = await call('GET', '/payment-methods');
  const { paymentMethods } = result as Schemas['PaymentMethodList'];
  return Object.fromEntries(paymentMethods.map((m) => [m.paymentMethodId, m.linkedToMandate]));
}

describe('Mock 결제 권한 서명 준비 (POST /mandates/signing-options)', () => {
  it('권한 증명서와, 서명 원문의 해시를 challenge 로 한 패스키 옵션을 준다', async () => {
    const { userId, paymentMethodId } = ready();

    const reply = await prepare(bodyOf(paymentMethodId));

    expect(reply.outcome).toBe('200 COMMON200');
    const result = reply.result as Signing;
    expect(result.signingRequestId).toMatch(/^msr_[A-Za-z0-9_-]{22}$/);
    expect(result.document).toMatchObject({
      cardCompany: '목업카드',
      cardLast4: '4821',
      perPaymentLimit: 300_000,
      monthlyLimit: 1_000_000,
      allowedItems: ['FLIGHT', 'STAY'],
      approvalMode: 'PASSKEY_EVERY_PAYMENT',
    });
    expect(result.publicKey).toMatchObject({
      challenge: await challengeOf(result.signedPayload),
      allowCredentials: [{ id: 'cred-1' }],
      userVerification: 'required',
    });
    const payload = JSON.parse(result.signedPayload) as Record<string, unknown>;
    expect(payload).toMatchObject({ type: 'trupass.mandate.v1', userId, paymentMethodId });
    expect(payload).toMatchObject(result.document);
    expect(Object.keys(payload)).toEqual(Object.keys(payload).sort());
    const left = Date.parse(result.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(290_000);
    expect(left).toBeLessThanOrEqual(300_000);
  });

  it('다시 준비하면 이전 서명 요청은 새 요청으로 바뀌고, 한 번만 꺼낼 수 있다', async () => {
    const { userId, paymentMethodId } = ready();
    const first = (await prepare(bodyOf(paymentMethodId))).result as Signing;
    const second = (await prepare(bodyOf(paymentMethodId))).result as Signing;

    expect(second.signingRequestId).not.toBe(first.signingRequestId);
    expect(mockDb.takeSigningRequest(userId)?.signingRequestId).toBe(second.signingRequestId);
    expect(mockDb.takeSigningRequest(userId)).toBeUndefined();
  });

  it.each<[string, Partial<Record<keyof SigningBody, unknown>>, string]>([
    ['카드가 없다', { paymentMethodId: undefined }, 'paymentMethodId'],
    ['한도가 0 이다', { perPaymentLimit: 0 }, 'perPaymentLimit'],
    [
      '월 한도가 1회 한도보다 작다',
      { perPaymentLimit: 500_000, monthlyLimit: 100_000 },
      'monthlyLimitAtLeastPerPaymentLimit',
    ],
    ['허용 항목이 없다', { allowFlight: false, allowStay: false }, 'anyItemAllowed'],
    ['CUSTOM 인데 끝 날짜가 없다', { termType: 'CUSTOM' }, 'validUntilOnlyForCustom'],
    ['CUSTOM 이 아닌데 끝 날짜가 있다', { validUntil: '2027-01-01' }, 'validUntilOnlyForCustom'],
  ])('%s: 400 COMMON400_1', async (_, changes, field) => {
    const { userId, paymentMethodId } = ready();
    const reply = await prepare({ ...bodyOf(paymentMethodId), ...changes });
    expect(reply.outcome).toBe('400 COMMON400_1');
    expect(Object.keys(reply.result as object)).toEqual([field]);
    expect(mockDb.takeSigningRequest(userId)).toBeUndefined();
  });

  it.each([{ termType: 'FOREVER' }, { termType: 'CUSTOM', validUntil: '2027-02-30' }])(
    '읽을 수 없는 값이면 400 COMMON400 (%o)',
    async (changes) => {
      const { paymentMethodId } = ready();
      const reply = await prepare({ ...bodyOf(paymentMethodId), ...changes });
      expect(reply.outcome).toBe('400 COMMON400');
    },
  );

  it('직접 정한 끝 날짜가 1년을 넘거나 지났으면 400 MANDATE400_1', async () => {
    const { paymentMethodId } = ready();
    for (const validUntil of ['2000-01-01', '2999-12-31']) {
      const reply = await prepare(bodyOf(paymentMethodId, { termType: 'CUSTOM', validUntil }));
      expect(reply.outcome).toBe('400 MANDATE400_1');
    }
  });

  it('남의 카드나 삭제한 카드면 404 PAYMENT404_2', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    const theirs = mockDb.addPaymentMethod({ userId: other.userId });
    const { userId, paymentMethodId } = ready();
    mockDb.deletePaymentMethod(paymentMethodId);

    for (const id of [theirs.paymentMethodId, paymentMethodId, 999]) {
      expect((await prepare(bodyOf(id))).outcome).toBe('404 PAYMENT404_2');
    }
    expect(mockDb.takeSigningRequest(userId)).toBeUndefined();
  });

  it('로그인과 등록된 패스키가 필요하다', async () => {
    expect((await prepare(bodyOf(1))).outcome).toBe('401 COMMON401');

    const { userId } = signInMock();
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId });
    expect((await prepare(bodyOf(paymentMethodId))).outcome).toBe('403 PASSKEY403_1');
  });
});

describe('Mock 결제 권한 등록 (POST /mandates)', () => {
  it('서명한 내용으로 결제 권한을 등록하고 카드를 묶는다', async () => {
    const { userId, paymentMethodId } = ready();

    const reply = await register(await signed(paymentMethodId));

    expect(reply.outcome).toBe('201 COMMON201');
    const mandate = reply.result as Mandate;
    expect(mandate).toMatchObject({
      mandateId: 1,
      paymentMethod: { paymentMethodId, cardCompany: '목업카드', cardLast4: '4821' },
      perPaymentLimit: 300_000,
      monthlyLimit: 1_000_000,
      allowFlight: true,
      allowStay: true,
      allowExperience: false,
      termType: 'ONE_YEAR',
      approvalMode: 'PASSKEY_EVERY_PAYMENT',
      status: 'ACTIVE',
      revokedAt: null,
      monthlyUsedAmount: 0,
    });
    expect(mandate.mandateNo).toMatch(/^TP-M-\d{6}01$/);
    expect(await links()).toEqual({ [paymentMethodId]: true });
    expect(mockDb.passkeysOf(userId)[0]?.lastUsedAt).not.toBeNull();
  });

  it('다시 등록하면 이전 권한은 폐기되고 카드 연결이 새 카드로 옮겨 간다', async () => {
    const { userId, paymentMethodId } = ready();
    const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
    await register(await signed(paymentMethodId));

    expect((await register(await signed(second))).outcome).toBe('201 COMMON201');

    expect(mockDb.mandatesOf(userId).map((m) => m.status)).toEqual(['ACTIVE', 'REVOKED']);
    expect(mockDb.mandatesOf(userId)[1]?.revokedAt).not.toBeNull();
    expect(await links()).toEqual({ [paymentMethodId]: false, [second]: true });
  });

  describe('다른 탭에서 등록한 결제 권한', () => {
    /** 다른 탭이 이 카드로 결제 권한을 등록해 저장소에 남겼다 */
    function registeredElsewhere(userId: number, paymentMethodId: number) {
      const other: MockMandate = {
        mandateId: 1,
        userId,
        paymentMethodId,
        termType: 'ONE_YEAR',
        document: { validUntil: '2099-12-31' } as MockMandate['document'],
        signedPayload: 'other-tab',
        status: 'ACTIVE',
        signedAt: new Date().toISOString(),
        revokedAt: null,
      };
      localStorage.setItem('tp.mock.mandates', JSON.stringify([other]));
    }

    it('저장소가 바뀌었다는 알림을 받으면 다시 읽는다', async () => {
      const { userId, paymentMethodId } = ready();
      const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
      expect(await links()).toEqual({ [paymentMethodId]: false, [second]: false });

      registeredElsewhere(userId, paymentMethodId);
      window.dispatchEvent(new StorageEvent('storage', { key: 'tp.mock.mandates' }));

      expect(await links()).toEqual({ [paymentMethodId]: true, [second]: false });
    });

    it('알림이 오기 전에 이 탭에서 등록해도 다른 탭의 권한을 폐기하고 번호가 겹치지 않는다', async () => {
      const { userId, paymentMethodId } = ready();
      const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
      expect(await links()).toEqual({ [paymentMethodId]: false, [second]: false });
      registeredElsewhere(userId, paymentMethodId);

      expect((await register(await signed(second))).outcome).toBe('201 COMMON201');

      expect(mockDb.mandatesOf(userId).map((m) => [m.mandateId, m.status])).toEqual([
        [2, 'ACTIVE'],
        [1, 'REVOKED'],
      ]);
      expect(await links()).toEqual({ [paymentMethodId]: false, [second]: true });
    });
  });

  it('저장소에 쓰지 못해도 이 탭에서 등록한 권한을 잃지 않는다', async () => {
    const { userId, paymentMethodId } = ready();
    const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
    // 저장 공간이 모자라 결제 권한만 쓰지 못한다. 읽기는 된다
    const setItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === 'tp.mock.mandates') throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    onTestFinished(() => write.mockRestore());

    expect((await register(await signed(paymentMethodId))).outcome).toBe('201 COMMON201');
    // 다른 탭의 알림이 와도 이 탭에만 있는 목록을 버리지 않는다
    window.dispatchEvent(new StorageEvent('storage', { key: 'tp.mock.mandates' }));
    expect((await register(await signed(second))).outcome).toBe('201 COMMON201');

    expect(mockDb.mandatesOf(userId).map((m) => [m.mandateId, m.status])).toEqual([
      [2, 'ACTIVE'],
      [1, 'REVOKED'],
    ]);
  });

  it('서명 요청은 한 번만 쓸 수 있고, 새로 준비하면 이전 요청은 쓸 수 없다', async () => {
    const { userId, paymentMethodId } = ready();
    const first = await signed(paymentMethodId);
    const second = await signed(paymentMethodId);
    expect((await register(first)).outcome).toBe('410 MANDATE410_1');
    // 다른 번호로 부른 것도 서명 요청을 소모한다
    expect((await register(second)).outcome).toBe('410 MANDATE410_1');

    const third = await signed(paymentMethodId);
    expect((await register(third)).outcome).toBe('201 COMMON201');
    expect((await register(third)).outcome).toBe('410 MANDATE410_1');
    expect(mockDb.mandatesOf(userId)).toHaveLength(1);
  });

  it('5분이 지난 서명 요청이면 410 MANDATE410_1', async () => {
    const { userId, paymentMethodId } = ready();
    const body = await signed(paymentMethodId);
    const saved = mockDb.takeSigningRequest(userId)!;
    mockDb.saveSigningRequest(userId, { ...saved, expiresAt: Date.now() - 1 });
    expect((await register(body)).outcome).toBe('410 MANDATE410_1');
  });

  it('준비한 뒤 유효기간이 지났으면 400 MANDATE400_1 이고 쓰던 권한은 그대로다', async () => {
    const { userId, paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    const body = await signed(paymentMethodId);
    const saved = mockDb.takeSigningRequest(userId)!;
    const document = { ...saved.document, validUntil: '2000-01-01' };
    mockDb.saveSigningRequest(userId, { ...saved, document });

    expect((await register(body)).outcome).toBe('400 MANDATE400_1');
    expect(mockDb.mandatesOf(userId).map((m) => m.status)).toEqual(['ACTIVE']);
  });

  it('다른 원문에 서명했거나 내 패스키가 아니면 400 MANDATE400_2', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    mockDb.addPasskey({
      userId: other.userId,
      credentialId: 'cred-other',
      transports: ['internal'],
      backedUp: false,
    });
    const { userId, paymentMethodId } = ready();
    const earlier = await signed(paymentMethodId);
    const latest = await signed(paymentMethodId);

    const mixed = { ...latest, credential: earlier.credential };
    expect((await register(mixed)).outcome).toBe('400 MANDATE400_2');
    const theirs = await signed(paymentMethodId, {}, 'cred-other');
    expect((await register(theirs)).outcome).toBe('400 MANDATE400_2');
    expect(mockDb.mandatesOf(userId)).toEqual([]);
  });

  it('본문이 틀린 요청은 서명 요청을 소모하지 않는다', async () => {
    const { paymentMethodId } = ready();
    const body = await signed(paymentMethodId);
    const empty = await register({ signingRequestId: '' });
    expect(empty.outcome).toBe('400 COMMON400_1');
    expect(Object.keys(empty.result as object)).toEqual(['signingRequestId', 'credential']);
    const broken = await register({ ...body, credential: { id: 'x' } });
    expect(broken.outcome).toBe('400 MANDATE400_2');

    expect((await register(body)).outcome).toBe('201 COMMON201');
  });

  it('준비한 뒤 카드를 삭제했으면 404 PAYMENT404_2, 로그인하지 않았으면 401', async () => {
    const { userId, paymentMethodId } = ready();
    const body = await signed(paymentMethodId);
    mockDb.deletePaymentMethod(paymentMethodId);
    expect((await register(body)).outcome).toBe('404 PAYMENT404_2');
    expect(mockDb.mandatesOf(userId)).toEqual([]);

    session.clear();
    expect((await register(body)).outcome).toBe('401 COMMON401');
  });

  it('유효기간이 지나면 EXPIRED 로 보이고 카드 연결이 풀린다', async () => {
    const { userId, paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    const mandate = mockDb.mandatesOf(userId)[0]!;
    const card = mockDb.paymentMethodsOf(userId)[0]!;
    // 마지막 날은 한국 시간 24시까지 유효하다
    const end = Date.parse(`${mandate.document.validUntil}T23:59:59+09:00`);

    expect(mandateView(mandate, end).status).toBe('ACTIVE');
    expect(mockDb.cardLinked(card, end)).toBe(true);
    expect(mandateView(mandate, end + 1000).status).toBe('EXPIRED');
    expect(mockDb.cardLinked(card, end + 1000)).toBe(false);
  });
});

describe('Mock 내 결제 권한 조회 (GET /mandates/me)', () => {
  const me = async () => {
    const reply = await call('GET', '/mandates/me');
    return { ...reply, result: reply.result as Schemas['MandateMe'] };
  };

  it('등록하지 않았으면 registered 가 false 이고 mandate 는 null 이다', async () => {
    ready();
    expect(await me()).toEqual({
      outcome: '200 COMMON200',
      result: { registered: false, mandate: null },
    });
  });

  it('등록한 결제 권한을 등록 응답과 같은 모양으로 준다', async () => {
    const { paymentMethodId } = ready();
    const registered = (await register(await signed(paymentMethodId))).result as Mandate;
    expect((await me()).result).toEqual({ registered: true, mandate: registered });
  });

  it('다시 등록하면 새 권한만 준다', async () => {
    const { userId, paymentMethodId } = ready();
    const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
    await register(await signed(paymentMethodId));
    await register(await signed(second));
    expect((await me()).result.mandate).toMatchObject({
      mandateId: 2,
      paymentMethod: { paymentMethodId: second },
    });
  });

  it('유효기간이 지났거나 폐기한 권한은 없는 것으로 본다', async () => {
    const { userId, paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    const mandate = mockDb.mandatesOf(userId)[0]!;
    const end = Date.parse(`${mandate.document.validUntil}T23:59:59+09:00`);
    expect(mockDb.activeMandateOf(userId, end)?.mandateId).toBe(mandate.mandateId);
    expect(mockDb.activeMandateOf(userId, end + 1000)).toBeUndefined();

    mandate.status = 'REVOKED';
    expect((await me()).result).toEqual({ registered: false, mandate: null });
  });

  it('남의 결제 권한은 주지 않고, 로그인하지 않았으면 401', async () => {
    const { paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect((await me()).result).toEqual({ registered: false, mandate: null });

    session.clear();
    expect((await me()).outcome).toBe('401 COMMON401');
  });
});

describe('Mock 결제 권한 폐기 (DELETE /mandates/{mandateId})', () => {
  const revoke = (mandateId: number | string) => call('DELETE', `/mandates/${mandateId}`);

  it('폐기하면 REVOKED 와 폐기 시각을 주고, 내 결제 권한과 카드 연결에서 빠진다', async () => {
    const { paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    expect(await links()).toEqual({ [paymentMethodId]: true });

    const reply = await revoke(1);

    expect(reply.outcome).toBe('200 COMMON200');
    expect(reply.result).toEqual({
      mandateId: 1,
      status: 'REVOKED',
      revokedAt: expect.any(String),
    });
    expect((await call('GET', '/mandates/me')).result).toEqual({
      registered: false,
      mandate: null,
    });
    expect(await links()).toEqual({ [paymentMethodId]: false });
    // 폐기한 권한도 증명서로는 볼 수 있다
    const certificate = (await call('GET', '/mandates/1')).result as Schemas['MandateCertificate'];
    expect(certificate).toMatchObject({
      status: 'REVOKED',
      revokedAt: (reply.result as Schemas['MandateRevoked']).revokedAt,
    });
  });

  it('이미 폐기했거나 유효기간이 지났으면 MANDATE409_1', async () => {
    const { userId, paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    await revoke(1);
    expect((await revoke(1)).outcome).toBe('409 MANDATE409_1');

    await register(await signed(paymentMethodId));
    // 폐기하기 직전에 저장소에서 다시 읽으므로 저장소의 유효기간을 고친다
    const stored = JSON.parse(localStorage.getItem('tp.mock.mandates')!) as MockMandate[];
    stored[1]!.document.validUntil = '2020-01-01';
    localStorage.setItem('tp.mock.mandates', JSON.stringify(stored));
    expect((await revoke(2)).outcome).toBe('409 MANDATE409_1');
    expect(mockDb.mandatesOf(userId)[0]).toMatchObject({ mandateId: 2, status: 'ACTIVE' });
  });

  it('없거나 남의 권한이면 MANDATE404_1, 로그인하지 않았으면 401', async () => {
    const { paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    expect((await revoke(2)).outcome).toBe('404 MANDATE404_1');
    expect((await revoke('abc')).outcome).toBe('404 MANDATE404_1');

    signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect((await revoke(1)).outcome).toBe('404 MANDATE404_1');

    session.clear();
    expect((await revoke(1)).outcome).toBe('401 COMMON401');
  });
});

describe('Mock 권한 증명서 조회 (GET /mandates/{mandateId})', () => {
  const certificate = async (mandateId: number | string) => {
    const reply = await call('GET', `/mandates/${mandateId}`);
    return { ...reply, result: reply.result as Schemas['MandateCertificate'] };
  };

  it('등록 응답과 같은 필드에 서명한 원문을 더해 준다', async () => {
    const { paymentMethodId } = ready();
    const signing = (await prepare(bodyOf(paymentMethodId))).result as Signing;
    const options = signing.publicKey as unknown as Parameters<typeof fakeAssertion>[0];
    const body = {
      signingRequestId: signing.signingRequestId,
      credential: fakeAssertion(options, 'cred-1'),
    };
    const registered = (await register(body)).result as Mandate;

    expect(await certificate(registered.mandateId)).toEqual({
      outcome: '200 COMMON200',
      result: { ...registered, passkeyDeviceName: null, signedPayload: signing.signedPayload },
    });
  });

  it('폐기했거나 유효기간이 지난 권한도 그때의 상태로 준다', async () => {
    const { userId, paymentMethodId } = ready();
    const second = mockDb.addPaymentMethod({ userId }).paymentMethodId;
    await register(await signed(paymentMethodId));
    await register(await signed(second));
    const revoked = (await certificate(1)).result;
    expect(revoked.status).toBe('REVOKED');
    expect(revoked.revokedAt).toEqual(expect.any(String));

    mockDb.mandatesOf(userId)[0]!.document.validUntil = '2020-01-01';
    expect((await certificate(2)).result).toMatchObject({ status: 'EXPIRED', revokedAt: null });
  });

  it('없거나 남의 권한이면 MANDATE404_1, 로그인하지 않았으면 401', async () => {
    const { paymentMethodId } = ready();
    await register(await signed(paymentMethodId));
    expect((await certificate(2)).outcome).toBe('404 MANDATE404_1');
    expect((await certificate('abc')).outcome).toBe('404 MANDATE404_1');

    signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect((await certificate(1)).outcome).toBe('404 MANDATE404_1');

    session.clear();
    expect((await certificate(1)).outcome).toBe('401 COMMON401');
  });
});

describe('결제 권한 유효기간 (validityOf)', () => {
  /** 한국 시간 2026-12-01 00:30 (UTC 로는 전날이다) */
  const NOW = Date.parse('2026-11-30T15:30:00Z');

  it('오늘(한국 날짜)부터 6개월 · 1년 뒤의 하루 전까지다', () => {
    expect(validityOf({ termType: 'SIX_MONTHS' }, NOW)).toEqual({
      validFrom: '2026-12-01',
      validUntil: '2027-05-31',
    });
    expect(validityOf({ termType: 'ONE_YEAR' }, NOW)?.validUntil).toBe('2027-11-30');
    // 6개월 뒤에 31일이 없으면 말일(2월 28일)로 보고 하루를 뺀다
    const aug31 = Date.parse('2026-08-31T03:00:00Z');
    expect(validityOf({ termType: 'SIX_MONTHS' }, aug31)?.validUntil).toBe('2027-02-27');
  });

  it('직접 정한 끝은 오늘부터 1년이 되는 날까지만 받는다', () => {
    const custom = (validUntil: string) => validityOf({ termType: 'CUSTOM', validUntil }, NOW);
    expect(custom('2026-12-01')?.validUntil).toBe('2026-12-01');
    expect(custom('2027-11-30')?.validUntil).toBe('2027-11-30');
    expect(custom('2026-11-30')).toBeNull();
    expect(custom('2027-12-01')).toBeNull();
  });
});
