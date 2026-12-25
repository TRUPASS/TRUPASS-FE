// 여행 상세의 [캘린더에 담기]
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { TripDetail, TripStatus } from '@/shared/api/trips';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { openPay } from '@/test/payApp';
import { catchSavedFiles } from '@/test/savedFiles';
import { server } from '@/test/server';
import { tripDetail, tripDocuments } from '@/test/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
const file = (body: string, type: string) =>
  new HttpResponse(body, { headers: { 'Content-Type': type } });
const calendar = () => file(ICS, 'text/calendar;charset=UTF-8');
const refuse = (status: number, code: string, message: string) =>
  HttpResponse.json(failure(code, message), { status });

/** 7번 여행을 서버에 둔다. now 의 값을 바꾸면 다음 응답부터 달라진다 */
function serve(answer: () => Response | Promise<Response> = calendar) {
  signInMock();
  const now = { detail: tripDetail() as TripDetail, asked: [] as (string | null)[] };
  server.use(
    http.get('*/trips', () =>
      HttpResponse.json(ok({ upcoming: [now.detail.summary], past: [], cancelled: [] })),
    ),
    http.get('*/trips/7', () => HttpResponse.json(ok(now.detail))),
    http.get('*/trips/7/documents', () => HttpResponse.json(ok(tripDocuments()))),
    http.get('*/trips/7/calendar', ({ request }) => {
      now.asked.push(request.headers.get('Authorization'));
      return answer();
    }),
    http.get('*/checkouts/7', () => refuse(404, 'CHECKOUT404_1', '없음')),
    http.get('*/searches/5/versions/2/combination', () => refuse(404, 'SEARCH404_1', '없음')),
  );
  return now;
}

const ADD = { name: '캘린더에 담기' };
const press = async () => userEvent.click(await screen.findByRole('button', ADD));

afterEach(() => void vi.restoreAllMocks());

describe('캘린더에 담기', () => {
  it.each(['/trips', '/trips/7'])(
    '%s: 로그인한 사람의 토큰으로 받아 주문번호로 저장하고, 담았다고는 하지 않는다',
    async (path) => {
      const now = serve();
      const { saved } = catchSavedFiles();
      openPay(path);
      await press();
      expect(await screen.findByText(/캘린더 파일을 받았습니다/)).toHaveTextContent(
        '캘린더 파일을 받았습니다. 열면 캘린더에 담을 수 있습니다.',
      );
      expect(now.asked).toEqual([expect.stringMatching(/^Bearer /)]);
      expect(saved).toHaveLength(1);
      expect(saved[0]!.name).toBe('trupass-TP-20261222-0007.ics');
      expect(saved[0]!.file!.type).toMatch(/^text\/calendar/);
      expect(await saved[0]!.file!.text()).toBe(ICS);
    },
  );

  it.each<TripStatus>(['UNDER_REVIEW', 'CANCELLING', 'CANCELLED', 'UNKNOWN'])(
    '%s 인 여행에는 버튼을 두지 않는다',
    async (status) => {
      const now = serve();
      now.detail = tripDetail({ summary: { status } });
      openPay('/trips/7');
      await screen.findByRole('heading', { name: '도쿄 3박 4일' });
      expect(screen.queryByRole('button', ADD)).not.toBeInTheDocument();
    },
  );

  it.each([
    ['로그인 화면', () => file('<!doctype html><title>로그인</title>', 'text/html')],
    ['200 으로 온 오류 본문', () => HttpResponse.json(failure('TRIP409_1', '확정된 여행만'))],
    ['빈 응답', () => file('', 'text/calendar')],
    ['형식만 캘린더인 다른 본문', () => file('{}', 'text/calendar')],
    ['받다 끊긴 파일', () => file(ICS.slice(0, 30), 'text/calendar')],
    ['서버 오류', () => refuse(500, 'COMMON500', '서버 에러')],
    ['연결 실패', () => HttpResponse.error()],
  ])('%s 은 .ics 로 저장하지 않고, 다시 누르면 받을 수 있다', async (_name, answer) => {
    let broken = true;
    serve(() => (broken ? answer() : calendar()));
    const { saved } = catchSavedFiles();
    openPay('/trips/7');
    await press();
    expect(await screen.findByRole('alert')).toHaveTextContent('캘린더 파일을 받지 못했습니다');
    expect(saved).toEqual([]);
    expect(screen.queryByText(/캘린더 파일을 받았습니다/)).not.toBeInTheDocument();
    broken = false;
    await press();
    await screen.findByText(/캘린더 파일을 받았습니다/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(saved).toHaveLength(1);
  });

  it('그사이 확정이 아니게 됐다는 답이면 저장하지 않고 여행을 다시 읽는다', async () => {
    const now = serve(() => {
      now.detail = tripDetail({ summary: { status: 'UNDER_REVIEW' } });
      return refuse(409, 'TRIP409_1', '예약이 확정된 여행만 캘린더에 담을 수 있습니다.');
    });
    const { saved } = catchSavedFiles();
    openPay('/trips/7');
    await press();
    await waitFor(() => expect(screen.queryByRole('button', ADD)).not.toBeInTheDocument());
    expect(screen.getAllByText('확인 중').length).toBeGreaterThan(0);
    expect(saved).toEqual([]);
  });

  it('받는 사이 다른 계정으로 바뀌었으면 앞 사람의 일정을 저장하지 않는다', async () => {
    let answer!: (response: Response) => void;
    const now = serve(() => new Promise<Response>((resolve) => (answer = resolve)));
    const { saved } = catchSavedFiles();
    openPay('/trips/7');
    await press();
    await waitFor(() => expect(now.asked).toHaveLength(1));
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    answer(calendar());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '캘린더 파일 받는 중' })).not.toBeInTheDocument(),
    );
    expect(saved).toEqual([]);
  });
});
