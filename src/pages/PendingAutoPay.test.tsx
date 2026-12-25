// 내 여행 · 알림 화면 위쪽의 끝나지 않은 자동 결제
import { act, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { ok } from '@/mocks/fixtures/auth';
import { SCHEDULED, servePending } from '@/test/autoPayment';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { NotificationsPage } from './NotificationsPage';
import { TripsPage } from './TripsPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const LINE = { name: '자동 결제' };
const line = async () => within(await screen.findByRole('region', LINE));

/** 여행과 알림이 없는 회원. 목록을 몇 번 읽었는지 센다 */
function serveEmpty() {
  const asked = { trips: 0, notices: 0 };
  server.use(
    http.get('*/trips', () => {
      asked.trips += 1;
      return HttpResponse.json(ok({ upcoming: [], past: [], cancelled: [] }));
    }),
    http.get('*/notifications', () => {
      asked.notices += 1;
      return HttpResponse.json(ok({ items: [], unreadCount: 0, nextBefore: null }));
    }),
    http.get('*/notifications/unread-count', () => HttpResponse.json(ok({ unreadCount: 0 }))),
  );
  return asked;
}
function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: routes.trips, element: <TripsPage /> },
      { path: routes.notifications, element: <NotificationsPage /> },
    ],
    { initialEntries: [path] },
  );
  // 앱(providers.tsx)처럼 탭에 돌아와도 목록은 스스로 다시 읽지 않는다. 자동 결제만 다시 읽는다
  const client = newQueryClient();
  const { queries } = client.getDefaultOptions();
  client.setDefaultOptions({ queries: { ...queries, refetchOnWindowFocus: false } });
  renderWithQuery(<RouterProvider router={router} />, client);
}
const EMPTY = {
  [routes.trips]: '아직 예약한 여행이 없습니다.',
  [routes.notifications]: '아직 받은 알림이 없습니다.',
};
/** 탭을 떠났다가 돌아온다. 돌아오면 바로 다시 읽는다 */
const comeBack = () => {
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
};
afterEach(() => focusManager.setFocused(undefined));

describe.each([routes.trips, routes.notifications])('끝나지 않은 자동 결제 (%s)', (path) => {
  it('기다리고 있으면 남은 시간 화면으로 잇는다', async () => {
    signInMock();
    serveEmpty();
    servePending(SCHEDULED);
    open(path);
    const shown = await line();
    expect(shown.getByText('자동 결제가 기다리고 있습니다', { exact: false })).toBeInTheDocument();
    expect(shown.getByText('도쿄 2박 3일')).toBeInTheDocument();
    expect(shown.getByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
      'href',
      '/pay/auto?searchId=1&versionNo=1',
    );
  });

  it('결제하는 중이면 결제 진행 화면으로 보낸다', async () => {
    signInMock();
    serveEmpty();
    servePending({ ...SCHEDULED, status: 'PAYING', charge: 'PENDING', cancellable: false });
    open(path);
    const shown = await line();
    expect(shown.getByText('자동 결제 진행 중')).toBeInTheDocument();
    expect(shown.queryByText(/멈출 수/)).toBeNull();
    expect(shown.getByRole('link', { name: '결제 진행 보기' })).toHaveAttribute(
      'href',
      '/pay/processing?checkoutId=7&searchId=1&versionNo=1',
    );
  });

  it.each(['없으면', '조회하지 못했으면'])(
    '%s 아무것도 보이지 않고 오류도 알리지 않는다',
    async (when) => {
      signInMock();
      serveEmpty();
      const mine = servePending(null);
      mine.down = when !== '없으면';
      open(path);
      expect(await screen.findByText(EMPTY[path]!)).toBeInTheDocument();
      await waitFor(() => expect(mine.asked).toBe(1));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(screen.queryByRole('region', LINE)).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('다시 읽지 못하면 앞의 값을 보이지 않고 오류도 알리지 않는다. 다시 읽으면 보인다', async () => {
    signInMock();
    serveEmpty();
    const mine = servePending(SCHEDULED);
    open(path);
    await line();
    mine.down = true;
    comeBack();
    await waitFor(() => expect(screen.queryByRole('region', LINE)).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    mine.down = false;
    comeBack();
    await line();
  });

  it('보는 동안 끝나면 줄을 치우고, 그 결과를 다시 읽는다', async () => {
    signInMock();
    const asked = serveEmpty();
    const mine = servePending(SCHEDULED);
    open(path);
    await line();
    await screen.findByText(EMPTY[path]!);
    const read = () => (path === routes.trips ? asked.trips : asked.notices);
    const before = read();
    mine.pending = null;
    comeBack();
    await waitFor(() => expect(screen.queryByRole('region', LINE)).toBeNull());
    await waitFor(() => expect(read()).toBeGreaterThan(before));
  });

  it('그대로면 목록을 다시 읽지 않고, 앞의 것이 끝나고 다른 것이 기다리면 다시 읽는다', async () => {
    signInMock();
    const asked = serveEmpty();
    const mine = servePending(SCHEDULED);
    open(path);
    await line();
    await screen.findByText(EMPTY[path]!);
    const read = () => (path === routes.trips ? asked.trips : asked.notices);
    const before = read();
    comeBack();
    await waitFor(() => expect(mine.asked).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(read()).toBe(before);

    mine.pending = { ...SCHEDULED, autoPaymentId: SCHEDULED.autoPaymentId + 1, searchId: 2 };
    comeBack();
    await waitFor(() => expect(read()).toBeGreaterThan(before));
    expect((await line()).getByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
      'href',
      '/pay/auto?searchId=2&versionNo=1',
    );
  });

  it('계정이 바뀌면 앞 사람의 자동 결제를 보여 주지 않는다', async () => {
    signInMock();
    serveEmpty();
    const mine = servePending(SCHEDULED);
    open(path);
    await line();
    mine.pending = null;
    act(() => {
      signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    });
    expect(screen.queryByRole('region', LINE)).toBeNull();
  });
});
