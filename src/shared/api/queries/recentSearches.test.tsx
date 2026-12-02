import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { mockDb } from '@/mocks/db';
import { signInMock } from '@/test/mockSession';
import { queryKeys } from './keys';
import { RECENT_SEARCH_LIMIT, useRecentSearches } from './searches';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

function setup(enabled?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useRecentSearches({ enabled }), { wrapper });
  return { client, result };
}

describe('최근 검색 (useRecentSearches)', () => {
  it('내 검색을 최근에 한 것부터 다섯 건까지 받는다', async () => {
    const user = signInMock();
    for (let i = RECENT_SEARCH_LIMIT + 1; i >= 1; i -= 1) {
      mockDb.createSearch({
        userId: user.userId,
        flightSentence: '12월 18일 인천에서 도쿄',
        staySentence: '',
        experienceSentence: '',
        startedAt: Date.now() - i * 60_000,
      });
    }
    const { client, result } = setup();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((s) => s.searchId)).toEqual([6, 5, 4, 3, 2]);
    expect(result.current.data?.[0]).toMatchObject({
      versionNo: 1,
      status: 'COMPLETED',
      flightSentence: '12월 18일 인천에서 도쿄',
      destinationText: '도쿄',
      departureDate: '2026-12-18',
      returnDate: '2026-12-21',
      nights: 3,
      adultCount: 2,
    });
    expect(client.getQueryData(queryKeys.recentSearches)).toEqual(result.current.data);
  });

  it('enabled 가 false 면 묻지 않는다', async () => {
    signInMock();
    const { result } = setup(false);

    await new Promise((r) => setTimeout(r, 100));
    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.data).toBeUndefined();
  });

  it('키는 검색 한 건에 딸린 키들의 앞부분이 아니다 (검색 키를 무효화해도 같이 지워지지 않는다)', () => {
    const [head] = queryKeys.recentSearches;
    for (const key of [
      queryKeys.searchVersion(1, 1),
      queryKeys.searchProgress(1, 1),
      queryKeys.combination(1, 1),
      queryKeys.searchOffers(1, 1),
      queryKeys.places(1, 1),
      queryKeys.searchHistory(1),
    ]) {
      expect(key[0]).not.toBe(head);
    }
  });
});
