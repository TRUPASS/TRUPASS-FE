// 결과 화면의 자동 결제 상태와, 검색 중 화면에서 막 넘어왔을 때의 자동 이동
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { SEARCH_DONE } from '@/features/autoPay/handOff';
import { failure } from '@/mocks/fixtures/auth';
import { ended, SCHEDULED, serveAutoPayment } from '@/test/autoPayment';
import { readyToPay } from '@/test/payApp';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

const RESULTS = '/results?searchId=1&versionNo=1';
const AUTO_PAY = '/pay/auto?searchId=1&versionNo=1';
const line = async () => within(await screen.findByRole('region', { name: '자동 결제' }));
const ready = () => screen.findByRole('region', { name: '선택한 조합' });
const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const moving = () => screen.queryByText(/초 뒤 남은 시간 화면으로 넘어갑니다. 화면을/);
/** 눌렀다 뗀다. 브라우저가 보내는 순서와 같다 */
const press = (el: Element) => {
  fireEvent.pointerDown(el);
  fireEvent.pointerUp(el);
  fireEvent.click(el);
};

afterEach(() => {
  vi.useRealTimers();
});

describe('결과 화면의 자동 결제 상태', () => {
  it('켜지 않은 검색이면 아무것도 보이지 않는다', async () => {
    readyToPay();
    const state = serveAutoPayment(null);
    renderSearchApp(RESULTS);
    await ready();
    await waitFor(() => expect(state.asked).toBe(1));
    expect(within(screen.getByRole('main')).queryByText(/자동 결제/)).toBeNull();
  });

  it('조회가 실패하면 아무것도 보이지 않고 오류도 알리지 않는다. 결과는 그대로 보인다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    let asked = 0;
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/auto-payment', () => {
        asked += 1;
        return HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 });
      }),
    );
    renderSearchApp(RESULTS);
    await ready();
    // 처음과 한 번 더 시도한 것까지 실패한 뒤 다시 물을 때까지, 실패로 그려진 동안에도 줄곧 보이지 않아야 한다
    while (asked < 3) {
      await after(100);
      expect(within(screen.getByRole('main')).queryByText(/자동 결제|서버 오류/)).toBeNull();
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('기다리는 중이면 남은 시간과 그 화면으로 가는 버튼을 보여 주고, 저절로 넘기지 않는다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    const router = renderSearchApp(RESULTS);
    const auto = await line();
    expect(auto.getByRole('timer')).toHaveTextContent('2분 41초');
    expect(auto.getByText(/확정 금액 912,000원을 자동으로 결제합니다/)).toBeInTheDocument();
    expect(moving()).toBeNull();
    await userEvent.click(auto.getByRole('link', { name: '남은 시간 보기' }));
    expect(where(router)).toBe(AUTO_PAY);
  });

  it.each([
    [ended('SKIPPED', 'OVER_BUDGET'), '자동 결제하지 않았습니다', /예산을 넘습니다.*빠지지 않았/],
    [ended('CANCELLED', 'USER'), '자동 결제를 멈췄습니다', /화면에서.*빠지지 않았/],
    [
      ended('FAILED', 'BOOKING_FAILED', 'REFUNDED'),
      '자동 결제를 하지 못했습니다',
      /예약하지 못했습니다.*환불했습니다/,
    ],
    [
      ended('FAILED', 'UNDER_REVIEW', 'UNDER_REVIEW'),
      '자동 결제를 확인하고 있습니다',
      /다시 결제하지 마세요/,
    ],
  ])('끝났으면 결과를 한 줄로 보여 준다: $reason', async (state, title, text) => {
    readyToPay();
    serveAutoPayment(state);
    renderSearchApp(RESULTS);
    const auto = await line();
    expect(auto.getByText(title)).toBeInTheDocument();
    expect(auto.getByText(text)).toBeInTheDocument();
    expect(auto.getByRole('link', { name: '자세히 보기' })).toHaveAttribute('href', AUTO_PAY);
  });

  it('다시 읽다가 실패하면 앞서 받은 상태를 숨기고, 다시 받으면 보여 준다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    renderSearchApp(RESULTS);
    await line();
    state.failing = true;
    await after(13_000);
    expect(screen.queryByRole('region', { name: '자동 결제' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    state.failing = false;
    await after(11_000);
    expect((await line()).getByRole('link', { name: '남은 시간 보기' })).toBeInTheDocument();
  });

  it('상태가 바뀌면 스크린리더에 알리고, 매초 바뀌는 남은 시간은 알리지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    const state = serveAutoPayment(SCHEDULED);
    renderSearchApp(RESULTS);
    const said = (await line()).getByRole('status');
    expect(said).toHaveTextContent(/^자동 결제 켜짐결제까지 남은 시간을 세고 있습니다.$/);
    expect(within(said).queryByRole('timer')).toBeNull();
    state.autoPayment = ended('SKIPPED', 'OVER_BUDGET');
    await after(11_000);
    // 같은 자리의 글이 바뀌어야 읽힌다
    expect((await line()).getByRole('status')).toBe(said);
    expect(said).toHaveTextContent(/자동 결제하지 않았습니다.*예산을 넘습니다.*빠지지 않았/);
  });

  it.each([
    ['PAYING', '결제 진행 보기', '/pay/processing?checkoutId=7&searchId=1&versionNo=1'],
    ['COMPLETED', '예약 보기', '/trips/7'],
  ] as const)('%s 면 그 결제를 볼 곳으로 보낸다', async (status, name, to) => {
    readyToPay();
    serveAutoPayment({ ...SCHEDULED, status, cancellable: false });
    renderSearchApp(RESULTS);
    expect((await line()).getByRole('link', { name })).toHaveAttribute('href', to);
  });
});

describe('검색 중 화면에서 막 넘어왔을 때', () => {
  const arrive = () =>
    renderSearchApp({
      pathname: '/results',
      search: '?searchId=1&versionNo=1',
      state: SEARCH_DONE,
    });

  it('검색이 끝나면 결과 화면에서 알리고 10초 뒤 남은 시간 화면으로 넘긴다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    serveAutoPayment(SCHEDULED);
    // 1번 검색은 끝나 있다: 검색 중 화면이 결과로 넘긴다
    const router = renderSearchApp('/search/progress?searchId=1&versionNo=1');
    await waitFor(() => expect(moving()).toBeInTheDocument());
    expect(where(router)).toBe(RESULTS);
    expect(screen.getByText(/^10초 뒤 남은 시간 화면으로 넘어갑니다. 아무 키나/)).toHaveAttribute(
      'role',
      'status',
    );
    // 한 번 쓴 표시는 지운다: 새로고침하거나 뒤로 가기로 돌아오면 넘기지 않는다
    await waitFor(() => expect(router.state.location.state).toBeNull());
    await after(8000);
    expect(where(router)).toBe(RESULTS);
    await after(3000);
    expect(where(router)).toBe(AUTO_PAY);

    await act(() => router.navigate(-1));
    expect(where(router)).toBe(RESULTS);
    await line();
    expect(moving()).toBeNull();
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
  });

  it.each([
    ['누르면', () => press(document.body)],
    [
      '누르다가 스크롤로 바뀌면',
      () => {
        fireEvent.pointerDown(document.body);
        fireEvent.pointerCancel(document.body);
      },
    ],
    ['키를 누르면', () => fireEvent.keyDown(document.body, { key: 'a' })],
    [
      '스크롤하면',
      () => {
        window.scrollY = 120;
        fireEvent.scroll(window);
      },
    ],
  ])('화면을 %s 넘기지 않고 버튼만 남긴다', async (_, touch) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    serveAutoPayment(SCHEDULED);
    const router = arrive();
    await waitFor(() => expect(moving()).toBeInTheDocument());
    act(() => void touch());
    window.scrollY = 0;
    expect(moving()).toBeNull();
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
    expect((await line()).getByRole('link', { name: '남은 시간 보기' })).toBeInTheDocument();
  });

  it('버튼을 누르면 click 이 올 때까지 문장을 지우지 않아, 첫 번째 누름에 남은 시간 화면으로 간다', async () => {
    readyToPay();
    serveAutoPayment(SCHEDULED);
    const router = arrive();
    await waitFor(() => expect(moving()).toBeInTheDocument());
    const link = (await line()).getByRole('link', { name: '남은 시간 보기' });
    // 먼저 지우면 좁은 폭에서 버튼이 올라가 click 이 다른 곳으로 간다. 터치의 click 은 손을 뗀 뒤 그 자리에 있는 것에 온다
    fireEvent.pointerDown(link);
    expect(moving()).toBeInTheDocument();
    fireEvent.pointerUp(link);
    expect(moving()).toBeInTheDocument();
    fireEvent.click(link);
    await waitFor(() => expect(where(router)).toBe(AUTO_PAY));
  });

  it('누르고 있는 동안에도 넘기지 않고, click 없이 손을 떼면 문장을 지운다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    serveAutoPayment(SCHEDULED);
    const router = arrive();
    await waitFor(() => expect(moving()).toBeInTheDocument());
    fireEvent.pointerDown((await line()).getByRole('link', { name: '남은 시간 보기' }));
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
    fireEvent.pointerUp(document.body);
    await after(1000);
    expect(moving()).toBeNull();
    expect(where(router)).toBe(RESULTS);
  });

  it('넘어가기 전에 자동 결제가 끝나면 넘기지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    const state = serveAutoPayment({ ...SCHEDULED, status: 'PREPARING', scheduledAt: null });
    const router = arrive();
    await waitFor(() => expect(moving()).toBeInTheDocument());
    state.autoPayment = ended('SKIPPED', 'OVER_BUDGET');
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
    expect(moving()).toBeNull();
    expect((await line()).getByText('자동 결제하지 않았습니다')).toBeInTheDocument();
  });

  it('넘어가기 전에 상태를 다시 읽지 못하면 넘기지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    const state = serveAutoPayment({ ...SCHEDULED, status: 'PREPARING', scheduledAt: null });
    const router = arrive();
    await waitFor(() => expect(moving()).toBeInTheDocument());
    state.failing = true;
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
    expect(moving()).toBeNull();
  });

  it('자동 결제를 켜지 않은 검색이면 넘기지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readyToPay();
    const router = renderSearchApp('/search/progress?searchId=1&versionNo=1');
    await waitFor(() => expect(where(router)).toBe(RESULTS));
    await after(12_000);
    expect(where(router)).toBe(RESULTS);
    expect(router.state.location.state).toBeNull();
  });
});
