// 공유받은 일정 (/shared/:token)
import { focusManager } from '@tanstack/react-query';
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
import { signInMock } from '@/test/mockSession';
import { renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { tripDetail } from '@/test/trips';
import { SharedTripPage } from './SharedTripPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const TOKEN = 'Zm9yLXRlc3Qtb25seS1zaGFyZS10b2tlbi0wMDAwMDAx';

function sharedTrip(changes: Partial<Schemas['SharedTrip']> = {}): Schemas['SharedTrip'] {
  const { summary, flight, stay, schedule } = tripDetail();
  const { title, destinationName, startDate, endDate, nights } = summary;
  const { airlineName, outbound, inbound } = flight;
  const { hotelName, address, latitude, longitude, checkIn, checkOut } = stay;
  return {
    testBooking: true,
    title,
    destinationName,
    startDate,
    endDate,
    nights,
    flight: { airlineName, outbound, inbound },
    stay: { hotelName, address, latitude, longitude, checkIn, checkOut },
    schedule,
    ...changes,
  };
}
const gone = () =>
  HttpResponse.json(failure('TRIP404_2', '공유가 끝났거나 없는 일정입니다.'), { status: 404 });

function serve(answer: () => Response = () => HttpResponse.json(ok(sharedTrip()))) {
  const now = { answer, asked: [] as (string | null)[] };
  server.use(
    http.get(`*/shared-trips/${TOKEN}`, ({ request }) => {
      now.asked.push(request.headers.get('Authorization'));
      return now.answer();
    }),
  );
  return now;
}

function open() {
  const router = createMemoryRouter(
    [
      {
        element: <DesignLayout />,
        children: [
          {
            element: <SessionEndGate />,
            children: [
              { path: routes.shared, element: <SharedTripPage /> },
              { path: routes.signup, element: <p>회원 정보 입력 화면</p> },
              { path: routes.login, element: <p>로그인 화면</p> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [`/shared/${TOKEN}`] },
  );
  renderWithQuery(
    <>
      <SessionSync />
      <RouterProvider router={router} />
    </>,
  );
  return router;
}
const title = { name: '도쿄 3박 4일' };
const meta = (name: string) =>
  [...document.head.querySelectorAll(`meta[name="${name}"]`)].map((m) => m.getAttribute('content'));

describe('공유받은 일정', () => {
  it('로그인 없이 날짜 · 항공편 · 숙소를 보여 준다. 항공 시각은 받은 그대로다', async () => {
    const now = serve();
    open();
    expect(await screen.findByRole('heading', title)).toBeInTheDocument();
    const days = within(screen.getByRole('list', { name: '날짜별 일정' }));
    const [first, free, last] = days.getAllByRole('heading').map((h) => h.closest('li')!);
    expect(first).toHaveTextContent('1.10 (일)');
    expect(first).toHaveTextContent('09:05 → 11:30');
    expect(first).toHaveTextContent('인천 (ICN) → 나리타 (NRT)대한항공 KE 703, 2시간 25분');
    expect(first).toHaveTextContent('우에노 스테이 인도쿄도 다이토구 히가시우에노 3-18-1');
    expect(free).toHaveTextContent('자유 일정');
    expect(last).toHaveTextContent('18:20 → 21:05');
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('2027.01.10 (일) ~ 01.13 (수)');
    expect(main).toHaveTextContent('항공 시각은 공항 현지 시각입니다');
    // 결제 · 예약번호 · 문서 · 취소와 계정 자리는 없다
    expect(main).not.toHaveTextContent(/예약번호|주문번호|원|PDF|취소|인원|조식|추천 장소/);
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getAllByRole('link')).toHaveLength(1);
    expect(now.asked).toEqual([null]);
  });

  it('검색에 걸리지 않게 하고, 밖으로 나가는 링크에 주소를 싣지 않는다', async () => {
    serve();
    open();
    const map = await screen.findByRole('link', { name: 'Google 지도에서 숙소 보기' });
    expect(map).toHaveAttribute('rel', 'noopener noreferrer');
    expect(map.getAttribute('href')).toContain('query=35.7126%2C139.7792');
    expect(meta('robots')).toEqual(['noindex']);
    expect(meta('referrer')).toEqual(['no-referrer']);
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).not.toContain(TOKEN);
    }
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain(TOKEN);
    expect(document.title).toBe('공유받은 일정 | Trupass');
  });

  it('테스트 예약이면 쓸 수 없다고 먼저 알린다. 값이 없어도 알리고, 실제 예약이라고 온 때만 뺀다', async () => {
    const notice = /테스트 예약입니다\. 실제 항공권 · 숙소가 아니라 탑승 · 투숙에 쓸 수 없습니다/;
    const now = serve(() => {
      return HttpResponse.json(ok({ ...sharedTrip(), testBooking: undefined }));
    });
    open();
    await screen.findByRole('heading', title);
    expect(screen.getByRole('main')).toHaveTextContent(notice);
    now.answer = () => HttpResponse.json(ok(sharedTrip({ testBooking: false })));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    onTestFinished(() => focusManager.setFocused(undefined));
    await waitFor(() => expect(screen.getByRole('main')).not.toHaveTextContent(notice));
  });

  it.each([
    ['로그인한 사람', () => signInMock()],
    ['회원 정보 입력 전인 사람', () => signInMock(undefined, { profile: false })],
    [
      '토큰이 만료된 사람',
      () => {
        signInMock();
        const signedIn = session.get()!;
        session.set({ ...signedIn, accessToken: 'mock-access.1.1.1', refreshToken: 'x.1.1.1' });
      },
    ],
  ])('%s에게도 토큰을 붙이지 않고 그대로 보여 준다', async (_name, signIn) => {
    signIn();
    const now = serve();
    open();
    expect(await screen.findByRole('heading', title)).toBeInTheDocument();
    // 내 정보를 확인한 뒤에도 다른 화면으로 보내지 않는다
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(screen.getByRole('heading', title)).toBeInTheDocument();
    expect(now.asked).toEqual([null]);
  });

  it('공유가 끝났거나 없으면 그 말만 하고 까닭을 짐작해 적지 않는다', async () => {
    const now = serve(gone);
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^공유가 끝났거나 없는 일정입니다\.$/,
    );
    const main = screen.getByRole('main');
    expect(main).not.toHaveTextContent(/끊|취소|지났|기간/);
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    expect(now.asked).toHaveLength(1);
  });

  it('보고 있는 동안 공유가 끊겼으면, 돌아왔을 때 일정을 치운다', async () => {
    const now = serve();
    open();
    await screen.findByRole('heading', title);
    now.answer = gone;
    const comeBack = () => {
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
    };
    onTestFinished(() => focusManager.setFocused(undefined));
    comeBack();
    expect(await screen.findByText('공유가 끝났거나 없는 일정입니다.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', title)).not.toBeInTheDocument();

    // 그 뒤에 서버에 닿지 못해도 앞서 받은 일정을 다시 보여 주지 않는다
    now.answer = () => HttpResponse.json(failure('COMMON500', '서버 에러'), { status: 500 });
    comeBack();
    // 처음 조회와 끝났다는 답, 실패한 조회와 그 재시도
    await waitFor(() => expect(now.asked.length).toBeGreaterThanOrEqual(4), { timeout: 4000 });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getByRole('alert')).toHaveTextContent(/^공유가 끝났거나 없는 일정입니다\.$/);
    expect(screen.queryByRole('heading', title)).not.toBeInTheDocument();
  });

  it('서버에 닿지 못했으면 없는 일정이라고 하지 않고 다시 시도하게 한다', async () => {
    const now = serve(() => HttpResponse.error());
    open();
    const retry = await screen.findByRole('button', { name: '다시 시도' }, { timeout: 3000 });
    expect(screen.getByRole('main')).not.toHaveTextContent('없는 일정');
    now.answer = () => HttpResponse.json(ok(sharedTrip()));
    await userEvent.click(retry);
    expect(await screen.findByRole('heading', title)).toBeInTheDocument();
  });

  it('편도이거나 모르는 이름 · 일정이 있어도 나머지를 보여 준다', async () => {
    const base = sharedTrip();
    serve(() =>
      HttpResponse.json(
        ok({
          ...base,
          destinationName: null,
          flight: {
            airlineName: '대한항공',
            outbound: { ...base.flight.outbound, originName: null, flightNo: null },
            inbound: null,
          },
          stay: { ...base.stay, address: null, latitude: null, longitude: null },
          schedule: [
            { date: '2027-01-10', endDate: '2027-01-10', items: ['OUTBOUND_FLIGHT', 'CHECK_IN'] },
            { date: '2027-01-13', endDate: '2027-01-13', items: ['CHECK_OUT', 'TRANSFER'] },
          ],
        }),
      ),
    );
    open();
    expect(await screen.findByRole('list', { name: '날짜별 일정' })).toHaveTextContent(
      'ICN → 나리타 (NRT)대한항공, 2시간 25분',
    );
    const map = screen.getByRole('link', { name: 'Google 지도에서 숙소 보기' });
    expect(map.getAttribute('href')).toContain(encodeURIComponent('우에노 스테이 인'));
    expect(screen.queryByText('여행지')).not.toBeInTheDocument();
  });
});
