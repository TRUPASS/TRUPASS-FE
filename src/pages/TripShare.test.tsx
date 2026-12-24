// 여행 상세의 [일정 공유]
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { TripShareLink } from '@/shared/api/tripShare';
import type { TripDetail, TripStatus } from '@/shared/api/trips';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { openPay } from '@/test/payApp';
import { server } from '@/test/server';
import { tripDetail, tripDocuments } from '@/test/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const TOKEN = 'Zm9yLXRlc3Qtb25seS1zaGFyZS10b2tlbi0wMDAwMDAx';
const LINK: TripShareLink = { token: TOKEN, openUntil: '2027-01-20' };
const URL = `${window.location.origin}/shared/${TOKEN}`;
const refuse = (status: number, code: string, message: string) =>
  HttpResponse.json(failure(code, message), { status });

/** 7번 여행을 서버에 둔다. now 의 값을 바꾸면 다음 응답부터 달라진다 */
function serve(link: TripShareLink | null = null) {
  signInMock();
  const now = {
    detail: tripDetail() as TripDetail,
    link,
    /** 응답을 바꾼다. 링크는 서버에서 이미 바뀌었을 수 있다 */
    answer: {} as Partial<Record<'GET' | 'POST' | 'DELETE', () => Response | Promise<Response>>>,
    asked: [] as string[],
    tokens: new Set<string | null>(),
  };
  server.use(
    http.get('*/trips', () =>
      HttpResponse.json(ok({ upcoming: [now.detail.summary], past: [], cancelled: [] })),
    ),
    http.get('*/trips/7', () => HttpResponse.json(ok(now.detail))),
    http.get('*/trips/7/documents', () => HttpResponse.json(ok(tripDocuments()))),
    http.all('*/trips/7/share', ({ request }) => {
      const method = request.method as 'GET' | 'POST' | 'DELETE';
      now.asked.push(method);
      now.tokens.add(request.headers.get('Authorization'));
      const other = now.answer[method]?.();
      if (other) return other;
      if (method === 'GET') return HttpResponse.json(ok({ link: now.link }));
      now.link = method === 'POST' ? (now.link ?? LINK) : null;
      return HttpResponse.json(ok(now.link));
    }),
    http.get('*/checkouts/7', () => refuse(404, 'CHECKOUT404_1', '없음')),
    http.get('*/searches/5/versions/2/combination', () => refuse(404, 'SEARCH404_1', '없음')),
  );
  return now;
}

const SHARE = { name: '일정 공유' };
async function openDialog() {
  openPay('/trips/7');
  await userEvent.click(await screen.findByRole('button', SHARE));
  return within(await screen.findByRole('dialog', SHARE));
}
const address = { name: '공유 주소' };

/** jsdom 에 없는 기능(클립보드 · 기기의 공유 창)을 이 테스트 동안만 둔다 */
function give(name: 'clipboard' | 'share', value: unknown) {
  Object.defineProperty(navigator, name, { value, configurable: true });
  onTestFinished(() => void Reflect.deleteProperty(navigator, name));
}

describe('일정 공유', () => {
  it('창을 여는 것으로는 링크를 만들지 않는다. 무엇이 보이는지 알리고, 누른 뒤에만 만든다', async () => {
    const now = serve();
    const dialog = await openDialog();
    const create = await dialog.findByRole('button', { name: '링크 만들기' });
    expect(now.asked).toEqual(['GET']);
    const text = dialog.getByRole('list').textContent;
    expect(text).toContain('누구나 로그인하지 않고 항공편 · 숙소 · 날짜를 볼 수 있습니다');
    expect(text).toContain('여행자 이름 · 예약번호 · 결제 금액은 보이지 않습니다');
    expect(text).toContain('여행이 끝나고 7일 뒤까지 열립니다');
    expect(dialog.queryByRole('textbox', address)).not.toBeInTheDocument();

    await userEvent.click(create);
    expect(await dialog.findByRole('textbox', address)).toHaveValue(URL);
    expect(dialog.getByRole('list')).toHaveTextContent('2027.01.20 (수)까지 열립니다');
    expect(now.asked).toEqual(['GET', 'POST']);
    expect([...now.tokens]).toEqual([expect.stringMatching(/^Bearer /)]);
    // 누른 버튼이 사라졌으므로 이어서 할 일로 초점을 옮긴다
    expect(dialog.getByRole('button', { name: '주소 복사' })).toHaveFocus();
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain(TOKEN);
  });

  it('이미 만든 링크가 있으면 새로 만들지 않고 그 주소를 보여 준다. 누르면 복사한다', async () => {
    const now = serve(LINK);
    const writeText = vi.fn(() => Promise.resolve());
    give('clipboard', { writeText });
    const dialog = await openDialog();
    expect(await dialog.findByRole('textbox', address)).toHaveValue(URL);
    expect(dialog.queryByRole('button', { name: '링크 만들기' })).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: '주소 복사' }));
    expect(await dialog.findByText('주소를 복사했습니다.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL);
    expect(now.asked).toEqual(['GET']);
  });

  it('브라우저가 복사를 막으면 복사했다고 하지 않고 주소를 선택해 둔다', async () => {
    serve(LINK);
    const dialog = await openDialog();
    const input = await dialog.findByRole<HTMLInputElement>('textbox', address);
    give('clipboard', { writeText: () => Promise.reject(new Error('막힘')) });
    await userEvent.click(dialog.getByRole('button', { name: '주소 복사' }));
    expect(await dialog.findByText(/직접 복사해 주세요/)).toBeInTheDocument();
    expect(input.selectionEnd! - input.selectionStart!).toBe(URL.length);
  });

  it('기기에 공유 창이 있을 때만 그 창으로도 보낸다. 보내지 않고 닫은 것은 실패로 알리지 않는다', async () => {
    serve(LINK);
    const send = { name: '다른 앱으로 보내기' };
    const first = await openDialog();
    await first.findByRole('textbox', address);
    expect(first.queryByRole('button', send)).not.toBeInTheDocument();
    await userEvent.click(first.getAllByRole('button', { name: '닫기' })[0]!);

    const share = vi
      .fn<(data: ShareData) => Promise<void>>()
      .mockRejectedValueOnce(new DOMException('닫음', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('막힘', 'NotAllowedError'));
    give('share', share);
    await userEvent.click(screen.getByRole('button', SHARE));
    const dialog = within(await screen.findByRole('dialog', SHARE));
    await userEvent.click(await dialog.findByRole('button', send));
    expect(share).toHaveBeenCalledWith({ title: '도쿄 3박 4일', url: URL });
    expect(dialog.queryByText(/열지 못했습니다/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', send));
    expect(await dialog.findByText(/공유 창을 열지 못했습니다/)).toBeInTheDocument();
  });

  it('끊기 전에 되돌릴 수 없다는 것을 알리고 한 번 더 묻는다', async () => {
    const now = serve(LINK);
    const dialog = await openDialog();
    await userEvent.click(await dialog.findByRole('button', { name: '공유 끊기' }));
    expect(
      dialog.getByText(/이미 보낸 링크가 바로 닫힙니다\. 다시 만들면 주소가 바뀝니다/),
    ).toBeInTheDocument();
    // 실수로 이어 누르지 않게 그대로 두는 쪽에 초점을 둔다
    const keep = dialog.getByRole('button', { name: '그대로 두기' });
    expect(keep).toHaveFocus();
    await userEvent.click(keep);
    expect(dialog.getByRole('button', { name: '공유 끊기' })).toHaveFocus();
    expect(now.asked).toEqual(['GET']);

    await userEvent.click(dialog.getByRole('button', { name: '공유 끊기' }));
    await userEvent.click(dialog.getByRole('button', { name: '끊고 링크 닫기' }));
    expect(await dialog.findByText(/공유를 끊었습니다/)).toBeInTheDocument();
    expect(dialog.queryByRole('textbox', address)).not.toBeInTheDocument();
    expect(dialog.getByRole('button', { name: '링크 만들기' })).toHaveFocus();
    expect(now.asked).toEqual(['GET', 'DELETE']);
  });

  it.each([
    ['연결 실패', () => HttpResponse.error()],
    ['서버 오류', () => refuse(500, 'COMMON500', '서버 에러')],
    ['까닭을 모르는 거절', () => refuse(403, 'COMMON403', '금지된 요청입니다.')],
  ])('끊은 결과를 모르면(%s) 끊었다고 하지 않고 지금 링크를 다시 읽는다', async (_name, answer) => {
    const now = serve(LINK);
    now.answer.DELETE = () => {
      now.link = null; // 서버에서는 끊겼다
      return answer();
    };
    const dialog = await openDialog();
    await userEvent.click(await dialog.findByRole('button', { name: '공유 끊기' }));
    await userEvent.click(dialog.getByRole('button', { name: '끊고 링크 닫기' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('끊었는지 확인하지 못했습니다');
    expect(await dialog.findByRole('button', { name: '링크 만들기' })).toBeInTheDocument();
    expect(now.asked).toEqual(['GET', 'DELETE', 'GET']);
    expect(dialog.queryByText(/공유를 끊었습니다/)).not.toBeInTheDocument();
  });

  it('공유할 수 없는 여행(TRIP409_2)이면 까닭을 알리고 여행을 다시 읽는다', async () => {
    const now = serve();
    const message = '예약이 확정됐고 끝난 지 7일이 지나지 않은 여행만 공유할 수 있습니다.';
    now.answer.POST = () => refuse(409, 'TRIP409_2', message);
    const dialog = await openDialog();
    const create = await dialog.findByRole('button', { name: '링크 만들기' });
    await userEvent.click(create);
    expect(await dialog.findByRole('alert')).toHaveTextContent(message);

    // 그사이 취소됐으면 다시 읽은 여행에는 공유가 없다
    now.detail = tripDetail({ summary: { status: 'CANCELLING' } });
    await userEvent.click(create);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', SHARE)).not.toBeInTheDocument();
  });

  it('지금 공유하고 있는지 확인하지 못하면 만들지도 끊지도 못하게 하고 다시 묻는다', async () => {
    const now = serve(LINK);
    now.answer.GET = () => refuse(500, 'COMMON500', '서버 에러');
    const dialog = await openDialog();
    const retry = await dialog.findByRole('button', { name: '다시 시도' }, { timeout: 3000 });
    for (const name of ['링크 만들기', '공유 끊기', '주소 복사']) {
      expect(dialog.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    now.answer = {};
    await userEvent.click(retry);
    expect(await dialog.findByRole('textbox', address)).toHaveValue(URL);
  });

  it('확인하는 중에 닫았다가 다시 열면 앞의 확인을 이어 쓰지 않고 지금 링크를 새로 묻는다', async () => {
    const now = serve(LINK);
    let late!: (response: Response) => void;
    now.answer.GET = () => new Promise<Response>((resolve) => (late = resolve));
    const first = await openDialog();
    await waitFor(() => expect(now.asked).toEqual(['GET']));
    await userEvent.click(first.getAllByRole('button', { name: '닫기' })[0]!);

    // 그사이 다른 기기에서 끊고 새로 만들었다
    now.answer = {};
    now.link = { ...LINK, token: `new-${TOKEN}` };
    await userEvent.click(screen.getByRole('button', SHARE));
    const again = within(await screen.findByRole('dialog', SHARE));
    late(HttpResponse.json(ok({ link: LINK })));
    expect(await again.findByRole('textbox', address)).toHaveValue(
      URL.replace(TOKEN, `new-${TOKEN}`),
    );
    expect(now.asked).toEqual(['GET', 'GET']);
  });

  it('다른 계정으로 바뀌면 앞 사람의 창과 주소를 치운다', async () => {
    serve(LINK);
    const dialog = await openDialog();
    await dialog.findByRole('textbox', address);
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it.each<TripStatus>(['UNDER_REVIEW', 'CANCELLING', 'CANCELLED', 'UNKNOWN'])(
    '%s 인 여행에는 버튼을 두지 않는다',
    async (status) => {
      const now = serve();
      now.detail = tripDetail({ summary: { status } });
      openPay('/trips/7');
      await screen.findByRole('heading', { name: '도쿄 3박 4일' });
      expect(screen.queryByRole('button', SHARE)).not.toBeInTheDocument();
    },
  );
});
