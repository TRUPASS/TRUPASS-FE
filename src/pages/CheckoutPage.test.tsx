import { startAuthentication } from '@simplewebauthn/browser';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getResponse, http, HttpResponse } from 'msw';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { combinationOf } from '@/mocks/fixtures/search';
import { tripOf } from '@/mocks/fixtures/trips';
import { handlers } from '@/mocks/handlers';
import type { CheckoutProgress } from '@/shared/api/checkout';
import { DRAFT_POLL_MS } from '@/shared/api/queries/checkouts';
import { queryKeys } from '@/shared/api/queries/keys';
import { session } from '@/shared/auth/session';
import { formatKrw } from '@/shared/lib/format';
import { V1 } from '@/shared/sample/data';
import { ceremonyError, installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { openPay, readyToPay } from '@/test/payApp';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');

let passkey: FakePasskey;
beforeEach(() => {
  passkey = installFakePasskey();
});

const PATH = `${routes.checkout}?searchId=1&versionNo=1`;
const QUOTE = '결제 금액 확인';
const APPROVE = '패스키로 승인하고 결제';
/** 같은 항공권에 다른 숙소를 고른 조합 */
const OTHER_STAY = { flightOfferId: 101, stayOfferId: 202, addonIds: [] };
/** 승인하지 않은 1번 주문의 진행 상태 */
const DRAFT_PROGRESS: CheckoutProgress = {
  checkoutId: 1,
  status: 'DRAFT',
  totalAmount: 812_000,
  currency: 'KRW',
  failureCode: null,
  items: [],
  steps: [],
  createdAt: '2026-12-22T00:00:00Z',
  approvedAt: null,
  finishedAt: null,
  cancellation: null,
  autoPaid: false,
  draft: null,
};

/** 보낸 주문 요청 ('POST /checkouts') */
function recordCheckouts() {
  const calls: { call: string; token: string | null; body: Promise<string> }[] = [];
  const listen = ({ request }: { request: Request }) => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/checkouts')) return;
    calls.push({
      call: `${request.method} ${pathname}`,
      token: request.headers.get('X-Step-Up-Token'),
      body: request.clone().text(),
    });
  };
  server.events.on('request:start', listen);
  onTestFinished(() => server.events.removeListener('request:start', listen));
  return calls;
}

/** 보낸 것 가운데 주문을 만들거나 승인한 요청 (조회는 뺀다) */
const posted = (calls: { call: string }[]) =>
  calls.map((c) => c.call).filter((call) => call.startsWith('POST'));

const button = (name: string) => screen.getByRole('button', { name });
const rail = () => screen.getByRole('region', { name: '결제 금액' });
const findRail = () => screen.findByRole('region', { name: '결제 금액' });
const amounts = () => combinationOf(mockDb.findSearch(1, 1)!, Date.now())!;

/** 두 번째 탑승객까지 고르고 셋 다 동의한다 */
async function fill() {
  await userEvent.click(await screen.findByRole('button', { name: '고르기 · 수정' }));
  const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
  await userEvent.click(await within(dialog).findByRole('checkbox', { name: 'KIM MINSU 선택' }));
  await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));
  for (const box of screen.getAllByRole('checkbox')) await userEvent.click(box);
}

/** 금액 확인까지 마친 결제 확인 화면 */
async function quoted(path = PATH) {
  const opened = openPay(path);
  await screen.findByText('성인 2명 · 1명 고름');
  await fill();
  await waitFor(() => expect(button(QUOTE)).toBeEnabled());
  await userEvent.click(button(QUOTE));
  return opened;
}

describe('결제 확인: 금액 확인 전', () => {
  it('예시 데이터 없이 고른 조합을 보여 주고, 다 채우기 전에는 이유를 알리고 막는다', async () => {
    readyToPay();
    openPay(PATH);
    expect(await screen.findByText('성인 2명 · 1명 고름')).toBeInTheDocument();

    expect(button(QUOTE)).toBeDisabled();
    const todo = within(screen.getByRole('list', { name: '결제하기 전에 할 일' }));
    expect(todo.getByText(/1명 더 골라 주세요/)).toBeInTheDocument();
    expect(todo.getByText(/모두 체크해 주세요/)).toBeInTheDocument();
    // 동의는 끈 채로 시작한다
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
    // 서버가 확정하기 전에는 합계를 결제 금액이라고 보여 주지 않는다
    expect(within(rail()).queryByText(formatKrw(amounts().totalAmount))).toBeNull();
    expect(document.body).not.toHaveTextContent(formatKrw(V1.total));

    await fill();
    expect(button(QUOTE)).toBeEnabled();
    await userEvent.click(screen.getAllByRole('checkbox')[2]!);
    expect(button(QUOTE)).toBeDisabled();
  });

  it('여권 정보가 없는 여행자가 있으면 막고 이유를 알린다', async () => {
    readyToPay({ passports: 1 });
    openPay(PATH);
    await screen.findByText('성인 2명 · 1명 고름');
    await fill();
    expect(button(QUOTE)).toBeDisabled();
    const todo = within(screen.getByRole('list', { name: '결제하기 전에 할 일' }));
    expect(todo.getByText(/여권 정보가 없는 여행자가 있습니다/)).toBeInTheDocument();
  });

  it('주소에 검색 번호가 없으면 예시 대신 안내와 새 검색을 보여 준다', async () => {
    readyToPay();
    openPay(routes.checkout);
    expect(await screen.findByText(/확인할 결제가 없습니다/)).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: '새 검색' })) {
      expect(link).toHaveAttribute('href', routes.search);
    }
    expect(document.body).not.toHaveTextContent(formatKrw(V1.total));
  });

  it('로그인하지 않았으면 예시 대신 로그인 화면으로 보내고, 돌아올 주소를 붙인다', async () => {
    const { router } = openPay(PATH);
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?returnTo=${encodeURIComponent(PATH)}`);
  });

  it('보고 있다가 로그아웃했으면 돌아올 주소를 붙이지 않는다', async () => {
    readyToPay();
    const { router } = openPay(PATH);
    await screen.findByText('성인 2명 · 1명 고름');
    act(() => session.clear());
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });
});

describe('결제 확인: 금액 확인과 승인', () => {
  it('금액을 확인하고 패스키로 승인하면 진행 화면을 거쳐 완료로 간다', async () => {
    const { travelers } = readyToPay();
    const calls = recordCheckouts();
    const { router } = await quoted();

    const { flightAmount, stayAmount } = amounts();
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    expect(within(rail()).getByText(formatKrw(flightAmount))).toBeInTheDocument();
    expect(within(rail()).getByText(formatKrw(flightAmount + stayAmount))).toBeInTheDocument();
    expect(within(rail()).getByText('목업카드 ···· 4821')).toBeInTheDocument();
    expect(within(rail()).getByRole('timer')).toHaveTextContent(/^(10분 00초|9분 \d\d초)$/);
    expect(posted(calls)).toEqual(['POST /checkouts']);
    expect(JSON.parse(await calls[0]!.body)).toEqual({
      searchId: 1,
      versionNo: 1,
      travelerIds: travelers.map((t) => t.travelerId),
      personalInfoAgreed: true,
    });

    await userEvent.click(button(APPROVE));

    expect(
      await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(routes.paying);
    expect(router.state.location.search).toBe('?checkoutId=1&searchId=1&versionNo=1');
    expect(passkey.asserted).toBe(1);
    const approvals = calls.filter((c) => c.call.endsWith('/approve'));
    expect(approvals).toHaveLength(1);
    expect(approvals[0]!.token).toMatch(/^[\w-]{43}$/);
    // 상품 이름은 받아 둔 초안에서 읽는다
    expect(screen.getByRole('row', { name: /2명\)/ })).toBeInTheDocument();
    expect(screen.queryByText('판매자 A')).toBeNull();

    await waitFor(() => expect(router.state.location.pathname).toBe(routes.complete), {
      timeout: 5000,
    });
    expect(router.state.location.search).toBe('?checkoutId=1');
    expect(await screen.findByText('결제가 완료되었습니다')).toBeInTheDocument();
    expect(screen.getByText(formatKrw(flightAmount + stayAmount))).toBeInTheDocument();
    // 여행자 · 재확인 토큰을 저장소에 남기지 않는다
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain('GILDONG');
    expect(stored).not.toContain('M12345670');
    expect(stored).not.toContain(approvals[0]!.token!);
  }, 15_000);

  it('여권 만료일이 가까운 여행자는 그 여행자 옆에 알리고, 결제는 막지 않는다', async () => {
    const { travelers } = readyToPay();
    // 입국하고 석 달쯤 뒤에 만료된다 (여행이 끝날 때까지는 유효하다)
    const card = { cardCompany: '', cardLast4: '' };
    const { flight } = tripOf(mockDb.findSearch(1, 1)!, amounts(), card, Date.now());
    const entered = Date.parse(flight.outbound.arrivingAt.slice(0, 10));
    travelers[1]!.passport!.expiresOn = new Date(entered + 90 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await quoted();
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    const panel = screen.getByRole('region', { name: '탑승객 · 투숙객' });
    const row = (name: string) => within(panel).getByText(name).closest<HTMLElement>('.pax')!;
    expect(within(row('KIM MINSU')).getByText('여권 만료일 가까움')).toBeInTheDocument();
    expect(within(row('HONG GILDONG')).getByText('여권 정보 입력됨')).toBeInTheDocument();
    expect(within(panel).getByRole('status')).toHaveTextContent(
      /^KIM MINSU 님의 여권 만료일이 가깝습니다.*입국 조건을 확인해 주세요/,
    );
    expect(within(rail()).getByText(/여권 만료일이 가까운 여행자가 있습니다/)).toBeInTheDocument();
  });

  it('passportExpiresSoon 이 없는 초안은 만료가 가깝지 않은 것으로 읽는다', async () => {
    readyToPay();
    server.use(
      http.post('*/checkouts', async ({ request }) => {
        const res = await getResponse(handlers, request);
        const body = (await res!.json()) as { result: { travelers: Record<string, unknown>[] } };
        for (const t of body.result.travelers) delete t.passportExpiresSoon;
        return HttpResponse.json(body, { status: 201 });
      }),
    );
    await quoted();
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    expect(screen.queryByText(/여권 만료일/)).toBeNull();
  });

  it('[결제 금액 확인]과 승인 버튼은 두 번 눌러도 한 번만 보낸다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    openPay(PATH);
    await screen.findByText('성인 2명 · 1명 고름');
    await fill();
    const quote = button(QUOTE);
    act(() => {
      quote.click();
      quote.click();
    });
    const approve = await screen.findByRole('button', { name: APPROVE });
    act(() => {
      approve.click();
      approve.click();
    });
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(calls.filter((c) => c.call === 'POST /checkouts')).toHaveLength(1);
    expect(calls.filter((c) => c.call.endsWith('/approve'))).toHaveLength(1);
    expect(passkey.asserted).toBe(1);
  });

  it('한도 안에서 자동 승인하는 권한이면 패스키 창 없이 승인한다', async () => {
    readyToPay({ document: { approvalMode: 'AUTO_WITHIN_LIMIT' } });
    const calls = recordCheckouts();
    await quoted();
    await userEvent.click(await screen.findByRole('button', { name: '승인하고 결제' }));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(passkey.asserted).toBe(0);
    expect(calls.find((c) => c.call.endsWith('/approve'))?.token).toBeNull();
  });

  it('판매자 금액이 검색할 때와 다르면 바뀐 금액을 알린다', async () => {
    readyToPay();
    server.use(
      http.post('*/checkouts', async ({ request }) => {
        // 화면 주소에 ?mockScenario=payPriceChanged 를 붙인 것과 같다
        const { method, headers } = request;
        const body = await request.text();
        const url = `${request.url}?mockScenario=payPriceChanged`;
        return getResponse(handlers, new Request(url, { method, headers, body }));
      }),
    );
    await quoted();
    const { flightAmount, stayAmount } = amounts();
    expect(await within(rail()).findByText(/검색할 때와 금액이 달라졌습니다/)).toBeInTheDocument();
    expect(
      within(rail()).getByText(
        `검색할 때 ${formatKrw(flightAmount)} → ${formatKrw(flightAmount + 12_000)}`,
      ),
    ).toBeInTheDocument();
    expect(
      within(rail()).getByText(formatKrw(flightAmount + stayAmount + 12_000)),
    ).toBeInTheDocument();
    // 권한 대조도 확정한 금액으로 한다
    expect(screen.getByRole('row', { name: /^1회 결제 한도/ })).toHaveTextContent(
      formatKrw(flightAmount + stayAmount + 12_000),
    );
  });

  it('패스키 창을 닫으면 초안을 두고 다시 승인할 수 있다. 토큰은 새로 받는다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    await quoted();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    await userEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await within(rail()).findByText(/결제되지 않았습니다\./)).toBeInTheDocument();
    expect(posted(calls)).toEqual(['POST /checkouts']);

    await userEvent.click(button(APPROVE));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(calls.filter((c) => c.call === 'POST /checkouts')).toHaveLength(1);
  });

  it('여행자를 바꾸면 초안을 버리고 금액부터 다시 확인하게 한다. 저절로 다시 만들지 않는다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });

    await userEvent.click(button('고르기 · 수정'));
    const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'KIM MINSU 선택' }));
    await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));

    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(button(QUOTE)).toBeDisabled();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    expect(posted(calls)).toEqual(['POST /checkouts']);
  });

  it('여행자를 바꾼 것 없이 저장하면 초안을 두고, 가린 번호가 같은 여권으로 바꾸면 버린다', async () => {
    readyToPay();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });
    const edit = async (change?: (dialog: HTMLElement) => Promise<void>) => {
      await userEvent.click(button('고르기 · 수정'));
      const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'KIM MINSU 수정' }));
      await change?.(dialog);
      await userEvent.click(within(dialog).getByRole('button', { name: '저장' }));
      await within(dialog).findByText(/저장했습니다/);
      await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));
    };

    await edit();
    expect(button(APPROVE)).toBeEnabled();

    // 끝 네 자리와 만료일이 같아 목록에 보이는 값은 그대로다
    await edit(async (dialog) => {
      await userEvent.type(within(dialog).getByLabelText(/^여권번호/), 'M99995671');
      await userEvent.type(within(dialog).getByLabelText(/^만료일/), '2032-01-01');
    });
    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
  });

  it('다른 탭에서 조합을 바꿨으면 바뀐 조합으로 만든 초안을 버리고, 여행자 정보도 남기지 않는다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    const { client } = openPay(PATH);
    await screen.findByText('성인 2명 · 1명 고름');
    await fill();
    const before = amounts().totalAmount;
    mockDb.updateSearch(1, 1, { selection: OTHER_STAY });
    expect(amounts().totalAmount).not.toBe(before);

    await userEvent.click(button(QUOTE));
    expect(await within(rail()).findByText(/고른 조합이 바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    expect(posted(calls)).toEqual(['POST /checkouts']);
    expect(client.getQueryData(queryKeys.checkoutDraft(1))).toBeUndefined();

    await userEvent.click(button(QUOTE));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
  });

  it('금액을 확인한 뒤 조합을 다시 읽지 못하면 승인하게 두지 않는다', async () => {
    readyToPay();
    const { client } = openPay(PATH);
    await screen.findByText('성인 2명 · 1명 고름');
    await fill();
    server.use(
      http.get('*/searches/1/versions/1/combination', () =>
        HttpResponse.json(failure('COMMON404', '없습니다.'), { status: 404 }),
      ),
    );
    await userEvent.click(button(QUOTE));
    expect(await within(rail()).findByText('없습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    expect(client.getQueryData(queryKeys.checkoutDraft(1))).toBeUndefined();

    server.resetHandlers();
    await userEvent.click(button(QUOTE));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
  });
});

describe('결제 확인: 견적 만료', () => {
  it('승인 마감이 지나면 초안을 버리고 금액부터 다시 확인하게 한다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    // 화면을 다시 그려 가짜 시계로 마감을 다시 잡게 한다: 승인을 누르는 때에 마감이 지났는지 먼저 본다
    vi.setSystemTime(Date.now() + 11 * 60_000);
    fireEvent.click(button(APPROVE));
    expect(within(rail()).getByText(/견적 유효시간이 지났습니다/)).toBeInTheDocument();
    expect(button(QUOTE)).toBeEnabled();
    expect(posted(calls)).toEqual(['POST /checkouts']);
    expect(passkey.asserted).toBe(0);
  });

  it('서버가 만료라고 답해도(CHECKOUT409_4) 초안을 버린다', async () => {
    readyToPay();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });
    mockDb.updateCheckout(1, { expiresAt: Date.now() - 1 });
    await userEvent.click(button(APPROVE));
    expect(await within(rail()).findByText(/견적 유효시간이 지났습니다/)).toBeInTheDocument();
    expect(button(QUOTE)).toBeEnabled();
  });
});

describe('결제 확인: 승인 응답을 받지 못했을 때', () => {
  /** 승인은 서버에 닿았지만(또는 닿지 않았지만) 응답이 끊긴다 */
  const loseApproval = (reached: boolean) =>
    server.use(
      http.post('*/checkouts/:id/approve', ({ params }) => {
        if (reached) mockDb.updateCheckout(Number(params.id), { approvedAt: Date.now() });
        return HttpResponse.error();
      }),
    );

  it('다시 승인하지 않고 주문 상태를 먼저 읽는다: 이미 시작됐으면 진행 화면으로 간다', async () => {
    readyToPay();
    await quoted();
    loseApproval(true);
    const calls = recordCheckouts();
    await userEvent.click(await screen.findByRole('button', { name: APPROVE }));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(calls.filter((c) => c.call.endsWith('/approve'))).toHaveLength(1);
    expect(calls.map((c) => c.call)).toContain('GET /checkouts/1');
  });

  it('승인되지 않았으면(DRAFT) 다시 승인할 수 있다', async () => {
    readyToPay();
    await quoted();
    loseApproval(false);
    await userEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await within(rail()).findByText(/아직 승인되지 않았습니다/)).toBeInTheDocument();
    server.resetHandlers();
    await userEvent.click(button(APPROVE));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
  });

  it('주문 상태도 읽지 못하면 승인 버튼 대신 [주문 상태 확인]을 둔다', async () => {
    readyToPay();
    await quoted();
    loseApproval(true);
    server.use(http.get('*/checkouts/:id', () => HttpResponse.error()));
    await userEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await within(rail()).findByText(/승인 결과를 받지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    server.resetHandlers();
    await userEvent.click(button('주문 상태 확인'));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
  });

  it('승인을 보낸 뒤 새로고침하면 새 주문을 만들기 전에 그 주문부터 확인한다', async () => {
    const { user } = readyToPay();
    mockDb.addCheckout({
      userId: user.userId,
      searchId: 1,
      versionNo: 1,
      orderName: '주문',
      items: [],
      totalAmount: 1000,
      currency: 'KRW',
      mandateId: 1,
      paymentMethodId: 1,
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      approvedAt: Date.now(),
    });
    const { router } = openPay(`${routes.checkout}?checkoutId=1&searchId=1&versionNo=1`);
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(router.state.location.pathname).toBe(routes.paying);
  });

  it('받아 둔 상태가 승인 전이어도 다시 읽지 못하면 새 주문을 열지 않고, 읽을 때까지 확인한다', async () => {
    readyToPay();
    const client = newQueryClient();
    client.setQueryData(queryKeys.checkout(1), DRAFT_PROGRESS);
    let lost = true;
    server.use(
      http.get('*/checkouts/1', () =>
        HttpResponse.json(
          lost
            ? failure('COMMON500', '서버 오류')
            : ok({
                ...DRAFT_PROGRESS,
                status: 'IN_PROGRESS',
                approvedAt: DRAFT_PROGRESS.createdAt,
              }),
          { status: lost ? 503 : 200 },
        ),
      ),
    );
    const { router } = openPay(`${routes.checkout}?checkoutId=1&searchId=1&versionNo=1`, client);
    expect(await screen.findByText(/이미 결제가 시작됐을 수 있어/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: QUOTE })).toBeNull();

    lost = false;
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.paying), {
      timeout: 4000,
    });
  });

  it('승인 전인 것을 확인한 뒤에는 다시 읽기가 실패해도 쓰던 화면을 닫지 않는다', async () => {
    readyToPay();
    let lost = false;
    server.use(
      http.get('*/checkouts/1', () =>
        lost ? HttpResponse.error() : HttpResponse.json(ok(DRAFT_PROGRESS)),
      ),
    );
    const { client } = openPay(`${routes.checkout}?checkoutId=1&searchId=1&versionNo=1`);
    await screen.findByText('성인 2명 · 1명 고름');
    await fill();
    lost = true;
    await act(() => client.refetchQueries({ queryKey: queryKeys.checkout(1) }));
    expect(client.getQueryState(queryKeys.checkout(1))?.status).toBe('error');
    expect(button(QUOTE)).toBeEnabled();
  });
});

describe('결제 확인: 금액을 확인한 뒤 새로고침', () => {
  const NOTED = '?searchId=1&versionNo=1&checkoutId=1';
  const terms = () => screen.getAllByRole('checkbox');

  /** 금액을 확인하고 새로고침한다: 받아 둔 값은 모두 사라지고 주소만 남는다 */
  async function reloaded(between?: () => void) {
    const first = await quoted();
    await screen.findByRole('button', { name: APPROVE });
    await waitFor(() => expect(first.router.state.location.search).toBe(NOTED));
    first.unmount();
    between?.();
    return openPay(`${routes.checkout}${first.router.state.location.search}`);
  }

  it('주소에 적어 둔 주문의 초안으로 같은 화면을 다시 그린다. 새 주문을 만들지 않는다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    const { router } = await reloaded();

    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    const { flightAmount, stayAmount } = amounts();
    expect(within(rail()).getByText(formatKrw(flightAmount + stayAmount))).toBeInTheDocument();
    expect(within(rail()).getByText('목업카드 ···· 4821')).toBeInTheDocument();
    expect(within(rail()).getByRole('timer')).toHaveTextContent(/^(10분 00초|9분 \d\d초)$/);
    expect(screen.getByText('성인 2명 · 2명 고름')).toBeInTheDocument();
    for (const box of terms()) expect(box).toBeChecked();
    expect(router.state.location.search).toBe(NOTED);
    expect(posted(calls)).toEqual(['POST /checkouts']);

    await userEvent.click(button(APPROVE));
    await screen.findByRole('heading', { name: '결제를 진행하고 있습니다' });
    expect(posted(calls)).toEqual(['POST /checkouts', 'POST /checkouts/1/approve']);
  });

  it('주소에 번호를 적을 때 기록을 늘리지 않고, 초안을 버리면 번호도 지운다', async () => {
    readyToPay();
    const { router } = await quoted();
    await screen.findByRole('button', { name: APPROVE });
    await waitFor(() => expect(router.state.location.search).toBe(NOTED));
    expect(router.state.historyAction).toBe('REPLACE');

    await userEvent.click(button('고르기 · 수정'));
    const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'KIM MINSU 선택' }));
    await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));
    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('견적 유효시간이 지났으면 알리고 금액부터 다시 확인하게 한다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    const { router, client } = await reloaded(() => {
      const draft = mockDb.draftOf(1)!;
      mockDb.keepDraft({ ...draft, expiresAt: new Date(Date.now() - 1000).toISOString() });
    });
    expect(
      await within(await findRail()).findByText(/견적 유효시간이 지났습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    for (const box of terms()) expect(box).not.toBeChecked();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
    // 쓰지 않을 초안의 여행자 정보를 남기지 않는다
    expect(JSON.stringify(client.getQueryData(queryKeys.checkout(1)))).not.toContain('GILDONG');

    expect(await screen.findByText('성인 2명 · 2명 고름')).toBeInTheDocument();
    for (const box of terms()) await userEvent.click(box);
    await userEvent.click(button(QUOTE));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    expect(posted(calls)).toEqual(['POST /checkouts', 'POST /checkouts']);
    await waitFor(() => expect(router.state.location.search).toMatch(/checkoutId=2$/));
  });

  it.each([
    ['고른 조합', () => mockDb.updateSearch(1, 1, { selection: OTHER_STAY })],
    [
      '여행자의 여권',
      () => {
        const passport = { number: 'M99990000', expiresOn: '2032-01-01', issuingCountry: 'KR' };
        mockDb.updateTraveler(2, { passport });
      },
    ],
    [
      // 가린 번호는 앞과 같은 *****5671 이다
      '끝 네 자리가 같은 다른 여권',
      () => {
        const passport = { number: 'X99995671', expiresOn: '2032-01-01', issuingCountry: 'KR' };
        mockDb.updateTraveler(2, { passport });
      },
    ],
    ['여행자의 이름', () => mockDb.updateTraveler(2, { givenName: 'MINSOO' })],
    ['여행자 목록', () => mockDb.deleteTraveler(2)],
  ])('그사이 %s이(가) 바뀌었으면 초안을 쓰지 않는다', async (_, change) => {
    readyToPay();
    const calls = recordCheckouts();
    const { router, client } = await reloaded(change);
    expect(await within(await findRail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    for (const box of terms()) expect(box).not.toBeChecked();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
    expect(client.getQueryData(queryKeys.checkoutDraft(1))).toBeUndefined();
    expect(JSON.stringify(client.getQueryData(queryKeys.checkout(1)))).not.toContain('GILDONG');
    expect(posted(calls)).toEqual(['POST /checkouts']);
  });

  it('다른 검색의 주소에 적힌 번호면 초안을 쓰지 않는다', async () => {
    const { user } = readyToPay();
    await reloadedInto(user.userId);
    expect(await within(await findRail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
  });

  /** 2번 검색에서 다른 숙소를 골라 두고, 1번 검색으로 만든 주문 번호를 그 주소에 붙여 연다 */
  async function reloadedInto(userId: number) {
    const first = await quoted();
    await screen.findByRole('button', { name: APPROVE });
    first.unmount();
    mockDb.createSearch({
      userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
      selection: OTHER_STAY,
    });
    return openPay(`${routes.checkout}?searchId=2&versionNo=1&checkoutId=1`);
  }

  it.each<[string, (progress: CheckoutProgress) => HttpResponse<never> | object]>([
    ['초안이 없으면', (p) => ({ ...p, draft: null })],
    ['초안의 모양이 다르면', (p) => ({ ...p, draft: { ...p.draft, items: [{ title: 1 }] } })],
    ['다른 주문의 초안이면', (p) => ({ ...p, draft: { ...p.draft, checkoutId: 9 } })],
    ['지워진 주문이면(CHECKOUT404_1)', () => HttpResponse.error()],
  ])('%s 처음부터 확인하게 한다', async (_, change) => {
    readyToPay();
    const calls = recordCheckouts();
    const { router } = await reloaded(() => {
      server.use(
        http.get('*/checkouts/1', async ({ request }) => {
          const res = await getResponse(handlers, request);
          const { result } = (await res!.json()) as { result: CheckoutProgress };
          const next = change(result);
          return next instanceof Response
            ? HttpResponse.json(failure('CHECKOUT404_1', '주문을 찾을 수 없습니다.'), {
                status: 404,
              })
            : HttpResponse.json(ok(next));
        }),
      );
    });
    expect(await screen.findByText('성인 2명 · 1명 고름')).toBeInTheDocument();
    expect(button(QUOTE)).toBeDisabled();
    expect(within(rail()).queryByText(/바뀌었습니다|지났습니다|찾을 수 없습니다/)).toBeNull();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
    await fill();
    await userEvent.click(button(QUOTE));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    expect(posted(calls)).toEqual(['POST /checkouts', 'POST /checkouts']);
  });

  it('견주는 동안에는 여행자를 바꾸거나 금액을 다시 확인할 수 없다', async () => {
    readyToPay();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await reloaded(() =>
      server.use(http.get('*/searches/1/versions/1/combination', () => held.then(() => undefined))),
    );
    const waiting = await screen.findByRole('button', { name: '앞서 확인한 금액을 불러오는 중' });
    expect(waiting).toBeDisabled();
    expect(button('고르기 · 수정')).toBeDisabled();
    expect(screen.queryByRole('button', { name: QUOTE })).toBeNull();
    answer();
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
  });

  it('조합을 불러오지 못하면 새 주문을 만들게 하지 않고, 다시 불러오면 이어받는다', async () => {
    readyToPay();
    const calls = recordCheckouts();
    await reloaded(() =>
      server.use(
        http.get('*/searches/1/versions/1/combination', () =>
          HttpResponse.json(failure('COMMON404', '없습니다.'), { status: 404 }),
        ),
      ),
    );
    expect(await screen.findByText('없습니다.')).toBeInTheDocument();
    expect(button(QUOTE)).toBeDisabled();
    server.resetHandlers();
    await userEvent.click(button('다시 시도'));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    expect(posted(calls)).toEqual(['POST /checkouts']);
  });

  it.each([
    ['조합을 불러오지 못한 동안 다른 탭에서 여행자를', '*/searches/1/versions/1/combination'],
    ['여행자를 불러오지 못한 동안 다른 탭에서 조합을', '*/travelers'],
  ])('%s 고치면, 다시 불러와도 이어받지 않는다', async (_, path) => {
    readyToPay();
    await reloaded(() =>
      server.use(
        http.get(path, () => HttpResponse.json(failure('COMMON404', '없습니다.'), { status: 404 })),
      ),
    );
    const again = await screen.findByRole('button', { name: '다시 시도' });
    // 이미 불러온 쪽을 다른 탭에서 고쳤다
    if (path === '*/travelers') mockDb.updateSearch(1, 1, { selection: OTHER_STAY });
    else {
      const passport = { number: 'X99995671', expiresOn: '2032-01-01', issuingCountry: 'KR' };
      mockDb.updateTraveler(2, { passport });
    }
    server.resetHandlers();
    await userEvent.click(again);
    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
  });

  it('조합을 불러오지 못한 동안 여행자를 고치면, 다시 불러와도 이어받지 않는다', async () => {
    readyToPay();
    await reloaded(() =>
      server.use(
        http.get('*/searches/1/versions/1/combination', () =>
          HttpResponse.json(failure('COMMON404', '없습니다.'), { status: 404 }),
        ),
      ),
    );
    expect(await screen.findByText('없습니다.')).toBeInTheDocument();
    await userEvent.click(button('고르기 · 수정'));
    const picker = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(within(picker).getByRole('button', { name: 'KIM MINSU 수정' }));
    const editor = await screen.findByRole('form', { name: '여행자 정보 수정' });
    // 끝 네 자리가 같은 여권이라 가린 번호는 그대로다
    await userEvent.type(within(editor).getByLabelText(/여권번호/), 'X99995671');
    fireEvent.change(within(editor).getByLabelText(/만료일/), { target: { value: '2032-01-01' } });
    await userEvent.click(within(editor).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(mockDb.findTraveler(2)?.passport?.number).toBe('X99995671'));
    server.resetHandlers();
    await userEvent.click(await screen.findByRole('button', { name: '완료' }));
    await userEvent.click(button('다시 시도'));
    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
  });

  it('견주는 동안 유효시간이 지나면 이어받지 않는다', async () => {
    readyToPay();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await reloaded(() => {
      const expiresAt = new Date(Date.now() + 1500).toISOString();
      mockDb.keepDraft({ ...mockDb.draftOf(1)!, expiresAt });
      server.use(http.get('*/searches/1/versions/1/combination', () => held.then(() => undefined)));
    });
    await screen.findByRole('button', { name: '앞서 확인한 금액을 불러오는 중' });
    const expired = /견적 유효시간이 지났습니다/;
    expect(await within(rail()).findByText(expired, {}, { timeout: 3000 })).toBeInTheDocument();
    answer();
    expect(await screen.findByText('우에노 스테이 인')).toBeInTheDocument();
    expect(within(rail()).getByText(expired)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    for (const box of terms()) expect(box).not.toBeChecked();
  });

  it('만료를 알리는 타이머가 늦어 조회의 답이 먼저 와도 이어받지 않는다', async () => {
    readyToPay();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await reloaded(() => {
      const expiresAt = new Date(Date.now() + 5000).toISOString();
      mockDb.keepDraft({ ...mockDb.draftOf(1)!, expiresAt });
      server.use(http.get('*/searches/1/versions/1/combination', () => held.then(() => undefined)));
    });
    await screen.findByRole('button', { name: '앞서 확인한 금액을 불러오는 중' });
    // 잠든 탭에서는 시간이 흘러도 타이머가 바로 울리지 않는다
    const now = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + 6000);
    onTestFinished(() => clock.mockRestore());
    answer();
    expect(await within(rail()).findByText(/견적 유효시간이 지났습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).toBeNull();
    for (const box of terms()) expect(box).not.toBeChecked();
  });

  /** 이어받은 초안의 여행자를 한 명 빼서 그 초안을 버린다 */
  async function dropDraft() {
    await userEvent.click(button('고르기 · 수정'));
    const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'KIM MINSU 선택' }));
    await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));
    expect(await within(rail()).findByText(/바뀌었습니다/)).toBeInTheDocument();
  }

  it('이어받은 초안을 버리면 그 초안에 한 동의도 끄고, 늦게 온 답으로 초안을 다시 남기지 않는다', async () => {
    readyToPay();
    const { client } = await reloaded();
    await screen.findByRole('button', { name: APPROVE });
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.use(http.get('*/checkouts/1', () => held.then(() => undefined)));
    const reading = client.refetchQueries({ queryKey: queryKeys.checkout(1) });
    await dropDraft();
    for (const box of terms()) expect(box).not.toBeChecked();

    // 버리기 전에 보낸 조회의 답과, 그 뒤에 다시 읽은 답
    for (const read of [() => reading, () => client.refetchQueries()]) {
      answer();
      await act(read);
      const kept = client.getQueryData<CheckoutProgress>(queryKeys.checkout(1));
      expect(kept).toMatchObject({ status: 'DRAFT', draft: null });
      expect(client.getQueryData(queryKeys.checkoutDraft(1))).toBeUndefined();
    }
  });

  it('버린 주문이 다른 탭에서 승인됐으면 새 초안을 만들기 전에는 결제 진행으로 보낸다', async () => {
    readyToPay();
    const { router } = await reloaded();
    await screen.findByRole('button', { name: APPROVE });
    await dropDraft();
    // 다시 읽게 시키지 않아도 화면이 스스로 알아챈다
    mockDb.updateCheckout(1, { approvedAt: Date.now() });
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.paying), {
      timeout: DRAFT_POLL_MS + 3000,
    });
  }, 20_000);

  it('새 초안을 만든 뒤에는 그 초안을 버려도 앞 주문의 상태로 화면을 옮기지 않는다', async () => {
    readyToPay();
    const { router, client } = await reloaded();
    await screen.findByRole('button', { name: APPROVE });
    await dropDraft();
    await fill();
    await userEvent.click(button(QUOTE));
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
    await waitFor(() => expect(router.state.location.search).toMatch(/checkoutId=2$/));

    mockDb.updateCheckout(1, { approvedAt: Date.now() });
    await act(() => client.refetchQueries());
    expect(router.state.location.pathname).toBe(routes.checkout);
    expect(button(APPROVE)).toBeEnabled();

    await dropDraft();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
    await act(() => client.refetchQueries());
    expect(router.state.location.pathname).toBe(routes.checkout);
    expect(button(QUOTE)).toBeInTheDocument();
  });

  it('그사이 결제 권한이 바뀌었으면 승인할 때 거절되고, 금액부터 다시 확인하게 한다', async () => {
    const { sign } = readyToPay();
    const { router } = await reloaded(() => void sign());
    await userEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await within(rail()).findByText(/결제 권한이 바뀌었습니다/)).toBeInTheDocument();
    // 앞 초안에 한 동의를 새 주문에 쓰지 않는다
    expect(button(QUOTE)).toBeDisabled();
    for (const box of terms()) await userEvent.click(box);
    expect(button(QUOTE)).toBeEnabled();
    await waitFor(() => expect(router.state.location.search).toBe('?searchId=1&versionNo=1'));
  });

  it('다른 계정으로 바뀌면 이어받던 초안을 보여 주지 않는다', async () => {
    readyToPay();
    const { client } = await reloaded();
    onTestFinished(clearOnSignOut(client));
    await screen.findByRole('button', { name: APPROVE });
    act(() => {
      signInMock({ sub: 'other', email: 'other@example.com', name: '다른사람' });
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: APPROVE })).toBeNull());
    expect(await screen.findByText(/인원 확인|성인/)).toBeInTheDocument();
    expect(screen.queryByText('KIM MINSU')).toBeNull();
    expect(client.getQueryData(queryKeys.checkoutDraft(1))).toBeUndefined();
  });
});

describe('결제 확인: 막혔을 때의 안내', () => {
  const failQuote = (status: number, code: string, message = '서버 문구') =>
    server.use(
      http.post('*/checkouts', () => HttpResponse.json(failure(code, message), { status })),
    );

  it('한도를 넘었으면 이유를 알리고, 유효한 권한이 있어도 다시 등록하게 보낸다', async () => {
    readyToPay({ document: { perPaymentLimit: 1000 } });
    const { router } = await quoted();
    expect(await within(rail()).findByText(/1회 결제 한도를 넘었습니다/)).toBeInTheDocument();
    await userEvent.click(within(rail()).getByRole('link', { name: '결제 권한 등록하기' }));
    expect(router.state.location.pathname).toBe(routes.mandate);
    expect(router.state.location.search).toBe('?searchId=1&versionNo=1');
    expect(router.state.location.state).toEqual({ mandateAgain: true });
  });

  it('승인하기 전에 결제 권한이 바뀌었으면(CHECKOUT409_5) 금액부터 다시 확인하게 한다', async () => {
    const { sign } = readyToPay();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });
    sign();
    await userEvent.click(button(APPROVE));
    expect(await within(rail()).findByText(/결제 권한이 바뀌었습니다/)).toBeInTheDocument();
    expect(button(QUOTE)).toBeEnabled();
  });

  it('진행 중인 다른 주문이 있으면 알리고 초안은 둔다', async () => {
    const { user } = readyToPay();
    await quoted();
    await screen.findByRole('button', { name: APPROVE });
    mockDb.addCheckout({
      ...mockDb.findCheckout(1)!,
      userId: user.userId,
      approvedAt: Date.now() + 60_000,
    });
    await userEvent.click(button(APPROVE));
    expect(await within(rail()).findByText(/진행 중인 다른 결제가 있습니다/)).toBeInTheDocument();
    expect(button(APPROVE)).toBeEnabled();
  });

  it.each([
    [404, 'MERCHANT404_1', /요금이 만료됐거나.*다시 검색해/, '검색 결과로', 'link'],
    [409, 'MERCHANT409_1', /품절된 상품입니다/, '검색 결과로', 'link'],
    [404, 'COMBINATION404_1', /결제할 조합이 없습니다/, '검색 결과로', 'link'],
    [404, 'SEARCH404_1', /검색 결과를 다시 확인해 주세요/, '검색 결과로', 'link'],
    [502, 'MERCHANT502_1', /판매자 서버에 오류/, '다시 시도', 'button'],
    [404, 'TRAVELER404_1', /여행자를 찾을 수 없습니다/, '탑승객 · 투숙객 확인하기', 'button'],
    [404, 'MANDATE404_2', /결제 권한이 없습니다/, '결제 권한 등록하기', 'link'],
  ] as const)(
    '%s %s 는 이유와 이어서 할 일을 보여 준다',
    async (status, code, text, name, role) => {
      readyToPay();
      failQuote(status, code);
      await quoted();
      expect(await within(rail()).findByText(text)).toBeInTheDocument();
      expect(within(rail()).getByRole(role, { name })).toBeInTheDocument();
    },
  );

  it('여행이 끝나기 전에 만료되는 여권(CHECKOUT400_4)은 서버 문구로 알리고 여행자로 보내며 목록을 다시 읽는다', async () => {
    const { travelers } = readyToPay();
    travelers[1]!.passport!.expiresOn = '2020-01-01';
    let reads = 0;
    let readsBefore = 0;
    server.use(
      http.get('*/travelers', () => {
        reads += 1;
        return undefined;
      }),
      http.post('*/checkouts', () => {
        readsBefore = reads;
        return undefined;
      }),
    );
    await quoted();
    expect(
      await within(rail()).findByText(
        '여행이 끝나기 전에 만료되는 여권이 있습니다. 여권을 갱신한 뒤 새 여권 정보를 넣어 주세요.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads).toBe(readsBefore + 1));
    await userEvent.click(within(rail()).getByRole('button', { name: '탑승객 · 투숙객 확인하기' }));
    expect(screen.getByRole('heading', { name: '탑승객 · 투숙객' })).toHaveFocus();
  });

  it('여권 만료(CHECKOUT400_4)는 화면에 적어 둔 문장보다 서버 문구를 먼저 쓴다', async () => {
    readyToPay();
    failQuote(400, 'CHECKOUT400_4', '서버가 보낸 여권 안내');
    await quoted();
    expect(await within(rail()).findByText('서버가 보낸 여권 안내')).toBeInTheDocument();
  });

  it('앱에서 예약할 수 없는 상품(MERCHANT422_2)은 서버 문구를 보여 주고 결과 화면으로 보낸다', async () => {
    readyToPay();
    failQuote(422, 'MERCHANT422_2', '이 항공편은 앱에서 바로 예약할 수 없습니다.');
    const { router } = await quoted();
    expect(
      await within(rail()).findByText('이 항공편은 앱에서 바로 예약할 수 없습니다.'),
    ).toBeInTheDocument();
    await userEvent.click(within(rail()).getByRole('link', { name: '검색 결과로' }));
    expect(router.state.location.pathname).toBe(routes.results);
  });

  it('동의를 풀면 [다시 시도]도 막고, 다시 동의하면 연다', async () => {
    readyToPay();
    failQuote(502, 'MERCHANT502_1');
    const calls = recordCheckouts();
    await quoted();
    const retry = await within(rail()).findByRole('button', { name: '다시 시도' });
    const consent = screen.getAllByRole('checkbox')[2]!;
    await userEvent.click(consent);
    expect(retry).toBeDisabled();
    await userEvent.click(retry);
    expect(posted(calls)).toHaveLength(1);

    server.resetHandlers();
    await userEvent.click(consent);
    await userEvent.click(retry);
    expect(await screen.findByRole('button', { name: APPROVE })).toBeEnabled();
  });

  it('결제사 설정 문제(CHECKOUT503_1)면 다시 시도를 권하지 않고 버튼을 잠근다', async () => {
    readyToPay();
    failQuote(503, 'CHECKOUT503_1');
    await quoted();
    expect(await within(rail()).findByText(/지금은 결제를 시작할 수 없습니다/)).toBeInTheDocument();
    expect(within(rail()).queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(button(QUOTE)).toBeDisabled();
  });

  it('모르는 에러는 서버 문구를 그대로 보여 준다', async () => {
    readyToPay();
    failQuote(422, 'MANDATE422_4', '원화 결제만 할 수 있습니다.');
    await quoted();
    expect(await within(rail()).findByText('원화 결제만 할 수 있습니다.')).toBeInTheDocument();
  });
});

it('남의 계정으로 바뀌면 앞 사람의 초안을 보여 주지 않는다', async () => {
  readyToPay();
  await quoted();
  await screen.findByRole('button', { name: APPROVE });
  act(() => {
    signInMock({ sub: 'other', email: 'other@example.com', name: '다른사람' });
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: APPROVE })).toBeNull());
  expect(screen.queryByText('KIM MINSU')).toBeNull();
});
