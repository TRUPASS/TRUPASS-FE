// 문서함(내 여행)과 예약 확정 메일(내 여행 · 결제 완료)
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/routes';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { TripMail } from '@/shared/api/tripDocuments';
import type { TripDetail } from '@/shared/api/trips';
import { queryKeys } from '@/shared/api/queries/keys';
import { MAIL_POLL_MS, MAIL_WATCH_MS } from '@/shared/api/queries/tripDocuments';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { openPay } from '@/test/payApp';
import { catchSavedFiles } from '@/test/savedFiles';
import { server } from '@/test/server';
import { SENT_MAIL, tripDetail, tripDocuments } from '@/test/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const EMAIL = 'traveler@example.com';
const ORDER = 'TP-20261222-0007';
const RESEND = '메일 다시 보내기';
const PENDING: TripMail = {
  status: 'PENDING',
  requestedAt: '2026-12-22T01:40:00Z',
  sentAt: null,
};
const REVIEW = tripDetail({ summary: { status: 'UNDER_REVIEW' } });

const fail = (status: number, code: string, message = '오류') =>
  HttpResponse.json(failure(code, message), { status });
const pdf = () => new HttpResponse('%PDF-1.4', { headers: { 'Content-Type': 'application/pdf' } });

/**
 * 7번 여행을 서버에 둔다. now 의 값을 바꾸면 다음 응답부터 달라진다.
 * documents 를 읽은 횟수와 메일을 보낸 횟수를 센다
 */
function serve(mail: TripMail | null = SENT_MAIL, detail: TripDetail = tripDetail()) {
  signInMock();
  const now = {
    detail,
    documents: () => HttpResponse.json(ok(tripDocuments(mail))) as Response,
    pdf: pdf as (type: string | null) => Response | Promise<Response>,
    mail: () => HttpResponse.json(ok(PENDING)) as Response | Promise<Response>,
    reads: 0,
    sends: 0,
  };
  server.use(
    http.get('*/checkouts/7', () =>
      HttpResponse.json(
        ok({
          checkoutId: 7,
          status: 'COMPLETED',
          totalAmount: 909_000,
          currency: 'KRW',
          failureCode: null,
          steps: [],
          createdAt: '2026-12-22T01:30:00Z',
          approvedAt: '2026-12-22T01:32:10Z',
          finishedAt: '2026-12-22T01:32:15Z',
        }),
      ),
    ),
    http.get('*/trips', () =>
      HttpResponse.json(ok({ upcoming: [now.detail.summary], past: [], cancelled: [] })),
    ),
    http.get('*/trips/7', () => HttpResponse.json(ok(now.detail))),
    http.get('*/trips/7/documents', () => {
      now.reads += 1;
      return now.documents();
    }),
    http.get('*/trips/7/documents/pdf', ({ request }) =>
      now.pdf(new URL(request.url).searchParams.get('type')),
    ),
    http.post('*/trips/7/documents/mail', () => {
      now.sends += 1;
      return now.mail();
    }),
    http.get('*/searches/5/versions/2/combination', () => fail(404, 'SEARCH404_1')),
  );
  return now;
}

/** 문서함이 있는 칸 */
const box = async () =>
  (await screen.findByRole('heading', { name: '문서함' })).closest('section')!;
const button = (name: string) => screen.findByRole('button', { name });
const COMPLETE = `${routes.complete}?checkoutId=7`;
const SCREENS = [
  ['내 여행', routes.trips],
  ['여행 한 건', '/trips/7'],
  ['결제 완료', COMPLETE],
] as const;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('문서함', () => {
  it('문서마다 서버가 준 이름과 찾는 번호를 보여 준다', async () => {
    serve();
    openPay(routes.trips);
    await screen.findByText('결제 영수증');
    const docs = await box();
    expect(docs).toHaveAttribute('id', 'docs');
    expect(docs).toHaveTextContent('3건');
    const rows = [...docs.querySelectorAll('.doc')].map((row) => row.textContent);
    expect(rows).toEqual([
      expect.stringContaining(`결제 영수증주문번호 ${ORDER}`),
      expect.stringContaining('항공 예약 확정서대한항공 예약번호 MRA-000417'),
      expect.stringContaining('숙소 예약 확정서우에노 스테이 인 예약번호 MRB-000417'),
    ]);
  });

  it('지난 여행에도 있고, 예약번호가 없으면 뺀다', async () => {
    serve(
      SENT_MAIL,
      tripDetail({
        summary: { phase: 'PAST', daysUntilDeparture: 0 },
        flight: { bookingNo: null },
        stay: { bookingNo: null },
      }),
    );
    openPay('/trips/7');
    expect(await button('항공 예약 확정서 PDF로 받기')).toBeInTheDocument();
    const docs = await box();
    expect(docs).toHaveTextContent(`주문번호 ${ORDER}`);
    expect(docs).not.toHaveTextContent(/예약번호|null/);
  });

  it('PDF 를 문서 하나씩, 모두 한 파일로 받아 서버와 같은 이름으로 저장한다', async () => {
    const asked: (string | null)[] = [];
    const now = serve();
    now.pdf = (type) => {
      asked.push(type);
      return pdf();
    };
    const { saved } = catchSavedFiles();
    const { client } = openPay(routes.trips);
    await userEvent.click(await button('항공 예약 확정서 PDF로 받기'));
    await waitFor(() => expect(saved).toHaveLength(1));
    await userEvent.click(await button('모든 문서 모두 PDF로 받기'));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(asked).toEqual(['FLIGHT', null]);
    expect(saved.map((s) => s.name)).toEqual([
      `trupass-${ORDER}-flight.pdf`,
      `trupass-${ORDER}.pdf`,
    ]);
    expect(await saved[0]!.file!.text()).toBe('%PDF-1.4');
    // 받은 파일을 쿼리 캐시에 남기지 않는다
    const kept = client.getQueryCache().getAll();
    expect(kept.some((q) => q.state.data instanceof Blob)).toBe(false);
    expect(client.getMutationCache().getAll()).toEqual([]);
  });

  it('받는 동안 그 버튼만 막고, 두 번 눌러도 한 번만 받는다', async () => {
    const now = serve();
    let give = () => {};
    let asked = 0;
    now.pdf = () => {
      asked += 1;
      return new Promise((resolve) => (give = () => resolve(pdf())));
    };
    const { saved } = catchSavedFiles();
    openPay(routes.trips);
    await userEvent.dblClick(await button('결제 영수증 PDF로 받기'));
    expect(await button('결제 영수증 받는 중')).toBeDisabled();
    expect(await button('숙소 예약 확정서 PDF로 받기')).toBeEnabled();
    expect(await button('모든 문서 모두 PDF로 받기')).toBeEnabled();
    await waitFor(() => expect(asked).toBe(1));
    give();
    expect(await button('결제 영수증 PDF로 받기')).toBeEnabled();
    expect(saved).toHaveLength(1);
    expect(asked).toBe(1);
  });

  it('PDF 를 받지 못하면 그 자리에서 알리고 다시 시도하게 한다', async () => {
    const now = serve();
    now.pdf = () => fail(500, 'COMMON500', '서버 에러');
    const { saved } = catchSavedFiles();
    openPay(routes.trips);
    await userEvent.click(await button('숙소 예약 확정서 PDF로 받기'));
    const row = (await screen.findByText('숙소 예약 확정서')).closest<HTMLElement>('.doc')!;
    expect(await within(row).findByRole('alert')).toHaveTextContent('PDF를 받지 못했습니다.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(saved).toEqual([]);

    now.pdf = pdf;
    await userEvent.click(await button('숙소 예약 확정서 다시 시도'));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['API 가 아직 없어도', () => fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.')],
    ['읽을 수 없는 응답이어도', () => HttpResponse.json(ok({ mail: null }))],
  ])('%s 일정과 결제 요약은 그대로 두고 문서함 칸에서만 다시 시도하게 한다', async (_, broken) => {
    const now = serve();
    const good = now.documents;
    now.documents = broken;
    openPay(routes.trips);
    const docs = await box();
    expect(await within(docs).findByRole('alert')).toHaveTextContent(
      '문서함을 불러오지 못했습니다.',
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('list', { name: '날짜별 일정' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '결제 요약' })).toBeInTheDocument();
    now.documents = good;
    await userEvent.click(within(docs).getByRole('button', { name: '다시 시도' }));
    expect(await within(docs).findByText('결제 영수증')).toBeInTheDocument();
  });

  it('확인 중인 예약이면 버튼을 두지 않고 받을 수 없다고 알린다', async () => {
    const now = serve(SENT_MAIL, REVIEW);
    openPay('/trips/7');
    const docs = await box();
    expect(docs).toHaveTextContent('확인이 끝날 때까지');
    expect(within(docs).queryByRole('button')).toBeNull();
    expect(docs).not.toHaveTextContent('보냈습니다');
    expect(now.reads).toBe(0);
  });

  it.each(SCREENS.slice(0, 2))(
    '%s: 문서가 비어 있으면 받을 수 없다고 알리고 여행을 다시 읽는다',
    async (_, path) => {
      const now = serve();
      now.documents = () => {
        now.detail = REVIEW; // 여행을 읽은 뒤 결제가 취소됐다
        return HttpResponse.json(ok({ documents: [], mail: SENT_MAIL }));
      };
      openPay(path);
      expect(await screen.findByText('확인 중')).toBeInTheDocument();
      const docs = await box();
      expect(docs).toHaveTextContent('확인이 끝날 때까지');
      expect(within(docs).queryByRole('button')).toBeNull();
    },
  );

  it.each(SCREENS)(
    '%s: 모르는 문서만 왔으면 확인 중이라고 하지 않고, 모두 받기와 메일은 그대로 둔다',
    async (_, path) => {
      const now = serve();
      now.documents = () =>
        HttpResponse.json(
          ok({ documents: [{ type: 'EXPERIENCE', title: '체험 확정서' }], mail: SENT_MAIL }),
        );
      openPay(path);
      expect(await button('모든 문서 모두 PDF로 받기')).toBeEnabled();
      expect(await button(RESEND)).toBeEnabled();
      expect(document.body).not.toHaveTextContent('확인이 끝날 때까지');
      expect(document.body).not.toHaveTextContent('체험 확정서');
    },
  );

  it.each(['pdf', 'mail'] as const)(
    '누르는 사이 확인 중으로 바뀌었으면(DOCUMENT409_1, %s) 확인 중 화면으로 바꾼다',
    async (what) => {
      const now = serve();
      const { saved } = catchSavedFiles();
      openPay(routes.trips);
      const target = await button(what === 'pdf' ? '결제 영수증 PDF로 받기' : RESEND);
      const held = () => fail(409, 'DOCUMENT409_1', '확인 중인 예약이라 문서를 받을 수 없습니다.');
      Object.assign(now, { detail: REVIEW, [what]: held });
      now.documents = () => HttpResponse.json(ok({ documents: [], mail: SENT_MAIL }));
      await userEvent.click(target);
      expect(await screen.findByText('확인 중')).toBeInTheDocument();
      const docs = await box();
      expect(docs).toHaveTextContent('확인이 끝날 때까지');
      expect(within(docs).queryByRole('button')).toBeNull();
      expect(saved).toEqual([]);
    },
  );

  it('받는 도중 다른 계정으로 바뀌면 앞 사람의 파일을 저장하지 않는다', async () => {
    const now = serve();
    let give = () => {};
    let asked = false;
    now.pdf = () => {
      asked = true;
      return new Promise((resolve) => (give = () => resolve(pdf())));
    };
    const { saved, urls } = catchSavedFiles();
    openPay(routes.trips);
    await userEvent.click(await button('결제 영수증 PDF로 받기'));
    await waitFor(() => expect(asked).toBe(true));
    // 다른 탭에서 바뀌었고, 이 탭에는 아직 알림이 오지 않았다
    signInMockElsewhere(
      { sub: 'other', email: 'other@example.com', name: '다른 사람' },
      { notify: false },
    );
    give();
    await screen.findByRole('button', { name: '결제 영수증 PDF로 받기' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(saved).toEqual([]);
    expect(urls.size).toBe(0);
  });

  it('다른 탭에서 계정이 바뀐 것을 이 탭이 아직 몰라도, 앞 사람의 메일을 보내지 않는다', async () => {
    const now = serve();
    openPay(routes.trips);
    const resend = await button(RESEND);
    signInMockElsewhere(
      { sub: 'other', email: 'other@example.com', name: '다른 사람' },
      { notify: false },
    );
    await userEvent.click(resend);
    expect(await screen.findByText(/other@example\.com 주소로/)).toBeInTheDocument();
    expect(now.sends).toBe(0);
  });

  it('메일을 보내는 도중 다른 계정으로 바뀌면 그 응답을 새 사람의 화면에 넣지 않는다', async () => {
    const now = serve();
    let give = () => {};
    now.mail = () =>
      new Promise((resolve) => (give = () => resolve(HttpResponse.json(ok(PENDING)))));
    const { client } = openPay(routes.trips);
    await userEvent.click(await button(RESEND));
    await waitFor(() => expect(now.sends).toBe(1));
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    expect(await screen.findByText(/other@example\.com 주소로/)).toBeInTheDocument();
    give();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(client.getQueryData(queryKeys.tripDocuments(7, false))).toEqual({
      ...tripDocuments(),
      held: false,
    });
    expect(screen.getByRole('button', { name: RESEND })).toBeEnabled();
  });
});

describe.each(SCREENS)('예약 확정 메일 (%s)', (_, path) => {
  const states: [string, TripMail | null, RegExp, string | null][] = [
    ['보낸 적이 없으면(null)', null, /보낸 적이 없습니다/, '메일로 받기'],
    ['SENT', SENT_MAIL, new RegExp(`${EMAIL} 주소로 2026.12.22 10:32에 보냈습니다`), RESEND],
    ['SIMULATED', { ...SENT_MAIL, status: 'SIMULATED', sentAt: null }, /보내지 않습니다/, null],
    ['FAILED', { ...SENT_MAIL, status: 'FAILED', sentAt: null }, /보내지 못했습니다/, RESEND],
    [
      '모르는 상태',
      { ...SENT_MAIL, status: 'BOUNCED' as 'UNKNOWN' },
      /메일 상태를 확인하지 못했습니다/,
      null,
    ],
  ];
  it.each(states)('%s', async (_state, mail, text, action) => {
    serve(mail);
    openPay(path);
    expect(await screen.findByText(text)).toBeInTheDocument();
    const mailButton = screen.queryByRole('button', { name: /메일/ });
    if (action === null) expect(mailButton).toBeNull();
    else {
      expect(mailButton).toHaveAccessibleName(action);
      expect(mailButton).toBeEnabled();
    }
    // 어느 상태에서도 PDF 는 받을 수 있고, 도착했다거나 문서마다 보냈다고 쓰지 않는다
    expect(await button('모든 문서 모두 PDF로 받기')).toBeEnabled();
    expect(document.body).not.toHaveTextContent(/도착했습니다|3건 발송|발송 완료/);
    if (mail?.status === 'SENT') expect(document.body).toHaveTextContent('스팸함을 확인');
    else expect(document.body).not.toHaveTextContent('에 보냈습니다');
  });

  it('PENDING 이면 다시 보내기를 막고, 5초마다 다시 읽어 결과가 나오면 바꾼다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = serve(PENDING);
    openPay(path);
    expect(await screen.findByText(/보내는 중입니다/)).toBeInTheDocument();
    expect(await button(RESEND)).toBeDisabled();
    expect(now.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(MAIL_POLL_MS);
    await waitFor(() => expect(now.reads).toBe(2));

    now.documents = () => HttpResponse.json(ok(tripDocuments()));
    await vi.advanceTimersByTimeAsync(MAIL_POLL_MS);
    expect(await screen.findByText(/10:32에 보냈습니다/)).toBeInTheDocument();
    expect(await button(RESEND)).toBeEnabled();
    const { reads } = now;
    await vi.advanceTimersByTimeAsync(4 * MAIL_POLL_MS);
    expect(now.reads).toBe(reads); // 결과가 나왔으면 더 읽지 않는다
  });

  it('1분이 지나도 PENDING 이면 다시 읽기를 멈추고 시간이 걸리고 있다고 알린다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = serve(PENDING);
    openPay(path);
    await screen.findByText(/보내는 중입니다/);
    expect(screen.queryByText(/시간이 걸리고 있습니다/)).toBeNull();
    await vi.advanceTimersByTimeAsync(MAIL_WATCH_MS + 1000);
    expect(await screen.findByText(/시간이 걸리고 있습니다/)).toBeInTheDocument();
    expect(await button(RESEND)).toBeDisabled();
    const { reads } = now;
    expect(reads).toBeGreaterThan(5);
    await vi.advanceTimersByTimeAsync(4 * MAIL_POLL_MS);
    expect(now.reads).toBe(reads);
  });

  it('화면을 떠나면 다시 읽지 않는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = serve(PENDING);
    const { unmount } = openPay(path);
    await screen.findByText(/보내는 중입니다/);
    unmount();
    const { reads } = now;
    await vi.advanceTimersByTimeAsync(4 * MAIL_POLL_MS);
    expect(now.reads).toBe(reads);
  });

  it('다시 보내기는 두 번 눌러도 한 번만 보내고, 응답의 상태로 바꾼 뒤 다시 읽는다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const now = serve();
    openPay(path);
    const again = await button(RESEND);
    now.documents = () => HttpResponse.json(ok(tripDocuments(PENDING)));
    await user.dblClick(again);
    expect(await screen.findByText(/보내는 중입니다/)).toBeInTheDocument();
    expect(await button(RESEND)).toBeDisabled();
    expect(now.sends).toBe(1);

    const sentAt = '2026-12-22T01:41:00Z';
    now.documents = () =>
      HttpResponse.json(ok(tripDocuments({ ...PENDING, status: 'SENT', sentAt })));
    await vi.advanceTimersByTimeAsync(MAIL_POLL_MS);
    expect(await screen.findByText(/2026\.12\.22 10:41에 보냈습니다/)).toBeInTheDocument();
    expect(now.sends).toBe(1);
  });

  it('하루 5번을 넘으면(DOCUMENT429_1) 서버의 문장과 PDF 안내를 보여 준다', async () => {
    const now = serve();
    now.mail = () => fail(429, 'DOCUMENT429_1', '메일은 하루에 5번까지 다시 보낼 수 있습니다.');
    openPay(path);
    await userEvent.click(await button(RESEND));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('메일은 하루에 5번까지 다시 보낼 수 있습니다.');
    expect(alert).toHaveTextContent('PDF로 받을 수 있습니다');
    expect(screen.getByText(/10:32에 보냈습니다/)).toBeInTheDocument();
  });

  it('답을 받지 못했으면 문서함을 다시 읽어 실제로 들어갔는지 본다', async () => {
    const now = serve();
    now.mail = () => HttpResponse.error();
    openPay(path);
    const again = await button(RESEND);
    await userEvent.click(again);
    expect(await screen.findByRole('alert')).toHaveTextContent('메일을 다시 보내지 못했습니다.');
    await waitFor(() => expect(now.reads).toBe(2));

    // 이번에는 답을 받지 못했지만 서버에는 들어갔다. 보내는 중으로 바뀌고 지난 이유는 사라진다
    now.documents = () => HttpResponse.json(ok(tripDocuments(PENDING)));
    await userEvent.click(await button(RESEND));
    expect(await screen.findByText(/보내는 중입니다/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('결제 완료의 메일 칸', () => {
  it('모두 PDF로 받기는 주문번호로 이름을 붙인다', async () => {
    serve();
    const { saved } = catchSavedFiles();
    openPay(COMPLETE);
    await userEvent.click(await button('모든 문서 모두 PDF로 받기'));
    await waitFor(() => expect(saved.map((s) => s.name)).toEqual([`trupass-${ORDER}.pdf`]));
  });

  it('문서 조회가 실패해도 결제 완료와 예약 내역은 그대로 보여 준다', async () => {
    const now = serve();
    now.documents = () => fail(404, 'COMMON404');
    openPay(COMPLETE);
    expect(await screen.findByRole('alert')).toHaveTextContent('메일 상태를 불러오지 못했습니다.');
    expect(screen.getByText('결제가 완료되었습니다')).toBeInTheDocument();
    expect(screen.getByText(/모두 확정되었습니다/)).toBeInTheDocument();
    expect(screen.getByText('예약번호 MRA-000417')).toBeInTheDocument();
  });

  it('메일을 지켜보는 사이 확인 중으로 바뀌면 그 여행으로 보낸다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = serve(PENDING);
    const { router } = openPay(COMPLETE);
    await screen.findByText(/보내는 중입니다/);
    now.detail = REVIEW;
    now.documents = () => HttpResponse.json(ok({ documents: [], mail: PENDING }));
    await vi.advanceTimersByTimeAsync(MAIL_POLL_MS);
    expect(await screen.findByText(/운영자가 이 여행을 확인하고 있습니다/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trips/7');
  });
});
