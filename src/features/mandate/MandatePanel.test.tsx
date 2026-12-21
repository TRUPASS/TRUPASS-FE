import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getResponse, http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { handlers } from '@/mocks/handlers';
import type { Mandate } from '@/shared/api/mandate';
import type { PaymentMethod, PaymentMethodList } from '@/shared/api/paymentMethod';
import { queryKeys } from '@/shared/api/queries/keys';
import { usePaymentMethods } from '@/shared/api/queries/paymentMethods';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { MandatePanel } from './MandatePanel';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const CARD: PaymentMethod = {
  paymentMethodId: 7,
  cardCompany: '목업카드',
  cardType: 'CREDIT',
  cardLast4: '4821',
  expiryMonth: null,
  expiryYear: null,
  status: 'ACTIVE',
  linkedToMandate: true,
  createdAt: '2026-12-20T00:00:00Z',
};

const MANDATE: Mandate = {
  mandateId: 1,
  mandateNo: 'TP-M-26122001',
  holderName: '여행자',
  paymentMethod: { paymentMethodId: 7, cardCompany: '목업카드', cardLast4: '4821' },
  perPaymentLimit: 2_000_000,
  monthlyLimit: 5_000_000,
  allowFlight: true,
  allowStay: true,
  allowExperience: false,
  termType: 'ONE_YEAR',
  validFrom: '2026-12-20',
  validUntil: '2099-12-20',
  approvalMode: 'PASSKEY_EVERY_PAYMENT',
  status: 'ACTIVE',
  signedAt: '2026-12-20T00:00:00Z',
  revokedAt: null,
  monthlyUsedAmount: 0,
};

/** 폐기 응답 */
const revokedBody = (mandateId: number) =>
  ok({ mandateId, status: 'REVOKED', revokedAt: '2026-12-21T00:00:00Z' });

/** 결제수단 관리 화면처럼 카드 목록도 함께 받아 둔다 */
function Screen({ enabled }: { enabled: boolean }) {
  usePaymentMethods({ enabled });
  return <MandatePanel enabled={enabled} />;
}

function renderPanel(enabled = true) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Screen enabled={enabled} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const linked = () =>
    client
      .getQueryData<PaymentMethodList>(queryKeys.paymentMethods)
      ?.paymentMethods.map((m) => m.linkedToMandate);
  return { client, linked };
}

/** 로그인하고 결제 권한을 등록해 둔다 */
function registered() {
  const { userId } = signInMock();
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
        validFrom: '2026-01-01',
        validUntil: '2099-12-20',
        approvalMode: 'PASSKEY_EVERY_PAYMENT',
      },
      signedPayload: '{}',
    },
    Date.now(),
  );
  return { userId, status: () => mockDb.mandatesOf(userId)[0]?.status };
}

const askButton = () => screen.findByRole('button', { name: '결제 권한 폐기' });
const confirm = async () => {
  await userEvent.click(await askButton());
  await userEvent.click(screen.getByRole('button', { name: '폐기 확인' }));
};

describe('결제수단 관리의 결제 권한 (MandatePanel)', () => {
  it('지금 유효한 결제 권한의 내용을 보여 준다', async () => {
    registered();
    renderPanel();
    expect(await screen.findByText('등록됨')).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: '결제 권한' });
    for (const text of ['목업카드 ···· 4821', '2,000,000원', '5,000,000원', '항공권, 숙소']) {
      expect(panel).toHaveTextContent(text);
    }
    expect(panel).toHaveTextContent('2099.12.20까지');
  });

  it('유효한 권한이 없으면 등록으로 안내하고, 폐기는 없다', async () => {
    signInMock();
    renderPanel();
    expect(await screen.findByText('미등록')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '결제 권한 등록' })).toHaveAttribute(
      'href',
      '/pay/mandate',
    );
    expect(screen.queryByRole('button', { name: '결제 권한 폐기' })).toBeNull();
  });

  it('로그인 없이 화면만 볼 때는 묻지 않고 미등록으로 그린다', () => {
    const asked = vi.fn();
    server.use(http.get('*/mandates/me', () => void asked()));
    renderPanel(false);
    expect(screen.getByText('미등록')).toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it('한 번 더 물은 뒤 폐기하고, 카드 연결도 푼다', async () => {
    const { status } = registered();
    const { linked } = renderPanel();
    await userEvent.click(await askButton());
    expect(status()).toBe('ACTIVE');
    await waitFor(() => expect(linked()).toEqual([true]));

    await userEvent.click(screen.getByRole('button', { name: '폐기 확인' }));

    expect(await screen.findByText('결제 권한을 폐기했습니다.')).toBeInTheDocument();
    expect(screen.getByText('미등록')).toBeInTheDocument();
    expect(status()).toBe('REVOKED');
    expect(linked()).toEqual([false]);
  });

  it('카드 목록을 처음 불러오는 사이 폐기하면 폐기 전 목록을 쓰지 않고 다시 불러온다', async () => {
    registered();
    // 첫 조회는 서버가 폐기 전에 읽고 응답만 늦게 보낸다
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const sent = vi.fn();
    server.use(
      http.get(
        '*/payment-methods',
        async ({ request }) => {
          const response = await getResponse(handlers, request);
          await held;
          sent();
          return response;
        },
        { once: true },
      ),
    );
    const { client, linked } = renderPanel();
    await confirm();
    expect(await screen.findByText('결제 권한을 폐기했습니다.')).toBeInTheDocument();
    expect(client.getQueryState(queryKeys.paymentMethods)?.status).not.toBe('error');

    release();
    await waitFor(() => expect(sent).toHaveBeenCalled());
    await waitFor(() => expect(linked()).toBeDefined());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(linked()).toEqual([false]);
    expect(client.getQueryState(queryKeys.paymentMethods)?.status).toBe('success');
  });

  it.each([
    ['같은 카드면 연결을 그대로 둔다', 7, [true, false]],
    ['다른 카드면 폐기한 권한의 카드만 푼다', 8, [false, true]],
  ])(
    '폐기 응답을 기다리는 사이 새로 등록한 권한을 조회로 받았을 때: %s',
    async (_, newCardId, expected) => {
      signInMock();
      const respond = (mandateId: number, paymentMethodId: number) =>
        server.use(
          http.get('*/mandates/me', () =>
            HttpResponse.json(
              ok({
                registered: true,
                mandate: {
                  ...MANDATE,
                  mandateId,
                  paymentMethod: { ...MANDATE.paymentMethod, paymentMethodId },
                },
              }),
            ),
          ),
          http.get('*/payment-methods', () =>
            HttpResponse.json(
              ok({
                customerKey: 'key',
                paymentMethods: [7, 8].map((id) => ({
                  ...CARD,
                  paymentMethodId: id,
                  linkedToMandate: id === paymentMethodId,
                })),
              }),
            ),
          ),
        );
      respond(1, 7);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(
        http.delete('*/mandates/:mandateId', async () => {
          await held;
          return HttpResponse.json(revokedBody(1));
        }),
      );
      const { client, linked } = renderPanel();
      await waitFor(() => expect(linked()).toEqual([true, false]));
      await confirm();

      // 다른 탭에서 새 권한(2)을 등록했고, 이 탭이 조회로 받았다
      respond(2, newCardId);
      await act(() => client.refetchQueries());
      expect(client.getQueryData<Mandate>(queryKeys.myMandate)?.mandateId).toBe(2);
      // 폐기 뒤의 재조회가 실패하면 받아 둔 값이 그대로 남는다
      server.use(
        http.get('*/mandates/me', () => HttpResponse.error()),
        http.get('*/payment-methods', () => HttpResponse.error()),
      );
      release();

      expect(await screen.findByText('결제 권한을 폐기했습니다.')).toBeInTheDocument();
      expect(client.getQueryData<Mandate>(queryKeys.myMandate)?.mandateId).toBe(2);
      expect(linked()).toEqual(expected);
    },
  );

  describe('계정이 바뀔 때', () => {
    const OTHER = { sub: 'other', email: 'other@example.com', name: '다른 사람' };

    /** 번호가 mandateId 인 권한을 가진 것으로 응답한다. 폐기는 늘 성공한다 */
    function respondWith(mandateId: number) {
      const list = (linkedToMandate: boolean) => ({
        customerKey: `key-${mandateId}`,
        paymentMethods: [{ ...CARD, linkedToMandate }],
      });
      server.use(
        http.get('*/mandates/me', () =>
          HttpResponse.json(ok({ registered: true, mandate: { ...MANDATE, mandateId } })),
        ),
        http.get('*/payment-methods', () => HttpResponse.json(ok(list(true)))),
        http.delete('*/mandates/:mandateId', () => HttpResponse.json(revokedBody(mandateId))),
      );
    }
    /** 폐기 뒤의 재조회는 모두 실패한다. 받아 둔 값이 그대로 남는다 */
    const failRefetch = () =>
      server.use(
        http.get('*/mandates/me', () => HttpResponse.error()),
        http.get('*/payment-methods', () => HttpResponse.error()),
      );

    it('앞 사람이 번호가 더 큰 권한을 폐기했어도 다음 사람의 카드 연결을 푼다', async () => {
      signInMock();
      respondWith(10);
      const { client, linked } = renderPanel();
      await waitFor(() => expect(linked()).toEqual([true]));
      await confirm();
      expect(await screen.findByText('결제 권한을 폐기했습니다.')).toBeInTheDocument();

      signInMock(OTHER);
      respondWith(2);
      await act(() => client.resetQueries());
      await waitFor(() => expect(linked()).toEqual([true]));
      await userEvent.click(await askButton());
      failRefetch();
      await userEvent.click(screen.getByRole('button', { name: '폐기 확인' }));

      await waitFor(() => expect(linked()).toEqual([false]));
    });

    it('앞 사람의 폐기 응답이 늦게 와도 다음 사람의 카드 연결을 푸는 데 영향이 없다', async () => {
      signInMock();
      respondWith(10);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(
        http.delete(
          '*/mandates/:mandateId',
          async () => {
            await held;
            return HttpResponse.json(revokedBody(10));
          },
          { once: true },
        ),
      );
      const { client, linked } = renderPanel();
      await waitFor(() => expect(linked()).toEqual([true]));
      await confirm();

      signInMock(OTHER);
      respondWith(2);
      await act(() => client.resetQueries());
      await waitFor(() => expect(linked()).toEqual([true]));
      release();
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      await userEvent.click(await askButton());
      failRefetch();
      await userEvent.click(screen.getByRole('button', { name: '폐기 확인' }));

      await waitFor(() => expect(linked()).toEqual([false]));
    });
  });

  it('물음에서 [취소]하면 그대로 둔다', async () => {
    const { status } = registered();
    renderPanel();
    await userEvent.click(await askButton());
    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(await askButton()).toBeInTheDocument();
    expect(status()).toBe('ACTIVE');
  });

  it('다른 곳에서 이미 폐기했으면 알리고 화면에서 뺀다', async () => {
    const { userId } = registered();
    renderPanel();
    await askButton();
    mockDb.revokeMandate(userId, 1, Date.now());
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이미 폐기되거나 만료된 결제 권한입니다.',
    );
    expect(screen.getByText('미등록')).toBeInTheDocument();
  });

  it('서버가 폐기하지 못했으면 이유를 알리고 다시 폐기할 수 있다', async () => {
    const { status } = registered();
    server.use(
      http.delete(
        '*/mandates/:mandateId',
        () => HttpResponse.json(failure('COMMON500', '서버 오류입니다.'), { status: 500 }),
        { once: true },
      ),
    );
    renderPanel();
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('서버 오류입니다.');
    expect(status()).toBe('ACTIVE');

    await confirm();
    expect(await screen.findByText('결제 권한을 폐기했습니다.')).toBeInTheDocument();
  });

  it('폐기 응답을 받지 못하면 결과를 모른다고 알리고 다시 불러온다', async () => {
    const { userId } = registered();
    server.use(
      http.delete('*/mandates/:mandateId', () => {
        mockDb.revokeMandate(userId, 1, Date.now());
        return HttpResponse.error();
      }),
    );
    renderPanel();
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('폐기됐는지 확인하지 못했습니다');
    expect(await screen.findByText('미등록')).toBeInTheDocument();
  });

  it('다시 확인하지 못하면 받아 둔 권한을 보여 주지 않고, 다시 시도할 수 있다', async () => {
    registered();
    const { client } = renderPanel();
    await askButton();
    server.use(
      http.get('*/mandates/me', () =>
        HttpResponse.json(failure('COMMON400', '잘못된 요청입니다.'), { status: 400 }),
      ),
    );
    void client.invalidateQueries({ queryKey: queryKeys.myMandate });
    expect(await screen.findByText('확인 못 함')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '결제 권한 폐기' })).toBeNull();

    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: '결제 권한 다시 확인' }));
    expect(await screen.findByText('등록됨')).toBeInTheDocument();
  });
});
