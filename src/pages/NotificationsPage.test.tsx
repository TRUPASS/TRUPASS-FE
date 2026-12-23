import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { NotificationsPage } from './NotificationsPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

type Item = Schemas['NotificationItem'];
const item = (notificationId: number, changes: Partial<Item> = {}): Item => ({
  notificationId,
  type: 'BOOKING_CONFIRMED',
  subject: '도쿄 3박 4일',
  checkoutId: 7,
  createdAt: '2026-12-22T05:30:00Z',
  read: true,
  ...changes,
});

/** 알림을 가진 서버. 목록을 읽는 것만으로는 읽음이 되지 않는다 */
function serve(items: Item[]) {
  const state = { items, reads: [] as number[], counted: 0 };
  const unreadCount = () => state.items.filter((n) => !n.read).length;
  server.use(
    http.get('*/notifications', () =>
      HttpResponse.json(ok({ items: state.items, unreadCount: unreadCount(), nextBefore: null })),
    ),
    http.get('*/notifications/unread-count', () => {
      state.counted += 1;
      return HttpResponse.json(ok({ unreadCount: unreadCount() }));
    }),
    http.post('*/notifications/read', async ({ request }) => {
      const { upTo } = (await request.json()) as { upTo: number };
      state.reads.push(upTo);
      state.items = state.items.map((n) => (n.notificationId <= upTo ? { ...n, read: true } : n));
      return HttpResponse.json(ok({ unreadCount: unreadCount() }));
    }),
  );
  return state;
}

function open(path: string = routes.notifications) {
  const router = createMemoryRouter(
    [
      {
        path: routes.notifications,
        element: (
          <RequireSession>
            <NotificationsPage />
          </RequireSession>
        ),
      },
      { path: routes.search, element: <AppHeader on="새 검색" /> },
      { path: routes.trips, element: <AppHeader on="내 여행" /> },
      { path: routes.login, element: <AppHeader /> },
      { path: '*', element: <p>다른 화면</p> },
    ],
    { initialEntries: [path] },
  );
  renderWithQuery(<RouterProvider router={router} />, newQueryClient());
  return router;
}

const bell = (name = '알림') => screen.findByRole('link', { name });
const list = async () => within(await screen.findByRole('region', { name: '알림 목록' }));

describe('알림', () => {
  it('종류마다 문장과 갈 곳을 만들고, 모르는 종류는 일반 문장으로 보여 준다', async () => {
    signInMock();
    serve([
      item(8, { type: 'SOMETHING_NEW' as Item['type'], subject: '새 소식' }),
      item(7),
      item(6, { type: 'BOOKING_CANCELLED' }),
      item(5, { type: 'CANCELLATION_REJECTED' }),
      item(4, { type: 'BOOKING_FAILED' }),
      item(3, { type: 'BOOKING_UNDER_REVIEW' }),
      item(2, { type: 'PASSKEY_RESET_REQUESTED', subject: '패스키 초기화', checkoutId: null }),
      item(1, { type: 'PASSKEY_RESET_COMPLETED', subject: '패스키 초기화', checkoutId: null }),
    ]);
    open();

    const rows = (await list()).getAllByRole('listitem');
    const seen = rows.map((row) => ({
      text: row.textContent,
      to: within(row).queryByRole('link')?.getAttribute('href') ?? null,
    }));
    expect(seen.map((r) => r.to)).toEqual([
      null,
      '/trips/7',
      '/trips/7',
      '/trips/7',
      '/pay/processing?checkoutId=7',
      '/pay/processing?checkoutId=7',
      routes.passkeys,
      routes.passkeys,
    ]);
    expect(seen[0]!.text).toContain('새 알림이 있습니다');
    expect(seen[0]!.text).toContain('새 소식');
    expect(seen[1]!.text).toContain('예약이 확정됐습니다');
    expect(seen[1]!.text).toContain('도쿄 3박 4일');
    expect(seen[1]!.text).toContain('2026.12.22 14:30');
    expect(seen[3]!.text).toContain('예약은 그대로입니다');
    expect(seen[4]!.text).toContain('결제한 금액이 있으면 모두 돌려드렸습니다');
    expect(seen[5]!.text).toContain('확인하고 있습니다');
    expect(seen[6]!.text).toContain('본인이 요청하지 않았다면');
  });

  it('목록을 보여 준 뒤 가장 최근 알림까지 읽은 것으로 하고, 보고 있는 동안은 새 알림 표시를 남긴다', async () => {
    signInMock();
    const state = serve([item(12, { read: false }), item(11, { read: false }), item(10)]);
    open(routes.search);
    expect(await bell('알림, 읽지 않은 알림 2건')).toHaveAttribute('href', routes.notifications);
    expect(state.reads).toEqual([]);

    await userEvent.click(await bell('알림, 읽지 않은 알림 2건'));
    const rows = (await list()).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent?.includes('새 알림'))).toEqual([true, true, false]);
    expect(await bell()).toBeInTheDocument();
    expect(state.reads).toEqual([12]);
    expect((await list()).getAllByText('새 알림')).toHaveLength(2);
  });

  it('읽지 않은 것이 없으면 읽음을 보내지 않는다', async () => {
    signInMock();
    const state = serve([item(3)]);
    open();
    await list();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(state.reads).toEqual([]);
  });

  it('다른 탭에 가려져 있으면 화면이 보일 때 읽음을 보낸다', async () => {
    signInMock();
    const state = serve([item(3, { read: false })]);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    onTestFinished(() => visibility.mockRestore());
    open();
    await list();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(state.reads).toEqual([]);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(state.reads).toEqual([3]));
  });

  it('읽음을 보내지 못해도 목록은 그대로 보여 준다', async () => {
    signInMock();
    serve([item(3, { read: false })]);
    server.use(
      http.post('*/notifications/read', () =>
        HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
      ),
    );
    open();
    await list();
    expect(await bell('알림, 읽지 않은 알림 1건')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('화면을 옮길 때마다 읽지 않은 수를 다시 묻는다', async () => {
    signInMock();
    const state = serve([]);
    const router = open(routes.search);
    expect(await bell()).toBeInTheDocument();
    await waitFor(() => expect(state.counted).toBe(1));

    state.items = [item(1, { read: false })];
    await act(() => router.navigate(routes.trips));
    expect(await bell('알림, 읽지 않은 알림 1건')).toHaveTextContent('');
    expect(screen.getByText('1')).toHaveAttribute('aria-hidden', 'true');
    expect(state.counted).toBe(2);
  });

  it('수를 읽지 못해도 종은 누를 수 있고, 로그인하지 않았으면 종을 두지 않는다', async () => {
    server.use(
      http.get('*/notifications/unread-count', () =>
        HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }),
      ),
    );
    signInMock();
    const router = open(routes.search);
    expect(await bell()).toHaveAttribute('href', routes.notifications);

    act(() => {
      localStorage.removeItem('tp.auth');
      window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
    });
    await act(() => router.navigate(routes.login));
    expect(screen.queryByRole('link', { name: /알림/ })).toBeNull();
  });

  it('다른 탭에서 계정이 바뀌면 앞 사람의 알림과 수를 지운다', async () => {
    signInMock();
    const state = serve([item(3, { read: false, subject: '앞 사람의 여행' })]);
    open();
    expect(await screen.findByText('앞 사람의 여행')).toBeInTheDocument();
    await waitFor(() => expect(state.reads).toEqual([3]));
    state.items = [];
    act(() => {
      signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    });
    expect(await screen.findByText('아직 받은 알림이 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText('앞 사람의 여행')).toBeNull();
    expect(state.reads).toEqual([3]);
  });
});
