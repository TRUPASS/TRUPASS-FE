import { startAuthentication } from '@simplewebauthn/browser';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { routes } from '@/app/routes';
import { mockDb } from '@/mocks/db';
import { failure } from '@/mocks/fixtures/auth';
import { STEP_MS, type CancelScenario } from '@/mocks/fixtures/checkout';
import { combinationOf } from '@/mocks/fixtures/search';
import { tripOf } from '@/mocks/fixtures/trips';
import { seoulDate } from '@/shared/lib/seoulDate';
import { ceremonyError, installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMockElsewhere } from '@/test/mockSession';
import { openPay, readyToPay } from '@/test/payApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');

let passkey: FakePasskey;
beforeEach(() => {
  passkey = installFakePasskey();
});

const DAY = 86_400_000;
const WAIT = { timeout: 5000 };

/** 예약이 끝난 1번 여행. start 를 주면 그날(오늘부터 며칠 뒤) 떠난다 */
function booked({ start, scenario }: { start?: number; scenario?: CancelScenario } = {}) {
  const { user } = readyToPay();
  const now = Date.now();
  const search = mockDb.findSearch(1, 1)!;
  const card = { cardCompany: '목업카드', cardLast4: '4821' };
  const trip = tripOf(search, combinationOf(search, now)!, card, now);
  if (start !== undefined) {
    const { outbound } = trip.flight;
    outbound.departingAt = seoulDate(now + start * DAY) + outbound.departingAt.slice(10);
  }
  const item = { searchedAmount: 0 };
  mockDb.addCheckout({
    userId: user.userId,
    searchId: 1,
    versionNo: 1,
    orderName: '대한항공 항공권 · 우에노 스테이 인 3박',
    items: [
      { ...item, merchantId: 'A', category: 'FLIGHT', title: '대한항공 KE 703', amount: 500_005 },
      { ...item, merchantId: 'B', category: 'STAY', title: '우에노 스테이 인', amount: 300_000 },
    ],
    totalAmount: 800_005,
    currency: 'KRW',
    mandateId: 1,
    paymentMethodId: 1,
    trip,
    createdAt: now - 60 * STEP_MS,
    expiresAt: now,
    approvedAt: now - 59 * STEP_MS,
    cancelScenario: scenario,
  });
  return user;
}

/** 취소를 보낸 요청의 본문과 재확인 토큰 */
function recordCancels() {
  const calls: { token: string | null; body: Promise<string> }[] = [];
  const listen = ({ request }: { request: Request }) => {
    if (request.method !== 'POST' || !request.url.includes('/cancellation')) return;
    calls.push({
      token: request.headers.get('X-Step-Up-Token'),
      body: request.clone().text(),
    });
  };
  server.events.on('request:start', listen);
  onTestFinished(() => server.events.removeListener('request:start', listen));
  return calls;
}

/** 오래 걸리던(cancelSlow) 취소를 끝낸다. 취소하는 중의 화면을 보는 동안 저절로 끝나지 않게, 끝나는 때를 테스트가 정한다 */
function endCancel() {
  const cancellation = mockDb.findCheckout(1)!.cancellation!;
  mockDb.updateCheckout(1, { cancellation: { ...cancellation, requestedAt: Date.now() - DAY } });
}

const OPEN = '예약 취소';
const CONFIRM = '패스키로 예약 취소';
const dialog = () => screen.findByRole('dialog', { name: '예약 취소' });
/** 취소 창을 열고 견적까지 받는다 */
async function quoted(path = '/trips/1') {
  const opened = openPay(path);
  await userEvent.click(await screen.findByRole('button', { name: OPEN }));
  await waitFor(() => expect(screen.getByRole('button', { name: CONFIRM })).toBeEnabled());
  return opened;
}
const confirm = () => userEvent.click(screen.getByRole('button', { name: CONFIRM }));
const status = () => screen.findByRole('status', { name: '예약 취소 상태' }, WAIT);

describe('예약 취소', () => {
  it('항목마다 결제 금액 · 수수료 · 돌려받을 금액을 보여 주고, 확인한 금액으로 취소한 뒤 결과를 보여 준다', async () => {
    booked({ scenario: 'cancelSlow' });
    const calls = recordCancels();
    await quoted();
    const rows = within(await dialog()).getAllByRole('row');
    expect(rows[1]).toHaveTextContent(/대한항공 KE 703.*500,005.*50,000.*450,005/);
    expect(rows[2]).toHaveTextContent(/우에노 스테이 인.*300,000.*30,000.*270,000/);
    expect(await dialog()).toHaveTextContent(/돌려받을 금액.*720,005/);
    // 아직 아무것도 보내지 않았다
    expect(calls).toHaveLength(0);

    await confirm();
    expect(await screen.findByText('예약을 취소하고 있습니다')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(async () => expect(await status()).toHaveFocus());
    expect(await status()).toHaveTextContent(/이 화면을 닫아도 취소는 계속됩니다/);
    // 취소하는 동안에는 확정이라고 쓰지 않고, 문서도 다시 취소하는 것도 막는다
    expect(await screen.findByText('취소하는 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
    expect(screen.getByText(/취소하는 중이라 지금은 문서를/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
    expect(calls).toHaveLength(1);
    expect(JSON.parse(await calls[0]!.body)).toEqual({ refundAmount: 720_005 });
    expect(calls[0]!.token).toMatch(/^[\w-]{43}$/);
    expect(passkey.asserted).toBe(1);

    endCancel();
    expect(await screen.findByText('예약을 취소했습니다.', {}, WAIT)).toBeInTheDocument();
    const done = await status();
    await waitFor(() => expect(done).toHaveTextContent(/취소 수수료.*80,000/));
    expect(done).toHaveTextContent(/환불 금액.*720,005/);
    expect(done).toHaveTextContent('카드사에 따라 며칠 걸릴 수 있습니다');
    expect(screen.getByText('취소됨')).toBeInTheDocument();
    // 문서함에는 환불 내역이 적힌 영수증과 취소 메일만 남는다
    expect(await screen.findByText('예약 취소 메일')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^결제 영수증/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /확정서|모두 PDF/ })).toBeNull();
  }, 15_000);

  it('내 여행을 아직 다시 읽지 못했어도, 취소를 시작했으면 확정이라고 적지 않고 문서를 막는다', async () => {
    booked({ scenario: 'cancelSlow' });
    await quoted();
    expect(screen.getByText('예약 확정')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^결제 영수증/ })).toBeInTheDocument();
    server.use(
      http.get('*/trips', () => delay('infinite')),
      http.get('*/trips/1', () => delay('infinite')),
    );
    await confirm();
    expect(await screen.findByText('예약을 취소하고 있습니다')).toBeInTheDocument();
    expect(screen.getByText('취소하는 중')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
    expect(screen.getByText(/취소하는 중이라 지금은 문서를/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^결제 영수증/ })).toBeNull();
  });

  it('취소하는 중이라고 들은 뒤 조회가 실패해도, 확정으로 되돌리지 않고 다시 확인하는 중이라고 적는다', async () => {
    booked({ scenario: 'cancelSlow' });
    await quoted();
    server.use(
      http.get('*/trips', () => delay('infinite')),
      http.get('*/trips/1', () => delay('infinite')),
      http.get('*/checkouts/1', () => HttpResponse.error()),
    );
    await confirm();
    expect(await screen.findByText(/지금 상태를 불러오지 못해/, {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText('예약을 취소하고 있습니다')).toBeInTheDocument();
    expect(screen.queryByText('예약 확정')).toBeNull();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
    expect(screen.queryByRole('button', { name: /^결제 영수증/ })).toBeNull();
  });

  it('취소가 끝나면 취소하기 전의 확정서와 메일을 보여 주지 않고, 문서함을 새로 읽는다', async () => {
    booked({ scenario: 'cancelSlow' });
    let broken = false;
    server.use(http.get('*/trips/1/documents', () => (broken ? HttpResponse.error() : undefined)));
    await quoted();
    expect(await screen.findByRole('button', { name: /^항공 예약 확정서/ })).toBeInTheDocument();
    expect(screen.getByText('예약 확정 메일')).toBeInTheDocument();
    broken = true;
    await confirm();
    await screen.findByText('예약을 취소하고 있습니다');
    // 내 여행은 다시 읽지 못하고 주문만 취소됐다고 답한다
    server.use(
      http.get('*/trips', () => delay('infinite')),
      http.get('*/trips/1', () => delay('infinite')),
    );
    endCancel();
    expect(await screen.findByText('예약을 취소했습니다.', {}, WAIT)).toBeInTheDocument();
    expect(await screen.findByText('문서함을 불러오지 못했습니다.', {}, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /확정서|모두 PDF/ })).toBeNull();
    expect(screen.queryByText(/예약 (확정|취소) 메일/)).toBeNull();
    broken = false;
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('예약 취소 메일')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^결제 영수증/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /확정서|모두 PDF/ })).toBeNull();
  }, 15_000);

  it('취소 요청의 답을 기다리다 다른 화면으로 갔으면 답이 와도 데려오지 않는다', async () => {
    booked();
    const { router } = await quoted();
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.post('*/checkouts/1/cancellation', async () => {
        await waiting;
        return undefined;
      }),
    );
    const calls = recordCancels();
    await confirm();
    await waitFor(() => expect(calls).toHaveLength(1));
    await router.navigate(routes.trips);
    await screen.findByText('지난 여행');
    answer();
    await waitFor(() => expect(mockDb.findCheckout(1)?.cancellation).toBeDefined());
    await delay(300);
    expect(router.state.location.pathname).toBe(routes.trips);
  });

  it('견적을 받기 전에 닫고 다시 열면 앞 요청을 기다리지 않고 새로 묻는다', async () => {
    booked();
    let asked = 0;
    server.use(
      http.get('*/checkouts/1/cancellation', async () => {
        asked += 1;
        if (asked === 1) await delay('infinite');
        return undefined;
      }),
    );
    openPay('/trips/1');
    await userEvent.click(await screen.findByRole('button', { name: OPEN }));
    await waitFor(() => expect(asked).toBe(1));
    await userEvent.click(within(await dialog()).getAllByRole('button', { name: '닫기' })[1]!);
    await userEvent.click(screen.getByRole('button', { name: OPEN }));
    await waitFor(() => expect(screen.getByRole('button', { name: CONFIRM })).toBeEnabled());
    expect(asked).toBe(2);
  });

  it('내 여행 목록에서 취소하면 그 여행의 화면으로 가고, 취소한 여행은 목록에 따로 둔다', async () => {
    booked();
    const { router } = await quoted(routes.trips);
    await confirm();
    await screen.findByText('예약을 취소했습니다.', {}, WAIT);
    expect(router.state.location.pathname).toBe('/trips/1');

    await router.navigate(routes.trips);
    const list = await screen.findByRole('region', { name: '취소한 여행' });
    expect(within(list).getByText('취소됨')).toBeInTheDocument();
    expect(within(list).getByRole('link')).toHaveAttribute('href', '/trips/1');
    expect(document.body).not.toHaveTextContent('예약 확정');
  }, 15_000);

  it('돌려받을 금액이 없으면 눈에 띄게 알리고, 끝난 뒤에도 환불이 없다고 적는다', async () => {
    booked({ scenario: 'cancelNoRefund' });
    await quoted();
    expect(await dialog()).toHaveTextContent('돌려받을 금액이 없습니다.');
    expect(await dialog()).not.toHaveTextContent('카드사에 따라');
    await confirm();
    expect(await screen.findByText(/환불한 금액이 없습니다/, {}, WAIT)).toBeInTheDocument();
    expect(await status()).not.toHaveTextContent('카드사에 따라');
  }, 15_000);

  it('그사이 돌려받을 금액이 줄었으면 새 금액을 보여 주고 다시 확인받는다', async () => {
    booked({ scenario: 'cancelPriceDrop' });
    const calls = recordCancels();
    await quoted();
    await confirm();
    const alert = await within(await dialog()).findByRole('alert');
    expect(alert).toHaveTextContent('돌려받을 금액이 바뀌어 취소하지 않았습니다');
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(/560,004/));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('720,005');
    expect(calls).toHaveLength(1);

    await confirm();
    expect(await screen.findByText('예약을 취소하고 있습니다')).toBeInTheDocument();
    expect(JSON.parse(await calls[1]!.body)).toEqual({ refundAmount: 560_004 });
    expect(calls[1]!.token).not.toBe(calls[0]!.token);
  });

  it('판매자가 거절하면 예약이 그대로라고 알리고 다시 취소할 수 있게 둔다', async () => {
    booked({ scenario: 'cancelRejected' });
    await quoted();
    await confirm();
    const kept = await screen.findByText(/판매자가 예약 취소를 받지 않았습니다/, {}, WAIT);
    expect(kept).toHaveTextContent('예약은 그대로이고 환불한 금액은 없습니다');
    expect(await screen.findByText('예약 확정', {}, WAIT)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: OPEN }, WAIT)).toBeInTheDocument();
  }, 15_000);

  it('취소를 끝내지 못했으면 취소됐다고도 환불됐다고도 쓰지 않고 확인 중이라고 알린다', async () => {
    booked({ scenario: 'cancelReview' });
    await quoted();
    await confirm();
    expect(
      await screen.findByText(/예약 취소를 자동으로 끝내지 못해 운영자가 확인/, {}, WAIT),
    ).toBeInTheDocument();
    expect(await screen.findByText('확인 중')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/취소했습니다|환불 금액/);
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  }, 15_000);

  it('패스키 창을 닫으면 취소하지 않고 창을 그대로 둔다', async () => {
    booked();
    const calls = recordCancels();
    await quoted();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    await confirm();
    expect(await screen.findByText(/본인 확인을 멈췄습니다. 예약은 그대로입니다/)).toBeVisible();
    expect(calls).toHaveLength(0);
    expect(screen.getByRole('button', { name: CONFIRM })).toBeEnabled();
  });

  it('패스키가 없으면 패스키 관리로 보낸다', async () => {
    const user = booked();
    await quoted();
    for (const p of mockDb.passkeysOf(user.userId)) mockDb.deletePasskey(p.passkeyId);
    await confirm();
    const link = await within(await dialog()).findByRole('link', { name: '패스키 관리로' });
    expect(link).toHaveAttribute('href', routes.passkeys);
  });

  it('요청의 결과를 받지 못하면 다시 보내지 않고 여행의 상태를 다시 읽는다', async () => {
    booked();
    await quoted();
    const calls = recordCancels();
    // 서버는 취소를 시작했지만 응답이 오는 길에 끊겼다
    server.use(
      http.post('*/checkouts/1/cancellation', () => {
        mockDb.updateCheckout(1, {
          cancellation: { requestedAt: Date.now(), agreedRefund: 720_005, refund: 720_005 },
        });
        return HttpResponse.error();
      }),
    );
    await confirm();
    const alert = await within(await dialog()).findByRole('alert');
    expect(alert).toHaveTextContent('이미 취소가 시작됐을 수 있으니');
    expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull();
    await userEvent.click(within(await dialog()).getAllByRole('button', { name: '닫기' })[1]!);
    expect(await screen.findByText('예약을 취소했습니다.', {}, WAIT)).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  }, 15_000);

  it.each([
    ['CHECKOUT409_7', 409, '항공사와 숙소에 직접 문의해 주세요', false],
    ['CHECKOUT409_1', 409, '이미 취소하는 중이거나 취소된 예약입니다', false],
    ['CHECKOUT503_2', 503, '지금은 결제를 환불할 수 없어', false],
    ['MERCHANT422_1', 422, '판매자가 취소를 받지 않습니다', true],
    ['MERCHANT502_1', 502, '판매자 서버에 오류가 있어', true],
    ['MERCHANT504_1', 504, '판매자가 제때 답하지 않아', true],
  ])('견적이 %s 이면 까닭을 알리고 취소하지 못하게 한다', async (code, httpStatus, text, again) => {
    booked();
    openPay('/trips/1');
    server.use(
      http.get('*/checkouts/1/cancellation', () =>
        HttpResponse.json(failure(code, '서버 문구'), { status: httpStatus }),
      ),
    );
    await userEvent.click(await screen.findByRole('button', { name: OPEN }));
    expect(await within(await dialog()).findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull();
    expect(screen.queryAllByRole('button', { name: '다시 시도' })).toHaveLength(again ? 1 : 0);
    expect(passkey.asserted).toBe(0);
  });

  it('출발일이 됐으면 예약 취소를 두지 않는다', async () => {
    booked({ start: 0 });
    openPay('/trips/1');
    expect(await screen.findByText('예약 확정')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: '날짜별 일정' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  });

  it('다른 탭에서 계정이 바뀌었으면 앞 사람의 예약을 취소하지 않는다', async () => {
    booked();
    const calls = recordCancels();
    await quoted();
    signInMockElsewhere(
      { sub: 'other', email: 'other@example.com', name: '다른 사람' },
      { notify: false },
    );
    await confirm();
    await waitFor(() => expect(passkey.asserted).toBe(0));
    expect(calls).toHaveLength(0);
    expect(mockDb.findCheckout(1)?.cancellation).toBeUndefined();
  });

  it('취소한 주문의 결제 진행 주소로 오면 그 여행으로 보낸다', async () => {
    booked();
    mockDb.updateCheckout(1, {
      cancellation: { requestedAt: Date.now() - DAY, agreedRefund: 720_005, refund: 720_005 },
    });
    const { router } = openPay(`${routes.paying}?checkoutId=1&searchId=1&versionNo=1`);
    expect(await screen.findByText('예약을 취소했습니다.', {}, WAIT)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trips/1');
  });
});
