// 조건부 자동 결제 걸기 (/pay/price-watch)
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { openPay, readyToPay } from '@/test/payApp';
import { server } from '@/test/server';
import { startAuthentication } from '@simplewebauthn/browser';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');

const PATH = '/pay/price-watch?searchId=1&versionNo=1';
const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const CHECK = { name: '조건 확인' };
const SIGN = { name: '패스키로 서명하고 시작' };
const watches = () => mockDb.priceWatchesOf(1);
const button = (options: { name: string }) => screen.findByRole('button', options);

/** 두 번째 여행자를 고르고, 목표가 · 기한 · 동의를 채운다 */
async function fillIn() {
  await userEvent.type(await screen.findByLabelText('목표가'), '500000');
  await userEvent.type(screen.getByLabelText('기한'), '2026-12-10');
  await userEvent.click(await button({ name: '고르기 · 수정' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: 'KIM MINSU 선택' }));
  await userEvent.click(screen.getByRole('button', { name: '완료' }));
  await userEvent.click(
    screen.getByRole('checkbox', {
      name: '예약에 필요한 여행자 정보를 항공사와 숙소에 제공하는 데 동의합니다.',
    }),
  );
}
const toReview = async () => {
  await fillIn();
  await userEvent.click(await button(CHECK));
  return button(SIGN);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T03:00:00Z') });
  installFakePasskey();
});
afterEach(() => {
  vi.useRealTimers();
});

it('조건을 확인하고 서명하면 걸리고 관리 화면으로 간다', async () => {
  readyToPay(AUTO);
  openPay(PATH);
  const sign = await toReview();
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
  expect(await screen.findByText(/걸린 것이 없습니다/)).toBeInTheDocument();
  expect(await button(CHECK)).toBeEnabled();
  expect(sent).toBe(1);
});

it('걸 수 없으면 까닭과 갈 곳을 보여 준다', async () => {
  readyToPay();
  openPay(PATH);
  expect(await screen.findByRole('link', { name: '결제 권한 다시 등록' })).toBeInTheDocument();
  expect(screen.queryByLabelText('목표가')).toBeNull();
});

it('출발이 가까우면 걸 수 없다고 알린다', async () => {
  vi.setSystemTime(Date.parse('2026-12-17T03:00:00Z'));
  readyToPay(AUTO);
  openPay(PATH);
  expect(await screen.findByText(/출발일이 가까워/)).toBeInTheDocument();
});
