// 자동 결제를 멈추게 되는 일(조합 바꾸기 · 수정 요청 · 직접 결제)을 하기 전에 묻는지
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { onTestFinished } from 'vitest';
import { routes } from '@/app/routes';
import type { MockAutoPayment } from '@/mocks/autoPaymentEngine';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { SCHEDULED, SERVER_TIME } from '@/test/autoPayment';
import { installFakePasskey } from '@/test/fakePasskey';
import { openPay, readyToPay } from '@/test/payApp';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

beforeEach(() => {
  installFakePasskey();
});

const RESULTS = '/results?searchId=1&versionNo=1';
const CHECKOUT = `${routes.checkout}?searchId=1&versionNo=1`;

/** 1번 검색의 자동 결제가 3분을 세는 중이다 */
function waiting(userId: number, changes: Partial<MockAutoPayment> = {}) {
  return mockDb.addAutoPayment({
    userId,
    searchId: 1,
    versionNo: 1,
    travelerIds: [1, 2],
    status: 'SCHEDULED',
    reason: null,
    charge: 'NONE',
    checkoutId: 7,
    orderName: '도쿄 2박 3일',
    amount: 912_000,
    searchedAmount: 912_000,
    currency: 'KRW',
    card: { cardCompany: '목업카드', cardLast4: '4821' },
    createdAt: Date.now() - 60_000,
    noticeSentAt: Date.now(),
    scheduledAt: Date.now() + 180_000,
    finishedAt: null,
    ...changes,
  });
}
const stateOf = (userId: number) => {
  const [auto] = mockDb.autoPaymentsOf(userId);
  return [auto?.status, auto?.reason];
};

/** 조회가 아닌 요청 ('PUT /searches/1/versions/1/combination') */
function sent() {
  const calls: string[] = [];
  const listen = ({ request }: { request: Request }) => {
    if (request.method !== 'GET') {
      calls.push(`${request.method} ${new URL(request.url).pathname.replace(/^\/api/, '')}`);
    }
  };
  server.events.on('request:start', listen);
  onTestFinished(() => server.events.removeListener('request:start', listen));
  return calls;
}
const ofKind = (calls: string[], part: string) => calls.filter((c) => c.includes(part)).length;

const ask = (name: string) => screen.findByRole('dialog', { name });
const press = (dialog: HTMLElement, name: string) =>
  userEvent.click(within(dialog).getByRole('button', { name }));

describe('결과 화면: 자동 결제가 기다리는 동안', () => {
  const COMBINATION = '자동 결제를 멈추고 조합을 바꿀까요?';
  const firstRow = async () => {
    await waitFor(() => expect(document.querySelectorAll('article.fo')).toHaveLength(3));
    return within(document.querySelector<HTMLElement>('article.fo')!);
  };
  const line = () => screen.findByRole('region', { name: '자동 결제' });
  /** 조합 바꾸기를 n번 보냈고 답도 모두 받았다. 늦은 답이 다음 검사의 데이터를 고치지 않게 끝까지 기다린다 */
  const changed = async (calls: string[], n: number) => {
    await waitFor(() => expect(ofKind(calls, '/combination')).toBe(n), { timeout: 3000 });
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '선택한 조합' })).not.toHaveAttribute('aria-busy'),
    );
  };

  it('다른 조합을 고르면 먼저 묻고, 그대로 두면 보내지 않고 고른 것도 바꾸지 않는다', async () => {
    const { user } = readyToPay();
    waiting(user.userId);
    const calls = sent();
    renderSearchApp(RESULTS);
    await line();
    const row = await firstRow();
    await userEvent.click(row.getByRole('radio', { name: /닛포리 타운 호텔/ }));
    const dialog = await ask(COMBINATION);
    expect(dialog).toHaveTextContent('조합을 바꾸면 기다리고 있는 자동 결제가 멈춥니다.');
    expect(dialog).toHaveTextContent('도쿄 2박 3일');
    await press(dialog, '그대로 두기');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(row.getByRole('radio', { name: /우에노 스테이 인/ })).toBeChecked();
    expect(calls).toEqual([]);
    expect(stateOf(user.userId)).toEqual(['SCHEDULED', null]);
  });

  it('확인하면 조합을 바꾸고, 자동 결제의 상태를 다시 읽어 멈췄다고 보여 준다. 그 뒤에는 묻지 않는다', async () => {
    const { user } = readyToPay();
    waiting(user.userId);
    const calls = sent();
    renderSearchApp(RESULTS);
    await line();
    const row = await firstRow();
    await userEvent.click(row.getByRole('radio', { name: /닛포리 타운 호텔/ }));
    await press(await ask(COMBINATION), '멈추고 조합 바꾸기');
    expect(await screen.findByText('자동 결제를 멈췄습니다')).toBeInTheDocument();
    expect(stateOf(user.userId)).toEqual(['CANCELLED', 'COMBINATION_CHANGED']);
    expect(row.getByRole('radio', { name: /닛포리 타운 호텔/ })).toBeChecked();
    expect(ofKind(calls, '/combination')).toBe(1);

    await userEvent.click(row.getByRole('radio', { name: /호텔 시노바즈 우에노/ }));
    await changed(calls, 2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('이미 고른 조합을 다시 누르거나 추가 선택만 바꾸면 묻지 않는다. 자동 결제도 그대로다', async () => {
    const { user } = readyToPay();
    waiting(user.userId);
    const calls = sent();
    renderSearchApp(RESULTS);
    await line();
    const row = await firstRow();
    await userEvent.click(row.getByRole('radio', { name: /우에노 스테이 인/ }));
    expect(calls).toEqual([]);
    await userEvent.click(row.getByRole('checkbox', { name: /위탁 수하물 한 개 추가/ }));
    await changed(calls, 1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stateOf(user.userId)).toEqual(['SCHEDULED', null]);
  });

  it('수정 요청을 보내기 전에 묻고, 그대로 두면 적은 글이 남는다. 확인하면 다시 검색한다', async () => {
    const { user } = readyToPay();
    waiting(user.userId);
    const calls = sent();
    const router = renderSearchApp(RESULTS);
    await line();
    await firstRow();
    const box = screen.getByRole('textbox', { name: '수정 요청' });
    await userEvent.type(box, '더 늦게 출발');
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await press(await ask('자동 결제를 멈추고 다시 검색할까요?'), '그대로 두기');
    expect(box).toHaveValue('더 늦게 출발');
    expect(calls).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));
    await press(await ask('자동 결제를 멈추고 다시 검색할까요?'), '멈추고 다시 검색');
    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=2'));
    expect(stateOf(user.userId)).toEqual(['CANCELLED', 'REVISION_REQUESTED']);
  });

  it('상태를 아직 받지 못했으면 받은 뒤에 정하고, 조회가 실패했으면 묻지 않고 그대로 한다', async () => {
    readyToPay();
    let answer: 'waiting' | 'broken' = 'waiting';
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/auto-payment', async () => {
        if (answer === 'broken') {
          return HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 });
        }
        await delay(400);
        return HttpResponse.json(ok({ serverTime: SERVER_TIME, autoPayment: SCHEDULED }));
      }),
    );
    const calls = sent();
    renderSearchApp(RESULTS);
    const row = await firstRow();
    await userEvent.click(row.getByRole('radio', { name: /닛포리 타운 호텔/ }));
    expect(calls).toEqual([]);
    await press(await ask(COMBINATION), '그대로 두기');
    expect(calls).toEqual([]);
    document.body.innerHTML = '';

    answer = 'broken';
    renderSearchApp(RESULTS);
    const again = await firstRow();
    await userEvent.click(again.getByRole('radio', { name: /닛포리 타운 호텔/ }));
    await changed(calls, 1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('앞의 변경을 보내는 중에 고른 조합도 다 보낸 뒤에 자동 결제의 상태를 다시 읽는다', async () => {
    const { user } = readyToPay();
    waiting(user.userId);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    // 처음 보낸 변경의 답을 붙잡아 둔다. 답은 원래 목 서버가 한다
    server.use(http.put('*/combination', () => held.then(() => undefined), { once: true }));
    const calls = sent();
    renderSearchApp(RESULTS);
    await line();
    const row = await firstRow();
    await userEvent.click(row.getByRole('checkbox', { name: /위탁 수하물 한 개 추가/ }));
    await userEvent.click(row.getByRole('radio', { name: /닛포리 타운 호텔/ }));
    await press(await ask(COMBINATION), '멈추고 조합 바꾸기');
    expect(ofKind(calls, '/combination')).toBe(1);
    expect(stateOf(user.userId)).toEqual(['SCHEDULED', null]);
    release();
    expect(await screen.findByText('자동 결제를 멈췄습니다')).toBeInTheDocument();
    expect(ofKind(calls, '/combination')).toBe(2);
    expect(stateOf(user.userId)).toEqual(['CANCELLED', 'COMBINATION_CHANGED']);
  });
});

describe('결제 확인: 끝나지 않은 자동 결제가 있을 때', () => {
  const TITLE = '자동 결제를 멈추고 직접 결제할까요?';
  const QUOTE = { name: '결제 금액 확인' };
  const APPROVE = { name: '패스키로 승인하고 결제' };
  /** 금액을 확인하면 나오는 버튼. 견적과 조합을 차례로 읽은 뒤에 보인다 */
  const quotedApprove = () => screen.findByRole('button', APPROVE, { timeout: 4000 });
  /** 두 번째 탑승객까지 고르고 셋 다 동의한다 */
  async function fill() {
    await screen.findByText('성인 2명 · 1명 고름');
    await userEvent.click(screen.getByRole('button', { name: '고르기 · 수정' }));
    const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: 'KIM MINSU 선택' }));
    await press(dialog, '완료');
    for (const box of screen.getAllByRole('checkbox')) await userEvent.click(box);
  }

  it('다른 검색의 것이어도 위쪽에 알리고, 금액을 확인하기 전에 묻는다. 확인하면 멈추고 그 뒤로는 묻지 않는다', async () => {
    const { user } = readyToPay();
    waiting(user.userId, { searchId: 9 });
    const calls = sent();
    const { router } = openPay(CHECKOUT);
    expect(await screen.findByText(/다른 검색의 자동 결제가 기다리고 있습니다/)).toHaveTextContent(
      '결제 금액을 확인하거나 승인하면 자동 결제는 멈춥니다',
    );
    expect(screen.getByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
      'href',
      '/pay/auto?searchId=9&versionNo=1',
    );
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    await press(await ask(TITLE), '그대로 두기');
    expect(calls).toEqual([]);
    expect(stateOf(user.userId)).toEqual(['SCHEDULED', null]);

    await userEvent.click(screen.getByRole('button', QUOTE));
    await press(await ask(TITLE), '멈추고 금액 확인');
    const approve = await quotedApprove();
    expect(stateOf(user.userId)).toEqual(['CANCELLED', 'DIRECT_PAYMENT']);
    await waitFor(() => expect(screen.queryByText(/자동 결제가 기다리고/)).toBeNull());
    await userEvent.click(approve);
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.paying));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('금액을 확인한 뒤에 켠 자동 결제가 있으면 승인하기 전에 묻는다', async () => {
    const { user } = readyToPay();
    const calls = sent();
    const { router } = openPay(CHECKOUT);
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    const approve = await quotedApprove();
    waiting(user.userId, { searchId: 9 });
    window.dispatchEvent(new Event('visibilitychange'));
    await screen.findByText(/다른 검색의 자동 결제가 기다리고 있습니다/);
    await userEvent.click(approve);
    const dialog = await ask(TITLE);
    expect(ofKind(calls, '/approve')).toBe(0);
    await press(dialog, '멈추고 승인');
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.paying));
    expect(stateOf(user.userId)).toEqual(['CANCELLED', 'DIRECT_PAYMENT']);
  });

  const servePending = (pending: object | null) =>
    server.use(
      http.get('*/auto-payments/me', () =>
        HttpResponse.json(
          ok({
            serverTime: SERVER_TIME,
            available: false,
            blocked: { code: 'AUTOPAY503_1', message: '지금은 자동 결제를 켤 수 없습니다.' },
            pending,
          }),
        ),
      ),
    );

  it('자동 결제가 결제하는 중이면 진행 중이라고 알리고 막는다', async () => {
    readyToPay();
    servePending({ ...SCHEDULED, status: 'PAYING', charge: 'PENDING', cancellable: false });
    const calls = sent();
    openPay(CHECKOUT);
    expect(await screen.findByText(/이 검색의 자동 결제가 진행 중입니다/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '결제 진행 보기' })).toHaveAttribute(
      'href',
      '/pay/processing?checkoutId=7&searchId=1&versionNo=1',
    );
    await fill();
    expect(screen.getByRole('button', QUOTE)).toBeDisabled();
    expect(screen.getByRole('list', { name: '결제하기 전에 할 일' })).toHaveTextContent(
      '자동 결제가 진행 중입니다. 끝난 뒤에 직접 결제할 수 있습니다.',
    );
    expect(calls).toEqual([]);
  });

  it('모르는 상태면 멈춘다고 단정하지 않는다', async () => {
    readyToPay();
    servePending({ ...SCHEDULED, status: 'PAUSED' });
    openPay(CHECKOUT);
    expect(await screen.findByText(/자동 결제가 끝나지 않았습니다/)).toHaveTextContent(
      '자동 결제가 멈출 수 있습니다',
    );
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    expect(await ask(TITLE)).toHaveTextContent('지금 상태를 확인하지 못했습니다');
  });

  it('묻는 사이 다른 자동 결제로 바뀌면 창을 닫고, 다시 누르면 새 자동 결제를 두고 묻는다', async () => {
    const { user } = readyToPay();
    const first = waiting(user.userId, { searchId: 9 });
    const calls = sent();
    openPay(CHECKOUT);
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    expect(await ask(TITLE)).toHaveTextContent('자동 결제할 주문: 도쿄 2박 3일');

    // 다른 탭에서 멈추고 새 검색에 다시 켰다
    mockDb.saveAutoPayment({ ...first, status: 'CANCELLED', reason: 'USER' });
    waiting(user.userId, { searchId: 10, orderName: '오사카 3박 4일' });
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', QUOTE));
    expect(await ask(TITLE)).toHaveTextContent('자동 결제할 주문: 오사카 3박 4일');
    expect(calls).toEqual([]);
  });

  it('기다리던 것을 다시 읽지 못했으면 멈춘다고 단정하지 않고 묻고, 확인한 뒤에는 또 묻지 않는다', async () => {
    const { user } = readyToPay();
    waiting(user.userId, { searchId: 9 });
    const { router } = openPay(CHECKOUT);
    await screen.findByText(/다른 검색의 자동 결제가 기다리고 있습니다/);
    server.use(
      http.get('*/auto-payments/me', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 }),
      ),
    );
    window.dispatchEvent(new Event('visibilitychange'));
    expect(
      await screen.findByText(/다른 검색의 자동 결제의 지금 상태를 확인하지 못했습니다/),
    ).toHaveTextContent('자동 결제가 멈출 수 있습니다');
    expect(screen.queryByText(/서버 오류/)).toBeNull();
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    const dialog = await ask(TITLE);
    expect(dialog).toHaveTextContent('지금 상태를 확인하지 못했습니다');
    await press(dialog, '멈추고 금액 확인');
    await userEvent.click(await quotedApprove());
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.paying));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('기다리는 자동 결제가 없거나 조회가 실패하면 지금처럼 묻지 않고, 오류도 알리지 않는다', async () => {
    readyToPay();
    server.use(
      http.get('*/auto-payments/me', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 }),
      ),
    );
    openPay(CHECKOUT);
    await fill();
    await userEvent.click(screen.getByRole('button', QUOTE));
    expect(await quotedApprove()).toBeEnabled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('main')).queryByText(/자동 결제|서버 오류/)).toBeNull();
  });
});
