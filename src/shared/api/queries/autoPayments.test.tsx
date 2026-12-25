// 멈추기 응답은 보낸 사람의 것으로만 쓴다
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { ok } from '@/mocks/fixtures/auth';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';
import { useStopAutoPayment } from './autoPayments';
import { queryKeys } from './keys';

const KEY = { searchId: 1, versionNo: 1 };

it('응답을 기다리는 사이 다른 계정으로 바뀌면 그 응답을 어느 계정에도 넣지 않는다', async () => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let asked = false;
  server.use(
    http.post('*/auto-payments/7/cancel', async () => {
      asked = true;
      await held;
      return HttpResponse.json(
        ok({
          serverTime: '2026-12-25T03:00:00Z',
          autoPayment: {
            autoPaymentId: 7,
            ...KEY,
            status: 'CANCELLED',
            reason: 'USER',
            charge: 'NONE',
            checkoutId: null,
            orderName: null,
            amount: null,
            searchedAmount: null,
            currency: null,
            card: null,
            noticeSentAt: null,
            scheduledAt: null,
            cancellable: false,
            createdAt: '2026-12-25T02:59:00Z',
            finishedAt: '2026-12-25T03:00:00Z',
          },
        }),
      );
    }),
  );
  const client = newQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { userId: first } = signInMock();
  const stop = renderHook(({ owner }) => useStopAutoPayment(owner, KEY), {
    wrapper,
    initialProps: { owner: first },
  });
  act(() => stop.result.current.mutate(7));
  await waitFor(() => expect(asked).toBe(true));

  const { userId: second } = signInMockElsewhere({
    sub: 'other',
    email: 'other@example.com',
    name: '다른 사람',
  });
  expect(second).not.toBe(first);
  stop.rerender({ owner: second });
  answer();
  await waitFor(() => expect(stop.result.current.isSuccess).toBe(true));
  for (const owner of [first, second]) {
    expect(client.getQueryData(queryKeys.searchAutoPayment(owner, 1, 1))).toBeUndefined();
  }
});
