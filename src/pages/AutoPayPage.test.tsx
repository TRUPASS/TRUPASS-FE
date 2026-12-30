// 자동 결제의 남은 시간 화면 (/pay/auto)
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { ended, SCHEDULED, SERVER_TIME, serveAutoPayment } from '@/test/autoPayment';
import { signInMockElsewhere } from '@/test/mockSession';
import { openPay, readyToPay } from '@/test/payApp';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const AUTO_PAY = '/pay/auto?searchId=1&versionNo=1';
const STOP = { name: '자동 결제 멈추기' };
type Router = ReturnType<typeof openPay>['router'];
const where = ({ state }: Router) => state.location.pathname + state.location.search;

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const timer = () => screen.findByRole('timer');
const said = () => document.querySelector('p.vh[role="status"]')?.textContent;
/** 시계(performance.now 와 Date)만 앞당긴다. 타이머와 요청은 그대로 돈다 */
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

/** 멈추기 요청에 이렇게 답한다 */
const onStop = (answer: () => Response | Promise<Response>) => {
  const sent: string[] = [];
  server.use(
    http.post('*/auto-payments/:id/cancel', ({ params }) => {
      sent.push(String(params.id));
      return answer();
    }),
  );
  return sent;
};
const TOO_LATE =
  '이미 결제가 시작돼 멈출 수 없습니다. 예약이 끝나면 내 여행에서 취소할 수 있습니다.';
const tooLate = () => HttpResponse.json(failure('AUTOPAY409_2', TOO_LATE), { status: 409 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: Date.parse(SERVER_TIME) });
});
afterEach(() => {
  vi.useRealTimers();
  server.events.removeAllListeners();
});

describe('남은 시간', () => {
  it('조합 · 확정 금액 · 카드와 남은 시간을 보여 주고, 결제를 요청하지 않는다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    const posts: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET') posts.push(request.url);
    });
    openPay(AUTO_PAY);
    expect(await heading('곧 자동으로 결제합니다')).toBeInTheDocument();
    expect(await timer()).toHaveTextContent('2분 41초');
    expect(
      screen.getByText(
        '지금은 테스트 결제입니다. 카드에서 돈이 빠지지 않고 실제로 예약되지 않습니다.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '결제할 조합' })).toBeInTheDocument();
    const amount = within(screen.getByRole('region', { name: '결제 금액' }));
    expect(amount.getByText('912,000원')).toBeInTheDocument();
    expect(amount.getByText('서명한 최대 금액').parentElement).toHaveTextContent('2,000,000원');
    expect(amount.getByText('목업카드 ···· 4821')).toBeInTheDocument();
    expect(amount.queryByText(/검색에서 본 금액/)).toBeNull();
    expect(screen.getByRole('button', STOP)).toBeEnabled();
    expect(posts).toEqual([]);
  });

  it('검색에서 본 금액과 다르면 두 금액을 함께 적고 확정 금액으로 결제한다고 알린다', async () => {
    readyToPay();
    serveAutoPayment({ ...SCHEDULED, searchedAmount: 890_000 });
    openPay(AUTO_PAY);
    expect(
      await screen.findByText(
        '검색에서 본 금액은 890,000원이었습니다. 판매자가 확정한 금액으로 결제합니다.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('912,000원')).toBeInTheDocument();
  });

  it('기기의 시각이 아니라 서버의 시각으로 센다', async () => {
    // 기기의 시계가 1시간 빠르다
    vi.setSystemTime(Date.parse(SERVER_TIME) + 3_600_000);
    readyToPay();
    serveAutoPayment(SCHEDULED);
    openPay(AUTO_PAY);
    expect(await timer()).toHaveTextContent('2분 41초');
    // 보는 동안 기기의 시각을 바꿔도 그대로다
    vi.setSystemTime(0);
    pass(1000);
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('2분 40초'));
  });

  it('캐시에서 꺼낸 값도 받은 때부터 흐른 시간을 뺀다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    const client = newQueryClient();
    const first = openPay(AUTO_PAY, client);
    expect(await timer()).toHaveTextContent('2분 41초');
    first.unmount();
    pass(60_000);
    // 다시 열 때 새 답이 오지 않아도 처음부터 다시 세지 않는다
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/auto-payment', () => {
        state.asked += 1;
        return HttpResponse.error();
      }),
    );
    openPay(AUTO_PAY, client);
    expect(await timer()).toHaveTextContent('1분 41초');
  });

  it('스크린리더에는 1분 단위로만 알린다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    openPay(AUTO_PAY);
    expect(await timer()).toHaveAttribute('aria-live', 'off');
    expect(said()).toBe('자동 결제까지 약 3분 남았습니다.');
    pass(30_000);
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('2분 11초'));
    expect(said()).toBe('자동 결제까지 약 3분 남았습니다.');
    pass(30_000);
    await waitFor(() => expect(said()).toBe('자동 결제까지 약 2분 남았습니다.'));
  });

  it('메일을 보내기 전에는 시간을 세지 않는다고 적는다. 멈출 수는 있다', async () => {
    readyToPay();
    const state = serveAutoPayment({
      ...SCHEDULED,
      status: 'PREPARING',
      checkoutId: null,
      orderName: null,
      amount: null,
      searchedAmount: null,
      currency: null,
      card: null,
      noticeSentAt: null,
      scheduledAt: null,
    });
    openPay(AUTO_PAY);
    expect(await heading('자동 결제를 준비하고 있습니다')).toBeInTheDocument();
    expect(screen.getByText(/아직 시간을 세지 않습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByRole('button', STOP)).toBeEnabled();
    expect(said()).toBe('1순위 조합의 확정 금액과 조건을 확인하고 있습니다.');

    // 견적을 받고 메일을 보내는 중
    state.autoPayment = {
      ...SCHEDULED,
      status: 'PREPARING',
      noticeSentAt: null,
      scheduledAt: null,
    };
    await waitFor(() => expect(said()).toBe('조합 안내 메일을 보내고 있습니다.'), {
      timeout: 4000,
    });
    expect(screen.getByText('912,000원')).toBeInTheDocument();
    // 메일을 보내면 세기 시작한다
    state.autoPayment = SCHEDULED;
    expect(await screen.findByRole('timer', {}, { timeout: 4000 })).toBeInTheDocument();
  }, 12_000);

  it('0초가 되면 바로 다시 읽고 "결제를 시작하고 있습니다"를 보여 준다. 결제를 요청하지 않는다', async () => {
    readyToPay();
    const state = serveAutoPayment({ ...SCHEDULED, scheduledAt: '2026-12-01T03:00:00.300Z' });
    const posts: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET') posts.push(request.url);
    });
    openPay(AUTO_PAY);
    await timer();
    pass(400);
    expect(await screen.findByText('결제를 시작하고 있습니다')).toBeInTheDocument();
    expect(said()).toBe('결제를 시작하고 있습니다.');
    expect(screen.queryByRole('timer')).toBeNull();
    // [멈추기]는 서버가 준 cancellable 을 따른다
    expect(screen.getByRole('button', STOP)).toBeEnabled();
    await waitFor(() => expect(state.asked).toBeGreaterThan(1), { timeout: 3000 });
    state.autoPayment = { ...state.autoPayment!, cancellable: false };
    await waitFor(() => expect(screen.queryByRole('button', STOP)).toBeNull(), { timeout: 4000 });
    expect(posts).toEqual([]);
  }, 12_000);

  it('탭이 다시 보이면 바로 다시 읽는다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    openPay(AUTO_PAY);
    await timer();
    expect(state.asked).toBe(1);
    state.autoPayment = ended('CANCELLED', 'MAIL_LINK');
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    expect(await heading('자동 결제를 멈췄습니다')).toBeInTheDocument();
    expect(state.asked).toBe(2);
  });

  it('조회에 실패하면 결제가 멈춘 것으로 보이지 않게 적고 계속 다시 읽는다', async () => {
    readyToPay();
    let asked = 0;
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/auto-payment', () => {
        asked += 1;
        return asked < 3
          ? HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 })
          : HttpResponse.json(ok({ serverTime: SERVER_TIME, autoPayment: SCHEDULED }));
      }),
    );
    openPay(AUTO_PAY);
    expect(
      await screen.findByText(/멈추지 않았다면 결제는 서버에서 예정대로 진행됩니다/, undefined, {
        timeout: 3000,
      }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('timer', {}, { timeout: 4000 })).toBeInTheDocument();
  }, 12_000);

  it('자동 결제를 켜지 않은 검색이면 그렇다고 알린다', async () => {
    readyToPay();
    openPay(AUTO_PAY);
    expect(await screen.findByText('이 검색에는 자동 결제를 켜지 않았습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '검색 결과로' })).toHaveAttribute(
      'href',
      '/results?searchId=1&versionNo=1',
    );
  });

  it.each(['/pay/auto?searchId=99&versionNo=1', '/pay/auto?searchId=1&versionNo=9'])(
    '%s: 없는 검색이면 서버가 준 문장을 보여 주고 다시 묻지 않는다',
    async (path) => {
      readyToPay();
      openPay(path);
      expect(await screen.findByText(/찾을 수 없습니다|없는 버전/)).toBeInTheDocument();
      expect(screen.queryByText(/불러오는 중|다시 확인하고/)).toBeNull();
    },
  );

  it('주소에 검색 번호가 없으면 묻지 않는다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    openPay('/pay/auto');
    expect(await screen.findByText(/확인할 자동 결제가 없습니다/)).toBeInTheDocument();
    expect(state.asked).toBe(0);
  });

  it('로그인하지 않았으면 로그인한 뒤 이 화면으로 돌아오게 한다', async () => {
    const { router } = openPay(AUTO_PAY);
    await screen.findByText('로그인 화면');
    expect(new URLSearchParams(router.state.location.search).get('returnTo')).toBe(AUTO_PAY);
  });

  it('계정이 바뀌면 앞 사람의 자동 결제가 보이지 않는다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    openPay(AUTO_PAY);
    await timer();
    server.resetHandlers();
    act(() => signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' }));
    await waitFor(() => expect(screen.queryByText('912,000원')).toBeNull());
    expect(screen.queryByRole('timer')).toBeNull();
  });
});

describe('멈추기', () => {
  it('되묻지 않고 바로 보내고, 서버가 준 상태로 멈췄다고 알린다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    const sent = onStop(() => {
      state.autoPayment = ended('CANCELLED', 'USER');
      return HttpResponse.json(ok({ serverTime: SERVER_TIME, autoPayment: state.autoPayment }));
    });
    openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    expect(await heading('자동 결제를 멈췄습니다')).toBeInTheDocument();
    expect(sent).toEqual(['31']);
    const result = screen.getByRole('region', { name: '자동 결제 결과' });
    expect(result).toHaveFocus();
    expect(within(result).getByText('카드에서 돈이 빠지지 않았습니다.')).toBeInTheDocument();
    expect(within(result).getByRole('link', { name: '직접 결제' })).toHaveAttribute(
      'href',
      '/pay/checkout?searchId=1&versionNo=1',
    );
    expect(screen.queryByRole('button', STOP)).toBeNull();
  });

  it('응답을 받지 못하면 멈췄다고 쓰지 않고 상태를 다시 읽는다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    onStop(() => HttpResponse.error());
    openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    expect(await screen.findByRole('alert')).toHaveTextContent('멈췄는지 알 수 없습니다');
    await waitFor(() => expect(state.asked).toBe(2));
    expect(screen.queryByText(/멈췄습니다/)).toBeNull();
    expect(screen.getByRole('button', STOP)).toBeEnabled();
  });

  it('멈추기의 답이 오지 않으면 기다리기를 그만두고 상태를 다시 읽는다. 다시 누를 수 있다', async () => {
    const limit = new AbortController();
    const wait = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    onTestFinished(() => wait.mockRestore());
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    const sent = onStop(() => new Promise<Response>(() => {}));
    openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    await waitFor(() => expect(sent).toEqual(['31']));
    limit.abort();
    expect(await screen.findByRole('alert')).toHaveTextContent('멈췄는지 알 수 없습니다');
    await waitFor(() => expect(state.asked).toBe(2));
    expect(screen.getByRole('button', STOP)).toBeEnabled();
  });

  it('응답은 받지 못했지만 멈춰 있었으면 다시 읽은 상태로 알린다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    onStop(() => {
      state.autoPayment = ended('CANCELLED', 'USER');
      return HttpResponse.error();
    });
    openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    expect(await heading('자동 결제를 멈췄습니다')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  const PAYING = { ...SCHEDULED, status: 'PAYING', charge: 'PENDING', cancellable: false } as const;
  const PAYING_URL = '/pay/processing?checkoutId=7&searchId=1&versionNo=1';
  const order = (status: Schemas['CheckoutProgress']['status']) =>
    server.use(
      http.get('*/checkouts/7', () =>
        HttpResponse.json(
          ok({
            checkoutId: 7,
            status,
            totalAmount: 912_000,
            currency: 'KRW',
            items: [],
            steps: [],
            failureCode: null,
            createdAt: SERVER_TIME,
            approvedAt: SERVER_TIME,
            finishedAt: status === 'COMPLETED' ? SERVER_TIME : null,
          } satisfies Schemas['CheckoutProgress']),
        ),
      ),
    );

  it('결제가 이미 시작됐으면(AUTOPAY409_2) 결제 진행 화면에서 멈추지 못했다고 알린다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    order('IN_PROGRESS');
    onStop(() => {
      state.autoPayment = PAYING;
      return tooLate();
    });
    const { router } = openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    await waitFor(() => expect(where(router)).toBe(PAYING_URL));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '결제가 이미 시작돼 자동 결제를 멈추지 못했습니다. 예약이 끝나면 내 여행에서 취소할 수 있습니다.',
    );
  });

  it('멈추기의 답보다 결제가 시작된 상태를 먼저 받아도 멈추지 못했다고 알린다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    order('IN_PROGRESS');
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    onStop(async () => {
      await waiting;
      return tooLate();
    });
    const { router } = openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    state.autoPayment = PAYING;
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(where(router)).toBe(PAYING_URL));
    expect(await screen.findByRole('alert')).toHaveTextContent('멈추지 못했습니다');
    answer();
  });

  it('멈추는 사이 결제가 끝났으면 결제 완료 화면에서 멈추지 못했다고 알린다', async () => {
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    order('COMPLETED');
    onStop(() => {
      state.autoPayment = { ...PAYING, status: 'COMPLETED', charge: 'PAID' };
      return tooLate();
    });
    const { router } = openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    await waitFor(() => expect(where(router)).toBe('/pay/complete?checkoutId=7'));
    expect(await screen.findByText(/멈추지 못했습니다. 내 여행에서 취소할 수/)).toBeInTheDocument();
  });

  it('AUTOPAY409_2 뒤에도 아직 기다리는 것으로 읽히면 서버가 준 문장을 보여 준다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    onStop(tooLate);
    openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('button', STOP));
    expect(await screen.findByRole('alert')).toHaveTextContent(TOO_LATE);
  });
});

describe('결제가 시작됐거나 끝났다', () => {
  it.each(['PAYING', 'COMPLETED'] as const)(
    '%s 면 결제 진행 화면으로 바꿔 넣는다',
    async (status) => {
      readyToPay();
      serveAutoPayment({ ...SCHEDULED, status, charge: 'PENDING', cancellable: false });
      const { router } = openPay(AUTO_PAY);
      await waitFor(() =>
        expect(where(router)).toBe('/pay/processing?checkoutId=7&searchId=1&versionNo=1'),
      );
      expect(router.state.historyAction).toBe('REPLACE');
    },
  );

  const DIRECT = '직접 결제';
  it.each([
    ['SKIPPED', 'SEARCH_FAILED', '검색을 끝내지 못했습니다.', '새 검색', '/search'],
    ['CANCELLED', 'SEARCH_CANCELED', '검색을 취소해', '새 검색', '/search'],
    ['SKIPPED', 'TRAVELER_CHANGED', '여권 정보가 지워', '여행자 관리', '/account/travelers'],
    ['SKIPPED', 'PASSPORT_EXPIRES', '만료되는 여권', '여행자 관리', '/account/travelers'],
    [
      'SKIPPED',
      'OVER_PAYMENT_LIMIT',
      '1회 한도나 서명하신 최대 금액',
      DIRECT,
      '/pay/checkout?searchId=1&versionNo=1',
    ],
    [
      'FAILED',
      'OVER_MONTHLY_LIMIT',
      '월 한도',
      '결제 권한 다시 등록',
      '/pay/mandate?searchId=1&versionNo=1',
    ],
    [
      'FAILED',
      'MANDATE_UNAVAILABLE',
      '결제 권한이 폐기되거나',
      '결제 권한 다시 등록',
      '/pay/mandate?searchId=1&versionNo=1',
    ],
    ['SKIPPED', 'CARD_UNAVAILABLE', '카드를 쓸 수 없', '결제수단 관리', '/account/payment-methods'],
    ['FAILED', 'CARD_DECLINED', '승인되지 않았', '결제수단 관리', '/account/payment-methods'],
    ['FAILED', 'DATE_CONFLICT', '이미 확정된 여행', '내 여행 보기', '/trips'],
    ['FAILED', 'OTHER_PAYMENT_RUNNING', '다른 주문을 결제', '결제 내역 보기', '/payments'],
    ['SKIPPED', 'OVER_BUDGET', '예산을 넘습니다', DIRECT, '/pay/checkout?searchId=1&versionNo=1'],
    ['CANCELLED', 'MAIL_LINK', '메일의 링크', DIRECT, '/pay/checkout?searchId=1&versionNo=1'],
    [
      'SKIPPED',
      'SOMETHING_NEW',
      '자동 결제하지 않았습니다.',
      DIRECT,
      '/pay/checkout?searchId=1&versionNo=1',
    ],
  ] as const)(
    '%s %s: 이 화면에 남아 까닭과 첫 버튼을 보여 준다',
    async (status, reason, why, label, to) => {
      readyToPay();
      serveAutoPayment(ended(status, reason));
      const { router } = openPay(AUTO_PAY);
      const result = within(await screen.findByRole('region', { name: '자동 결제 결과' }));
      expect(result.getByText((text) => text.includes(why))).toBeInTheDocument();
      expect(result.getByText('카드에서 돈이 빠지지 않았습니다.')).toBeInTheDocument();
      const [first, ...rest] = result.getAllByRole('link');
      expect(first).toHaveTextContent(label);
      expect(first).toHaveAttribute('href', to);
      const names = rest.map((link) => link.textContent);
      if (label === '새 검색') expect(names).toEqual([]);
      else if (label !== DIRECT) expect(names).toContain(DIRECT);
      // 자동 결제가 만든 주문을 이어받지 않는다
      for (const link of result.getAllByRole('link')) {
        expect(link.getAttribute('href')).not.toContain('checkoutId');
      }
      expect(where(router)).toBe(AUTO_PAY);
    },
  );

  it('결제 권한은 유효한 것이 있어도 다시 등록하게 연다', async () => {
    readyToPay();
    serveAutoPayment(ended('SKIPPED', 'OVER_PAYMENT_LIMIT'));
    const { router } = openPay(AUTO_PAY);
    await userEvent.click(await screen.findByRole('link', { name: '결제 권한 다시 등록' }));
    expect(router.state.location.state).toEqual(MANDATE_AGAIN);
  });

  it('환불했으면 돈이 빠지지 않았다고 쓰지 않고 환불했다고 적는다', async () => {
    readyToPay();
    serveAutoPayment(ended('FAILED', 'BOOKING_FAILED', 'REFUNDED'));
    openPay(AUTO_PAY);
    expect(await screen.findByText(/결제한 금액은 모두 환불했습니다/)).toBeInTheDocument();
    expect(screen.queryByText(/빠지지 않았습니다/)).toBeNull();
    expect(screen.getByRole('link', { name: DIRECT })).toBeInTheDocument();
  });

  it('운영자 확인이면 진행 상태만 보게 하고 직접 결제 버튼을 두지 않는다', async () => {
    readyToPay();
    serveAutoPayment(ended('FAILED', 'UNDER_REVIEW', 'UNDER_REVIEW'));
    openPay(AUTO_PAY);
    expect(await heading('자동 결제를 확인하고 있습니다')).toBeInTheDocument();
    expect(screen.getByText(/같은 여행을 다시 결제하지 마세요/)).toBeInTheDocument();
    const links = within(screen.getByRole('region', { name: '자동 결제 결과' })).getAllByRole(
      'link',
    );
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['진행 상태 보기', '/pay/processing?checkoutId=7&searchId=1&versionNo=1'],
    ]);
  });

  it('돈이 빠졌는지 모르는 값이 오면 빠지지 않았다고도, 다시 결제하라고도 하지 않는다', async () => {
    readyToPay();
    serveAutoPayment(ended('FAILED', 'PAYMENT_FAILED', 'SOMETHING' as 'NONE'));
    openPay(AUTO_PAY);
    expect(await screen.findByText(/돈이 빠졌는지 여기에서 알 수 없습니다/)).toBeInTheDocument();
    expect(screen.queryByText(/빠지지 않았습니다/)).toBeNull();
    expect(screen.queryByRole('link', { name: DIRECT })).toBeNull();
    expect(screen.getByRole('link', { name: '결제 내역 보기' })).toBeInTheDocument();
  });

  it('모르는 상태면 기다리는 것으로도 끝난 것으로도 단정하지 않는다', async () => {
    readyToPay();
    serveAutoPayment({ ...SCHEDULED, status: 'PAUSED' as 'PAYING', cancellable: false });
    openPay(AUTO_PAY);
    expect(await screen.findByText(/지금 상태를 여기에서 보여 줄 수 없습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByText(/멈췄습니다|결제하지 않았습니다|빠지지 않았습니다/)).toBeNull();
  });
});

it('서버가 기능을 닫았어도 이미 켠 자동 결제는 보여 주고 멈출 수 있다', async () => {
  const { user } = readyToPay({ document: { approvalMode: 'AUTO_AFTER_NOTICE' } });
  mockDb.addAutoPayment({
    userId: user.userId,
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
  });
  server.use(
    http.get('*/auto-payments/me', () =>
      HttpResponse.json(
        ok({
          serverTime: SERVER_TIME,
          available: false,
          blocked: { code: 'AUTOPAY503_1', message: '지금은 자동 결제를 켤 수 없습니다.' },
          pending: null,
        }),
      ),
    ),
  );
  openPay(AUTO_PAY);
  expect(await timer()).toHaveTextContent('3분 00초');
  await userEvent.click(screen.getByRole('button', STOP));
  expect(await heading('자동 결제를 멈췄습니다')).toBeInTheDocument();
});
