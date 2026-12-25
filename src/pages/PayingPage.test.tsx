import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { STEP_MS, type MockCheckout } from '@/mocks/fixtures/checkout';
import type { CheckoutProgress, CheckoutStep } from '@/shared/api/checkout';
import { queryKeys } from '@/shared/api/queries/keys';
import { formatKrw } from '@/shared/lib/format';
import { V1 } from '@/shared/sample/data';
import { signInMock } from '@/test/mockSession';
import { openPay } from '@/test/payApp';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';
import { tripDetail, tripDocuments } from '@/test/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const PAYING = `${routes.paying}?checkoutId=1&searchId=1&versionNo=1`;
const COMPLETE = `${routes.complete}?checkoutId=1`;

/** 1번 주문을 이만큼 전에 승인한 것으로 둔다. ago 를 빼면 승인 전(초안)이다 */
function order(ago?: number, changes: Partial<MockCheckout> = {}) {
  const user = signInMock();
  const now = Date.now();
  return mockDb.addCheckout({
    userId: user.userId,
    searchId: 1,
    versionNo: 1,
    orderName: '대한항공 항공권 · 도쿄 호텔 2박',
    items: [],
    totalAmount: 812_000,
    currency: 'KRW',
    mandateId: 1,
    paymentMethodId: 1,
    createdAt: now - 60_000,
    expiresAt: now + 60_000,
    approvedAt: ago === undefined ? undefined : now - ago,
    ...changes,
  });
}
/** 어떤 시나리오든 끝나 있을 만큼 전 */
const LONG_AGO = 60 * STEP_MS;

const step = (
  type: CheckoutStep['type'],
  merchantId: string,
  status: CheckoutStep['status'],
): CheckoutStep => ({ type, merchantId, status, errorCode: null });

/** 확보를 마치고 내 카드로 결제하는 중 */
const RUNNING: CheckoutProgress = {
  checkoutId: 1,
  status: 'IN_PROGRESS',
  totalAmount: 812_000,
  currency: 'KRW',
  failureCode: null,
  // A 가 항공이라고 정해져 있지 않다
  items: [
    {
      merchantId: 'B',
      category: 'FLIGHT',
      title: '대한항공 KE723',
      amount: 500_000,
      searchedAmount: 500_000,
    },
    {
      merchantId: 'A',
      category: 'STAY',
      title: '도쿄 호텔 2박',
      amount: 312_000,
      searchedAmount: 312_000,
    },
  ],
  steps: [
    step('HOLD', 'A', 'SUCCEEDED'),
    step('HOLD', 'B', 'SUCCEEDED'),
    step('COLLECT', 'trupass', 'PENDING'),
    step('PAY', 'A', 'PENDING'),
    step('PAY', 'B', 'PENDING'),
    step('CONFIRM', 'A', 'PENDING'),
    step('CONFIRM', 'B', 'PENDING'),
  ],
  createdAt: '2026-12-22T00:00:00Z',
  approvedAt: '2026-12-22T00:01:00Z',
  finishedAt: null,
  cancellation: null,
  autoPaid: false,
  draft: null,
};
const answer = (progress: CheckoutProgress) => HttpResponse.json(ok(progress));

/** 예시 금액 · 예약번호가 섞이지 않았다 */
const noSample = () => {
  expect(document.body).not.toHaveTextContent(formatKrw(V1.total));
  expect(document.body).not.toHaveTextContent('TP-20261110');
};

describe('결제 진행', () => {
  it('판매자별 확보 · 결제 · 확정과 내 카드 결제를 나눠 보여 준다. 상품 이름은 판매자 번호로 맞춘다', async () => {
    signInMock();
    server.use(http.get('*/checkouts/1', () => answer(RUNNING)));
    openPay(PAYING);

    const row = await screen.findByRole('row', { name: /^도쿄 호텔 2박/ });
    expect(row).toHaveTextContent('확보 완료');
    expect(row).toHaveTextContent('대기');
    expect(row).toHaveTextContent(formatKrw(312_000));
    expect(screen.getByRole('row', { name: /^대한항공 KE723/ })).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3); // 제목 줄 + 판매자 둘
    expect(screen.getByText('내 카드 결제').parentElement).toHaveTextContent('결제 중');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '7');
    expect(screen.getAllByText(formatKrw(812_000)).length).toBeGreaterThan(0);
    noSample();
  });

  it('주문 항목을 읽지 못해도 진행 상황은 판매자 번호로 보여 준다', async () => {
    signInMock();
    const items = [{ merchantId: 'A', category: '모르는 것' }];
    server.use(http.get('*/checkouts/1', () => HttpResponse.json(ok({ ...RUNNING, items }))));
    openPay(PAYING);
    expect(await screen.findByRole('row', { name: /^판매자 A/ })).toHaveTextContent('확보 완료');
    expect(screen.queryByRole('columnheader', { name: '금액' })).toBeNull();
  });

  it('이 탭에서 확인한 초안이 있으면 결제수단도 보여 준다', async () => {
    signInMock();
    server.use(http.get('*/checkouts/1', () => answer(RUNNING)));
    const client = newQueryClient();
    client.setQueryData(queryKeys.checkoutDraft(1), {
      checkoutId: 1,
      card: { cardCompany: '목업카드', cardLast4: '4821' },
    });
    openPay(PAYING, client);
    expect(await screen.findByText('목업카드 ···· 4821')).toBeInTheDocument();
  });

  it('조회가 실패해도 결제 실패로 보이지 않게 알리고 계속 읽는다', async () => {
    signInMock();
    let calls = 0;
    server.use(
      http.get('*/checkouts/1', () => {
        calls += 1;
        return calls <= 2 ? HttpResponse.error() : answer(RUNNING);
      }),
    );
    openPay(PAYING);
    expect(await screen.findByText(/다시 확인하고 있습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      await screen.findByRole('row', { name: /^도쿄 호텔 2박/ }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/다시 확인하고 있습니다/)).toBeNull();
  }, 10_000);

  it('받은 상태가 있으면 다음 조회가 실패해도 그대로 두고 다시 확인한다고 알린다', async () => {
    signInMock();
    let calls = 0;
    server.use(
      http.get('*/checkouts/1', () => {
        calls += 1;
        return calls === 1 ? answer(RUNNING) : HttpResponse.error();
      }),
    );
    openPay(PAYING);
    await screen.findByRole('row', { name: /^도쿄 호텔 2박/ });
    expect(
      await screen.findByText(/다시 확인하고 있습니다/, {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /^도쿄 호텔 2박/ })).toBeInTheDocument();
  });

  it('완료면 결제 완료로 간다', async () => {
    order(LONG_AGO);
    const { router } = openPay(PAYING);
    expect(await screen.findByText('결제가 완료되었습니다')).toBeInTheDocument();
    expect(router.state.location.pathname + router.state.location.search).toBe(COMPLETE);
  });

  it('아직 승인 전이면 결제 확인으로 돌려보낸다', async () => {
    order();
    const { router } = openPay(PAYING);
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.checkout));
    // 이 주문이 정말 승인 전인지 결제 확인이 다시 본다
    expect(router.state.location.search).toBe('?checkoutId=1&searchId=1&versionNo=1');
    expect(await screen.findByRole('button', { name: '결제 금액 확인' })).toBeInTheDocument();
  });

  it('받아 둔 상태가 승인 전이어도 다른 탭에서 승인했으면 진행 상황을 보여 준다', async () => {
    order(0);
    const client = newQueryClient();
    client.setQueryData(queryKeys.checkout(1), {
      ...RUNNING,
      status: 'DRAFT',
      steps: [],
      approvedAt: null,
    });
    const { router } = openPay(PAYING, client);
    expect(
      await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname + router.state.location.search).toBe(PAYING);
  });

  it('로그인하지 않고 열면 주문 주소를 돌아올 곳으로 붙여 로그인 화면으로 보낸다', async () => {
    const { router } = openPay(PAYING);
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?returnTo=${encodeURIComponent(PAYING)}`);
  });

  it.each([
    ['payDeclined', /카드 결제가 승인되지 않았습니다/],
    ['payRolledBack', /품절됐습니다/],
  ] as const)('되돌렸으면(%s) 이유와 검색 결과로 가는 길을 보여 준다', async (scenario, reason) => {
    order(LONG_AGO, { scenario });
    openPay(PAYING);
    expect(await screen.findByRole('heading', { name: '결제하지 못했습니다' })).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(reason);
    expect(alert).toHaveTextContent('모두 되돌렸습니다');
    expect(screen.getByRole('link', { name: '검색 결과로' })).toHaveAttribute(
      'href',
      '/results?searchId=1&versionNo=1',
    );
    expect(screen.queryByText(/대기/)).toBeNull();
    noSample();
  });

  it('운영자 확인이면 환불됐다거나 예약됐다고 쓰지 않고, 다시 결제하라고 권하지 않는다', async () => {
    order(LONG_AGO, { scenario: 'payReview' });
    openPay(PAYING);
    expect(
      await screen.findByText(/자동으로 마무리하지 못해 운영자가 확인하고 있습니다/),
    ).toBeInTheDocument();
    const main = within(document.body);
    expect(main.queryByText(/환불|되돌렸|예약 확정|취소/)).toBeNull();
    expect(main.queryByText(/다시 결제|다시 시도/)).toBeNull();
    expect(main.queryByRole('link', { name: '검색 결과로' })).toBeNull();
    expect(main.queryByRole('table')).toBeNull();
  });

  it('없거나 남의 주문이면 그렇게 알리고 다시 묻지 않는다', async () => {
    signInMock();
    const asked = vi.fn();
    server.use(
      http.get('*/checkouts/1', () => {
        asked();
        return HttpResponse.json(failure('CHECKOUT404_1', '주문을 찾을 수 없습니다.'), {
          status: 404,
        });
      }),
    );
    openPay(PAYING);
    expect(await screen.findByText('주문을 찾을 수 없습니다.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1800));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('주소에 주문 번호가 없으면 예시 대신 안내를 보여 준다', async () => {
    signInMock();
    openPay(routes.paying);
    expect(await screen.findByText(/확인할 결제가 없습니다/)).toBeInTheDocument();
    noSample();
  });
});

describe('결제 완료', () => {
  const serveTrip = (answerTrip: () => HttpResponse<string | object | null>) =>
    server.use(
      http.get('*/trips/1', answerTrip),
      http.get('*/trips/1/documents', () =>
        HttpResponse.json(ok(tripDocuments(undefined, 'TP-20261222-0001'))),
      ),
    );
  const trip = tripDetail({
    summary: { tripId: 1, orderNo: 'TP-20261222-0001', totalAmount: 812_000 },
    payment: { totalAmount: 812_000 },
  });

  it('자동 결제로 결제한 주문이면 자동 결제라고 적고, 회원이 승인했다는 말을 쓰지 않는다', async () => {
    order(LONG_AGO, { autoPaid: true });
    serveTrip(() => HttpResponse.json(ok(trip)));
    openPay(COMPLETE);
    const record = (await screen.findByRole('heading', { name: '결제 기록' })).closest('section')!;
    expect(record).toHaveTextContent('결제 방식자동 결제');
    expect(record).toHaveTextContent('결제 시작');
    await screen.findByText('예약번호 MRA-000417');
    expect(screen.getByRole('main')).not.toHaveTextContent(/승인|패스키/);
  });

  it('예약번호 · 항공 · 숙소 · 결제 요약을 내 여행에서 읽어 보여 준다', async () => {
    order(LONG_AGO);
    serveTrip(() => HttpResponse.json(ok(trip)));
    openPay(COMPLETE);
    const booked = (await screen.findByText('예약번호 MRA-000417')).closest('section')!;
    expect(within(booked).getByRole('heading', { name: '예약 내역' })).toBeInTheDocument();
    expect(booked).toHaveTextContent('대한항공 KE 703 / KE 704');
    expect(booked).toHaveTextContent('01.10 (일) 09:05 인천 → 나리타');
    expect(booked).toHaveTextContent('우에노 스테이 인');
    expect(booked).toHaveTextContent('예약번호 MRB-000417');
    expect(booked).toHaveTextContent(formatKrw(596_400));
    expect(screen.getByText(/주문번호 TP-20261222-0001/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '결제 요약' }).closest('section')).toHaveTextContent(
      formatKrw(812_000),
    );
    expect(screen.getByText('승인 시각')).toBeInTheDocument();
    expect(screen.queryByText('승인 금액')).toBeNull(); // 결제 요약에 있다
    expect(screen.getByRole('link', { name: '내 여행에서 일정 보기' })).toHaveAttribute(
      'href',
      '/trips/1',
    );
    // 메일은 서버가 준 상태로 적는다. 예시의 이메일 · 예약번호 · 문서별 발송 시각은 없다
    expect(await screen.findByText(/traveler@example\.com 주소로/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(
      /이메일 발송|발송 완료|14:09|user@example\.com|7K2M9Q|2093115512|e-티켓|일시불/,
    );
    noSample();
  });

  it('내 여행만 실패하면 결제 완료는 그대로 알리고 예약 내역 칸에서 다시 시도하게 한다', async () => {
    order(LONG_AGO);
    let failing = true;
    serveTrip(() =>
      failing
        ? HttpResponse.json(failure('COMMON404', '요청한 리소스를 찾을 수 없습니다.'), {
            status: 404,
          })
        : HttpResponse.json(ok(trip)),
    );
    openPay(COMPLETE);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '결제는 완료되었지만 예약 내역을 불러오지 못했습니다.',
    );
    expect(screen.getByText('결제가 완료되었습니다')).toBeInTheDocument();
    expect(screen.queryByText(/모두 확정되었습니다/)).toBeNull(); // 확인하지 못했다
    expect(screen.getByText(formatKrw(812_000))).toBeInTheDocument(); // 승인한 금액
    noSample();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText(/예약번호 MRA-000417/)).toBeInTheDocument();
  });

  it('받아 둔 내역이 있는데 다시 읽지 못하면 옛 내역이라고 알리고 다시 시도하게 한다', async () => {
    order(LONG_AGO);
    let failing = true;
    serveTrip(() =>
      failing
        ? HttpResponse.json(failure('COMMON404', '없음'), { status: 404 })
        : HttpResponse.json(ok(trip)),
    );
    const client = newQueryClient();
    client.setQueryData(queryKeys.trip(1), trip, { updatedAt: Date.now() - 60_000 });
    openPay(COMPLETE, client);
    expect(await screen.findByRole('alert')).toHaveTextContent('앞서 받은 내역을 보여 줍니다.');
    expect(screen.getByText('예약번호 MRA-000417')).toBeInTheDocument();
    expect(screen.queryByText(/모두 확정되었습니다/)).toBeNull();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText(/모두 확정되었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('내 여행이 확인 중이라고 답하면 확정됐다고 쓰지 않고 그 여행으로 보낸다', async () => {
    order(LONG_AGO);
    serveTrip(() =>
      HttpResponse.json(ok({ ...trip, summary: { ...trip.summary, status: 'UNDER_REVIEW' } })),
    );
    const { router } = openPay(COMPLETE);
    expect(await screen.findByText(/운영자가 이 여행을 확인하고 있습니다/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trips/1');
    expect(screen.queryByText(/모두 확정되었습니다/)).toBeNull();
  });

  it('주문이 끝난 것을 보면 받아 둔 내 여행과 이번 달에 쓴 금액을 다시 묻게 한다', async () => {
    order(LONG_AGO);
    serveTrip(() => HttpResponse.json(ok(trip)));
    const client = newQueryClient();
    client.setQueryData(queryKeys.tripList, { upcoming: [], past: [], cancelled: [] });
    client.setQueryData(queryKeys.myMandate, null);
    openPay(COMPLETE, client);
    await screen.findByText('결제가 완료되었습니다');
    expect(client.getQueryState(queryKeys.tripList)?.isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.myMandate)?.isInvalidated).toBe(true);
  });

  it('끝나지 않은 주문이면 진행 화면으로 보낸다', async () => {
    signInMock();
    server.use(http.get('*/checkouts/1', () => answer(RUNNING)));
    const { router } = openPay(COMPLETE);
    await screen.findByRole('row', { name: /^도쿄 호텔 2박/ });
    expect(router.state.location.pathname).toBe(routes.paying);
  });

  it('완료된 뒤 운영자 확인으로 바뀌었으면 완료라고 하지 않는다', async () => {
    signInMock();
    server.use(
      http.get('*/checkouts/1', () =>
        answer({ ...RUNNING, status: 'NEEDS_MANUAL_REVIEW', failureCode: 'CHECKOUT409_6' }),
      ),
    );
    openPay(COMPLETE);
    expect(await screen.findByText(/운영자가 확인하고 있습니다\./)).toBeInTheDocument();
    expect(screen.queryByText('결제가 완료되었습니다')).toBeNull();
  });

  it('받아 둔 상태가 완료여도 다시 읽기가 실패하면 읽을 때까지 묻는다', async () => {
    signInMock();
    const client = newQueryClient();
    client.setQueryData(queryKeys.checkout(1), { ...RUNNING, status: 'COMPLETED' });
    let lost = true;
    server.use(
      http.get('*/checkouts/1', () =>
        lost
          ? HttpResponse.json(failure('COMMON503', '잠시 뒤에'), { status: 503 })
          : answer({ ...RUNNING, status: 'NEEDS_MANUAL_REVIEW', failureCode: 'CHECKOUT409_6' }),
      ),
    );
    openPay(COMPLETE, client);
    expect(await screen.findByText('결제가 완료되었습니다')).toBeInTheDocument();
    await waitFor(() => expect(client.getQueryState(queryKeys.checkout(1))?.status).toBe('error'));
    lost = false;
    expect(
      await screen.findByText(/운영자가 확인하고 있습니다\./, {}, { timeout: 4000 }),
    ).toBeInTheDocument();
  });
});
