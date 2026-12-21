import { screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { TravelersPage } from '@/pages/TravelersPage';
import { renderWithQuery } from '@/test/render';

// 로그인 없이 화면만 보는 설정(off): 여행자를 묻지 않는다
vi.mock('@/shared/auth/mode', () => ({ authMode: 'off' }));

it('로그인 없이 화면만 볼 때는 여행자를 묻지 않고, 끝나지 않는 불러오는 중 표시도 두지 않는다', async () => {
  const router = createMemoryRouter([{ path: routes.travelers, element: <TravelersPage /> }], {
    initialEntries: [routes.travelers],
  });
  renderWithQuery(<RouterProvider router={router} />);

  expect(
    await screen.findByText('로그인하지 않고 화면만 보는 중이라 여행자를 불러오지 않습니다.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('여행자를 불러오는 중입니다')).not.toBeInTheDocument();
});
