import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DesignLayout } from '@/app/layout/DesignLayout';
import { routes } from '@/app/routes';
import { SessionSync } from '@/app/SessionSync';
import { COMPANY, COMPANY_LABEL } from '@/features/terms/company';
import { LEGAL_DOCUMENTS, LEGAL_ORDER } from '@/features/terms/documents';
import { mockDb } from '@/mocks/db';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { renderWithQuery } from '@/test/render';
import { LegalPage } from './LegalPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

function open(entry: string) {
  const router = createMemoryRouter(
    [
      {
        element: <DesignLayout />,
        children: LEGAL_ORDER.map((key) => ({
          path: LEGAL_DOCUMENTS[key].path,
          element: <LegalPage name={key} />,
        })),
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

describe('약관 화면', () => {
  it.each(LEGAL_ORDER.map((key) => [LEGAL_DOCUMENTS[key].path, key] as const))(
    '%s 는 로그인 없이 열리고, 판과 모든 조항을 보여 준다',
    async (path, key) => {
      open(path);
      const doc = LEGAL_DOCUMENTS[key];
      expect(await screen.findByRole('heading', { level: 1, name: doc.title })).toBeInTheDocument();
      const article = screen.getByRole('article');
      expect(within(article).getByText(/판 v1/)).toBeInTheDocument();
      expect(
        within(article)
          .getAllByRole('heading', { level: 2 })
          .map((h) => h.textContent),
      ).toEqual(doc.sections.map((section) => section.title));
    },
  );

  it('다른 약관으로 옮겨 갈 수 있고, 지금 보는 약관을 표시한다', async () => {
    const router = open(routes.terms);
    const nav = await screen.findByRole('navigation', { name: '약관' });
    expect(within(nav).getByRole('link', { name: '이용약관' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await userEvent.click(within(nav).getByRole('link', { name: '마케팅 정보 수신' }));
    expect(router.state.location.pathname).toBe(routes.marketingTerms);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('마케팅 정보 수신');
  });

  it('아직 정해지지 않은 회사 정보는 "준비 중"으로 보인다', async () => {
    open(routes.terms);
    const article = await screen.findByRole('article');
    const row = within(article).getByText(COMPANY_LABEL.businessNo).closest('.kv')!;
    expect(row).toHaveTextContent(COMPANY.businessNo ?? '준비 중');
    expect(within(article).getByText(/시행일/)).toHaveTextContent(
      COMPANY.effectiveDate ?? '준비 중',
    );
  });

  it('개인정보 처리방침은 탈퇴하면 지우는 정보와 남는 기록, 백업 기간을 적는다', async () => {
    open(routes.privacy);
    const article = await screen.findByRole('article');
    const section = (title: string) =>
      within(article).getByRole('heading', { level: 2, name: title }).parentElement!;
    expect(article).toHaveTextContent('카드번호 전체는 받지 않습니다');

    // 카드는 결제사에 맡긴 토큰까지 지운다. 다만 진행 중인 주문이 쓰는 것은 주문이 끝난 뒤다
    const erased = section('6. 탈퇴하면 지우는 정보');
    expect(erased).toHaveTextContent(
      '등록한 카드의 카드사 · 끝 네 자리 · 유효기간 · 결제용 토큰. 결제사에 맡긴 토큰도 지웁니다.',
    );
    expect(erased).toHaveTextContent(
      '결제가 진행 중인 주문의 여권 정보와 카드는 그 주문이 끝난 뒤 지웁니다.',
    );

    // 주문과 결제 권한에 적힌 것은 남는다. 등록한 카드의 결제용 토큰은 남지 않는다
    const kept = section('7. 탈퇴해도 남는 기록');
    expect(kept).toHaveTextContent('여행자의 이름 · 생년월일 · 성별 · 국적');
    expect(kept).toHaveTextContent('결제한 카드의 카드사와 끝 네 자리');
    expect(kept).toHaveTextContent(
      '결제 권한 기록 (서명 원본 · 이름 · 이메일 · 한도와 기간 · 카드사와 카드 끝 네 자리)',
    );
    expect(kept).not.toHaveTextContent('토큰');

    expect(article).toHaveTextContent('배포 7번 동안 남습니다');
    expect(article).toHaveTextContent('로그아웃하면 로그인 토큰과 검색 문장을 모두 지웁니다');
  });

  it('회원 정보 입력 전이거나 필수 약관이 지난 판이어도 막지 않고 글을 보여 준다', async () => {
    const user = signInMock();
    mockDb.setAgreementVersion(user.userId, 'TERMS_OF_SERVICE', 'v0');
    const router = open(routes.terms);
    await vi.waitFor(() => expect(session.confirmed()).toBe(true));
    expect(screen.getByRole('article')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe(routes.terms);
  });
});
