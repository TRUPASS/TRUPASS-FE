import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DesignLayout } from '@/app/layout/DesignLayout';
import { routes } from '@/app/routes';
import { SessionSync } from '@/app/SessionSync';
import { mockDb } from '@/mocks/db';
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
});
