import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type InitialEntry } from 'react-router';
import { onTestFinished } from 'vitest';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { routes } from '@/app/routes';
import { PlacesPage } from '@/pages/PlacesPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { SearchingPage } from '@/pages/SearchingPage';
import { SearchPage } from '@/pages/SearchPage';

/**
 * 새 검색 → 검색 중 → 결과 → 추천 장소 화면을 한 라우터에 올린다. 로그인 · 결제 권한 화면은 글자 하나로 대신한다.
 * staleTime 을 주면 앱(providers.tsx)처럼 받은 값을 그동안 다시 묻지 않는다.
 */
export function renderSearchApp(entry: InitialEntry, { staleTime }: { staleTime?: number } = {}) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: staleTime ?? 0 },
      mutations: { retry: false },
    },
  });
  const router = createMemoryRouter(
    [
      { path: routes.search, element: <SearchPage /> },
      { path: routes.searching, element: <SearchingPage /> },
      { path: routes.results, element: <ResultsPage /> },
      { path: routes.places, element: <PlacesPage /> },
      { path: routes.mandate, element: <p>결제 권한 화면</p> },
      { path: routes.autoPay, element: <p>남은 시간 화면</p> },
      { path: routes.login, element: <p>로그인 화면</p> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // 앱(providers.tsx)처럼 로그아웃하거나 다른 사람으로 바뀌면 받아 둔 값을 비운다. 화면이 세션을 구독한 뒤에 붙인다
  onTestFinished(clearOnSignOut(client));
  return router;
}

/** 라우터가 지금 보여 주는 주소 (경로 + 쿼리) */
export const where = (router: ReturnType<typeof renderSearchApp>) =>
  router.state.location.pathname + router.state.location.search;
