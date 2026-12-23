import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DesignLayout } from '@/app/layout/DesignLayout';
import { routes } from '@/app/routes';
import { SessionSync } from '@/app/SessionSync';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { AccountPage } from '@/pages/AccountPage';
import { queryKeys } from '@/shared/api/queries/keys';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { renderWithQuery } from '@/test/render';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

function open(entry: string = routes.search) {
  const router = createMemoryRouter(
    [
      {
        element: <DesignLayout />,
        children: [
          { path: routes.landing, element: <p>랜딩 화면</p> },
          { path: routes.search, element: <p>새 검색 화면</p> },
          { path: routes.account, element: <AccountPage /> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  const { client } = renderWithQuery(
    <>
      <SessionSync />
      <RouterProvider router={router} />
    </>,
  );
  return Object.assign(router, { client });
}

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

/** 약관 판(GET /terms). 부를 때마다 version 으로 지금 판을 정한다 */
const termsAt = (version: () => Partial<Record<'service' | 'privacy', string>>) =>
  http.get('*/terms', () => {
    const { service = 'v1', privacy = 'v1' } = version();
    return HttpResponse.json(
      ok([
        { type: 'TERMS_OF_SERVICE', required: true, version: service },
        { type: 'PRIVACY_COLLECTION', required: true, version: privacy },
        { type: 'MARKETING', required: false, version: 'v1' },
      ]),
    );
  });

describe('약관 재동의', () => {
  it('필수 약관이 지난 판이면 들어올 때 창을 띄우고, 동의하면 지금 회원 정보 그대로 약관만 다시 보낸 뒤 닫는다', async () => {
    const user = signInMock();
    mockDb.completeProfile(user.userId, {
      nickname: '도쿄여행자',
      birthYear: 1990,
      gender: 'MALE',
      interests: ['FOOD'],
      agreed: ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION', 'MARKETING'],
    });
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    const sent = recordProfileBodies();
    open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    // 지난 판인 필수 약관만 다시 묻고 옆에 지금 판을 적는다
    expect(
      within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' }),
    ).not.toBeChecked();
    expect(
      within(dialog).queryByRole('checkbox', { name: '(필수) 개인정보 수집 · 이용' }),
    ).toBeNull();
    expect(await within(dialog).findByText('v1 (새 판)')).toBeInTheDocument();
    // 닫을 수 없는 창이다
    expect(within(dialog).queryByRole('button', { name: '닫기' })).toBeNull();

    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('필수 약관에 다시 동의해 주세요.');
    expect(sent).toEqual([]);

    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent).toEqual([
      {
        nickname: '도쿄여행자',
        birthYear: 1990,
        gender: 'MALE',
        interests: ['FOOD'],
        agreements: { termsOfService: true, privacyCollection: true, marketing: true },
      },
    ]);
    expect(mockDb.findUser(user.userId)?.profile?.agreements.TERMS_OF_SERVICE?.version).toBe('v1');
    expect(screen.getByText('새 검색 화면')).toBeInTheDocument();
  });

  it('선택 약관(마케팅)만 지난 판이면 창을 띄우지 않는다', async () => {
    const user = signInMock();
    mockDb.completeProfile(user.userId, {
      agreed: ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION', 'MARKETING'],
    });
    mockDb.setAgreementVersion(user.userId, 'MARKETING', 'v0');
    open();

    await waitFor(() => expect(session.confirmed()).toBe(true));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('마케팅도 지난 판이면 체크하지 않은 채 함께 묻고, 고르지 않으면 수신을 끈 채 보낸다', async () => {
    const user = signInMock();
    mockDb.completeProfile(user.userId, {
      agreed: ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION', 'MARKETING'],
    });
    mockDb.setAgreementVersion(user.userId, 'PRIVACY_COLLECTION', 'v0');
    mockDb.setAgreementVersion(user.userId, 'MARKETING', 'v0');
    const sent = recordProfileBodies();
    open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    const marketing = within(dialog).getByRole('checkbox', {
      name: '(선택) 여행 혜택 · 알림 수신',
    });
    expect(marketing).not.toBeChecked();
    expect(within(dialog).getByText(/동의하지 않으면 수신이 해제됩니다/)).toBeInTheDocument();
    await waitFor(() => expect(marketing).toBeEnabled()); // 약관 판을 받은 뒤에 체크할 수 있다
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: '(필수) 개인정보 수집 · 이용' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sent).toMatchObject([
      { agreements: { termsOfService: true, privacyCollection: true, marketing: false } },
    ]);
  });

  it('동의하지 않고 로그아웃할 수 있다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    const router = open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    await userEvent.click(within(dialog).getByRole('button', { name: '로그아웃' }));

    await waitFor(() => expect(session.get()).toBeNull());
    expect(router.state.location.pathname).toBe(routes.landing);
  });

  it('창을 열 때 약관 판을 새로 받는다: 앞서 받아 둔 판이 있어도 지금 판을 보이고, 받기 전에는 체크도 동의도 받지 않는다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    let version = 'v0';
    let release: () => void = () => {};
    server.use(
      http.get('*/terms', async () => {
        await new Promise<void>((r) => (release = r));
        return HttpResponse.json(
          ok([
            { type: 'TERMS_OF_SERVICE', required: true, version },
            { type: 'PRIVACY_COLLECTION', required: true, version: 'v1' },
            { type: 'MARKETING', required: false, version: 'v1' },
          ]),
        );
      }),
    );
    const { client } = open();
    // 같은 탭에서 예전에 받아 둔 판 (회원 정보 입력 화면 등)
    client.setQueryData(queryKeys.terms, [
      { type: 'TERMS_OF_SERVICE', required: true, version: 'v0' },
    ]);
    version = 'v1';

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    const box = within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' });
    // 새로 받는 동안에는 체크도 동의도 받지 않는다: 앞 판(v0)을 보고 한 체크가 새 판(v1)의 동의가 되지 않게 한다
    expect(within(dialog).getByText('v0 (새 판)')).toBeInTheDocument();
    expect(box).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '동의하고 계속' })).toBeDisabled();
    release();
    expect(await within(dialog).findByText('v1 (새 판)')).toBeInTheDocument();
    expect(box).toBeEnabled();
    expect(box).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: '동의하고 계속' })).toBeEnabled();
  });

  it('체크한 뒤 화면의 판이 바뀌면 그 체크는 풀리고, 이 앱에 새 글이 없으므로 새로고침하게 한다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    const sent = recordProfileBodies();
    const { client } = open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    const box = within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.click(box);
    expect(box).toBeChecked();

    act(() => {
      client.setQueryData(queryKeys.terms, [
        { type: 'TERMS_OF_SERVICE', required: true, version: 'v2' },
      ]);
    });
    expect(await within(dialog).findByText('v2 (새 판)')).toBeInTheDocument();
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Trupass 이용약관의 글이 지금 판과 달라 동의를 받을 수 없습니다.',
    );
    expect(within(dialog).getByRole('button', { name: '새로고침' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '동의하고 계속' })).toBeDisabled();
    expect(sent).toEqual([]);
  });

  it('저장 직전에 묻지 않은 다른 필수 약관이 올라갔으면 보내지 않는다 (보지 않은 판에 동의한 것으로 적지 않는다)', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    let privacy = 'v1';
    server.use(termsAt(() => ({ privacy })));
    const sent = recordProfileBodies();
    open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    const box = within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.click(box);
    privacy = 'v2'; // 내 정보(GET /users/me)에는 아직 지난 판으로 나오지 않는다
    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('약관이 다시 바뀌었습니다');
    expect(sent).toEqual([]);
  });

  it('체크한 뒤 약관이 또 올라갔으면 보내지 않고 체크를 푼다. 이 앱의 글과 같은 판이 되면 다시 체크하게 한다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    let version = 'v1';
    server.use(termsAt(() => ({ service: version })));
    const sent = recordProfileBodies();
    const { client } = open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    expect(await within(dialog).findByText('v1 (새 판)')).toBeInTheDocument();
    const box = within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' });
    await userEvent.click(box);
    version = 'v2';
    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));

    expect(await within(dialog).findByText(/약관이 다시 바뀌었습니다/)).toBeInTheDocument();
    expect(await within(dialog).findByText('v2 (새 판)')).toBeInTheDocument();
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
    expect(sent).toEqual([]);

    version = 'v1';
    await act(() => client.invalidateQueries({ queryKey: queryKeys.terms }));
    await waitFor(() => expect(box).toBeEnabled());
    expect(box).not.toBeChecked();

    await userEvent.click(box);
    await userEvent.click(within(dialog).getByRole('button', { name: '동의하고 계속' }));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('[보기]로 글을 창으로 읽고 닫아도 체크는 그대로다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    const box = within(dialog).getByRole('checkbox', { name: '(필수) Trupass 이용약관' });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.click(box);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trupass 이용약관 보기' }));
    const text = await screen.findByRole('dialog', { name: '이용약관' });
    expect(within(text).getByText(/판 v1/)).toBeInTheDocument();
    await userEvent.click(within(text).getByRole('button', { name: '닫기' }));

    expect(screen.queryByRole('dialog', { name: '이용약관' })).toBeNull();
    expect(box).toBeChecked();
  });

  it('화면을 쓰는 사이 필수 약관이 바뀌었으면, 설정에서 저장할 때 보내지 않고 재동의 창을 띄운다', async () => {
    const user = signInMock();
    const sent = recordProfileBodies();
    open(routes.account);
    const save = await screen.findByRole('button', { name: '저장' });
    mockDb.setAgreementVersion(user.userId, 'PRIVACY_COLLECTION', 'v0');

    await userEvent.click(save);

    expect(await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' })).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('약관 판을 받지 못하면 동의 대신 다시 시도를 둔다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    server.use(
      http.get('*/terms', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류입니다.'), { status: 500 }),
      ),
    );
    open();

    const dialog = await screen.findByRole('dialog', { name: '약관이 바뀌었습니다' });
    expect(
      await within(dialog).findByText('약관 판을 확인하지 못했습니다. 다시 시도해 주세요.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '동의하고 계속' })).toBeDisabled();
    server.resetHandlers();
    await userEvent.click(within(dialog).getByRole('button', { name: '다시 시도' }));
    expect(await within(dialog).findByText('v1 (새 판)')).toBeInTheDocument();
  });
});
