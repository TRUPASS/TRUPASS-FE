import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { env } from '@/shared/lib/env';
import { fakeAssertion } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { readyToPay } from '@/test/payApp';
import { WAIT_MS } from './autoPaymentEngine';
import { mockDb } from './db';
import { searchPhase } from './fixtures/search';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

type State = Schemas['AutoPaymentState'];

async function call<T>(method: string, path: string, body?: unknown) {
  const response = await fetch(`${env.apiBaseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.get()!.accessToken}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { code, result } = (await response.json()) as { code: string; result?: T };
  return { status: response.status, code, result: result! };
}

const START = {
  flightSentence: '12월 18일 인천에서 도쿄, 성인 2명',
  staySentence: '',
  experienceSentence: '',
};
type Signing = Schemas['AutoPaymentSigning'];
const prepare = (terms: object) =>
  call<Signing>('POST', '/auto-payments/signing-options', { ...START, ...terms });
/** 서명 준비가 준 값에 패스키로 서명한 것 */
const signed = ({ signingRequestId, publicKey }: Signing, passkey = 'cred-1') => ({
  signingRequestId,
  credential: fakeAssertion(publicKey as { challenge: string }, passkey),
});
const search = (autoPayment: unknown, sentences = START) =>
  call<Schemas['SearchStarted']>('POST', '/searches', { ...sentences, autoPayment });
/** 자동 결제를 켜고 검색을 시작한다. 서명 준비가 거절하면 그 답을 준다 */
async function start(terms: object) {
  const prepared = await prepare(terms);
  if (prepared.status === 200) return search(signed(prepared.result));
  return prepared as unknown as Awaited<ReturnType<typeof search>>;
}
const both = { travelerIds: [1, 2], personalInfoAgreed: true };
const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const stateOf = async () =>
  (await call<State>('GET', '/searches/2/versions/1/auto-payment')).result.autoPayment!;

/** 이 시각만큼 지난 것으로 한다 */
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** 2번 검색이 끝난 순간으로 간다 */
function endSearch() {
  const search = mockDb.findSearch(2, 1)!;
  let { endedAt } = searchPhase(search, Date.now());
  while (endedAt === undefined) {
    pass(500);
    ({ endedAt } = searchPhase(search, Date.now()));
  }
  vi.setSystemTime(endedAt);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T03:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('서명에 쓴 패스키', () => {
  it('서명이 확인되면 쓴 시각을 남기고 초기화 요청을 취소한다. 확인되지 않은 서명으로는 바꾸지 않는다', async () => {
    readyToPay(AUTO);
    const now = Date.now();
    mockDb.addPasskeyReset({
      userId: 1,
      requestedAt: now,
      availableAt: now + 86_400_000,
      expiresAt: now + 2 * 86_400_000,
    });
    const lastUsedAt = () => mockDb.passkeysOf(1)[0]!.lastUsedAt;
    const bad = await search(signed((await prepare(both)).result, 'cred-9'));
    expect(bad.code).toBe('AUTOPAY400_1');
    expect(lastUsedAt()).toBeNull();
    expect(mockDb.openPasskeyReset(1, now)).toBeDefined();

    expect((await start(both)).status).toBe(200);
    expect(lastUsedAt()).toBe(new Date(now).toISOString());
    expect(mockDb.openPasskeyReset(1, now)).toBeUndefined();
  });
});

describe('POST /auto-payments/signing-options', () => {
  it('서버가 확정한 조건을 준다. 최대 금액은 결제 권한의 1회 한도이고, 대기 시간은 없으면 3분이다', async () => {
    readyToPay(AUTO);
    const { result } = await prepare({ ...both, flightSentence: ` ${START.flightSentence} ` });
    expect(result.signingRequestId).toMatch(/^aps_/);
    expect(result.terms).toEqual({
      ...START,
      travelerIds: [1, 2],
      maxAmount: 9_000_000,
      currency: 'KRW',
      waitMinutes: 3,
    });
    expect(Date.parse(result.expiresAt) - Date.now()).toBe(5 * 60_000);
    expect(mockDb.findSearch(2, 1)).toBeUndefined();
  });

  it('대기 시간은 3~7분이고, 패스키가 없으면 PASSKEY403_1 이다', async () => {
    readyToPay(AUTO);
    for (const waitMinutes of [2, 8, 3.5, '5']) {
      expect(await prepare({ ...both, waitMinutes })).toMatchObject({ code: 'COMMON400_1' });
    }
    expect((await prepare({ ...both, waitMinutes: 7 })).result.terms.waitMinutes).toBe(7);
    mockDb.deletePasskey(1);
    expect(await prepare(both)).toMatchObject({ status: 403, code: 'PASSKEY403_1' });
  });
});

describe('POST /searches 의 autoPayment', () => {
  it('서명은 한 번만, 5분 안에, 서명한 문장에만 쓸 수 있다', async () => {
    readyToPay(AUTO);
    const refused = async (autoPayment: unknown, code: string, sentences = START) => {
      expect(await search(autoPayment, sentences)).toMatchObject({ code });
      expect(mockDb.findSearch(2, 1)).toBeUndefined();
    };
    // 서명 없이 여행자만 보내던 예전 모양
    await refused(both, 'COMMON400_1');

    const other = { ...START, staySentence: '역 근처' };
    const first = signed((await prepare(both)).result);
    await refused(first, 'AUTOPAY400_1', other);
    await refused(first, 'AUTOPAY410_1');
    // 새로 준비하면 앞의 것은 쓸 수 없다
    const old = signed((await prepare(both)).result);
    await prepare(both);
    await refused(old, 'AUTOPAY410_1');
    await refused(signed((await prepare(both)).result, 'cred-x'), 'AUTOPAY400_1');

    const late = signed((await prepare(both)).result);
    pass(5 * 60_000);
    await refused(late, 'AUTOPAY410_1');
    expect(await search(signed((await prepare(both)).result))).toMatchObject({ status: 200 });
  });

  it('켜지 않으면 자동 결제 번호가 null 이고 상태도 없다', async () => {
    readyToPay(AUTO);
    const { result } = await call<Schemas['SearchStarted']>('POST', '/searches', START);
    expect(result.autoPaymentId).toBeNull();
    expect(await stateOf()).toBeNull();
  });

  it.each([
    [{ travelerIds: [], personalInfoAgreed: true }, 400, 'COMMON400_1'],
    [{ travelerIds: [1, 1], personalInfoAgreed: true }, 400, 'COMMON400_1'],
    [{ travelerIds: [1, 2], personalInfoAgreed: false }, 400, 'COMMON400_1'],
    [{ travelerIds: [1, 99], personalInfoAgreed: true }, 404, 'TRAVELER404_1'],
  ])('%j 는 거절하고 검색도 시작하지 않는다', async (autoPayment, status, code) => {
    readyToPay(AUTO);
    expect(await start(autoPayment)).toMatchObject({ status, code });
    expect(mockDb.findSearch(2, 1)).toBeUndefined();
  });

  it('여권 정보가 없는 여행자가 있으면 시작하지 않는다', async () => {
    readyToPay({ ...AUTO, passports: 1 });
    expect(await start(both)).toMatchObject({ status: 400, code: 'CHECKOUT400_3' });
    expect(mockDb.findSearch(2, 1)).toBeUndefined();
  });

  it.each([
    [{ approvalMode: 'PASSKEY_EVERY_PAYMENT' }, 409, 'MANDATE409_2'],
    [{ ...AUTO.document, allowedItems: ['FLIGHT'] }, 422, 'MANDATE422_1'],
  ] as const)('결제 권한이 %j 이면 시작하지 않는다', async (document, status, code) => {
    readyToPay({ document: document as (typeof AUTO)['document'] });
    expect(await start(both)).toMatchObject({ status, code });
    expect(mockDb.findSearch(2, 1)).toBeUndefined();
  });

  it('기다리는 자동 결제가 있으면 다시 켤 수 없고, 그 자동 결제를 pending 으로 준다', async () => {
    readyToPay(AUTO);
    await start(both);
    endSearch();
    expect(await start(both)).toMatchObject({ status: 409, code: 'AUTOPAY409_1' });
    const { result } = await call<Schemas['MyAutoPayment']>('GET', '/auto-payments/me');
    expect(result).toMatchObject({
      blocked: { code: 'AUTOPAY409_1' },
      pending: { autoPaymentId: 1, searchId: 2, versionNo: 1 },
    });
  });
});

describe('자동 결제의 상태', () => {
  it('검색이 끝나면 확정 금액을 받고, 메일을 보낸 때부터 3분 뒤 결제해 끝난다', async () => {
    readyToPay(AUTO);
    await start(both);
    expect(await stateOf()).toMatchObject({ status: 'PREPARING', amount: null, cancellable: true });

    endSearch();
    expect(await stateOf()).toMatchObject({ status: 'PREPARING', amount: null });
    pass(2000);
    const quoted = await stateOf();
    expect(quoted).toMatchObject({ status: 'PREPARING', card: { cardLast4: '4821' } });
    expect(quoted.amount).toBeGreaterThan(0);
    pass(2000);
    const waiting = await stateOf();
    expect(waiting).toMatchObject({ status: 'SCHEDULED', charge: 'NONE', cancellable: true });
    expect(Date.parse(waiting.scheduledAt!) - Date.parse(waiting.noticeSentAt!)).toBe(WAIT_MS);

    // 0초가 돼도 서버가 알아챌 때까지는 그대로다
    pass(WAIT_MS);
    expect(await stateOf()).toMatchObject({ status: 'SCHEDULED', cancellable: true });
    pass(2000);
    expect(await stateOf()).toMatchObject({
      status: 'PAYING',
      charge: 'PENDING',
      cancellable: false,
    });
    pass(60_000);
    expect(await stateOf()).toMatchObject({ status: 'COMPLETED', charge: 'PAID', reason: null });
  });

  it('고른 시간만큼 기다리고, 확정 금액이 서명한 최대 금액을 넘으면 결제하지 않는다', async () => {
    const { sign } = readyToPay(AUTO);
    await start({ ...both, waitMinutes: 5 });
    endSearch();
    pass(4000);
    const waiting = await stateOf();
    expect(waiting.maxAmount).toBe(9_000_000);
    expect(Date.parse(waiting.scheduledAt!) - Date.parse(waiting.noticeSentAt!)).toBe(5 * 60_000);
    await call('POST', '/auto-payments/1/cancel');

    sign({ ...AUTO.document, perPaymentLimit: 1000 });
    expect((await start(both)).status).toBe(200);
    // 켠 뒤에 한도를 올려도 서명한 금액이 상한이다
    sign(AUTO.document);
    pass(60_000);
    const { result } = await call<State>('GET', '/searches/3/versions/1/auto-payment');
    expect(result.autoPayment).toMatchObject({
      status: 'SKIPPED',
      reason: 'OVER_PAYMENT_LIMIT',
      maxAmount: 1000,
    });
  });

  it('고른 여행자가 검색한 인원과 다르면 결제하지 않고 끝난다', async () => {
    readyToPay(AUTO);
    await start({ travelerIds: [1], personalInfoAgreed: true });
    endSearch();
    pass(2000);
    expect(await stateOf()).toMatchObject({
      status: 'SKIPPED',
      reason: 'TRAVELER_COUNT_MISMATCH',
      charge: 'NONE',
      cancellable: false,
    });
  });

  it('기다리는 사이 결제 권한이 바뀌면 결제하지 않는다', async () => {
    const { sign } = readyToPay(AUTO);
    await start(both);
    endSearch();
    pass(4000);
    expect(await stateOf()).toMatchObject({ status: 'SCHEDULED' });
    sign({ approvalMode: 'PASSKEY_EVERY_PAYMENT' });
    pass(WAIT_MS + 2000);
    expect(await stateOf()).toMatchObject({
      status: 'FAILED',
      reason: 'MANDATE_UNAVAILABLE',
      charge: 'NONE',
    });
  });

  it('검색을 취소하면 함께 멈춘다', async () => {
    readyToPay(AUTO);
    await start(both);
    await call('POST', '/searches/2/versions/1/cancel');
    expect(await stateOf()).toMatchObject({ status: 'CANCELLED', reason: 'SEARCH_CANCELED' });
  });
});

describe('POST /auto-payments/{id}/cancel', () => {
  const cancel = () => call<State>('POST', '/auto-payments/1/cancel');

  it('멈추면 결제하지 않고, 다시 멈춰도 같은 답을 준다', async () => {
    readyToPay(AUTO);
    await start(both);
    const { status, result } = await cancel();
    expect(status).toBe(200);
    expect(result.autoPayment).toMatchObject({ status: 'CANCELLED', reason: 'USER' });
    pass(60_000);
    expect((await cancel()).result.autoPayment).toEqual(result.autoPayment);
    pass(WAIT_MS * 2);
    expect(await stateOf()).toMatchObject({ status: 'CANCELLED', charge: 'NONE' });
  });

  it('결제가 시작됐으면 멈추지 못한다', async () => {
    readyToPay(AUTO);
    await start(both);
    endSearch();
    pass(4000 + WAIT_MS + 2000);
    expect(await cancel()).toMatchObject({ status: 409, code: 'AUTOPAY409_2' });
  });

  it('남의 자동 결제는 찾을 수 없다', async () => {
    readyToPay(AUTO);
    await start(both);
    signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect(await cancel()).toMatchObject({ status: 404, code: 'AUTOPAY404_1' });
  });
});

describe('결제하지 않았다는 알림', () => {
  const notices = async () =>
    (await call<Schemas['NotificationPage']>('GET', '/notifications')).result.items.map(
      ({ type, subject, checkoutId, searchId }) => ({ type, subject, checkoutId, searchId }),
    );
  const NOT_PAID = { type: 'AUTO_PAYMENT_NOT_PAID', checkoutId: null, searchId: 2 };

  it('견적을 받기 전에 끝나면 주문 이름 대신 "AI 자동 결제"로 한 번만 알린다', async () => {
    readyToPay(AUTO);
    await start({ ...both, travelerIds: [1] });
    expect(await notices()).toEqual([]);
    endSearch();
    pass(4000);
    expect(await notices()).toEqual([{ ...NOT_PAID, subject: 'AI 자동 결제' }]);
    expect(await notices()).toHaveLength(1);
  });

  it('예정 시각에 승인하지 못해도 주문 이름으로 알린다', async () => {
    const { sign } = readyToPay(AUTO);
    await start(both);
    endSearch();
    pass(4000);
    const { orderName } = await stateOf();
    sign({ approvalMode: 'PASSKEY_EVERY_PAYMENT' });
    pass(WAIT_MS + 2000);
    expect(await stateOf()).toMatchObject({ status: 'FAILED', charge: 'NONE' });
    expect(await notices()).toEqual([{ ...NOT_PAID, subject: orderName }]);
  });

  it('사용자가 멈춘 것은 알리지 않고, 결제한 것은 예약의 결과로 알린다', async () => {
    readyToPay(AUTO);
    await start(both);
    await call('POST', '/auto-payments/1/cancel');
    endSearch();
    pass(60_000);
    expect(await notices()).toEqual([]);
    expect((await start(both)).result.autoPaymentId).toBe(2);
    pass(WAIT_MS * 3);
    await notices(); // 이때 승인한 것으로 적힌다. 예약이 끝날 때까지 더 기다린다
    pass(WAIT_MS);
    expect((await notices()).map((n) => [n.type, n.searchId])).toEqual([
      ['BOOKING_CONFIRMED', null],
    ]);
  });
});

describe('메일 링크로 멈추기 (POST /auto-payments/cancel-by-token)', () => {
  /** 로그인 토큰 없이 보낸다. authorization 을 주면 그 값을 붙인다 */
  async function stopByMail(token: unknown, authorization?: string) {
    const response = await fetch(`${env.apiBaseUrl}/auto-payments/cancel-by-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization && { Authorization: authorization }),
      },
      body: JSON.stringify({ token }),
    });
    const { code, result } = (await response.json()) as { code: string; result: unknown };
    return { status: response.status, code, result };
  }
  const LINK = 'mock-stop-1';

  it('메일을 보낸 뒤에야 쓸 수 있고, 로그인하지 않아도 멈춘다. 다시 눌러도 같은 답이다', async () => {
    readyToPay(AUTO);
    await start(both);
    expect(await stopByMail(LINK)).toMatchObject({ status: 404, code: 'AUTOPAY404_2' });
    endSearch();
    pass(4000);
    expect(await stopByMail(LINK)).toMatchObject({ status: 200, result: { status: 'CANCELLED' } });
    expect(await stopByMail(LINK)).toMatchObject({ status: 200, result: { status: 'CANCELLED' } });
    expect(await stateOf()).toMatchObject({ status: 'CANCELLED', reason: 'MAIL_LINK' });
  });

  it('결제가 시작됐으면 멈추지 못한다', async () => {
    readyToPay(AUTO);
    await start(both);
    endSearch();
    pass(4000 + WAIT_MS + 2000);
    expect(await stopByMail(LINK)).toMatchObject({ status: 409, code: 'AUTOPAY409_2' });
  });

  it('탈퇴하면 기다리던 것을 멈추고, 고른 여행자와 링크를 지운다. 나머지 기록은 남는다', async () => {
    readyToPay(AUTO);
    await start(both);
    endSearch();
    pass(4000);
    expect(await stateOf()).toMatchObject({ status: 'SCHEDULED' });
    mockDb.withdrawUser(session.get()!.user.userId);
    expect(await stopByMail(LINK)).toMatchObject({ status: 404, code: 'AUTOPAY404_2' });
    const [kept] = mockDb.everyAutoPayment();
    expect(kept).toMatchObject({ status: 'CANCELLED', reason: 'WITHDRAWN', travelerIds: [] });
    expect(kept!.amount).toBeGreaterThan(0);
  });

  it('토큰이 비었거나 너무 길면 400, 틀린 로그인 토큰을 붙이면 401 이다', async () => {
    readyToPay(AUTO);
    for (const token of ['', ' ', 'x'.repeat(101), undefined]) {
      expect(await stopByMail(token)).toMatchObject({ status: 400, code: 'COMMON400_1' });
    }
    expect(await stopByMail(LINK, 'Bearer mock-access.1.1.1')).toMatchObject({ status: 401 });
  });
});
