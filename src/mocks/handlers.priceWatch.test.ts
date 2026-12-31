// Mock 조건부 자동 결제: 서명 준비 · 걸기 · 목록 (백엔드 PriceWatchRegisterService · PriceWatchService)
import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { env } from '@/shared/lib/env';
import { fakeAssertion } from '@/test/fakePasskey';
import { readyToPay } from '@/test/payApp';
import { mockDb } from './db';
import { newNotices } from './fixtures/notifications';
import { priceWatchView } from './priceWatchEngine';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

type Signing = Schemas['PriceWatchSigning'];
type Watch = Schemas['PriceWatch'];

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

const TERMS = {
  searchId: 1,
  versionNo: 1,
  targetAmount: 500_000,
  deadline: '2026-12-10',
  travelerIds: [1, 2],
  personalInfoAgreed: true,
};
const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const prepare = (changes: object = {}) =>
  call<Signing>('POST', '/price-watches/signing-options', { ...TERMS, ...changes });
const signed = ({ signingRequestId, publicKey }: Signing) => ({
  signingRequestId,
  credential: fakeAssertion(publicKey as { challenge: string }, 'cred-1'),
});
const register = (body: unknown) => call<Watch>('POST', '/price-watches', body);
const start = async (changes?: object) => register(signed((await prepare(changes)).result));
const list = async () =>
  (await call<Schemas['PriceWatchList']>('GET', '/price-watches')).result.priceWatches;

beforeEach(() => {
  // 한국 시각 12월 1일 정오
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T03:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('POST /price-watches/signing-options', () => {
  it('서버가 확정한 조건을 준다. 12시간 간격이면 하루 두 번 검색한다', async () => {
    readyToPay(AUTO);
    const { result } = await prepare({ checkHour: 21, waitMinutes: 5 });
    expect(result.signingRequestId).toMatch(/^pws_/);
    expect(result.terms).toMatchObject({
      destination: '도쿄',
      departureDate: '2026-12-18',
      returnDate: '2026-12-21',
      targetAmount: 500_000,
      intervalHours: 12,
      checkTimes: ['09:17', '21:17'],
      waitMinutes: 5,
      nightPaymentAgreed: false,
    });
    expect((await prepare({ intervalHours: 24, checkHour: 21 })).result.terms.checkTimes).toEqual([
      '21:17',
    ]);
  });

  it.each([
    ['AUTOPAY422_4', { checkHour: 2 }],
    ['AUTOPAY422_2', { deadline: '2026-12-01' }],
    ['AUTOPAY422_2', { deadline: '2026-12-18' }],
    ['AUTOPAY422_1', { targetAmount: 8_000_000 }],
    ['MANDATE422_2', { targetAmount: 9_000_001 }],
    ['CHECKOUT400_2', { travelerIds: [1] }],
    ['COMMON400_1', { personalInfoAgreed: false }],
    ['COMMON400_1', { intervalHours: 6 }],
    ['COMMON400_1', { checkHour: 24 }],
    ['COMMON400_1', { checkHour: 10.5 }],
  ])('%s: %o', async (code, changes) => {
    readyToPay(AUTO);
    expect((await prepare(changes)).code).toBe(code);
  });

  it('하루 짧은 대안을 골랐어도 여권은 처음 검색한 귀국일로 본다', async () => {
    const selection = { flightOfferId: 151, stayOfferId: 401, addonIds: [] };
    const search = { scenario: 'alternatives', selection } as const;
    readyToPay({ ...AUTO, search, passportUntil: '2026-12-20' });
    expect((await prepare()).code).toBe('CHECKOUT400_4');
  });

  it('결제 권한이 자동 결제를 허락하지 않거나 기한 전에 끝나면 거절한다', async () => {
    const { sign } = readyToPay();
    expect((await prepare()).code).toBe('MANDATE409_2');
    sign({ approvalMode: 'AUTO_AFTER_NOTICE', validUntil: '2026-12-09' });
    expect((await prepare()).code).toBe('AUTOPAY422_3');
  });
});

describe('POST /price-watches', () => {
  it('서명하면 걸리고, 하나가 있는 동안에는 또 걸 수 없다. 서명은 한 번만 쓴다', async () => {
    readyToPay(AUTO);
    const body = signed((await prepare()).result);
    const { status, result } = await register(body);
    expect(status).toBe(200);
    expect(result).toMatchObject({
      status: 'WATCHING',
      active: true,
      roundCount: 0,
      lastAmount: null,
      // 한국 시각 12월 1일 21:17
      nextCheckAt: '2026-12-01T12:17:00.000Z',
    });
    expect((await register(body)).code).toBe('AUTOPAY410_1');
    expect((await prepare()).code).toBe('AUTOPAY409_3');
  });

  it('회차가 지나면 확인한 금액이 쌓이고, 기한이 지나면 끝난다', async () => {
    readyToPay(AUTO);
    await start();
    // 로그인은 그보다 먼저 만료되므로 규칙을 바로 부른다
    const at = (time: string) => priceWatchView(mockDb.priceWatchesOf(1)[0]!, Date.parse(time));
    expect((await list())[0]).toEqual(at('2026-12-01T03:00:00Z'));
    expect(at('2026-12-01T12:17:05Z')).toMatchObject({
      status: 'SEARCHING',
      roundCount: 1,
      lastAmount: null,
    });
    const watch = at('2026-12-02T03:00:00Z');
    expect(watch).toMatchObject({
      status: 'WATCHING',
      roundCount: 2,
      nextCheckAt: '2026-12-02T12:17:00.000Z',
    });
    // 기한 날의 마지막 회차 뒤에는 백엔드처럼 기한이 끝나는 때를 준다
    expect(at('2026-12-10T12:30:00Z')).toMatchObject({
      status: 'WATCHING',
      nextCheckAt: '2026-12-10T15:00:00.000Z',
    });
    expect(watch.lastAmount).toBeGreaterThan(500_000);
    expect(watch.lowestAmount).toBeLessThanOrEqual(watch.lastAmount!);
    expect(at('2026-12-10T15:00:00Z')).toMatchObject({
      status: 'EXPIRED',
      active: false,
      nextCheckAt: null,
      finishedAt: '2026-12-10T15:00:00.000Z',
    });
    expect(
      newNotices([], [], mockDb.priceWatchesOf(1), [], Date.parse('2026-12-11T00:00:00Z')),
    ).toMatchObject([
      {
        type: 'PRICE_WATCH_ENDED',
        subject: '도쿄 조건부 자동 결제',
        searchId: 1,
        checkoutId: null,
      },
    ]);
  });
});

describe('POST /price-watches/{id}/cancel', () => {
  it('멈추면 끝나고, 다시 걸 수 있다. 이미 끝난 것은 그대로 준다', async () => {
    readyToPay(AUTO);
    await start();
    const stop = () => call<Watch>('POST', '/price-watches/1/cancel');
    const { result } = await stop();
    expect(result).toMatchObject({ status: 'CANCELLED', reason: 'USER', active: false });
    vi.setSystemTime(Date.now() + 60_000);
    expect((await stop()).result.finishedAt).toBe(result.finishedAt);
    expect(newNotices([], [], mockDb.priceWatchesOf(1), [], Date.now())).toEqual([]);
    expect((await start()).status).toBe(200);
    expect((await list()).map((w) => w.status)).toEqual(['WATCHING', 'CANCELLED']);
  });

  it('탈퇴로 목록이 줄어도 남은 것과 번호가 겹치지 않는다', async () => {
    readyToPay(AUTO);
    await start();
    const [mine] = mockDb.priceWatchesOf(1);
    const other = mockDb.addPriceWatch({ ...mine!, userId: 2 });
    mockDb.withdrawUser(1);
    const next = mockDb.addPriceWatch({ ...mine!, userId: 3 });
    expect(next.priceWatchId).not.toBe(other.priceWatchId);
    mockDb.savePriceWatch({ ...next, cancelledAt: Date.now() });
    expect(mockDb.priceWatchesOf(2)).toEqual([other]);
  });

  it('없는 번호면 AUTOPAY404_3', async () => {
    readyToPay(AUTO);
    expect((await call('POST', '/price-watches/9/cancel')).code).toBe('AUTOPAY404_3');
  });
});
