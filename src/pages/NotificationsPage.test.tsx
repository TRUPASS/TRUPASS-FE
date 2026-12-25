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

  it('결제하지 않은 자동 결제는 그 검색의 결과 화면으로 보내고, 까닭과 돈은 적지 않는다', async () => {
    signInMock();
    const type = 'AUTO_PAYMENT_NOT_PAID';
    serve([
      item(3, { type, checkoutId: null, searchId: 12 }),
      item(2, { type, checkoutId: null, searchId: 13, subject: 'AI 자동 결제' }),
      // 검색 번호를 받지 못했으면 갈 곳을 지어내지 않는다
      item(1, { type, checkoutId: null }),
    ]);
    open();
    const rows = (await list()).getAllByRole('listitem');
    expect(
      rows.map((row) => within(row).queryByRole('link')?.getAttribute('href') ?? null),
    ).toEqual(['/results?searchId=12&versionNo=1', '/results?searchId=13&versionNo=1', null]);
    expect(rows[0]).toHaveTextContent('결제하지 않았습니다');
    expect(rows[0]).toHaveTextContent('도쿄 3박 4일');
    expect(rows[0]).toHaveTextContent('이유는 결과 화면에서 볼 수 있습니다');
    expect(rows[1]).toHaveTextContent('AI 자동 결제');
    expect(rows[0]).not.toHaveTextContent(/빠|환불|한도|카드/);
  });

  describe('출발 전 안내', () => {
    /** 한국 시각 at 에 화면을 열었을 때 알림 한 줄 */
    async function seenAt(at: string, type: Item['type'], createdAt: string) {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at));
      onTestFinished(() => clock.mockRestore());
      signInMock();
      serve([item(1, { type, createdAt })]);
      open();
      const row = (await list()).getByRole('listitem');
      expect(within(row).getByRole('link')).toHaveAttribute('href', '/trips/7');
      expect(row).toHaveTextContent('도쿄 3박 4일');
      expect(row).not.toHaveTextContent(/메일|\d+일 (전|남)/);
      return row;
    }

    it.each([
      ['받은 날에는 내일이라고 한다', '2026-12-23T23:59:00+09:00', '여행이 내일 시작됩니다'],
      ['다음 날부터는 내일이라고 하지 않는다', '2026-12-24T00:00:00+09:00', '출발 하루 전 안내'],
    ])('하루 전 안내: %s (한국 날짜)', async (_name, at, title) => {
      const row = await seenAt(at, 'DEPARTURE_TOMORROW', '2026-12-23T00:00:00Z');
      expect(row).toHaveTextContent(title);
      expect(/내일/.test(row.textContent ?? '')).toBe(title.includes('내일'));
    });

    it('화면을 열어 둔 채 날이 바뀌면 내일이라고 하지 않는다. 알림을 다시 묻지는 않는다', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setInterval', 'clearInterval'],
        now: Date.parse('2026-12-23T23:59:30+09:00'),
      });
      onTestFinished(() => void vi.useRealTimers());
      signInMock();
      serve([item(1, { type: 'DEPARTURE_TOMORROW', createdAt: '2026-12-23T00:00:00Z' })]);
      let asked = 0;
      server.events.on('request:start', () => (asked += 1));
      onTestFinished(() => server.events.removeAllListeners());
      open();
      const row = (await list()).getByRole('listitem');
      expect(row).toHaveTextContent('여행이 내일 시작됩니다');
      const before = asked;
      act(() => void vi.advanceTimersByTime(60_000));
      expect(row).toHaveTextContent('출발 하루 전 안내');
      expect(row).not.toHaveTextContent('내일');
      expect(asked).toBe(before);
    });

    it.each([
      ['2026-12-27T23:00:00+09:00', '여행이 일주일 안으로 다가왔습니다'],
      // 서버는 늦어도 닷새 전에 알리므로, 닷새가 지났으면 이미 떠났을 수 있다
      ['2026-12-28T00:00:00+09:00', '출발 전 안내'],
    ])('일주일 전 안내: 23일에 받은 것을 %s 에 보면 "%s"', async (at, title) => {
      const row = await seenAt(at, 'DEPARTURE_SOON', '2026-12-23T00:00:00Z');
      expect(row).toHaveTextContent(title);
    });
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

  it('먼저 보낸 읽음의 답이 늦게 와도, 그사이 새로 온 알림의 수를 지우지 않는다', async () => {
    signInMock();
    serve([item(3, { read: false })]);
    const answers: ((unread: number) => void)[] = [];
    server.use(
      http.get('*/notifications', ({ request }) => {
        const more = new URL(request.url).searchParams.has('before');
        const items = more ? [item(2)] : [item(3, { read: false })];
        return HttpResponse.json(ok({ items, unreadCount: 1, nextBefore: more ? null : 3 }));
      }),
      http.post('*/notifications/read', async () => {
        const unreadCount = await new Promise<number>((resolve) => answers.push(resolve));
        return HttpResponse.json(ok({ unreadCount }));
      }),
    );
    open();
    await waitFor(() => expect(answers).toHaveLength(1));
    await userEvent.click((await list()).getByRole('button', { name: /더 보기/ }));
    await waitFor(() => expect(answers).toHaveLength(2));
    // 두 번째 읽음을 보낸 뒤 새 알림이 두 건 왔다
    answers[1]!(2);
    expect(await bell('알림, 읽지 않은 알림 2건')).toBeInTheDocument();
    answers[0]!(0);
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(await bell('알림, 읽지 않은 알림 2건')).toBeInTheDocument();
  });

  it('빈 목록을 받아 둔 뒤 다시 읽지 못하면, 받은 알림이 없다고 하지 않고 다시 시도하게 한다', async () => {
    signInMock();
    const state = serve([]);
    const router = open();
    expect(await screen.findByText('아직 받은 알림이 없습니다.')).toBeInTheDocument();
    await act(() => router.navigate(routes.trips));
    let down = true;
    server.use(
      http.get('*/notifications', () =>
        down ? HttpResponse.json(failure('COMMON500', '오류'), { status: 500 }) : undefined,
      ),
    );
    await act(() => router.navigate(routes.notifications));
    expect(
      await screen.findByText('알림을 불러오지 못했습니다.', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/받은 알림이 없습니다/)).toBeNull();
    down = false;
    state.items = [item(1)];
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect((await list()).getAllByRole('listitem')).toHaveLength(1);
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
