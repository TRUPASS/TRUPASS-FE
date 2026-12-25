// 메일에서 자동 결제 멈추기 (/auto-payment/stop#token=…)
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DesignLayout } from '@/app/layout/DesignLayout';
import { routes } from '@/app/routes';
import { SessionSync } from '@/app/SessionSync';
import { SessionEndGate } from '@/features/auth/SessionEndGate';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { SCHEDULED, SERVER_TIME } from '@/test/autoPayment';
import { signInMock } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { StopByMailPage } from './StopByMailPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const TOKEN = 'Zk3vLXRlc3Qtb25seS1zdG9wLXRva2VuLTAwMDAwMDE';
const LINK = `/auto-payment/stop#token=${TOKEN}`;
const STOP = { name: '자동 결제 멈추기' };

const status = (value: string) => () => HttpResponse.json(ok({ status: value }));
const refuse = (http: number, code: string) => () =>
  HttpResponse.json(failure(code, '서버 문구'), { status: http });

/** 멈추기 요청에 이렇게 답한다. 받은 본문과 로그인 토큰을 적어 둔다 */
function serve(answer: () => Response | Promise<Response> = status('CANCELLED')) {
  const now = { answer, bodies: [] as unknown[], auth: [] as (string | null)[] };
  server.use(
    http.post('*/auto-payments/cancel-by-token', async ({ request }) => {
      now.auth.push(request.headers.get('Authorization'));
      now.bodies.push(await request.json());
      return now.answer();
    }),
  );
  return now;
}
const servePending = (pending: Schemas['AutoPayment'] | null) =>
  server.use(
    http.get('*/auto-payments/me', () =>
      HttpResponse.json(ok({ serverTime: SERVER_TIME, available: false, blocked: null, pending })),
    ),
  );

function open(entry = LINK) {
  const router = createMemoryRouter(
    [
      {
        element: <DesignLayout />,
        children: [
          {
            element: <SessionEndGate />,
            children: [
              { path: routes.stopAutoPay, element: <StopByMailPage /> },
              { path: routes.signup, element: <p>회원 정보 입력 화면</p> },
              { path: routes.login, element: <p>로그인 화면</p> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  const client = newQueryClient();
  renderWithQuery(
    <>
      <SessionSync />
      <RouterProvider router={router} />
    </>,
    client,
  );
  return { router, client };
}
const main = () => screen.getByRole('main');
const press = () => userEvent.click(screen.getByRole('button', STOP));
const settle = () => act(() => new Promise((r) => setTimeout(r, 100)));
const meta = (name: string) =>
  [...document.head.querySelectorAll(`meta[name="${name}"]`)].map((m) => m.getAttribute('content'));

describe('메일에서 자동 결제 멈추기', () => {
  it('여는 것만으로는 멈추지 않고, 눌렀을 때만 토큰을 보낸다', async () => {
    const now = serve();
    open();
    expect(await screen.findByRole('button', STOP)).toBeEnabled();
    expect(main()).toHaveTextContent('이 화면을 여는 것만으로는 멈추지 않습니다');
    await settle();
    expect(now.bodies).toEqual([]);

    await press();
    expect(
      await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' }),
    ).toBeInTheDocument();
    expect(main()).toHaveTextContent('결제하지 않았습니다');
    expect(screen.queryByRole('button', STOP)).toBeNull();
    expect(within(main()).getByRole('status')).toHaveFocus();
    expect(now.bodies).toEqual([{ token: TOKEN }]);
    expect(now.auth).toEqual([null]);
    // 서버가 주지 않는 조합과 금액을 지어내지 않는다
    expect(main()).not.toHaveTextContent(/\d원|항공권|숙소/);
  });

  it('토큰을 바로 주소에서 지우고 저장소 · 화면 · 캐시에 남기지 않는다', async () => {
    serve();
    const { router, client } = open();
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(router.state.location.pathname).toBe('/auto-payment/stop');
    expect(router.state.historyAction).toBe('REPLACE');
    await press();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
    const kept = JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      client
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state.data]),
      client
        .getMutationCache()
        .getAll()
        .map((m) => [m.options.mutationKey, m.state]),
      router.state.location,
    ]);
    expect(kept).not.toContain(TOKEN);
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
  });

  it('검색에 걸리지 않게 하고 주소를 밖에 싣지 않는다', async () => {
    serve();
    open();
    await screen.findByRole('button', STOP);
    expect(meta('robots')).toEqual(['noindex']);
    expect(meta('referrer')).toEqual(['no-referrer']);
    expect(document.title).toBe('자동 결제 멈추기 | Trupass');
  });

  it.each([
    ['이미 결제하지 않고 끝났으면', status('SKIPPED'), '이미 결제하지 않고 끝났습니다'],
    ['결제가 이미 시작됐으면', refuse(409, 'AUTOPAY409_2'), '이미 결제가 시작돼 멈출 수 없습니다'],
    ['쓸 수 없는 링크면', refuse(404, 'AUTOPAY404_2'), '쓸 수 없는 링크입니다'],
    ['토큰의 모양이 맞지 않으면', refuse(400, 'COMMON400_1'), '쓸 수 없는 링크입니다'],
  ])('%s 멈췄다고 하지 않고 그렇게 적는다', async (_when, answer, title) => {
    serve(answer);
    open();
    await press();
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(main()).not.toHaveTextContent('자동 결제를 멈췄습니다');
    expect(screen.queryByRole('button', STOP)).toBeNull();
    const trips = screen.queryByRole('link', { name: '내 여행 보기' });
    if (title.includes('시작돼')) expect(trips).toHaveAttribute('href', '/trips');
    else expect(trips).toBeNull();
  });

  it.each([
    ['응답을 받지 못하면', () => HttpResponse.error()],
    ['서버가 실패했으면', refuse(500, 'COMMON500')],
    ['모르는 상태가 오면', status('PAUSED')],
    ['읽을 수 없는 답이면', () => HttpResponse.json(ok({}))],
  ])('%s 아직 멈추지 않았을 수 있다고 알리고, 다시 누를 수 있다', async (_when, answer) => {
    const now = serve(answer);
    open();
    await press();
    expect(
      await screen.findByRole('heading', { name: '멈췄는지 확인하지 못했습니다' }),
    ).toBeInTheDocument();
    expect(main()).toHaveTextContent('아직 멈추지 않았을 수 있습니다');
    now.answer = status('CANCELLED');
    await press();
    expect(
      await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' }),
    ).toBeInTheDocument();
    expect(now.bodies).toEqual([{ token: TOKEN }, { token: TOKEN }]);
  });

  it('답이 오지 않으면 기다리기를 그만두고 다시 누를 수 있게 한다', async () => {
    const limit = new AbortController();
    const wait = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    onTestFinished(() => wait.mockRestore());
    const now = serve(() => new Promise<Response>(() => {}));
    open();
    await press();
    await waitFor(() => expect(now.bodies).toHaveLength(1));
    expect(screen.getByRole('button', { name: '멈추는 중' })).toBeDisabled();
    expect(wait).toHaveBeenCalledWith(15_000);
    limit.abort();
    await screen.findByRole('heading', { name: '멈췄는지 확인하지 못했습니다' });
    now.answer = status('CANCELLED');
    await press();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
  });

  it('보내는 동안에는 다시 누를 수 없다', async () => {
    let answer = () => {};
    const now = serve(
      () => new Promise((r) => (answer = () => r(HttpResponse.json(ok({ status: 'CANCELLED' }))))),
    );
    open();
    await press();
    const sending = await screen.findByRole('button', { name: '멈추는 중' });
    expect(sending).toBeDisabled();
    await userEvent.click(sending);
    await waitFor(() => expect(now.bodies).toHaveLength(1));
    answer();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
    expect(now.bodies).toHaveLength(1);
  });

  it.each([
    ['로그인한 사람', () => signInMock()],
    ['회원 정보 입력 전인 사람', () => signInMock(undefined, { profile: false })],
    [
      '로그인이 만료된 사람',
      () => {
        signInMock();
        const signedIn = session.get()!;
        session.set({ ...signedIn, accessToken: 'mock-access.1.1.1', refreshToken: 'x.1.1.1' });
      },
    ],
  ])('%s도 로그인 정보를 보내지 않고 멈춘다', async (_name, signIn) => {
    signIn();
    const now = serve();
    open();
    // 내 정보를 확인한 뒤에도 다른 화면으로 보내지 않는다
    await settle();
    await press();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
    expect(now.auth).toEqual([null]);
  });

  it.each(['/auto-payment/stop', '/auto-payment/stop#token=', '/auto-payment/stop#other'])(
    '토큰이 없으면(%s) 메일의 링크를 다시 열어 달라고 한다',
    async (entry) => {
      const now = serve();
      open(entry);
      expect(await screen.findByText(/링크를 다시 열어 주세요/)).toBeInTheDocument();
      expect(within(main()).queryByRole('button')).toBeNull();
      expect(within(main()).queryByRole('link')).toBeNull();
      expect(now.bodies).toEqual([]);
    },
  );

  it('토큰이 없어도 로그인해 있으면 기다리는 자동 결제로 가는 버튼을 준다', async () => {
    signInMock();
    servePending(SCHEDULED);
    open('/auto-payment/stop');
    expect(await screen.findByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
      'href',
      '/pay/auto?searchId=1&versionNo=1',
    );
  });

  it('토큰이 있으면 다른 자동 결제를 끌어오지 않는다', async () => {
    signInMock();
    servePending(SCHEDULED);
    serve();
    open();
    await screen.findByRole('button', STOP);
    await settle();
    expect(within(main()).queryByRole('link')).toBeNull();
  });

  it('같은 탭에서 다른 메일의 링크를 열면 그 토큰으로 새로 시작한다', async () => {
    const now = serve();
    const { router } = open();
    await press();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
    await act(() => router.navigate('/auto-payment/stop#token=another'));
    await press();
    await screen.findByRole('heading', { name: '자동 결제를 멈췄습니다' });
    expect(now.bodies).toEqual([{ token: TOKEN }, { token: 'another' }]);
    expect(router.state.location.hash).toBe('');
  });

  it.each(['#token=', '#other'])(
    '같은 탭에서 토큰이 없는 링크(%s)를 열면 앞의 토큰을 버린다',
    async (hash) => {
      const now = serve();
      const { router } = open();
      await screen.findByRole('button', STOP);
      await waitFor(() => expect(router.state.location.hash).toBe(''));
      await act(() => router.navigate(`/auto-payment/stop${hash}`));
      expect(await screen.findByText(/링크를 다시 열어 주세요/)).toBeInTheDocument();
      expect(screen.queryByRole('button', STOP)).toBeNull();
      expect(router.state.location.hash).toBe('');
      expect(now.bodies).toEqual([]);
    },
  );
});
