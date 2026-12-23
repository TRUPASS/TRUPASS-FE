import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { catchSavedFiles } from '@/test/savedFiles';
import { server } from '@/test/server';
import { PaymentsPage } from './PaymentsPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

type Row = Schemas['PaymentRow'];
const row = (checkoutId: number, changes: Partial<Row> = {}): Row => ({
  checkoutId,
  orderNo: `TP-20261222-000${checkoutId}`,
  orderName: `도쿄 ${checkoutId}번 여행`,
  status: 'PAID',
  amount: 909_000,
  refundedAmount: 0,
  currency: 'KRW',
  cardCompany: '목업카드',
  cardLast4: '4821',
  paidAt: '2026-12-22T05:30:00Z',
  refundedAt: null,
  tripId: checkoutId,
  ...changes,
});

/** 결제 내역을 정해 준다. 받은 요청의 before 를 적어 둔다 */
function serve(pageOf: (before: string | null) => { items: Row[]; nextBefore: number | null }) {
  const asked: (string | null)[] = [];
  server.use(
    http.get('*/payments', ({ request }) => {
      const before = new URL(request.url).searchParams.get('before');
      asked.push(before);
      return HttpResponse.json(ok(pageOf(before)));
    }),
  );
  return asked;
}

function open() {
  const router = createMemoryRouter(
    [
      {
        path: routes.payments,
        element: (
          <RequireSession>
            <PaymentsPage />
          </RequireSession>
        ),
      },
      { path: routes.login, element: <p>로그인 화면</p> },
      { path: '*', element: <p>다른 화면</p> },
    ],
    { initialEntries: [routes.payments] },
  );
  renderWithQuery(<RouterProvider router={router} />, newQueryClient());
  return router;
}

const lines = () => screen.findAllByRole('listitem');

describe('결제 내역', () => {
  it('상태마다 서버가 준 금액만 적고, 여행이 있으면 여행과 영수증으로 잇는다', async () => {
    signInMock();
    serve(() => ({
      items: [
        row(7, { status: 'PROCESSING', tripId: null }),
        row(6),
        row(5, {
          status: 'PARTIALLY_REFUNDED',
          refundedAmount: 818_100,
          refundedAt: '2026-12-23T01:00:00Z',
        }),
        row(4, { status: 'PARTIALLY_REFUNDED' }),
        row(3, { status: 'REFUNDED', refundedAmount: 909_000, tripId: null }),
        row(2, { status: 'REFUNDING' }),
        row(1, { status: 'UNDER_REVIEW', paidAt: null, cardCompany: null, tripId: null }),
      ],
      nextBefore: null,
    }));
    open();

    const [booking, paid, partly, none, refunded, refunding, review] = await lines();
    expect(booking).toHaveTextContent('예약하는 중');
    expect(within(booking!).getByRole('link', { name: /주문 상태 보기/ })).toHaveAttribute(
      'href',
      '/pay/processing?checkoutId=7',
    );
    expect(booking).not.toHaveTextContent('여행 보기');
    expect(booking).not.toHaveTextContent('영수증');

    expect(paid).toHaveTextContent('결제 완료');
    expect(paid).toHaveTextContent('2026.12.22 14:30, 목업카드 ···· 4821');
    expect(paid).toHaveTextContent('909,000원');
    expect(paid).not.toHaveTextContent('환불');
    expect(within(paid!).getByRole('link', { name: /여행 보기/ })).toHaveAttribute(
      'href',
      '/trips/6',
    );

    expect(partly).toHaveTextContent('환불 818,100원, 2026.12.23 10:00');
    expect(none).toHaveTextContent('환불 금액이 없습니다');
    expect(refunded).toHaveTextContent('전액 환불');
    expect(refunded).toHaveTextContent('주문 상태 보기');
    // 돌려주는 중에는 서버가 영수증을 주지 않는다
    expect(refunding).toHaveTextContent('환불하는 중');
    expect(refunding).toHaveTextContent('여행 보기');
    expect(refunding).not.toHaveTextContent('영수증');
    expect(review).toHaveTextContent('결제됐는지 운영자가 확인하고 있습니다');
    expect(review).toHaveTextContent('결제 시각 확인 중');
    expect(screen.queryByRole('button', { name: /더 보기/ })).toBeNull();
  });

  it('모르는 상태가 와도 나머지를 보여 주고, 끝났다고 적지 않는다', async () => {
    signInMock();
    serve(() => ({
      items: [row(2, { status: 'CHARGEBACK' as Row['status'] }), row(1)],
      nextBefore: null,
    }));
    open();

    const [unknown, known] = await lines();
    expect(unknown).toHaveTextContent('상태 확인 필요');
    expect(unknown).not.toHaveTextContent('결제 완료');
    expect(known).toHaveTextContent('결제 완료');
  });

  it('[더 보기]로 다음 쪽을 이어 받고, 실패하면 받은 것은 두고 다시 시도하게 한다', async () => {
    signInMock();
    const asked = serve((before) =>
      before === null
        ? { items: [row(3), row(2)], nextBefore: 2 }
        : { items: [row(1)], nextBefore: null },
    );
    open();
    expect(await lines()).toHaveLength(2);

    server.use(
      http.get(
        '*/payments',
        () => HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
        {
          once: true,
        },
      ),
      http.get(
        '*/payments',
        () => HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
        {
          once: true,
        },
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: '결제 내역 더 보기' }));
    // 연결 문제 · 5xx 는 1초 뒤 한 번 더 묻는다
    expect(
      await screen.findByText('다음 내용을 불러오지 못했습니다.', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(await lines()).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: '결제 내역 다시 시도' }));
    await waitFor(async () => expect(await lines()).toHaveLength(3));
    expect(asked).toEqual([null, '2']);
    expect(screen.queryByRole('button', { name: /결제 내역/ })).toBeNull();
  });

  it('영수증을 받고, 그사이 예약 상태가 바뀌어 받을 수 없으면 까닭을 알리고 내역을 다시 읽는다', async () => {
    signInMock();
    const { saved } = catchSavedFiles();
    const asked = serve(() => ({ items: [row(6)], nextBefore: null }));
    const types: (string | null)[] = [];
    let held = false;
    server.use(
      http.get('*/trips/6/documents/pdf', ({ request }) => {
        types.push(new URL(request.url).searchParams.get('type'));
        if (held) {
          return HttpResponse.json(
            failure('DOCUMENT409_2', '취소하는 중이라 지금은 문서를 받을 수 없습니다.'),
            { status: 409 },
          );
        }
        return new HttpResponse('%PDF-1.4', { headers: { 'Content-Type': 'application/pdf' } });
      }),
    );
    open();
    const get = await screen.findByRole('button', { name: '도쿄 6번 여행 영수증 영수증 받기' });
    await userEvent.click(get);
    await waitFor(() =>
      expect(saved.map((f) => f.name)).toEqual(['trupass-TP-20261222-0006-receipt.pdf']),
    );
    expect(types).toEqual(['RECEIPT']);

    held = true;
    await userEvent.click(get);
    expect(await screen.findByRole('alert')).toHaveTextContent('취소하는 중이라');
    await waitFor(() => expect(asked).toHaveLength(2));
  });

  it('아직 결제한 적이 없으면 새 검색으로 안내한다', async () => {
    signInMock();
    open();
    expect(await screen.findByText('아직 결제한 내역이 없습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '결제 내역' })).toHaveAttribute('aria-current', 'page');
  });

  it('불러오지 못하면 비어 있다고 하지 않고 다시 시도하게 한다', async () => {
    signInMock();
    server.use(
      http.get('*/payments', () =>
        HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
      ),
    );
    open();
    expect(
      await screen.findByText('결제 내역을 불러오지 못했습니다.', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/결제한 내역이 없습니다/)).toBeNull();
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('아직 결제한 내역이 없습니다.')).toBeInTheDocument();
  });

  it('빈 내역을 받아 둔 뒤 다시 읽지 못하면, 결제한 적이 없다고 하지 않고 다시 시도하게 한다', async () => {
    signInMock();
    const router = open();
    expect(await screen.findByText('아직 결제한 내역이 없습니다.')).toBeInTheDocument();
    await act(() => router.navigate(routes.search));
    server.use(
      http.get('*/payments', () =>
        HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
      ),
    );
    await act(() => router.navigate(routes.payments));
    expect(
      await screen.findByText('결제 내역을 불러오지 못했습니다.', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/결제한 내역이 없습니다/)).toBeNull();
    serve(() => ({ items: [row(3)], nextBefore: null }));
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('도쿄 3번 여행')).toBeInTheDocument();
  });

  it('다른 탭에서 계정이 바뀌면 앞 사람의 내역을 지우고 새 사람의 토큰으로 다시 묻는다', async () => {
    signInMock();
    const tokens = new Set<string | null>();
    server.use(
      http.get('*/payments', ({ request }) => {
        tokens.add(request.headers.get('Authorization'));
        return HttpResponse.json(
          ok({ items: tokens.size === 1 ? [row(6)] : [], nextBefore: null }),
        );
      }),
    );
    open();
    expect(await screen.findByText('도쿄 6번 여행')).toBeInTheDocument();
    act(() => {
      signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    });
    expect(await screen.findByText('아직 결제한 내역이 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText('도쿄 6번 여행')).toBeNull();
    expect(tokens.size).toBe(2);
  });

  it('로그인하지 않았으면 로그인 화면으로 보내고, 로그인한 뒤 돌아온다', async () => {
    const router = open();
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?returnTo=%2Fpayments');
  });
});
