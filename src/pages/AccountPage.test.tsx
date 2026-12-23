import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
// 앱(App.tsx)처럼 react-router/dom 의 RouterProvider 를 쓴다 (navigate 의 flushSync 를 지원한다)
import { RouterProvider } from 'react-router/dom';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { bodyFromMe } from '@/features/profile/form';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { passkeyError } from '@/mocks/fixtures/passkey';
import { useSaveProfile } from '@/shared/api/queries/me';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import { installFakePasskey, type FakePasskey } from '@/test/fakePasskey';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient, renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { AccountPage } from './AccountPage';

vi.mock('@simplewebauthn/browser');
vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

let passkey: FakePasskey;
beforeEach(() => {
  passkey = installFakePasskey();
});

function open() {
  const router = createMemoryRouter(
    [
      {
        path: routes.account,
        element: (
          <RequireSession>
            <AccountPage />
          </RequireSession>
        ),
      },
      { path: routes.landing, element: <p>랜딩 화면</p> },
      { path: routes.login, element: <p>로그인 화면</p> },
    ],
    { initialEntries: [routes.account] },
  );
  const { client } = renderWithQuery(<RouterProvider router={router} />);
  onTestFinished(clearOnSignOut(client));
  return router;
}

/** 보낸 요청: 회원 정보 저장 본문과 탈퇴 요청의 재확인 헤더 */
function record() {
  const profiles: unknown[] = [];
  const withdrawals: (string | null)[] = [];
  server.use(
    http.put('*/users/me/profile', async ({ request }) => {
      profiles.push(await request.clone().json());
    }),
    http.delete('*/users/me', ({ request }) => {
      withdrawals.push(request.headers.get('X-Step-Up-Token'));
    }),
  );
  return { profiles, withdrawals };
}

/** 다음 회원 정보 저장(PUT /users/me/profile) 응답을 붙잡아 둔다. open() 을 부르면 원래 Mock 이 답한다 */
function holdProfileSave() {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let asked!: () => void;
  const started = new Promise<void>((r) => (asked = r));
  server.use(
    http.put(
      '*/users/me/profile',
      async () => {
        asked();
        await gate;
      },
      { once: true },
    ),
  );
  return { open, started };
}

const TRAVELER = { sub: 'traveler', email: 'traveler@example.com', name: '여행자' };
/** 회원 정보 입력을 마친 회원 (마케팅 수신 여부를 고른다) */
function member(marketing = false) {
  const user = signInMock(TRAVELER, { profile: false });
  mockDb.completeProfile(user.userId, {
    nickname: '도쿄여행자',
    birthYear: 1994,
    gender: 'FEMALE',
    interests: ['CULTURE'],
    agreed: [
      'TERMS_OF_SERVICE',
      'PRIVACY_COLLECTION',
      ...(marketing ? (['MARKETING'] as const) : []),
    ],
  });
  return user;
}

describe('설정: 회원 정보 수정', () => {
  it('지금 회원 정보로 채운 폼을 고쳐 PUT /users/me/profile 로 전체를 다시 보낸다', async () => {
    member(true);
    const { profiles } = record();
    open();

    const nick = await screen.findByLabelText('닉네임');
    expect(nick).toHaveValue('도쿄여행자');
    expect(screen.getByLabelText('출생 연도')).toHaveValue('1994');
    expect(screen.getByRole('checkbox', { name: '문화 · 예술' })).toBeChecked();
    // 약관 칸은 없다 (마케팅 수신은 따로 바꾼다)
    expect(screen.queryByRole('checkbox', { name: '약관 전체 동의' })).toBeNull();

    await userEvent.clear(nick);
    await userEvent.type(nick, '오사카여행자');
    await userEvent.click(screen.getByRole('checkbox', { name: '미식 · 맛집' }));
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('회원 정보를 저장했습니다.')).toBeInTheDocument();
    expect(profiles).toEqual([
      {
        nickname: '오사카여행자',
        birthYear: 1994,
        gender: 'FEMALE',
        interests: ['CULTURE', 'FOOD'],
        agreements: { termsOfService: true, privacyCollection: true, marketing: true },
      },
    ]);
    expect(session.get()?.user.nickname).toBe('오사카여행자');
  });

  it('마케팅 약관이 지난 판이면 알리고, 회원 정보를 저장할 때 이전 판의 수신 동의를 이어 보내지 않는다', async () => {
    const user = member(true);
    mockDb.setAgreementVersion(user.userId, 'MARKETING', 'v0');
    const { profiles } = record();
    open();

    expect(await screen.findByText(/이전 약관에 대한 수신 동의는 해제됩니다/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    await screen.findByText('회원 정보를 저장했습니다.');
    expect(profiles).toMatchObject([{ agreements: { marketing: false } }]);
  });

  it('화면을 연 뒤 필수 약관이 바뀌었으면 저장하지 않고 재동의부터 받게 한다 (보지 않은 새 판에 동의한 것으로 적지 않는다)', async () => {
    const user = member(false);
    const { profiles } = record();
    open();
    const nick = await screen.findByLabelText('닉네임');
    // 이 화면이 내 정보를 받은 뒤 약관이 올라갔다
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');

    await userEvent.clear(nick);
    await userEvent.type(nick, '오사카여행자');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText(/바뀐 약관에 다시 동의한 뒤 저장해 주세요/)).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('checkbox', { name: '(선택) 여행 혜택 · 알림 수신에 동의합니다' }),
    );
    await waitFor(() =>
      expect(screen.getAllByText(/바뀐 약관에 다시 동의한 뒤 저장해 주세요/)).toHaveLength(2),
    );
    expect(profiles).toEqual([]);
    expect(mockDb.findUser(user.userId)?.profile?.agreements.TERMS_OF_SERVICE?.version).toBe('v0');
  });
});

describe('설정: 두 패널의 저장 순서', () => {
  it('회원 정보를 저장하는 동안에는 칸과 마케팅 수신을 잠그고, 끝난 뒤 바꾸면 저장된 새 닉네임을 그대로 보낸다', async () => {
    member(false);
    const { profiles } = record();
    const held = holdProfileSave();
    open();

    const nick = await screen.findByLabelText('닉네임');
    await userEvent.clear(nick);
    await userEvent.type(nick, '새닉네임');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    const toggle = screen.getByRole('checkbox', {
      name: '(선택) 여행 혜택 · 알림 수신에 동의합니다',
    });
    // 저장 중: 보낸 값과 화면이 달라지지 않게 칸을 잠그고, 다른 패널의 저장도 기다리게 한다
    await waitFor(() => expect(nick).toBeDisabled());
    expect(toggle).toBeDisabled();

    held.open();
    expect(await screen.findByText('회원 정보를 저장했습니다.')).toBeInTheDocument();
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());

    expect(profiles).toMatchObject([
      { nickname: '새닉네임', agreements: { marketing: false } },
      { nickname: '새닉네임', agreements: { marketing: true } },
    ]);
  });

  it('본문은 저장 직전에 받은 최신 값으로 만든다 (다른 탭에서 끈 마케팅 수신을 되살리지 않는다)', async () => {
    const user = member(true);
    const { profiles } = record();
    open();

    const nick = await screen.findByLabelText('닉네임');
    // 이 화면을 연 뒤 다른 탭에서 마케팅 수신을 껐다
    mockDb.completeProfile(user.userId, {
      nickname: '도쿄여행자',
      gender: 'FEMALE',
      interests: ['CULTURE'],
      agreed: ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION'],
    });
    await userEvent.clear(nick);
    await userEvent.type(nick, '오사카여행자');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('회원 정보를 저장했습니다.')).toBeInTheDocument();
    expect(profiles).toMatchObject([
      { nickname: '오사카여행자', agreements: { marketing: false } },
    ]);
  });
});

describe('설정: 저장하는 사이 계정이 바뀌면', () => {
  const OTHER = { sub: 'other', email: 'other@example.com', name: '다른사람' };

  it('최신 값을 받는 동안 다른 탭에서 다른 계정으로 로그인했으면 앞 사람의 회원 정보를 보내지 않는다', async () => {
    const user = member();
    const { profiles } = record();
    open();
    const nick = await screen.findByLabelText('닉네임');
    await userEvent.clear(nick);
    await userEvent.type(nick, '새닉네임');

    // 저장 직전의 GET /users/me 를 붙잡아 둔다. 응답은 앞 사람의 것이다
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let asked!: () => void;
    const started = new Promise<void>((r) => (asked = r));
    server.use(
      http.get(
        '*/users/me',
        async () => {
          asked();
          await gate;
        },
        { once: true },
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    await started;
    const other = signInMockElsewhere(OTHER);
    release();

    await delay(150);
    expect(profiles).toEqual([]);
    expect(session.get()?.user.userId).toBe(other.userId);
    expect(mockDb.findUser(user.userId)?.profile?.nickname).toBe('도쿄여행자');
  });

  it('앞선 저장을 기다리는 동안 바뀌었으면 차례가 와도 보내지 않는다', async () => {
    member();
    const { profiles } = record();
    const held = holdProfileSave();
    const client = newQueryClient();
    const { result } = renderHook(() => [useSaveProfile(), useSaveProfile()] as const, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const [first, second] = result.current;
    const done = first.mutateAsync((latest) => bodyFromMe(latest, { MARKETING: true }));
    const queued = second.mutateAsync((latest) => bodyFromMe(latest, { MARKETING: false }));
    const outcome = queued.then(
      () => null,
      (error: unknown) => error,
    );
    await held.started;
    signInMockElsewhere(OTHER);
    held.open();

    await done;
    expect(await outcome).toBeInstanceOf(AccountChangedError);
    expect(profiles).toHaveLength(1);
  });
});

describe('설정: 여행 혜택 · 알림 수신', () => {
  it('켜고 끌 때마다 같은 API 에 marketing 만 바꿔 보낸다. 켜 있으면 동의한 날을 보인다', async () => {
    member(false);
    const { profiles } = record();
    open();

    const toggle = await screen.findByRole('checkbox', {
      name: '(선택) 여행 혜택 · 알림 수신에 동의합니다',
    });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(await screen.findByText(/에 동의했습니다. 언제든 끌 수 있습니다./)).toBeInTheDocument();
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());

    expect(profiles).toMatchObject([
      { nickname: '도쿄여행자', interests: ['CULTURE'], agreements: { marketing: true } },
      { agreements: { marketing: false } },
    ]);
  });

  it('마케팅 약관만 지난 판이면 "새 약관 동의 필요"를 붙이고, [새 약관에 동의]로 지금 판에 다시 동의한다', async () => {
    const user = member(true);
    mockDb.setAgreementVersion(user.userId, 'MARKETING', 'v0');
    open();

    expect(await screen.findByText('새 약관 동의 필요')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '새 약관에 동의' }));

    await waitFor(() => expect(screen.queryByText('새 약관 동의 필요')).not.toBeInTheDocument());
    expect(mockDb.findUser(user.userId)?.profile?.agreements.MARKETING?.version).toBe('v1');
  });

  it('이 앱에 들어 있는 글의 판이 지금 판과 다르면 켜지 않고, 끄는 것은 언제나 된다', async () => {
    const user = member(true);
    server.use(
      http.get('*/terms', () =>
        HttpResponse.json(
          ok([
            { type: 'TERMS_OF_SERVICE', required: true, version: 'v1' },
            { type: 'PRIVACY_COLLECTION', required: true, version: 'v1' },
            { type: 'MARKETING', required: false, version: 'v2' },
          ]),
        ),
      ),
    );
    open();
    const toggle = await screen.findByRole('checkbox', {
      name: '(선택) 여행 혜택 · 알림 수신에 동의합니다',
    });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await waitFor(() => expect(toggle).toBeEnabled());

    await userEvent.click(toggle);
    expect(await screen.findByText(/약관의 글이 지금 판과 달라/)).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
    expect(mockDb.findUser(user.userId)?.profile?.agreements.MARKETING).toBeUndefined();
  });
});

describe('설정: 회원 탈퇴 (DELETE /users/me)', () => {
  const confirmAndWithdraw = async () => {
    const box = await screen.findByRole('checkbox', {
      name: '여행자(여권) 정보와 패스키가 함께 삭제되는 것을 확인했습니다',
    });
    expect(screen.getByRole('button', { name: '회원 탈퇴' })).toBeDisabled();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: '회원 탈퇴' }));
  };

  it('여행자(여권) 정보와 패스키가 함께 삭제된다고 알리고, 패스키로 본인을 확인한 뒤 토큰을 실어 탈퇴한다', async () => {
    const user = member();
    mockDb.addPasskey({
      userId: user.userId,
      credentialId: 'cred-1',
      transports: ['internal'],
      backedUp: false,
    });
    const { withdrawals } = record();
    const router = open();

    const panel = (await screen.findByRole('heading', { name: '회원 탈퇴' })).closest('section')!;
    expect(
      within(panel).getByText(/등록한 여행자\(여권\) 정보와 패스키가 함께 삭제/),
    ).toBeInTheDocument();
    await confirmAndWithdraw();

    await waitFor(() => expect(router.state.location.pathname).toBe(routes.landing));
    expect(passkey.asserted).toBe(1);
    expect(withdrawals).toHaveLength(1);
    expect(withdrawals[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.get()).toBeNull();
    expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeTruthy();
  });

  it('패스키가 없으면 재확인 없이 헤더를 빼고 보낸다', async () => {
    const user = member();
    const { withdrawals } = record();
    const router = open();

    await confirmAndWithdraw();

    await waitFor(() => expect(router.state.location.pathname).toBe(routes.landing));
    expect(passkey.asserted).toBe(0);
    expect(withdrawals).toEqual([null]);
    expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeTruthy();
  });

  it('패스키가 없고 로그인한 지 10분이 지났으면(PASSKEY403_6) 다시 로그인하도록 안내한다', async () => {
    member();
    const { status, message } = passkeyError('PASSKEY403_6');
    server.use(
      http.delete('*/users/me', () =>
        HttpResponse.json(failure('PASSKEY403_6', message), { status }),
      ),
    );
    const router = open();

    await confirmAndWithdraw();

    expect(await screen.findByRole('alert')).toHaveTextContent('다시 로그인한 뒤 진행해 주세요');
    await userEvent.click(screen.getByRole('button', { name: '다시 로그인' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(routes.login));
    expect(router.state.location.search).toBe(`?returnTo=${encodeURIComponent(routes.account)}`);
    expect(session.get()).toBeNull();
  });

  it('본인 확인을 마친 사이 다른 탭에서 다른 계정으로 로그인했으면 탈퇴 요청을 보내지 않는다', async () => {
    const user = member();
    mockDb.addPasskey({
      userId: user.userId,
      credentialId: 'cred-1',
      transports: ['internal'],
      backedUp: false,
    });
    const { withdrawals } = record();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let asked!: () => void;
    const started = new Promise<void>((r) => (asked = r));
    server.use(
      http.post('*/step-up/verify', async () => {
        asked();
        await gate;
      }),
    );
    open();

    await confirmAndWithdraw();
    await started;
    const other = signInMockElsewhere({
      sub: 'other',
      email: 'other@example.com',
      name: '다른사람',
    });
    release();

    // 화면은 새 사람의 것으로 다시 그려진다(RequireSession). 확인 체크는 풀려 있다
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', {
          name: '여행자(여권) 정보와 패스키가 함께 삭제되는 것을 확인했습니다',
        }),
      ).not.toBeChecked(),
    );
    await delay(100);
    expect(withdrawals).toEqual([]);
    expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeUndefined();
    expect(mockDb.findUser(other.userId)?.withdrawnAt).toBeUndefined();
    expect(session.get()?.user.userId).toBe(other.userId);
  });

  it('저장소를 쓸 수 없는 브라우저에서도 탈퇴를 마치면 첫 화면으로 가고 로그인 상태를 지운다', async () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    onTestFinished(() => blocked.mockRestore());
    const user = member();
    const router = open();

    await confirmAndWithdraw();

    await waitFor(() => expect(router.state.location.pathname).toBe(routes.landing));
    expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeTruthy();
    await waitFor(() => expect(session.get()).toBeNull());
  });

  it.each([
    ['', false],
    [' (이 탭의 로그인은 저장소에 쓰지 못한 경우)', true],
  ])(
    '탈퇴 응답을 받는 사이 다른 탭이 다른 계정으로 로그인했으면, storage 이벤트가 오기 전이어도 그 로그인 상태를 지우지 않는다%s',
    async (_, unsaved) => {
      const blocked = vi.spyOn(Storage.prototype, 'setItem');
      if (unsaved) {
        blocked.mockImplementation(() => {
          throw new DOMException('가득 참', 'QuotaExceededError');
        });
      }
      onTestFinished(() => blocked.mockRestore());
      const user = member();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let asked!: () => void;
      const started = new Promise<void>((r) => (asked = r));
      server.use(
        http.delete('*/users/me', async () => {
          asked();
          await gate;
        }),
      );
      const router = open();

      await confirmAndWithdraw();
      await started;
      blocked.mockRestore();
      const other = signInMockElsewhere(
        { sub: 'other', email: 'other@example.com', name: '다른사람' },
        { notify: false },
      );
      expect(session.get()?.user.userId).toBe(user.userId); // 이 탭은 아직 모른다
      release();

      await waitFor(() => expect(session.get()?.user.userId).toBe(other.userId));
      await delay(100);
      expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeTruthy();
      expect(localStorage.getItem('tp.auth')).toContain('other@example.com');
      expect(router.state.location.pathname).toBe(routes.account);
    },
  );

  it('재확인 토큰이 만료됐거나 이미 썼으면(PASSKEY403_3) 재확인부터 다시 하라고 한다', async () => {
    const user = member();
    mockDb.addPasskey({
      userId: user.userId,
      credentialId: 'cred-1',
      transports: ['internal'],
      backedUp: false,
    });
    const { status, message } = passkeyError('PASSKEY403_3');
    server.use(
      http.delete('*/users/me', () =>
        HttpResponse.json(failure('PASSKEY403_3', message), { status }),
      ),
    );
    open();

    await confirmAndWithdraw();

    expect(await screen.findByRole('alert')).toHaveTextContent('본인 확인부터 다시 해 주세요');
    expect(session.get()).not.toBeNull();
    expect(mockDb.findUser(user.userId)?.withdrawnAt).toBeUndefined();
  });
});
