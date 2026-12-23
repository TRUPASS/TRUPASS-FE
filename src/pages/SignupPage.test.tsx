import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DesignLayout } from '@/app/layout/DesignLayout';
import { routes } from '@/app/routes';
import { SessionSync } from '@/app/SessionSync';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { signInMock } from '@/test/mockSession';
import { renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { SignupPage } from './SignupPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

afterEach(() => {
  for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
});

/** 앱처럼 SessionSync 와 디자인 화면의 틀(DesignLayout) 안에 화면을 올린다 */
function open(entry: string) {
  const router = createMemoryRouter(
    [
      {
        element: <DesignLayout />,
        children: [
          { path: routes.landing, element: <p>랜딩 화면</p> },
          { path: routes.login, element: <p>로그인 화면</p> },
          { path: routes.signup, element: <SignupPage /> },
          { path: routes.search, element: <p>새 검색 화면</p> },
          { path: routes.trips, element: <p>내 여행 화면</p> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  renderWithQuery(
    <>
      <SessionSync />
      <RouterProvider router={router} />
    </>,
  );
  return router;
}

const TRAVELER = { sub: 'traveler', email: 'traveler@example.com', name: '여행자' };
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const submit = () => userEvent.click(screen.getByRole('button', { name: '가입하고 검색 시작' }));

/** 약관은 지금 판(GET /terms)을 받은 뒤에 체크할 수 있다 */
const termsReady = () => waitFor(() => expect(box('(필수) Trupass 이용약관')).toBeEnabled());

/** 닉네임 말고 나머지 칸을 채운다: 1994년 · 여성 · 문화 · 예술 + 건축 · 도시 산책 · 필수 약관 */
async function fillRest() {
  await userEvent.selectOptions(screen.getByLabelText('출생 연도'), '1994');
  await userEvent.click(screen.getByRole('radio', { name: '여성' }));
  await userEvent.click(box('문화 · 예술'));
  await userEvent.click(box('건축 · 도시 산책'));
  await termsReady();
  await userEvent.click(box('(필수) Trupass 이용약관'));
  await userEvent.click(box('(필수) 개인정보 수집 · 이용'));
}

describe('회원 정보 입력 (PUT /users/me/profile)', () => {
  it('입력한 값을 백엔드 모양으로 저장하고, 저장한 내 정보로 로그인 상태를 바꾼 뒤 새 검색으로 간다', async () => {
    const user = signInMock(TRAVELER, { profile: false });
    const sent: unknown[] = [];
    server.use(
      http.put('*/users/me/profile', async ({ request }) => {
        sent.push(await request.clone().json());
      }),
    );
    const router = open(routes.signup);

    // 닉네임은 Google 계정의 이름, 나머지는 비어 있고 약관도 체크하지 않은 채 연다
    expect(await screen.findByLabelText('닉네임')).toHaveValue('여행자');
    expect(screen.getByLabelText('출생 연도')).toHaveValue('');
    expect(screen.getByRole('radio', { name: '선택 안 함' })).toBeChecked();
    expect(box('(필수) Trupass 이용약관')).not.toBeChecked();
    // 약관 옆에 지금 판(GET /terms)을 적는다
    expect((await screen.findAllByText('v1')).length).toBe(3);

    await userEvent.clear(screen.getByLabelText('닉네임'));
    await userEvent.type(screen.getByLabelText('닉네임'), ' 도쿄여행자 ');
    await fillRest();
    await submit();

    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(routes.search);
    expect(sent).toEqual([
      {
        nickname: '도쿄여행자',
        birthYear: 1994,
        gender: 'FEMALE',
        interests: ['CULTURE', 'ARCHITECTURE'],
        agreements: { termsOfService: true, privacyCollection: true, marketing: false },
      },
    ]);
    expect(session.get()?.user).toMatchObject({
      userId: user.userId,
      nickname: '도쿄여행자',
      profileCompleted: true,
    });
    expect(mockDb.findUser(user.userId)?.profile).toMatchObject({ nickname: '도쿄여행자' });
  });

  it('랜딩에서 문장을 적고 들어왔으면(?from=search) 저장한 뒤 그 문장으로 검색을 시작하러 간다', async () => {
    signInMock(TRAVELER, { profile: false });
    prompts.put('flight', '부산에서 오사카');
    const router = open(`${routes.signup}?from=search`);

    await screen.findByLabelText('닉네임');
    await fillRest();
    await submit();

    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?start=1');
  });

  it('출생 연도를 고르지 않으면 보내지 않고 그 칸 아래에 이유를 보인다', async () => {
    signInMock(TRAVELER, { profile: false });
    let calls = 0;
    server.use(
      http.put('*/users/me/profile', () => {
        calls += 1;
      }),
    );
    open(routes.signup);
    await screen.findByLabelText('닉네임');
    await termsReady();
    await userEvent.click(box('약관 전체 동의'));

    await submit();

    expect(screen.getByText('출생 연도를 골라 주세요.')).toBeInTheDocument();
    expect(screen.getByLabelText('출생 연도')).toHaveFocus();
    expect(calls).toBe(0);
  });

  it('서버가 칸을 거절하면(COMMON400_1) 서버 문구를 그 칸 아래에 그대로 보이고 이 화면에 남는다', async () => {
    signInMock(TRAVELER, { profile: false });
    server.use(
      http.put('*/users/me/profile', () =>
        HttpResponse.json(
          failure('COMMON400_1', '입력값이 올바르지 않습니다.', {
            nickname: '닉네임은 2~12자로 입력해 주세요.',
          }),
          { status: 400 },
        ),
      ),
    );
    open(routes.signup);
    await screen.findByLabelText('닉네임');
    await fillRest();

    await submit();

    expect(await screen.findByText('닉네임은 2~12자로 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByLabelText('닉네임')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('heading', { name: '회원 정보 입력' })).toBeInTheDocument();
    expect(session.get()?.user.profileCompleted).toBe(false);
  });

  it('출생 연도가 올해보다 뒤라고 거절하면(USER400_1) 출생 연도 칸 아래에 보인다', async () => {
    signInMock(TRAVELER, { profile: false });
    server.use(
      http.put('*/users/me/profile', () =>
        HttpResponse.json(failure('USER400_1', '출생 연도가 올바르지 않습니다.'), { status: 400 }),
      ),
    );
    open(routes.signup);
    await screen.findByLabelText('닉네임');
    await fillRest();

    await submit();

    expect(await screen.findByText('출생 연도가 올바르지 않습니다.')).toBeInTheDocument();
    expect(screen.getByLabelText('출생 연도')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('회원 정보 입력의 약관 판 (GET /terms)', () => {
  /** 보낸 회원 정보 저장 본문 */
  function recordProfileBodies() {
    const sent: unknown[] = [];
    server.use(
      http.put('*/users/me/profile', async ({ request }) => {
        sent.push(await request.clone().json());
      }),
    );
    return sent;
  }

  it('약관 판을 받지 못하면 체크할 수 없고 다시 시도를 둔다', async () => {
    signInMock(TRAVELER, { profile: false });
    server.use(
      http.get('*/terms', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류입니다.'), { status: 500 }),
      ),
    );
    open(routes.signup);

    expect(
      await screen.findByText('약관 판을 확인하지 못했습니다. 다시 시도해 주세요.'),
    ).toBeInTheDocument();
    expect(box('약관 전체 동의')).toBeDisabled();
    expect(box('(필수) Trupass 이용약관')).toBeDisabled();

    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await termsReady();
    expect(screen.getAllByText('v1').length).toBe(3);
  });

  it('저장 직전에 판이 바뀌었으면 보내지 않고 체크를 푼다. 새 글은 새로고침해야 있으므로 그 약관의 동의를 받지 않는다', async () => {
    signInMock(TRAVELER, { profile: false });
    let version = 'v1';
    server.use(
      http.get('*/terms', () =>
        HttpResponse.json(
          ok([
            { type: 'TERMS_OF_SERVICE', required: true, version },
            { type: 'PRIVACY_COLLECTION', required: true, version: 'v1' },
            { type: 'MARKETING', required: false, version: 'v1' },
          ]),
        ),
      ),
    );
    const sent = recordProfileBodies();
    open(routes.signup);
    await screen.findByLabelText('닉네임');
    await fillRest();
    version = 'v2';
    await submit();

    expect(await screen.findByText(/약관이 다시 바뀌었습니다/)).toBeInTheDocument();
    expect(screen.getByText('v2')).toBeInTheDocument();
    expect(box('(필수) Trupass 이용약관')).not.toBeChecked();
    expect(screen.getByLabelText('출생 연도')).toHaveValue('1994'); // 다른 칸은 그대로 둔다
    expect(screen.getByText(/Trupass 이용약관의 글이 지금 판과 달라/)).toHaveTextContent(
      '적은 내용은 다시 입력해야 합니다.',
    );
    expect(screen.getByRole('button', { name: '새로고침' })).toBeInTheDocument();
    expect(box('(필수) Trupass 이용약관')).toBeDisabled();
    expect(box('약관 전체 동의')).toBeDisabled();
    expect(box('(필수) 개인정보 수집 · 이용')).toBeEnabled();

    await userEvent.click(box('(필수) 개인정보 수집 · 이용'));
    await submit();
    expect(await screen.findByText(/필수 약관에 동의/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('선택 약관만 글의 판이 다르면 그 약관만 잠그고 가입은 받는다', async () => {
    signInMock(TRAVELER, { profile: false });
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
    const sent = recordProfileBodies();
    open(routes.signup);
    await screen.findByLabelText('닉네임');
    await fillRest();
    expect(box('(선택) 여행 혜택 · 알림 수신')).toBeDisabled();
    await submit();
    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
    expect(sent).toMatchObject([{ agreements: { marketing: false } }]);
  });

  it('[보기]는 약관을 창으로 띄우고, 닫아도 적던 내용이 그대로다', async () => {
    signInMock(TRAVELER, { profile: false });
    const router = open(routes.signup);
    await screen.findByLabelText('닉네임');
    await fillRest();
    for (const [name, title] of [
      ['Trupass 이용약관 보기', '이용약관'],
      ['개인정보 수집 · 이용 보기', '개인정보 처리방침'],
      ['여행 혜택 · 알림 수신 보기', '마케팅 정보 수신'],
    ] as const) {
      await userEvent.click(screen.getByRole('button', { name }));
      const dialog = await screen.findByRole('dialog', { name: title });
      await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(router.state.location.pathname).toBe(routes.signup);
    expect(screen.getByLabelText('출생 연도')).toHaveValue('1994');
    expect(box('(필수) Trupass 이용약관')).toBeChecked();
  });
});

describe('회원 정보 입력 전이면 회원 화면을 막는다 (DesignLayout)', () => {
  it('서버로 확인해 보니 입력을 마치지 않았으면 회원 화면에서 회원 정보 입력으로 보낸다', async () => {
    signInMock(TRAVELER, { profile: false });
    const router = open(routes.trips);

    expect(await screen.findByRole('heading', { name: '회원 정보 입력' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(routes.signup);
  });

  it('기기에 남은 값이 "입력 전"이어도 서버가 마쳤다고 하면(다른 기기에서 입력) 막지 않는다', async () => {
    const user = signInMock(TRAVELER, { profile: false });
    mockDb.completeProfile(user.userId);
    open(routes.trips);

    expect(screen.getByText('내 여행 화면')).toBeInTheDocument();
    await waitFor(() => expect(session.get()?.user.profileCompleted).toBe(true));
    expect(screen.getByText('내 여행 화면')).toBeInTheDocument();
  });

  it('랜딩은 입력 전이어도 그대로 보여 준다', async () => {
    signInMock(TRAVELER, { profile: false });
    open(routes.landing);

    await waitFor(() => expect(session.confirmed()).toBe(true));
    expect(screen.getByText('랜딩 화면')).toBeInTheDocument();
  });

  it('이미 입력을 마친 사람이 회원 정보 입력을 열면 다음 화면으로 보낸다', async () => {
    signInMock(TRAVELER);
    const router = open(routes.signup);

    expect(await screen.findByText('새 검색 화면')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(routes.search);
  });
});
