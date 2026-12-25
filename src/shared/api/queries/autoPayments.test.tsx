import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { failure, ok } from '@/mocks/fixtures/auth';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { server } from '@/test/server';
import { useAutoPaymentOpen, useMyAutoPayment, useStopAutoPayment } from './autoPayments';
import { queryKeys } from './keys';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const PENDING = {
  autoPaymentId: 3,
  searchId: 11,
  versionNo: 1,
  status: 'SCHEDULED',
  reason: null,
  charge: 'NONE',
  checkoutId: 9,
  orderName: '도쿄 여행',
  amount: 594_400,
  searchedAmount: 590_000,
  currency: 'KRW',
  card: { cardCompany: '목업카드', cardLast4: '4821' },
  noticeSentAt: '2026-12-25T00:00:00Z',
  scheduledAt: '2026-12-25T00:03:00Z',
  cancellable: true,
  createdAt: '2026-12-24T23:58:00Z',
  finishedAt: null,
};
const MINE = {
  serverTime: '2026-12-25T00:01:00Z',
  available: true,
  blocked: null,
  pending: PENDING,
};

const respond = (result: unknown) =>
  server.use(http.get('*/auto-payments/me', () => HttpResponse.json(ok(result))));

function setup(owner: number | undefined) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    (id: number | undefined) => ({ mine: useMyAutoPayment(id), open: useAutoPaymentOpen(id) }),
    { wrapper, initialProps: owner },
  );
}

describe('내 자동 결제 (useMyAutoPayment)', () => {
  it('켤 수 있는지와 기다리는 자동 결제를 받은 때와 함께 읽는다', async () => {
    const { userId } = signInMock();
    respond(MINE);
    const from = performance.now();
    const { result } = setup(userId);
    await waitFor(() => expect(result.current.open).toBe(true));
    const { data } = result.current.mine;
    expect(data).toMatchObject({
      serverTime: MINE.serverTime,
      blocked: null,
      pending: { autoPaymentId: 3, status: 'SCHEDULED', amount: 594_400, cancellable: true },
    });
    expect(data!.receivedAt).toBeGreaterThanOrEqual(from);
    expect(data!.receivedAt).toBeLessThanOrEqual(performance.now());
  });

  it('모르는 상태 · 까닭 · 돈의 상태는 UNKNOWN 으로 둔다', async () => {
    const { userId } = signInMock();
    respond({
      ...MINE,
      pending: { ...PENDING, status: 'PAUSED', reason: 'WEATHER', charge: 'HALF' },
    });
    const { result } = setup(userId);
    await waitFor(() => expect(result.current.mine.isSuccess).toBe(true));
    expect(result.current.mine.data?.pending).toMatchObject({
      status: 'UNKNOWN',
      reason: 'UNKNOWN',
      charge: 'UNKNOWN',
    });
  });

  it('견적을 받기 전이면 주문 · 금액 · 카드가 없다', async () => {
    const { userId } = signInMock();
    const { autoPaymentId, searchId, versionNo, createdAt } = PENDING;
    const early = { autoPaymentId, searchId, versionNo, createdAt };
    respond({
      ...MINE,
      pending: { ...early, status: 'PREPARING', charge: 'NONE', cancellable: true },
    });
    const { result } = setup(userId);
    await waitFor(() => expect(result.current.mine.isSuccess).toBe(true));
    expect(result.current.mine.data?.pending).toMatchObject({
      checkoutId: null,
      amount: null,
      card: null,
      scheduledAt: null,
    });
  });

  it.each([
    ['열리지 않음', { ...MINE, available: false }],
    ['available 없음', { ...MINE, available: undefined }],
    ['available 이 글자', { ...MINE, available: 'true' }],
    ['result 없음', undefined],
  ])('서버가 열었다고 답하지 않으면 숨긴다: %s', async (_, result) => {
    const { userId } = signInMock();
    respond(result);
    const { result: hook } = setup(userId);
    await waitFor(() => expect(hook.current.mine.isPending).toBe(false));
    expect(hook.current.open).toBe(false);
  });

  it('조회에 실패하면 다시 묻지 않고 숨긴다', async () => {
    const { userId } = signInMock();
    let asked = 0;
    server.use(
      http.get('*/auto-payments/me', () => {
        asked += 1;
        return HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 });
      }),
    );
    const { result } = setup(userId);
    await waitFor(() => expect(result.current.mine.isError).toBe(true));
    expect(result.current.open).toBe(false);
    expect(asked).toBe(1);
  });

  it('계정이 바뀌면 앞 사람의 값을 보이지 않고, 로그인하지 않았으면 묻지 않는다', async () => {
    const { userId } = signInMock();
    respond(MINE);
    const { result, rerender } = setup(userId);
    await waitFor(() => expect(result.current.open).toBe(true));
    rerender(userId + 1);
    expect(result.current.open).toBe(false);
    expect(result.current.mine.data).toBeUndefined();
    rerender(undefined);
    expect(result.current.mine.fetchStatus).toBe('idle');
  });
});

describe('자동 결제 멈추기 (useStopAutoPayment)', () => {
  it('응답을 기다리는 사이 다른 계정으로 바뀌면 그 응답을 어느 계정에도 넣지 않는다', async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let asked = false;
    server.use(
      http.post('*/auto-payments/3/cancel', async () => {
        asked = true;
        await held;
        const stopped = { ...PENDING, status: 'CANCELLED', reason: 'USER', cancellable: false };
        return HttpResponse.json(ok({ serverTime: MINE.serverTime, autoPayment: stopped }));
      }),
    );
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { userId: first } = signInMock();
    const stop = renderHook(
      (owner: number) => useStopAutoPayment(owner, { searchId: 11, versionNo: 1 }),
      { wrapper, initialProps: first },
    );
    act(() => stop.result.current.mutate(3));
    await waitFor(() => expect(asked).toBe(true));

    const { userId: second } = signInMockElsewhere({
      sub: 'other',
      email: 'other@example.com',
      name: '다른 사람',
    });
    expect(second).not.toBe(first);
    stop.rerender(second);
    answer();
    await waitFor(() => expect(stop.result.current.isSuccess).toBe(true));
    for (const owner of [first, second]) {
      expect(client.getQueryData(queryKeys.searchAutoPayment(owner, 11, 1))).toBeUndefined();
    }
  });
});
