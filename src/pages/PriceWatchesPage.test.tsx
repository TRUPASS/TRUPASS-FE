// 조건부 자동 결제 관리 (/price-watches) 와 내 여행의 한 줄
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { noticeView } from '@/features/notifications/view';
import { failure, ok } from '@/mocks/fixtures/auth';
import { SCHEDULED, servePending } from '@/test/autoPayment';
import { openPay, readyToPay } from '@/test/payApp';
import { servePriceWatches, WATCH } from '@/test/priceWatch';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const PATH = '/price-watches';
const LINE = { name: '조건부 자동 결제' };
const active = async () =>
  within(await screen.findByRole('region', { name: '도쿄 2026.12.18 ~ 12.21' }));
const stopButton = () => screen.findByRole('button', { name: '멈추기' });

it('진행 중인 한 건의 목표가 · 최근 합계 · 최저와 다음 확인을 보여 준다', async () => {
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  const p = await active();
  expect(p.getByText('가격 확인 중')).toBeInTheDocument();
  expect(p.getByText('목표가까지 54,000원')).toBeInTheDocument();
  expect(p.getByText('861,000원')).toBeInTheDocument();
  expect(p.getByText('12.03 21:17')).toBeInTheDocument();
  expect(p.getByText('매일 09:17 · 21:17, 지금까지 2번 확인')).toBeInTheDocument();
  expect(p.getByText('3분, 밤에는 결제하지 않음')).toBeInTheDocument();
  expect(p.getByRole('link', { name: '처음 검색 결과 보기' })).toHaveAttribute(
    'href',
    '/results?searchId=1&versionNo=1',
  );
});

it('확인했지만 맞는 조합이 없었던 것과 아직 확인하지 않은 것을 구분한다', async () => {
  readyToPay();
  servePriceWatches({ lastAmount: null, lowestAmount: null });
  const first = openPay(PATH);
  expect((await active()).getByText('조건에 맞는 조합이 없었습니다')).toBeInTheDocument();
  first.unmount();
  servePriceWatches({ lastAmount: null, lowestAmount: null, lastCheckedAt: null, roundCount: 0 });
  openPay(PATH);
  expect((await active()).getByText('아직 확인하지 않았습니다')).toBeInTheDocument();
});

it('멈추면 지난 내역으로 옮긴다', async () => {
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  const sent: string[] = [];
  const stop = await stopButton();
  server.use(
    http.post('*/price-watches/:id/cancel', ({ params }) => {
      sent.push(String(params.id));
      const ended = { status: 'CANCELLED', reason: 'USER', active: false } as const;
      servePriceWatches(ended);
      return HttpResponse.json(ok({ ...WATCH, ...ended }));
    }),
  );
  await userEvent.click(stop);
  expect(await screen.findByText('화면에서 멈췄습니다.')).toBeInTheDocument();
  expect(screen.getByText('지금 걸어 둔 것이 없습니다.')).toBeInTheDocument();
  expect(screen.getByText('조건부 자동 결제를 멈췄습니다.')).toBeInTheDocument();
  expect(sent).toEqual(['30']);
});

it('누르기 전에 기한이 지나 끝났으면 멈췄다고 하지 않는다', async () => {
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  const stop = await stopButton();
  const ended = { status: 'EXPIRED', active: false, nextCheckAt: null } as const;
  server.use(
    http.post('*/price-watches/:id/cancel', () => {
      servePriceWatches(ended);
      return HttpResponse.json(ok({ ...WATCH, priceWatchId: 30, ...ended }));
    }),
  );
  await userEvent.click(stop);
  expect(await screen.findByText(/기한까지 목표가에 닿지 않았습니다/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: /멈추/ })).toBeNull());
  expect(screen.queryByText('조건부 자동 결제를 멈췄습니다.')).toBeNull();
});

it('멈추지 못했으면 목록을 다시 읽어 바뀐 상태를 보여 준다', async () => {
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  const stop = await stopButton();
  expect(screen.queryByRole('link', { name: '남은 시간 보기' })).toBeNull();
  server.use(
    http.post('*/price-watches/:id/cancel', () => {
      servePriceWatches({ status: 'BUYING', roundSearchId: 9, nextCheckAt: null });
      return HttpResponse.json(failure('AUTOPAY409_2', '이미 결제가 시작됐습니다.'), {
        status: 409,
      });
    }),
  );
  await userEvent.click(stop);
  expect(await screen.findByRole('link', { name: '남은 시간 보기' })).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('이미 결제가 시작됐습니다.');
});

it('목록을 다시 읽는 응답이 오지 않아도, 멈추지 못한 까닭을 알리고 버튼을 다시 연다', async () => {
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  const stop = await stopButton();
  server.use(
    http.post('*/price-watches/:id/cancel', () =>
      HttpResponse.json(failure('AUTOPAY409_2', '이미 결제가 시작됐습니다.'), { status: 409 }),
    ),
    http.get('*/price-watches', () => new Promise<never>(() => {})),
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  try {
    act(() => stop.click());
    await waitFor(() => expect(screen.getByRole('button', { name: '멈추는 중' })).toBeDisabled());
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 결제가 시작됐습니다.');
    expect(await stopButton()).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});

it('기다리는 동안에도 결제 전 대기(가장 짧으면 3분)보다 자주 다시 읽는다', async () => {
  const every = vi.spyOn(globalThis, 'setInterval');
  readyToPay();
  servePriceWatches();
  openPay(PATH);
  await active();
  await waitFor(() => expect(every.mock.calls.map(([, ms]) => ms)).toContain(60_000));
  every.mockRestore();
});

it('이미 결제가 시작됐으면 멈추지 못했다고 알리고 상태를 다시 읽는다', async () => {
  readyToPay();
  servePriceWatches({ status: 'BUYING', roundSearchId: 9, nextCheckAt: null });
  openPay(PATH);
  const p = await active();
  expect(p.getByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
    'href',
    '/pay/auto?searchId=9&versionNo=1',
  );
  server.use(
    http.post('*/price-watches/:id/cancel', () =>
      HttpResponse.json(failure('AUTOPAY409_2', '이미 결제가 시작돼 멈출 수 없습니다.'), {
        status: 409,
      }),
    ),
  );
  await userEvent.click(await stopButton());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '이미 결제가 시작돼 멈출 수 없습니다.',
  );
  expect(await stopButton()).toBeEnabled();
});

it('지난 내역에 어떻게 끝났는지 적는다', async () => {
  readyToPay();
  const ended = { active: false, nextCheckAt: null, finishedAt: '2026-12-06T03:00:00Z' };
  servePriceWatches(
    { ...ended, status: 'COMPLETED' },
    { ...ended, status: 'EXPIRED' },
    { ...ended, status: 'FAILED', reason: 'CARD_UNAVAILABLE' },
  );
  openPay(PATH);
  const rows = within(await screen.findByRole('list', { name: '지난 내역' })).getAllByRole(
    'listitem',
  );
  expect(rows[0]).toHaveTextContent('2026.12.01에 걸었고 2026.12.06에 결제했습니다.');
  expect(rows[1]).toHaveTextContent('기한까지 목표가에 닿지 않았습니다. 최저 861,000원');
  expect(rows[2]).toHaveTextContent('결제할 카드를 쓸 수 없습니다.');
  expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull();
});

it('불러오지 못하면 알리고 다시 시도하게 한다', async () => {
  readyToPay();
  server.use(http.get('*/price-watches', () => HttpResponse.error()));
  openPay(PATH);
  expect(await screen.findByText('조건부 자동 결제를 불러오지 못했습니다.')).toBeInTheDocument();
  servePriceWatches();
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  await active();
});

it('내 여행: 진행 중이면 한 줄로 알리고, 목표가에 닿았으면 자동 결제 줄에 맡긴다', async () => {
  readyToPay();
  servePriceWatches();
  const first = openPay('/trips');
  const line = await screen.findByRole('region', LINE);
  expect(line).toHaveTextContent(
    '도쿄 합계가 820,000원 이하가 되면 결제합니다. 다음 확인 12.03 21:17',
  );
  expect(within(line).getByRole('link')).toHaveAttribute('href', PATH);
  first.unmount();
  servePending(SCHEDULED);
  servePriceWatches({ status: 'BUYING' });
  openPay('/trips');
  expect(await screen.findByRole('region', { name: '자동 결제' })).toBeInTheDocument();
  await new Promise((done) => setTimeout(done, 100));
  expect(screen.queryByRole('region', LINE)).toBeNull();
});

it('내 여행: 보는 사이 목표가에 닿으면 자동 결제를 다시 읽고, 그 줄이 보일 때까지 여기서 알린다', async () => {
  readyToPay();
  servePriceWatches();
  const mine = servePending(null);
  openPay('/trips');
  const line = await screen.findByRole('region', LINE);
  await waitFor(() => expect(mine.asked).toBe(1));
  servePriceWatches({ status: 'BUYING' });
  const back = () => act(() => void window.dispatchEvent(new Event('visibilitychange')));
  back();
  await waitFor(() => expect(line).toHaveTextContent('목표가에 닿아 결제를 준비하고 있습니다'));
  expect(within(line).getByRole('link')).toHaveAttribute('href', PATH);
  const before = mine.asked;
  mine.pending = SCHEDULED;
  back();
  expect(await screen.findByRole('region', { name: '자동 결제' })).toBeInTheDocument();
  expect(mine.asked).toBeGreaterThan(before);
  await waitFor(() => expect(screen.queryByRole('region', LINE)).toBeNull());
});

it('내 여행: 자동 결제를 읽어 둔 뒤에 목표가에 닿은 것을 알면 바로 다시 읽는다', async () => {
  readyToPay();
  const mine = servePending(null);
  let answer = () => {};
  const held = new Promise<void>((done) => {
    answer = done;
  });
  servePriceWatches({ status: 'BUYING' });
  server.use(http.get('*/price-watches', () => held.then(() => undefined)));
  openPay('/trips');
  await waitFor(() => expect(mine.asked).toBe(1));
  await act(() => new Promise((done) => setTimeout(done, 50)));
  mine.pending = SCHEDULED;
  answer();
  expect(await screen.findByRole('region', { name: '자동 결제' })).toBeInTheDocument();
  expect(mine.asked).toBe(2);
});

it('끝났다는 알림은 관리 화면으로 간다', () => {
  expect(
    noticeView(
      {
        type: 'PRICE_WATCH_ENDED',
        checkoutId: null,
        searchId: 1,
        createdAt: '2026-12-10T15:00:00Z',
      },
      '2026-12-11',
    ),
  ).toMatchObject({ title: '조건부 자동 결제가 끝났습니다', path: PATH });
});
