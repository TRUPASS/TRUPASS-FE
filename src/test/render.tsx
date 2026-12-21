import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

/** 테스트마다 새 QueryClient 를 만든다. 실패한 요청을 다시 보내지 않는다 */
export function newQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

/** 화면을 QueryClientProvider 안에 그린다 (앱의 providers.tsx 처럼). 쓴 QueryClient 도 돌려준다 */
export function renderWithQuery(ui: ReactElement, client = newQueryClient()) {
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}
