import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { mockDb } from '@/mocks/db';
import { ok } from '@/mocks/fixtures/auth';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { ApiError } from '../client';
import { revokeMandate, type Mandate } from '../mandate';
import type { PaymentMethodList } from '../paymentMethod';
import { queryKeys } from './keys';
import {
  useClearMyMandate,
  useMandateCertificate,
  useMyMandate,
  useSetMyMandate,
} from './mandates';
import { useLinkPaymentMethod, useUnlinkPaymentMethod } from './paymentMethods';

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

  it.each([
    ['AUTO_AFTER_NOTICE', 'AUTO_AFTER_NOTICE'],
    ['SOMETHING_NEW', 'UNKNOWN'],
  ])('승인 방식 %s 이 와도 권한 전체를 버리지 않는다', async (approvalMode, read) => {
    signInMock();
    respond({ registered: true, mandate: { ...MANDATE, approvalMode } });
    const { result } = setup();
    await waitFor(() => expect(result.current.me.data).toEqual({ ...MANDATE, approvalMode: read }));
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

describe('권한 증명서 (useMandateCertificate)', () => {
  const CERTIFICATE = {
    ...MANDATE,
    passkeyDeviceName: null,
    signedPayload: '{"holderName":"여행자"}',
  };

  function render(mandateId: number | null, enabled?: boolean) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useMandateCertificate(mandateId, { enabled }), { wrapper }).result;
  }

  const respond = (result: unknown) =>
    server.use(http.get('*/mandates/:mandateId', () => HttpResponse.json(ok(result))));

  it('권한 증명서를 받는다', async () => {
    signInMock();
    const asked: string[] = [];
    server.use(
      http.get('*/mandates/:mandateId', ({ params }) => {
        asked.push(String(params.mandateId));
        return HttpResponse.json(ok(CERTIFICATE));
      }),
    );
    const result = render(2);
    await waitFor(() => expect(result.current.data).toEqual(CERTIFICATE));
    expect(asked).toEqual(['2']);
  });

  it('기기 이름이 빠져 와도 없는 것으로 본다', async () => {
    signInMock();
    // undefined 인 키는 JSON 에서 빠진다
    respond({ ...CERTIFICATE, passkeyDeviceName: undefined });
    const result = render(2);
    await waitFor(() => expect(result.current.data?.passkeyDeviceName).toBeNull());
  });

  it.each([
    ['서명한 원문 없음', { ...CERTIFICATE, signedPayload: '' }],
    ['기기 이름이 글자가 아님', { ...CERTIFICATE, passkeyDeviceName: 3 }],
    ['권한의 한도 없음', { ...CERTIFICATE, monthlyLimit: null }],
  ])('응답이 약속한 형식이 아니면 실패로 본다: %s', async (_, result) => {
    signInMock();
    respond(result);
    const hook = render(2);
    // 형식이 틀린 응답은 한 번 더 물어본 뒤에 실패로 본다
    await waitFor(() => expect(hook.current.isError).toBe(true), { timeout: 3000 });
    expect(hook.current.error).toBeInstanceOf(ApiError);
  });

  it('없는 권한이면 다시 묻지 않고 실패한다 (Mock API)', async () => {
    signInMock();
    const result = render(99);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ status: 404, code: 'MANDATE404_1' });
  });

  it('번호가 없거나 enabled 가 false 면 묻지 않는다', async () => {
    signInMock();
    const asked = vi.fn();
    server.use(http.get('*/mandates/:mandateId', () => void asked()));
    const none = render(null);
    const off = render(2, false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(none.current.fetchStatus).toBe('idle');
    expect(off.current.fetchStatus).toBe('idle');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('결제 권한 폐기 요청 (revokeMandate)', () => {
  const REVOKED = { mandateId: 2, status: 'REVOKED', revokedAt: '2026-12-21T00:00:00Z' };
  const respond = (result: unknown) =>
    server.use(http.delete('*/mandates/:mandateId', () => HttpResponse.json(ok(result))));

  it('폐기하고 폐기 시각을 받는다', async () => {
    signInMock();
    respond(REVOKED);
    await expect(revokeMandate(2)).resolves.toEqual({ revokedAt: REVOKED.revokedAt });
  });

  it('없는 권한이면 서버의 에러 코드로 실패한다 (Mock API)', async () => {
    signInMock();
    await expect(revokeMandate(99)).rejects.toMatchObject({ status: 404, code: 'MANDATE404_1' });
  });

  it.each([
    ['result 없음', undefined],
    ['다른 권한', { ...REVOKED, mandateId: 3 }],
    ['폐기되지 않음', { ...REVOKED, status: 'ACTIVE' }],
    ['폐기 시각 없음', { ...REVOKED, revokedAt: null }],
  ])('응답이 약속한 형식이 아니면 실패로 본다: %s', async (_, result) => {
    signInMock();
    respond(result);
    await expect(revokeMandate(2)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('폐기한 결제 권한 반영 (useClearMyMandate · useUnlinkPaymentMethod)', () => {
  const LATER: Mandate = {
    ...MANDATE,
    mandateId: 3,
    paymentMethod: { ...MANDATE.paymentMethod, paymentMethodId: 8 },
  };

  /** 카드 두 장(7, 8)과 이 결제 권한을 받아 둔 화면 */
  function setup(mandate: Mandate) {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({
        set: useSetMyMandate(),
        link: useLinkPaymentMethod(),
        clear: useClearMyMandate(),
        unlink: useUnlinkPaymentMethod(),
      }),
      { wrapper },
    );
    client.setQueryData(queryKeys.paymentMethods, {
      customerKey: 'cus',
      paymentMethods: [7, 8].map((paymentMethodId) => ({
        paymentMethodId,
        linkedToMandate: false,
      })),
    });
    const register = (m: Mandate) => {
      result.current.set(m);
      result.current.link(m);
    };
    const revoke = (m: Mandate) => {
      result.current.clear(m.mandateId);
      result.current.unlink(m);
    };
    const now = () => ({
      mine: client.getQueryData<Mandate | null>(queryKeys.myMandate)?.mandateId ?? null,
      linked: client
        .getQueryData<PaymentMethodList>(queryKeys.paymentMethods)
        ?.paymentMethods.filter((m) => m.linkedToMandate)
        .map((m) => m.paymentMethodId),
    });
    register(mandate);
    return { client, register, revoke, now };
  }

  it('내 결제 권한에서 빼고 카드 연결을 풀며, 받아 둔 증명서는 다시 받게 한다', () => {
    const { client, revoke, now } = setup(MANDATE);
    client.setQueryData(queryKeys.mandateCertificate(2), { status: 'ACTIVE' });
    expect(now()).toEqual({ mine: 2, linked: [7] });

    revoke(MANDATE);

    expect(now()).toEqual({ mine: null, linked: [] });
    expect(client.getQueryState(queryKeys.mandateCertificate(2))?.isInvalidated).toBe(true);
  });

  it('폐기한 권한의 등록 응답이 늦게 와도 되살리지 않고, 새로 등록한 권한은 반영한다', () => {
    const { register, revoke, now } = setup(MANDATE);
    revoke(MANDATE);
    register(MANDATE);
    expect(now()).toEqual({ mine: null, linked: [] });

    register(LATER);
    expect(now()).toEqual({ mine: 3, linked: [8] });
  });

  it('그사이 새로 등록한 권한은 건드리지 않는다', () => {
    const { revoke, now } = setup(LATER);
    revoke(MANDATE);
    expect(now()).toEqual({ mine: 3, linked: [8] });
  });
});
