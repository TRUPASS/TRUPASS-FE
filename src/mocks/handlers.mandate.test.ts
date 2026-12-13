import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { env } from '@/shared/lib/env';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { challengeOf, validityOf } from './fixtures/mandate';

type SigningBody = Schemas['MandateSigningBody'];
type Signing = Schemas['MandateSigning'];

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

/** Mock API 에 서명 준비를 요청한다. result 는 성공이면 서명 준비 결과, 입력값 오류면 필드별 메시지다 */
async function prepare(body: unknown) {
  const token = session.get()?.accessToken;
  const response = await fetch(`${env.apiBaseUrl}/mandates/signing-options`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  const { code, result } = (await response.json()) as { code: string; result?: unknown };
  return { outcome: `${response.status} ${code}`, result };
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
