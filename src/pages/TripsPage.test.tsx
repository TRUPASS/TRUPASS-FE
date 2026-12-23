import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { routes } from '@/app/routes';
import { failure, ok } from '@/mocks/fixtures/auth';
import { queryKeys } from '@/shared/api/queries/keys';
import type { TripDetail } from '@/shared/api/trips';
import { formatKrw } from '@/shared/lib/format';
import { signInMock } from '@/test/mockSession';
import { openPay } from '@/test/payApp';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';
import { tripDetail, tripDocuments } from '@/test/trips';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

/** 이 여행들이 내 여행에 있는 것으로 한다. detail 을 주면 상세 응답을 바꾼다 */
function serve(upcoming: TripDetail[], past: TripDetail[] = [], cancelled: TripDetail[] = []) {
  signInMock();
  server.use(
    http.get('*/trips', () =>
      HttpResponse.json(
        ok({
          upcoming: upcoming.map((t) => t.summary),
          past: past.map((t) => t.summary),
          cancelled: cancelled.map((t) => t.summary),
        }),
      ),
    ),
    http.get('*/trips/:tripId', ({ params }) => {
      const found = [...upcoming, ...past, ...cancelled].find(
        (t) => String(t.summary.tripId) === params.tripId,
      );
      return found
        ? HttpResponse.json(ok(found))
        : HttpResponse.json(failure('TRIP404_1', '여행을 찾을 수 없습니다.'), { status: 404 });
    }),
    http.get('*/trips/:tripId/documents', () => HttpResponse.json(ok(tripDocuments()))),
  );
  pickedStay(upcoming[0]?.stay.hotelName ?? '');
}
/** 검색에서 지금 고른 숙소 */
const pickedStay = (hotelName: string) =>
  server.use(
    http.get('*/searches/5/versions/2/combination', () =>
      HttpResponse.json(ok({ stay: { hotelName } })),
    ),
  );
const noTrip = () =>
  server.use(
    http.get('*/trips/7', () => HttpResponse.json(failure('COMMON404', '없음'), { status: 404 })),
  );
const MINUTE_AGO = { updatedAt: Date.now() - 60_000 };
const schedule = () => screen.findByRole('list', { name: '날짜별 일정' });
/** 일정의 날짜별 칸. 그 안의 일정 한 줄도 목록이라 바로 아래 칸만 센다 */
const dayList = async () => [...(await schedule()).children] as HTMLElement[];

/** 예시 화면의 값(주문번호 · 예약번호 · 이메일 · 문서별 발송 시각)과 서버에 없는 것(체크인 시각 · 할부)을 적지 않는다 */
const noSample = () =>
  expect(document.body).not.toHaveTextContent(
    /TP-20261110|7K2M9Q|2093115512|user@example\.com|14:09|e-티켓|15:00|11:00까지|일시불|활동/,
  );
/** 보여 줄 여행이 없으면 문서함도 없다 */
const noDocs = () => expect(document.body).not.toHaveTextContent(/문서함|PDF|영수증|확정서|메일/);

describe('내 여행', () => {
  it('예약 취소가 생기기 전의 서버라 취소한 여행 칸이 없어도 나머지 여행을 보여 준다', async () => {
    const trip = tripDetail();
    serve([trip]);
    server.use(
      http.get('*/trips', () => HttpResponse.json(ok({ upcoming: [trip.summary], past: [] }))),
    );
    openPay(routes.trips);
    expect(await dayList()).toHaveLength(3);
    expect(screen.queryByText('취소한 여행')).toBeNull();
  });

  it('첫 번째 다가오는 여행은 일정과 결제 요약까지 보여 준다', async () => {
    serve([tripDetail()]);
    openPay(routes.trips);

    const days = await dayList();
    expect(days).toHaveLength(3);
    expect(days[0]).toHaveTextContent('01.10 (일)');
    // 항공 시각은 공항 현지 시각 그대로다
    expect(days[0]).toHaveTextContent('09:05 → 11:30');
    expect(days[0]).toHaveTextContent('인천 (ICN) → 나리타 (NRT)');
    expect(days[0]).toHaveTextContent('대한항공 KE 703, 이코노미, 2시간 25분');
    expect(days[0]).toHaveTextContent('예약번호 MRA-000417');
    expect(days[0]).toHaveTextContent('우에노 스테이 인');
    expect(days[0]).toHaveTextContent('스탠다드 더블, 조식 불포함');
    expect(days[1]).toHaveTextContent('01.11 (월) ~ 01.12 (화)');
    expect(days[1]).toHaveTextContent('자유 일정');
    expect(days[2]).toHaveTextContent('체크아웃');
    expect(days[2]).toHaveTextContent('18:20 → 21:05');

    expect(screen.getByText('예약 확정')).toBeInTheDocument();
    expect(screen.getByText('출발까지 19일')).toBeInTheDocument();
    expect(screen.getByText('2027.01.10 (일) ~ 01.13 (수)')).toBeInTheDocument();
    const pay = screen.getByRole('heading', { name: '결제 요약' }).closest('section')!;
    expect(pay).toHaveTextContent(formatKrw(909_000));
    expect(pay).toHaveTextContent(formatKrw(596_400));
    expect(pay).toHaveTextContent('목업카드 ···· 4821');
    expect(pay).toHaveTextContent('TP-20261222-0007');
    expect(screen.getByText(/아직 다녀온 여행이 없습니다/)).toBeInTheDocument();
    expect(await screen.findByText('숙소 예약 확정서')).toBeInTheDocument();
    noSample();
  });

  it('여러 건이면 첫 여행만 펼치고 나머지는 한 줄로 요약한다. 누르면 그 여행으로 간다', async () => {
    const second = tripDetail({
      summary: { tripId: 8, title: '오사카 2박 3일', totalAmount: 500_000 },
    });
    const old = tripDetail({
      summary: { tripId: 3, title: '후쿠오카 1박 2일', phase: 'PAST', daysUntilDeparture: 0 },
    });
    serve([tripDetail(), second], [old]);
    const { router } = openPay(routes.trips);
    await schedule();
    expect(screen.getByText('다가오는 여행 2건')).toBeInTheDocument();
    expect(screen.getAllByRole('list', { name: '날짜별 일정' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /후쿠오카 1박 2일/ })).toHaveAttribute(
      'href',
      '/trips/3',
    );
    const row = screen.getByRole('link', { name: /오사카 2박 3일/ });
    expect(row).toHaveTextContent(formatKrw(500_000));

    await userEvent.click(row);
    expect(await screen.findByRole('heading', { name: '오사카 2박 3일' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trips/8');
    expect(await schedule()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '내 여행 목록' })).toHaveAttribute('href', '/trips');
  });

  it('지난 여행만 있으면 다가오는 여행이 없다고 알리고 결제 요약은 두지 않는다', async () => {
    const old = tripDetail({ summary: { phase: 'PAST', daysUntilDeparture: 0 } });
    serve([], [old]);
    openPay(routes.trips);
    expect(await screen.findByText('다가오는 여행이 없습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /도쿄 3박 4일/ })).not.toHaveTextContent('출발까지');
    expect(screen.queryByRole('heading', { name: '결제 요약' })).toBeNull();
    noDocs();
  });

  it('하나도 없으면 빈 화면 안내와 새 검색을 보여 준다', async () => {
    serve([]);
    openPay(routes.trips);
    expect(await screen.findByText('아직 예약한 여행이 없습니다.')).toBeInTheDocument();
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: '새 검색' })).toHaveAttribute('href', routes.search);
    expect(screen.queryByRole('heading', { name: '지난 여행' })).toBeNull();
    noSample();
    noDocs();
  });

  it('편도면 오는 편 없이 체크아웃 날까지 보여 준다', async () => {
    const oneWay = tripDetail({ flight: { inbound: null } });
    oneWay.schedule[2]!.items = ['CHECK_OUT'];
    serve([oneWay]);
    openPay(routes.trips);
    const days = await dayList();
    expect(days[2]).toHaveTextContent('체크아웃');
    expect(days[2]).not.toHaveTextContent('→');
  });

  it('1박이라 자유 일정이 없으면 추천 장소는 체크인 줄에 둔다', async () => {
    const short = tripDetail({ stay: { nights: 1 } });
    short.schedule = short.schedule.filter((day) => !day.items.includes('FREE'));
    serve([short]);
    openPay(routes.trips);
    const days = await dayList();
    expect(
      await within(days[0]!).findByRole('link', { name: '추천 장소 9곳 보기' }),
    ).toBeInTheDocument();
  });

  it('추천 장소가 있으면 몇 곳인지 적고, 0곳이면 찾으러 가게 한다', async () => {
    serve([tripDetail()]);
    const first = openPay(routes.trips);
    const link = await screen.findByRole('link', { name: '추천 장소 9곳 보기' });
    expect(link).toHaveAttribute('href', '/places?searchId=5&versionNo=2');
    first.unmount();

    serve([tripDetail({ places: { count: 0 } })]);
    openPay(routes.trips);
    expect(await screen.findByRole('link', { name: '추천 장소 찾기' })).toHaveAttribute(
      'href',
      '/places?searchId=5&versionNo=2',
    );
  });

  it('예약한 뒤 검색에서 다른 숙소로 바꿨으면 그 숙소의 추천 장소로 보내지 않는다', async () => {
    serve([tripDetail()]);
    pickedStay('신주쿠 그랜드 호텔');
    openPay(routes.trips);
    expect(await screen.findByText(/다른 숙소로 바꿔/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /추천 장소/ })).toBeNull();
  });

  it('지금 고른 숙소를 확인하지 못했으면 추천 장소로 보내지 않고 그렇게 알린다', async () => {
    serve([tripDetail()]);
    server.use(
      http.get('*/searches/5/versions/2/combination', () =>
        HttpResponse.json(failure('SEARCH404_1', '없음'), { status: 404 }),
      ),
    );
    openPay(routes.trips);
    expect(await screen.findByText('추천 장소를 확인하지 못했습니다')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /추천 장소/ })).toBeNull();
  });

  it('받아 둔 조합이 예약한 숙소여도 새로 확인하지 못했거나 바뀌었으면 보내지 않는다', async () => {
    // 앱처럼 조합을 30초 동안 새것으로 본다
    const cached = () => {
      const client = newQueryClient();
      client.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
      client.setQueryData(queryKeys.combination(5, 2), { stay: { hotelName: '우에노 스테이 인' } });
      return client;
    };
    serve([tripDetail()]);
    server.use(
      http.get('*/searches/5/versions/2/combination', () =>
        HttpResponse.json(failure('SEARCH404_1', '없음'), { status: 404 }),
      ),
    );
    const { unmount } = openPay(routes.trips, cached());
    expect(await screen.findByText('추천 장소를 확인하지 못했습니다')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /추천 장소/ })).toBeNull();
    unmount();

    // 다른 탭에서 숙소를 바꿨다
    pickedStay('신주쿠 그랜드 호텔');
    openPay(routes.trips, cached());
    expect(await screen.findByText(/다른 숙소로 바꿔/)).toBeInTheDocument();
  });

  it('결제가 취소돼 확인 중이면 예약 확정이라고 적지 않고 그렇게 알린다', async () => {
    serve([tripDetail({ summary: { status: 'UNDER_REVIEW' } })]);
    server.use(
      http.get('*/checkouts/7', () =>
        HttpResponse.json(
          ok({
            checkoutId: 7,
            status: 'NEEDS_MANUAL_REVIEW',
            totalAmount: 909_000,
            currency: 'KRW',
            failureCode: 'CHECKOUT409_6',
            steps: [],
            createdAt: '2026-12-22T01:30:00Z',
            approvedAt: '2026-12-22T01:32:10Z',
            finishedAt: '2026-12-22T01:32:15Z',
            cancellation: null,
          }),
        ),
      ),
    );
    openPay(routes.trips);
    await schedule();
    expect(screen.getByText('확인 중')).toBeInTheDocument();
    expect(
      await screen.findByText(/결제가 취소되어 운영자가 확인하고 있습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
  });

  it('없는 값(예약번호 · 공항 이름 · 객실 · 결제 시각)은 비워 두고, 다른 날 도착과 경유는 적는다', async () => {
    const bare = tripDetail({
      flight: { bookingNo: null },
      stay: { bookingNo: null, roomType: null, address: null },
      payment: { paidAt: null },
    });
    Object.assign(bare.flight.outbound, {
      flightNo: null,
      originName: null,
      destinationName: null,
      durationMinutes: null,
      stops: 1,
      departingAt: '2027-01-10T23:40:00',
      arrivingAt: '2027-01-11T06:10:00',
    });
    serve([bare]);
    openPay(routes.trips);
    const day = (await dayList())[0]!;
    expect(day).toHaveTextContent('23:40 → 06:10');
    expect(day).toHaveTextContent('ICN → NRT');
    expect(day).toHaveTextContent('대한항공, 이코노미, 경유 1회, 01.11 (월) 도착');
    expect(document.body).not.toHaveTextContent(/예약번호|결제 일시|null|undefined/);
  });

  it('목록을 불러오지 못하면(내 여행 API 없음) 안내와 다시 시도를 보여 주고, 예시로 채우지 않는다', async () => {
    serve([tripDetail()]);
    server.use(
      http.get(
        '*/trips',
        () =>
          HttpResponse.json(failure('COMMON404', '요청한 리소스를 찾을 수 없습니다.'), {
            status: 404,
          }),
        { once: true },
      ),
    );
    openPay(routes.trips);
    expect(await screen.findByRole('alert')).toHaveTextContent('내 여행을 불러오지 못했습니다.');
    noSample();
    noDocs();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await schedule()).toBeInTheDocument();
  });

  it('첫 여행의 상세만 실패하면 요약은 그대로 두고 일정 칸에서 다시 시도하게 한다', async () => {
    serve([tripDetail()]);
    server.use(
      http.get(
        '*/trips/:tripId',
        () => HttpResponse.json(failure('TRIP404_1', '여행을 찾을 수 없습니다.'), { status: 404 }),
        { once: true },
      ),
    );
    openPay(routes.trips);
    expect(await screen.findByRole('alert')).toHaveTextContent('여행 일정을 불러오지 못했습니다.');
    expect(screen.getByRole('heading', { name: '도쿄 3박 4일' })).toBeInTheDocument();
    expect(screen.getByText('TP-20261222-0007')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await schedule()).toBeInTheDocument();
  });

  it('받아 둔 일정이 있는데 다시 읽지 못하면 그대로 보여 주되 최신이 아니라고 알린다', async () => {
    serve([tripDetail()]);
    server.use(
      http.get('*/trips/7', () => HttpResponse.json(failure('COMMON404', '없음'), { status: 404 })),
    );
    const client = newQueryClient();
    client.setQueryData(queryKeys.trip(7), tripDetail(), { updatedAt: Date.now() - 60_000 });
    openPay(routes.trips, client);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '최신 일정을 불러오지 못해 앞서 받은 일정을 보여 줍니다.',
    );
    expect(await schedule()).toBeInTheDocument();
  });

  it('목록과 상세 가운데 한쪽이라도 확인 중이면 확인 중으로 본다', async () => {
    const review = tripDetail({ summary: { status: 'UNDER_REVIEW' } });
    // 목록을 받은 뒤 결제가 취소됐다
    serve([tripDetail()]);
    server.use(http.get('*/trips/7', () => HttpResponse.json(ok(review))));
    const { unmount } = openPay(routes.trips);
    expect(await screen.findByText('확인 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
    unmount();

    // 앞서 받아 둔 상세는 확정이지만 새로 받은 목록은 확인 중이다
    serve([review]);
    server.use(
      http.get('*/trips/7', () => HttpResponse.json(failure('COMMON404', '없음'), { status: 404 })),
    );
    const client = newQueryClient();
    client.setQueryData(queryKeys.trip(7), tripDetail(), { updatedAt: Date.now() - 60_000 });
    openPay(routes.trips, client);
    expect(await screen.findByText('확인 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
  });

  it('취소 전에 만든 상세가 늦게 도착해도 목록의 확인 중을 확정으로 덮지 않는다', async () => {
    serve([tripDetail({ summary: { status: 'UNDER_REVIEW' } })]);
    // 목록을 받은 뒤에야 상세를 묻는다: 상세가 늘 나중에 도착한다
    server.use(http.get('*/trips/7', () => HttpResponse.json(ok(tripDetail()))));
    openPay(routes.trips);
    expect(await schedule()).toBeInTheDocument();
    expect(screen.getByText('확인 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
  });

  it('한 줄로 요약한 여행도 상세에서 확인 중으로 받았으면 그렇게 적는다', async () => {
    const second = { tripId: 8, title: '오사카 2박 3일' };
    serve([tripDetail(), tripDetail({ summary: second })]);
    const client = newQueryClient();
    client.setQueryData(
      queryKeys.trip(8),
      tripDetail({ summary: { ...second, status: 'UNDER_REVIEW' } }),
      MINUTE_AGO,
    );
    openPay(routes.trips, client);
    expect(await screen.findByRole('link', { name: /오사카 2박 3일/ })).toHaveTextContent(
      '확인 중',
    );
  });

  it('금액을 읽을 수 없는 여행이 섞여 있으면 빠뜨리지 않고 불러오지 못했다고 알린다', async () => {
    const broken = tripDetail({ summary: { totalAmount: -1 } });
    serve([tripDetail(), broken]);
    openPay(routes.trips);
    expect(await screen.findByRole('alert')).toHaveTextContent('내 여행을 불러오지 못했습니다.');
  });
});

describe('여행 한 건 (/trips/:tripId)', () => {
  it.each(['/trips/99', '/trips/abc', '/trips/0'])(
    '%s 처럼 없는 여행이면 그렇게 알린다',
    async (path) => {
      serve([tripDetail()]);
      openPay(path);
      expect(await screen.findByRole('alert')).toHaveTextContent('여행을 찾을 수 없습니다.');
      expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
      expect(screen.getByRole('link', { name: '내 여행 목록' })).toBeInTheDocument();
    },
  );

  it('조회가 실패하면 없는 여행이라고 하지 않고 다시 시도하게 한다', async () => {
    serve([tripDetail()]);
    let failing = true;
    server.use(
      http.get('*/trips/7', () =>
        failing
          ? HttpResponse.json(failure('COMMON500', '오류'), { status: 500 })
          : HttpResponse.json(ok(tripDetail())),
      ),
    );
    openPay('/trips/7');
    const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
    expect(alert).toHaveTextContent('여행 일정을 불러오지 못했습니다.');
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await schedule()).toBeInTheDocument();
  });

  it('목록에서 확인 중으로 받은 여행은 옛 상세가 확정이어도 확인 중으로 적는다', async () => {
    serve([]);
    noTrip();
    const client = newQueryClient();
    client.setQueryData(queryKeys.trip(7), tripDetail(), MINUTE_AGO);
    client.setQueryData(queryKeys.tripList, {
      upcoming: [tripDetail({ summary: { status: 'UNDER_REVIEW' } }).summary],
      past: [],
      cancelled: [],
    });
    openPay('/trips/7', client);
    expect(await screen.findByRole('alert')).toHaveTextContent('최신 내용을 불러오지 못해');
    expect(screen.getByText('확인 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
  });

  it('로그인하지 않았으면 이 여행을 돌아올 곳으로 붙여 로그인으로 보낸다', async () => {
    const { router } = openPay('/trips/7');
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.login));
    expect(router.state.location.search).toBe('?returnTo=%2Ftrips%2F7');
  });
});
