// 새 검색의 자동 결제 스위치와, 켜고 시작한 검색의 검색 중 화면
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startAuthentication } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { AUTO_PAYMENT_ERRORS } from '@/mocks/fixtures/autoPayment';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { PROMPTS } from '@/shared/sample/data';
import { SCHEDULED } from '@/test/autoPayment';
import { ceremonyError, installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMockElsewhere } from '@/test/mockSession';
import { readyToPay } from '@/test/payApp';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@simplewebauthn/browser');
// 검색 중 화면의 지구본(canvas)은 이 테스트에서 보지 않는다
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

let passkey: FakePasskey;
beforeEach(() => {
  passkey = installFakePasskey();
});
afterEach(() => {
  for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
  server.events.removeAllListeners();
});

const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const PROGRESS = '/search/progress?searchId=2&versionNo=1';
const FLIGHT = '12월 18일 인천에서 도쿄, 성인 2명';

const toggle = () => screen.findByRole('switch', { name: 'AI 자동 결제' });
const panel = () => within(screen.getByRole('region', { name: 'AI 자동 결제' }));
const submit = () =>
  userEvent.type(screen.getByRole('textbox', { name: PROMPTS[2]!.q }), '{Enter}');
const agree = () =>
  userEvent.click(panel().getByRole('checkbox', { name: /여행자 정보를 항공사와 숙소에 제공/ }));

/** 서명할 내용을 보여 주는 창 */
const terms = async () => within(await screen.findByRole('dialog', { name: '서명할 내용' }));
const sign = async () =>
  userEvent.click((await terms()).getByRole('button', { name: '서명하고 검색' }));
/** 켠 채로 시작하고, 뜬 창에서 서명한다 */
const submitSigned = async () => {
  await submit();
  await sign();
};

/** 보낸 요청: 'POST /searches' 처럼. POST /searches 는 본문도 남긴다 */
function spy() {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    calls.push(`${request.method} ${pathname}`);
    if (request.method === 'POST' && pathname.endsWith('/searches')) {
      void request
        .clone()
        .json()
        .then((body) => bodies.push(body));
    }
  });
  return { calls, bodies, count: (call: string) => calls.filter((c) => c.endsWith(call)).length };
}

/** 항공 문장을 적어 둔 새 검색 화면을 열고 스위치를 켠다 */
async function turnOn() {
  prompts.put('flight', FLIGHT);
  const router = renderSearchApp('/search');
  await userEvent.click(await toggle());
  expect(await toggle()).toBeChecked();
  return router;
}
/** 여행자 두 명을 고르고 동의한다 */
async function fillIn() {
  await userEvent.click(await panel().findByRole('button', { name: '고르기 · 수정' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: 'KIM MINSU 선택' }));
  await userEvent.click(screen.getByRole('button', { name: '완료' }));
  await agree();
}

const blockedBy = (code: string, message: string, pending: Schemas['AutoPayment'] | null = null) =>
  server.use(
    http.get('*/auto-payments/me', () =>
      HttpResponse.json(
        ok({
          serverTime: new Date().toISOString(),
          available: true,
          blocked: { code, message },
          pending,
        }),
      ),
    ),
  );

describe('새 검색: 자동 결제 스위치', () => {
  it('서버가 열지 않았거나 조회에 실패하면 보이지 않고, 오류도 알리지 않는다. 검색은 그대로 된다', async () => {
    readyToPay(AUTO);
    let asked = 0;
    server.use(
      http.get('*/auto-payments/me', () => {
        asked += 1;
        return HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 });
      }),
    );
    const { bodies } = spy();
    prompts.put('flight', FLIGHT);
    const router = renderSearchApp('/search');
    await waitFor(() => expect(asked).toBe(1));
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    await submit();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(bodies).toEqual([
      { flightSentence: FLIGHT, staySentence: '', experienceSentence: '', askBack: true },
    ]);
  });

  it('로그인 전이면 묻지도 보이지도 않는다', async () => {
    const { count } = spy();
    renderSearchApp('/search');
    await screen.findByRole('heading', { name: '검색 출처' });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(count('/auto-payments/me')).toBe(0);
  });

  it('늘 꺼진 채로 시작하고, 켜면 여행자 · 동의 · 카드와 한도와 일어날 일을 보여 준다', async () => {
    readyToPay(AUTO);
    renderSearchApp('/search');
    expect(await toggle()).not.toBeChecked();
    expect(screen.queryByText(/3분 뒤 등록한 카드로 결제합니다/)).toBeNull();
    expect(screen.queryByText(/테스트 결제/)).toBeNull();

    await userEvent.click(await toggle());
    expect(
      screen.getByText(/패스키로 서명한 뒤 검색을 시작합니다.*3분 뒤 등록한 카드로 결제합니다/),
    ).toBeInTheDocument();
    expect(panel().getByRole('combobox', { name: '결제 전 대기' })).toHaveValue('3분');
    expect(
      panel().getByText('확정 금액이 1회 한도를 넘으면 결제하지 않습니다.'),
    ).toBeInTheDocument();
    expect(
      panel().getByText('문장에 적은 인원만큼 골라 주세요. 다르면 자동 결제하지 않습니다.'),
    ).toBeInTheDocument();
    expect(
      panel().getByText(
        '지금은 테스트 결제입니다. 카드에서 돈이 빠지지 않고 실제로 예약되지 않습니다.',
      ),
    ).toBeInTheDocument();
    // 본인을 먼저 골라 둔다
    expect(await panel().findByText('HONG GILDONG')).toBeInTheDocument();
    expect(panel().getByRole('checkbox', { name: /제공하는 데 동의/ })).not.toBeChecked();
    expect(await panel().findByText('목업카드 ···· 4821')).toBeInTheDocument();
    expect(panel().getByText(/1회 9,000,000원 · 월 20,000,000원/)).toBeInTheDocument();
  });

  it('켠 것을 주소와 저장소에 남기지 않고, 화면을 다시 열면 꺼져 있다', async () => {
    readyToPay(AUTO);
    const router = await turnOn();
    await fillIn();
    expect(where(router)).toBe('/search');
    const kept = JSON.stringify({ ...localStorage, ...sessionStorage });
    expect(kept).not.toMatch(/travelerIds|personalInfoAgreed":true/);

    await act(() => router.navigate('/pay/mandate'));
    expect(screen.getByText('결제 권한 화면')).toBeInTheDocument();
    await act(() => router.navigate('/search'));
    expect(await toggle()).not.toBeChecked();
    expect(screen.getByRole('textbox', { name: PROMPTS[0]!.q })).toHaveValue(FLIGHT);
  });

  it('주소로 시작한 검색(?start=1)에는 켜지 않는다', async () => {
    readyToPay(AUTO);
    const { bodies } = spy();
    prompts.put('flight', FLIGHT);
    const router = renderSearchApp('/search?start=1');
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('autoPayment');
  });

  it.each([
    ['MANDATE404_2', '결제 권한을 먼저 등록해 주세요.', '결제 권한 등록', '/pay/mandate'],
    ['PAYMENT404_2', '결제수단을 찾을 수 없습니다.', '결제수단 관리', '/account/payment-methods'],
  ])('%s 이면 켤 수 없고 서버의 문장과 갈 곳을 보여 준다', async (code, message, link, to) => {
    readyToPay(AUTO);
    blockedBy(code, message);
    renderSearchApp('/search');
    expect(await toggle()).toBeDisabled();
    expect(panel().getByText(message)).toBeInTheDocument();
    expect(panel().getByRole('link', { name: link })).toHaveAttribute('href', to);
  });

  it.each([
    ['MANDATE409_2', '결제 승인 방식을 자동 결제로 골라 다시 등록해 주세요'],
    ['MANDATE422_1', '항공권과 숙소를 모두 허용해야 합니다'],
  ])('%s 이면 폐기하라고 하지 않고 다시 등록하는 화면을 연다', async (code, text) => {
    readyToPay(AUTO);
    blockedBy(code, '폐기하고 다시 등록해 주세요.');
    const router = renderSearchApp('/search');
    expect(await toggle()).toBeDisabled();
    expect(panel().getByText(new RegExp(text))).toBeInTheDocument();
    expect(panel().queryByText(/폐기/)).toBeNull();
    await userEvent.click(panel().getByRole('link', { name: '결제 권한 다시 등록' }));
    expect(where(router)).toBe('/pay/mandate');
    expect(router.state.location.state).toEqual(MANDATE_AGAIN);
  });

  it.each([
    [SCHEDULED, '남은 시간 보기', '/pay/auto?searchId=1&versionNo=1'],
    [
      { ...SCHEDULED, status: 'PAYING', cancellable: false },
      '결제 진행 보기',
      '/pay/processing?checkoutId=7&searchId=1&versionNo=1',
    ],
  ] as const)(
    '이미 기다리는 자동 결제가 있으면($status) 그 화면으로 가는 길을 보여 준다',
    async (pending, link, to) => {
      readyToPay(AUTO);
      const { message } = AUTO_PAYMENT_ERRORS.AUTOPAY409_1;
      blockedBy('AUTOPAY409_1', message, pending);
      renderSearchApp('/search');
      expect(await toggle()).toBeDisabled();
      expect(panel().getByText(message)).toBeInTheDocument();
      expect(panel().getByRole('link', { name: link })).toHaveAttribute('href', to);
    },
  );

  it('모르는 까닭이면 서버의 문장만 보여 준다', async () => {
    const message = '서버가 새로 만든 까닭입니다.';
    readyToPay(AUTO);
    blockedBy('SOMETHING999_1', message);
    renderSearchApp('/search');
    expect(await toggle()).toBeDisabled();
    expect(panel().getByText(message)).toBeInTheDocument();
    expect(panel().queryByRole('link')).toBeNull();
  });
});

describe('새 검색: 자동 결제를 켜고 시작하기', () => {
  it('동의하지 않았으면 시작하지 않고 까닭을 보여 준다. 스위치는 켜진 채다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    await turnOn();
    await panel().findByText('HONG GILDONG');
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('동의해 주세요');
    expect(count('POST /searches')).toBe(0);
    expect(await toggle()).toBeChecked();

    // 까닭이 풀리면 문구도 사라진다
    await agree();
    expect(screen.queryByRole('alert')).toBeNull();

    // 껐다 켜면 동의는 다시 받지만, 시작하려 하기 전에는 나무라지 않는다
    await userEvent.click(await toggle());
    await userEvent.click(await toggle());
    expect(panel().getByRole('checkbox', { name: /제공하는 데 동의/ })).not.toBeChecked();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('여권 정보가 없는 여행자가 있으면 시작을 막는다', async () => {
    readyToPay({ ...AUTO, passports: 1 });
    const { count } = spy();
    await turnOn();
    await fillIn();
    expect(panel().getByText('여권 정보 없음')).toBeInTheDocument();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '여권 정보가 없는 여행자가 있습니다',
    );
    expect(count('POST /searches')).toBe(0);
  });

  it('여권 유효기간이 지난 여행자가 있으면 알린다. 국내 여행이면 결제할 수 있으므로 막지는 않는다', async () => {
    readyToPay({ ...AUTO, passportUntil: '2020-01-01' });
    const router = await turnOn();
    expect(
      await panel().findByText(/유효기간이 지난 여행자가 있습니다. 해외 여행이면/),
    ).toBeInTheDocument();
    await fillIn();
    await submitSigned();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
  });

  it('서명하기 전에 서버가 확정한 조건을 보여 주고, [고치기]를 누르면 검색하지 않고 돌아간다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    await turnOn();
    await fillIn();
    await userEvent.selectOptions(panel().getByRole('combobox', { name: '결제 전 대기' }), '5분');
    expect(screen.getByText(/5분 뒤 등록한 카드로 결제합니다/)).toBeInTheDocument();
    await submit();
    const shown = await terms();
    for (const text of [FLIGHT, 'HONG GILDONG, KIM MINSU', '9,000,000원']) {
      expect(shown.getByText(text)).toBeInTheDocument();
    }
    expect(shown.getAllByText('적지 않음')).toHaveLength(2);
    expect(shown.getByText('결제 전 대기').parentElement).toHaveTextContent('5분');

    await userEvent.click(shown.getByRole('button', { name: '고치기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(passkey.asserted).toBe(0);
    expect(count('POST /searches')).toBe(0);
    expect(await toggle()).toBeChecked();
    expect(panel().getByText('KIM MINSU')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: PROMPTS[0]!.q })).toHaveValue(FLIGHT);
  });

  it('패스키 창을 닫으면 검색하지 않고, 같은 내용에 다시 서명할 수 있다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    const router = await turnOn();
    await fillIn();
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    await submitSigned();
    expect(await (await terms()).findByRole('alert')).toHaveTextContent('취소했습니다.');
    expect(count('POST /searches')).toBe(0);
    await sign();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(count('/auto-payments/signing-options')).toBe(1);
  });

  it('패스키 창이 떠 있는 사이 화면을 떠났으면, 서명이 끝나도 검색을 시작하지 않는다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    const router = await turnOn();
    await fillIn();
    const real = vi.mocked(startAuthentication).getMockImplementation()!;
    let finish = () => {};
    vi.mocked(startAuthentication).mockImplementationOnce(async (options) => {
      await new Promise<void>((done) => {
        finish = done;
      });
      return real(options);
    });
    await submitSigned();
    await act(() => router.navigate('/login'));
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
    await act(async () => {
      finish();
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(passkey.asserted).toBe(1);
    expect(count('POST /searches')).toBe(0);
    expect(where(router)).toBe('/login');
  });

  it('서명할 내용을 받는 사이 화면을 떠났으면, 로그인이 풀려 있어도 로그인 화면으로 데려가지 않는다', async () => {
    readyToPay(AUTO);
    const router = await turnOn();
    await fillIn();
    let answer = () => {};
    server.use(
      http.post('*/auto-payments/signing-options', async () => {
        await new Promise<void>((done) => {
          answer = done;
        });
        return HttpResponse.json(failure('COMMON401_1', '로그인'), { status: 401 });
      }),
    );
    await submit();
    await act(() => router.navigate('/results?searchId=1&versionNo=1'));
    await act(async () => {
      session.clear();
      answer();
      await new Promise((done) => setTimeout(done, 900));
    });
    expect(where(router)).toBe('/results?searchId=1&versionNo=1');
  });

  it('등록한 패스키가 없으면 등록 화면으로 안내한다', async () => {
    readyToPay(AUTO);
    mockDb.deletePasskey(1);
    const { count } = spy();
    await turnOn();
    await fillIn();
    await submit();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('등록된 패스키가 없습니다');
    expect(within(alert).getByRole('link', { name: '패스키 등록' })).toHaveAttribute(
      'href',
      '/account/passkeys',
    );
    expect(count('POST /searches')).toBe(0);
  });

  it.each([
    ['AUTOPAY400_1', 400, '서명을 확인하지 못했습니다'],
    ['AUTOPAY410_1', 410, '서명할 수 있는 시간이 지났거나'],
    ['MANDATE500_1', 500, '자동 결제를 켜지 않았습니다'],
  ])(
    '서명이 %s 로 거절되면 다시 보내지 않고, 문장을 둔 채 조건 확인부터 다시 하게 한다',
    async (code, status, text) => {
      readyToPay(AUTO);
      const { count } = spy();
      server.use(
        http.post('*/searches', () => HttpResponse.json(failure(code, '서버 문장'), { status }), {
          once: true,
        }),
      );
      const router = await turnOn();
      await fillIn();
      await submitSigned();
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(count('POST /searches')).toBe(1);
      expect(screen.getByRole('textbox', { name: PROMPTS[0]!.q })).toHaveValue(FLIGHT);
      await submitSigned();
      await waitFor(() => expect(where(router)).toBe(PROGRESS));
      expect(count('/auto-payments/signing-options')).toBe(2);
    },
  );

  it('서명한 결과를 함께 보내고, 검색 중 화면에 켜진 것을 보여 준다', async () => {
    readyToPay(AUTO);
    const { bodies } = spy();
    const router = await turnOn();
    await fillIn();
    await submitSigned();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(bodies).toEqual([
      {
        flightSentence: FLIGHT,
        staySentence: '',
        experienceSentence: '',
        askBack: true,
        autoPayment: {
          signingRequestId: expect.stringMatching(/^aps_/) as string,
          credential: expect.objectContaining({ id: 'cred-1' }) as object,
        },
      },
    ]);
    expect(await screen.findByText('자동 결제 켜짐')).toBeInTheDocument();
  });

  it('켠 뒤에 껐으면 자동 결제 없이 검색한다', async () => {
    readyToPay(AUTO);
    const { bodies } = spy();
    const router = await turnOn();
    await fillIn();
    await userEvent.click(await toggle());
    await submit();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(bodies[0]).not.toHaveProperty('autoPayment');
  });

  it('서버가 거절하면 까닭을 보여 주고 다시 읽는다. 자동 결제를 빼고 다시 보내지 않는다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    const { status, message } = AUTO_PAYMENT_ERRORS.AUTOPAY409_1;
    server.use(
      http.post('*/searches', () =>
        HttpResponse.json(failure('AUTOPAY409_1', message), { status }),
      ),
    );
    const router = await turnOn();
    await fillIn();
    const before = count('/auto-payments/me');
    await submitSigned();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(count('/auto-payments/me')).toBeGreaterThan(before));
    expect(count('POST /searches')).toBe(1);
    expect(where(router)).toBe('/search');
    expect(screen.getByRole('textbox', { name: PROMPTS[0]!.q })).toHaveValue(FLIGHT);
    expect(panel().getByText('KIM MINSU')).toBeInTheDocument();
    expect(await toggle()).toBeChecked();
  });

  it('응답을 받지 못하면 시작하지 못했다고 하지 않고, 최근 검색과 자동 결제를 다시 읽는다', async () => {
    readyToPay(AUTO);
    const { count } = spy();
    server.use(http.post('*/searches', () => HttpResponse.error()));
    await turnOn();
    await fillIn();
    const before = [count('/auto-payments/me'), count('GET /searches')] as const;
    await submitSigned();
    expect(await screen.findByRole('alert')).toHaveTextContent('시작했는지 확인하지 못했습니다');
    await waitFor(() => {
      expect(count('/auto-payments/me')).toBeGreaterThan(before[0]);
      expect(count('GET /searches')).toBeGreaterThan(before[1]);
    });
    expect(count('POST /searches')).toBe(1);
  });

  it('켠 뒤에 서버가 닫으면 끄고 알린다. 저절로 검색하지 않고, 다시 누르면 자동 결제 없이 시작한다', async () => {
    readyToPay(AUTO);
    const { bodies, count } = spy();
    const { status, message } = AUTO_PAYMENT_ERRORS.AUTOPAY503_1;
    server.use(
      http.post(
        '*/searches',
        () => {
          server.use(
            http.get('*/auto-payments/me', () =>
              HttpResponse.json(
                ok({
                  serverTime: new Date().toISOString(),
                  available: false,
                  blocked: { code: 'AUTOPAY503_1', message },
                  pending: null,
                }),
              ),
            ),
          );
          return HttpResponse.json(failure('AUTOPAY503_1', message), { status });
        },
        { once: true },
      ),
    );
    const router = await turnOn();
    await fillIn();
    await submitSigned();
    expect(await screen.findByText(/스위치를 껐습니다/)).toHaveTextContent(
      '자동 결제 없이 검색하려면 다시 검색해 주세요.',
    );
    expect(screen.queryByRole('switch')).toBeNull();
    expect(count('POST /searches')).toBe(1);

    await submit();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    expect(bodies[1]).not.toHaveProperty('autoPayment');
  });

  it('로그인이 풀렸으면 로그인만 하게 하고 검색을 이어 시작하지 않는다', async () => {
    readyToPay(AUTO);
    const router = await turnOn();
    await fillIn();
    server.use(
      http.post('*/searches', () => {
        session.clear();
        return HttpResponse.json(failure('COMMON401_1', '만료'), { status: 401 });
      }),
    );
    await submitSigned();
    expect(await screen.findByText('로그인 화면', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(where(router)).toBe('/login');
  });

  it('다른 계정으로 바뀌면 앞 사람이 켠 것과 고른 여행자를 버린다', async () => {
    readyToPay(AUTO);
    await turnOn();
    await fillIn();
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    await waitFor(async () => expect(await toggle()).not.toBeChecked());
    expect(screen.queryByText('KIM MINSU')).toBeNull();
  });

  it('다른 탭에서 로그아웃했다가 같은 사람이 다시 로그인해도 다시 켜게 한다. 토큰만 바뀐 것이면 그대로다', async () => {
    readyToPay(AUTO);
    await turnOn();
    await fillIn();
    const now = session.get()!;
    act(() => session.set({ ...now, accessToken: `${now.accessToken}0` }));
    expect(await toggle()).toBeChecked();
    act(() => session.set({ ...now, signedInAt: now.signedInAt! + 60_000 }));
    expect(await toggle()).not.toBeChecked();
    await userEvent.click(await toggle());
    expect(
      panel().getByRole('checkbox', { name: /여행자 정보를 항공사와 숙소에 제공/ }),
    ).not.toBeChecked();
  });
});

describe('검색 중: 자동 결제', () => {
  /** 자동 결제를 켜고 2번 검색을 시작해 둔다 */
  async function started() {
    readyToPay(AUTO);
    const router = await turnOn();
    await fillIn();
    await submitSigned();
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    return { router, stop: await screen.findByRole('button', { name: '자동 결제 멈추기' }) };
  }

  it('[멈추기]를 누르면 되묻지 않고 멈추고, 검색은 계속된다', async () => {
    const { count } = spy();
    const { router, stop } = await started();
    await userEvent.click(stop);
    expect(
      await screen.findByText('자동 결제를 멈췄습니다. 검색은 계속됩니다.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '자동 결제 멈추기' })).toBeNull();
    expect(count('/auto-payments/1/cancel')).toBe(1);
    expect(count('/searches/2/versions/1/cancel')).toBe(0);
    expect(where(router)).toBe(PROGRESS);
    expect(mockDb.findAutoPayment(2, 1)).toMatchObject({ status: 'CANCELLED', reason: 'USER' });
  });

  it('응답을 받지 못하면 멈췄다고 하지 않고 상태를 다시 읽는다', async () => {
    const { count } = spy();
    const { stop } = await started();
    server.use(http.post('*/auto-payments/:id/cancel', () => HttpResponse.error()));
    const before = count('/versions/1/auto-payment');
    await userEvent.click(stop);
    expect(await screen.findByRole('alert')).toHaveTextContent('멈췄는지 알 수 없습니다');
    expect(screen.queryByText(/자동 결제를 멈췄습니다/)).toBeNull();
    await waitFor(() => expect(count('/versions/1/auto-payment')).toBeGreaterThan(before));
    expect(screen.getByRole('button', { name: '자동 결제 멈추기' })).toBeEnabled();
  });

  it('응답은 받지 못했어도 다시 읽은 상태가 멈춤이면 멈췄다고 알린다', async () => {
    const { stop } = await started();
    server.use(
      http.post('*/auto-payments/:id/cancel', () => {
        const saved = mockDb.findAutoPayment(2, 1)!;
        mockDb.saveAutoPayment({
          ...saved,
          status: 'CANCELLED',
          reason: 'USER',
          finishedAt: Date.now(),
        });
        return HttpResponse.error();
      }),
    );
    await userEvent.click(stop);
    expect(
      await screen.findByText('자동 결제를 멈췄습니다. 검색은 계속됩니다.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('켜지 않은 검색에는 아무것도 보이지 않는다', async () => {
    readyToPay(AUTO);
    const { calls } = spy();
    prompts.put('flight', FLIGHT);
    const router = renderSearchApp('/search?start=1');
    await waitFor(() => expect(where(router)).toBe(PROGRESS));
    await waitFor(() => expect(calls.join()).toContain('/searches/2/versions/1/auto-payment'));
    expect(screen.queryByText(/자동 결제/)).toBeNull();
  });

  it('모르는 상태면 켜졌다고도 멈췄다고도 하지 않는다', async () => {
    const { stop } = await started();
    expect(stop).toBeInTheDocument();
    const saved = mockDb.findAutoPayment(2, 1)!;
    const strange = { ...saved, status: 'HOLDING' as Schemas['AutoPayment']['status'] };
    server.use(
      http.post('*/auto-payments/:id/cancel', () =>
        HttpResponse.json(
          ok({
            serverTime: new Date().toISOString(),
            autoPayment: {
              ...strange,
              createdAt: new Date(saved.createdAt).toISOString(),
              cancellable: false,
            },
          }),
        ),
      ),
    );
    await userEvent.click(stop);
    expect(await screen.findByText('자동 결제 상태를 확인하고 있습니다.')).toBeInTheDocument();
    expect(screen.queryByText('자동 결제 켜짐')).toBeNull();
  });
});
