// 조건부 자동 결제 관리 (/price-watches) 와 내 여행의 한 줄
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { noticeView } from '@/features/notifications/view';
import { failure, ok } from '@/mocks/fixtures/auth';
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
  expect(sent).toEqual(['30']);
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
  let asked = 0;
  servePriceWatches({ status: 'BUYING' });
  server.events.on('response:mocked', ({ request }) => {
    if (request.url.endsWith('/price-watches')) asked += 1;
  });
  openPay('/trips');
  await waitFor(() => expect(asked).toBe(1));
  await screen.findByRole('heading', { name: '내 여행' });
  expect(screen.queryByRole('region', LINE)).toBeNull();
  server.events.removeAllListeners();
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
