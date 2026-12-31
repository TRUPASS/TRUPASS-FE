// 조건부 자동 결제 걸기 (/pay/price-watch)
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { priceWatchView } from '@/mocks/priceWatchEngine';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { openPay, readyToPay } from '@/test/payApp';
import { server } from '@/test/server';
import { startAuthentication } from '@simplewebauthn/browser';
import { session } from '@/shared/auth/session';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');

const PATH = '/pay/price-watch?searchId=1&versionNo=1';
const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const CHECK = { name: '조건 확인' };
const SIGN = { name: '패스키로 서명하고 시작' };
const watches = () => mockDb.priceWatchesOf(1);
const button = (options: { name: string }) => screen.findByRole('button', options);

/** 두 번째 여행자를 고르고, 목표가 · 기한 · 동의를 채운다 */
async function fillIn(deadline = '2026-12-10') {
  await userEvent.type(await screen.findByLabelText('목표가'), '500000');
  await userEvent.type(screen.getByLabelText('기한'), deadline);
  await userEvent.click(await button({ name: '고르기 · 수정' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: 'KIM MINSU 선택' }));
  await userEvent.click(screen.getByRole('button', { name: '완료' }));
  await userEvent.click(
    screen.getByRole('checkbox', {
      name: '예약에 필요한 여행자 정보를 항공사와 숙소에 제공하는 데 동의합니다.',
    }),
  );
}
const toReview = async (deadline?: string) => {
  await fillIn(deadline);
  await userEvent.click(await button(CHECK));
  return button(SIGN);
};

/** 날이 바뀌었는지 1분마다 보는 타이머를 바로 돌린다 */
let newDay = () => {};
beforeEach(() => {
  const real = window.setInterval.bind(window);
  vi.spyOn(window, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
    if (ms === 60_000) newDay = run;
    return real(run, ms);
  }) as typeof window.setInterval);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T03:00:00Z') });
  installFakePasskey();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('조건을 확인하고 서명하면 걸리고 관리 화면으로 간다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  await fillIn();
  // 조건을 확인하기 전에도 검색한 목적지를 적는다
  expect(screen.getByText(/^도쿄 · 2026\.12\.18 ~ 12\.21 · 성인 2명/)).toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: '서명할 내용' })).getByText('도쿄'),
  ).toBeInTheDocument();
  await userEvent.click(await button(CHECK));
  const sign = await button(SIGN);
  expect(watches()).toEqual([]);
  const side = within(screen.getByRole('region', { name: '서명할 내용' }));
  expect(side.getByText('조건 확인됨')).toBeInTheDocument();
  expect(side.getByText('2026.12.18 ~ 12.21')).toBeInTheDocument();
  expect(side.getByText('500,000원 이하')).toBeInTheDocument();
  expect(side.getByText('매일 09:17 · 21:17')).toBeInTheDocument();
  expect(side.getByText('HONG GILDONG, KIM MINSU')).toBeInTheDocument();
  expect(screen.getByLabelText('목표가')).toBeDisabled();

  await userEvent.click(sign);
  expect(await screen.findByRole('button', { name: '멈추기' })).toBeInTheDocument();
  expect(watches()).toHaveLength(1);
});

it('빠진 것이 있으면 보내지 않고 첫 칸으로 간다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  await userEvent.click(await button(CHECK));
  expect(screen.getByLabelText('목표가')).toHaveFocus();
  expect(screen.getByText('1원 이상의 금액을 숫자로 입력해 주세요.')).toBeInTheDocument();
  expect(screen.getByText('기한을 골라 주세요.')).toBeInTheDocument();
  expect(screen.queryByRole('button', SIGN)).toBeNull();
});

it('밤에 걸리는 시간대를 고를 때만 동의를 받는다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  await fillIn();
  const night = { name: '밤에도 결제하는 데 동의합니다.' };
  expect(screen.queryByRole('checkbox', night)).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /24시간마다/ }));
  await userEvent.selectOptions(screen.getByLabelText('검색 시간대'), '오전 2시대');
  await userEvent.click(await button(CHECK));
  expect(await screen.findByRole('checkbox', night)).toHaveFocus();
  await userEvent.click(screen.getByRole('checkbox', night));
  await userEvent.click(await button(CHECK));
  await button(SIGN);
  const side = within(screen.getByRole('region', { name: '서명할 내용' }));
  expect(side.getByText('매일 02:17')).toBeInTheDocument();
  expect(side.getByText('동의함')).toBeInTheDocument();
});

it('패스키 창을 닫으면 같은 내용에 다시 서명할 수 있고, 고치면 적은 값이 남아 있다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview();
  vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
  await userEvent.click(sign);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(await button(SIGN)).toBeEnabled();
  await userEvent.click(await button({ name: '조건 고치기' }));
  expect(screen.getByLabelText('목표가')).toHaveValue('500,000');
  expect(screen.queryByRole('button', SIGN)).toBeNull();
  expect(watches()).toEqual([]);
});

it('패스키 창이 떠 있는 사이 화면을 떠났으면, 서명이 끝나도 걸지 않는다', async () => {
  readyToPay(AUTO);
  const { router } = openPay(PATH);
  const sign = await toReview();
  const real = vi.mocked(startAuthentication).getMockImplementation()!;
  let finish = () => {};
  vi.mocked(startAuthentication).mockImplementationOnce(async (options) => {
    await new Promise<void>((done) => {
      finish = done;
    });
    return real(options);
  });
  await userEvent.click(sign);
  await act(() => router.navigate('/login'));
  expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  await act(async () => {
    finish();
    await new Promise((done) => setTimeout(done, 50));
  });
  expect(watches()).toEqual([]);
});

it('서명이 만료됐으면 조건 확인부터 다시 하게 한다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview();
  server.use(
    http.post('*/price-watches', () =>
      HttpResponse.json(failure('AUTOPAY410_1', '만료'), { status: 410 }),
    ),
  );
  await userEvent.click(sign);
  expect(
    await screen.findByText(
      '서명할 수 있는 시간이 지났거나 이미 쓴 서명입니다. 조건 확인부터 다시 해 주세요.',
    ),
  ).toBeInTheDocument();
  expect(await button(CHECK)).toBeEnabled();
});

it('응답을 받지 못하면 다시 보내지 않고 목록을 본다. 목록도 못 읽으면 확인하게 한다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview();
  let sent = 0;
  server.use(
    http.post('*/price-watches', () => {
      sent += 1;
      return HttpResponse.error();
    }),
    http.get('*/price-watches', () => HttpResponse.error()),
  );
  await userEvent.click(sign);
  const look = await button({ name: '걸렸는지 확인' });
  expect(screen.queryByRole('button', CHECK)).toBeNull();
  server.resetHandlers();
  await userEvent.click(look);
  // 서버가 아직 거는 중일 수 있으므로 걸리지 않았다고 하지 않는다
  expect(await screen.findByText(/아직 확인되지 않았습니다.*다시 서명하지 마세요/)).toBeVisible();
  expect(screen.getByRole('link', { name: '관리 화면에서 확인' })).toHaveAttribute(
    'href',
    '/price-watches',
  );
  expect(await button(CHECK)).toBeEnabled();
  expect(sent).toBe(1);
});

it('응답을 받지 못한 사이 걸리고 끝났어도, 걸린 것으로 보고 넘어간다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview();
  server.use(
    http.post('*/price-watches', () => {
      const now = Date.now();
      const { userId } = session.get()!.user;
      mockDb.addPriceWatch({
        userId,
        baseAmount: 900_000,
        createdAt: now,
        terms: {
          searchId: 1,
          versionNo: 1,
          destination: '도쿄',
          departureDate: '2026-12-18',
          returnDate: '2026-12-21',
          targetAmount: 500_000,
          currency: 'KRW',
          deadline: '2026-12-10',
          travelerIds: [1, 2],
          intervalHours: 12,
          checkTimes: ['09:17', '21:17'],
          waitMinutes: 3,
          nightPaymentAgreed: false,
        },
      });
      return HttpResponse.error();
    }),
    http.get('*/price-watches', () =>
      HttpResponse.json(
        ok({
          serverTime: new Date().toISOString(),
          priceWatches: watches().map((w) => ({
            ...priceWatchView(w, Date.now()),
            status: 'COMPLETED',
            active: false,
            nextCheckAt: null,
            finishedAt: new Date().toISOString(),
          })),
        }),
      ),
    ),
  );
  await userEvent.click(sign);
  expect(await screen.findByText('결제 완료')).toBeInTheDocument();
  expect(screen.queryByText(/아직 확인되지 않았습니다/)).toBeNull();
});

it('보낸 뒤 날이 바뀌어 고를 기한이 없어져도, 걸렸는지 확인하게 한다', async () => {
  vi.setSystemTime(Date.parse('2026-12-16T14:59:00Z'));
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview('2026-12-17');
  server.use(
    http.post('*/price-watches', () => HttpResponse.error()),
    http.get('*/price-watches', () => HttpResponse.error()),
  );
  await userEvent.click(sign);
  await button({ name: '걸렸는지 확인' });
  vi.setSystemTime(Date.parse('2026-12-16T15:01:00Z'));
  act(() => newDay());
  expect(screen.queryByLabelText('목표가')).toBeNull();
  expect(screen.queryByText(/출발일이 가까워/)).toBeNull();
  server.resetHandlers();
  await userEvent.click(await button({ name: '걸렸는지 확인' }));
  expect(await screen.findByText(/출발일이 가까워/)).toBeInTheDocument();
});

it('여행자 창에서 [저장]해도 조건 확인을 시작하지 않는다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  await fillIn();
  let asked = 0;
  server.use(
    http.post('*/price-watches/signing-options', () => {
      asked += 1;
      return HttpResponse.error();
    }),
  );
  await userEvent.click(await button({ name: '고르기 · 수정' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.click((await dialog.findAllByRole('button', { name: /수정/ }))[0]!);
  await userEvent.click(await dialog.findByRole('button', { name: '저장' }));
  await waitFor(() => expect(dialog.queryByRole('button', { name: '저장' })).toBeNull());
  expect(asked).toBe(0);
  expect(dialog.getByRole('button', { name: '완료' })).toBeEnabled();
});

it('조건을 확인하는 사이 화면을 떠났으면, 로그인이 풀려 있어도 로그인 화면으로 데려가지 않는다', async () => {
  readyToPay(AUTO);
  const { router } = openPay(PATH);
  await fillIn();
  let answer = () => {};
  server.use(
    http.post('*/price-watches/signing-options', async () => {
      await new Promise<void>((done) => {
        answer = done;
      });
      return HttpResponse.json(failure('COMMON401_1', '로그인'), { status: 401 });
    }),
    http.post('*/auth/refresh', () =>
      HttpResponse.json(failure('COMMON401_1', '로그인'), { status: 401 }),
    ),
  );
  await userEvent.click(await button(CHECK));
  await act(() => router.navigate('/results?searchId=1&versionNo=1'));
  await act(async () => {
    session.clear();
    answer();
    await new Promise((done) => setTimeout(done, 900));
  });
  expect(screen.getByText('검색 결과 화면')).toBeInTheDocument();
});

it('날짜를 바꾼 대안을 골랐어도 걸 수 있고, 처음 검색한 날짜로 찾는다고 적는다', async () => {
  readyToPay({
    ...AUTO,
    search: {
      scenario: 'alternatives',
      selection: { flightOfferId: 152, stayOfferId: 411, addonIds: [] },
    },
  });
  openPay(PATH);
  await toReview();
  const side = within(screen.getByRole('region', { name: '서명할 내용' }));
  expect(side.getByText('2026.12.18 ~ 12.21')).toBeInTheDocument();
  expect(screen.getByText(/2026\.12\.18 ~ 12\.21 · /)).toBeInTheDocument();
});

it('걸 수 없으면 까닭과 갈 곳을 보여 준다', async () => {
  readyToPay();
  openPay(PATH);
  // 불러오는 중이라고 알리던 영역이 그대로 남아 까닭을 알린다
  const told = (await screen.findByText('검색한 조건을 불러오는 중입니다')).closest(
    '[role="status"]',
  );
  expect(await screen.findByRole('link', { name: '결제 권한 다시 등록' })).toBeInTheDocument();
  expect(told).toBeInTheDocument();
  expect(told).toContainElement(screen.getByRole('link', { name: '결제 권한 다시 등록' }));
  expect(screen.queryByLabelText('목표가')).toBeNull();
});

it('출발이 가까우면 걸 수 없다고 알린다', async () => {
  vi.setSystemTime(Date.parse('2026-12-17T03:00:00Z'));
  readyToPay(AUTO);
  openPay(PATH);
  expect(await screen.findByText(/출발일이 가까워/)).toBeInTheDocument();
});
