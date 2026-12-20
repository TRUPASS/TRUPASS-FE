import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { mockDb } from '@/mocks/db';
import { ok } from '@/mocks/fixtures/auth';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { ApiError } from '../client';
import type { Mandate } from '../mandate';
import { queryKeys } from './keys';
import { useMyMandate, useSetMyMandate } from './mandates';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const MANDATE: Mandate = {
  mandateId: 2,
  mandateNo: 'TP-M-26122002',
  holderName: '여행자',
  paymentMethod: { paymentMethodId: 7, cardCompany: '목업카드', cardLast4: '4821' },
  perPaymentLimit: 2_000_000,
  monthlyLimit: 5_000_000,
  allowFlight: true,
  allowStay: true,
  allowExperience: false,
  termType: 'ONE_YEAR',
  validFrom: '2026-12-20',
  validUntil: '2027-12-19',
  approvalMode: 'PASSKEY_EVERY_PAYMENT',
  status: 'ACTIVE',
  signedAt: '2026-12-20T00:00:00Z',
  revokedAt: null,
  monthlyUsedAmount: 0,
};

function setup(enabled?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => ({ me: useMyMandate({ enabled }), set: useSetMyMandate() }), {
    wrapper,
  });
  return { client, result };
}

const respond = (result: unknown) =>
  server.use(http.get('*/mandates/me', () => HttpResponse.json(ok(result))));

describe('내 결제 권한 (useMyMandate)', () => {
  it('등록하지 않았으면 null 이다 (Mock API)', async () => {
    signInMock();
    const { result } = setup();
    await waitFor(() => expect(result.current.me.isSuccess).toBe(true));
    expect(result.current.me.data).toBeNull();
  });

  it('지금 유효한 결제 권한을 받는다', async () => {
    signInMock();
    respond({ registered: true, mandate: MANDATE });
    const { result } = setup();
    await waitFor(() => expect(result.current.me.data).toEqual(MANDATE));
  });

  it('없다는 응답에 mandate 가 빠져 와도 null 로 본다', async () => {
    signInMock();
    respond({ registered: false });
    const { result } = setup();
    await waitFor(() => expect(result.current.me.isSuccess).toBe(true));
    expect(result.current.me.data).toBeNull();
  });

  it.each([
    ['result 없음', undefined],
    ['registered 없음', { mandate: null }],
    ['등록됐다는데 권한이 없음', { registered: true, mandate: null }],
    ['없다는데 권한이 있음', { registered: false, mandate: MANDATE }],
    ['유효한데 폐기됨', { registered: true, mandate: { ...MANDATE, status: 'REVOKED' } }],
    ['권한의 한도 없음', { registered: true, mandate: { ...MANDATE, monthlyLimit: null } }],
  ])('응답이 약속한 형식이 아니면 실패로 본다: %s', async (_, result) => {
    signInMock();
    respond(result);
    const { result: hook } = setup();
    // 형식이 틀린 응답은 한 번 더 물어본 뒤에 실패로 본다
    await waitFor(() => expect(hook.current.me.isError).toBe(true), { timeout: 3000 });
    expect(hook.current.me.error).toBeInstanceOf(ApiError);
  });

  it('enabled 가 false 면 묻지 않는다', async () => {
    signInMock();
    const asked = vi.fn();
    server.use(http.get('*/mandates/me', () => void asked()));
    const { result } = setup(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.me.fetchStatus).toBe('idle');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('등록한 결제 권한 반영 (useSetMyMandate)', () => {
  it('받아 둔 값을 방금 등록한 권한으로 바꾼다', async () => {
    const { userId } = signInMock();
    mockDb.addPaymentMethod({ userId });
    const { client, result } = setup();
    await waitFor(() => expect(result.current.me.isSuccess).toBe(true));

    act(() => void result.current.set(MANDATE));

    expect(client.getQueryData(queryKeys.myMandate)).toEqual(MANDATE);
  });

  it('먼저 등록한 권한의 응답이 늦게 오면 바꾸지 않는다', () => {
    signInMock();
    const { client, result } = setup(false);
    const later = { ...MANDATE, mandateId: 3 };

    act(() => void result.current.set(later));
    act(() => void result.current.set(MANDATE));

    expect(client.getQueryData(queryKeys.myMandate)).toEqual(later);
  });
  it('다시 불러온 권한보다 먼저 등록한 권한의 응답이 늦게 오면 바꾸지 않는다', async () => {
    signInMock();
    // 다른 탭에서 3 을 등록해 이 탭이 GET 으로 3 을 받았다
    const latest = { ...MANDATE, mandateId: 3, perPaymentLimit: 3_000_000 };
    respond({ registered: true, mandate: latest });
    const { client, result } = setup();
    await waitFor(() => expect(result.current.me.data).toEqual(latest));

    act(() => void result.current.set(MANDATE));

    expect(client.getQueryData(queryKeys.myMandate)).toEqual(latest);
  });

  it('다시 불러와 없다고 나와도 그 전에 받은 번호보다 먼저 등록한 응답은 막는다', async () => {
    signInMock();
    respond({ registered: true, mandate: { ...MANDATE, mandateId: 3 } });
    const { client, result } = setup();
    await waitFor(() => expect(result.current.me.data?.mandateId).toBe(3));
    // 3 이 폐기돼 다시 불러오면 없다고 나온다
    respond({ registered: false, mandate: null });
    await act(() => client.refetchQueries({ queryKey: queryKeys.myMandate }));
    await waitFor(() => expect(result.current.me.data).toBeNull());

    act(() => void result.current.set(MANDATE));

    expect(client.getQueryData(queryKeys.myMandate)).toBeNull();
  });
});
