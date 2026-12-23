import { screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { LandingFooter } from '@/features/landing/LandingFooter';
import { renderWithQuery } from '@/test/render';
import { PlacesPage } from './PlacesPage';
import { ResultsPage } from './ResultsPage';
import { SearchPage } from './SearchPage';

const mode = vi.hoisted(() => ({ authMode: 'off' }));
vi.mock('@/shared/auth/mode', () => mode);

const LIVE = '테스트 환경에서 조회합니다';
const SAMPLE = '시안용 예시입니다';

function open(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <LandingFooter onStart={() => {}} onHow={() => {}} onTop={() => {}} />,
      },
      { path: '/search', element: <SearchPage /> },
      { path: '/results', element: <ResultsPage /> },
      { path: '/places', element: <PlacesPage /> },
    ],
    { initialEntries: [path] },
  );
  renderWithQuery(<RouterProvider router={router} />);
  return within(screen.getByRole('contentinfo'));
}

describe('요금이 무엇인지 적는 안내', () => {
  it.each(['/', '/search', '/results', '/places'])(
    '로그인 없이 화면만 보는 설정이면 %s 에 조회한다고 적지 않는다',
    (path) => {
      mode.authMode = 'off';
      open(path);
      expect(screen.getByRole('contentinfo')).toHaveTextContent(SAMPLE);
      expect(document.body).not.toHaveTextContent(LIVE);
    },
  );

  it.each(['/results', '/results?rev=2', '/places'])(
    '로그인을 켠 설정에서도 검색 번호 없이 연 %s 는 예시라고 적는다',
    (path) => {
      mode.authMode = 'google';
      open(path);
      expect(screen.getByRole('contentinfo')).toHaveTextContent(SAMPLE);
      expect(document.body).not.toHaveTextContent(LIVE);
    },
  );
});
