import { startAuthentication } from '@simplewebauthn/browser';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getResponse, http, HttpResponse } from 'msw';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { combinationOf } from '@/mocks/fixtures/search';
import { handlers } from '@/mocks/handlers';
import { formatKrw } from '@/shared/lib/format';
import { V1 } from '@/shared/sample/data';
import { ceremonyError, installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { openPay, readyToPay } from '@/test/payApp';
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

  it('로그인하지 않았으면 예시 대신 로그인 화면으로 보낸다', async () => {
    openPay(PATH);
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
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
