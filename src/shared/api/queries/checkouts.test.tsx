import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { ok } from '@/mocks/fixtures/auth';
import type { CheckoutProgress, CheckoutStatus } from '@/shared/api/checkout';
import { signInMock } from '@/test/mockSession';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';
import { useCheckout, useKeepCheckout } from './checkouts';
import { queryKeys } from './keys';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const progress = (status: CheckoutStatus): CheckoutProgress => ({
  checkoutId: 1,
  status,
  totalAmount: 812_000,
  currency: 'KRW',
  failureCode: null,
  items: [],
  steps: [],
  createdAt: '2026-12-22T00:00:00Z',
  approvedAt: '2026-12-22T00:01:00Z',
  finishedAt: null,
  cancellation: null,
  autoPaid: false,
  draft: null,
});

/** 받아 둔 내 여행과 결제 권한이 있는 앱 */
function setup() {
  const client = newQueryClient();
  client.setQueryData(queryKeys.tripList, { upcoming: [], past: [], cancelled: [] });
  client.setQueryData(queryKeys.myMandate, null);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const stale = () =>
    [queryKeys.tripList, queryKeys.myMandate].map((k) => client.getQueryState(k)?.isInvalidated);
  return { client, wrapper, stale };
}

describe('주문이 끝나면 내 여행과 이번 달에 쓴 금액을 다시 읽는다', () => {
  it.each(['COMPLETED', 'COMPENSATED', 'NEEDS_MANUAL_REVIEW'] as const)(
    '조회해서 %s 로 바뀐 것을 봤을 때',
    async (status) => {
      signInMock();
      server.use(http.get('*/checkouts/1', () => HttpResponse.json(ok(progress(status)))));
      const { client, wrapper, stale } = setup();
      client.setQueryData(queryKeys.checkout(1), progress('IN_PROGRESS'));
      const { result } = renderHook(() => useCheckout(1), { wrapper });
      await waitFor(() => expect(result.current.data?.status).toBe(status));
      expect(stale()).toEqual([true, true]);
    },
  );

  it('승인 결과를 확인하다 이미 끝난 것을 알게 됐을 때 (캐시에 바로 넣는 경우)', () => {
    const { userId } = signInMock();
    const { wrapper, stale } = setup();
    const { result } = renderHook(() => useKeepCheckout(), { wrapper });
    result.current.progress(userId, progress('IN_PROGRESS'));
    expect(stale()).toEqual([false, false]);
    result.current.progress(userId, progress('COMPLETED'));
    expect(stale()).toEqual([true, true]);
  });

  it('이미 알던 상태를 다시 읽었을 때는 다시 부르지 않는다', async () => {
    signInMock();
    server.use(http.get('*/checkouts/1', () => HttpResponse.json(ok(progress('COMPLETED')))));
    const { client, wrapper, stale } = setup();
    client.setQueryData(queryKeys.checkout(1), progress('COMPLETED'));
    const { result } = renderHook(() => useCheckout(1), { wrapper });
    await waitFor(() => expect(result.current.isFetchedAfterMount).toBe(true));
    expect(stale()).toEqual([false, false]);
  });
});
