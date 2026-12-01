import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/shared/api/queries/keys';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { clearOnSignOut } from './clearOnSignOut';

describe('로그아웃하면 받아 둔 값 비우기', () => {
  it('로그아웃하면 검색 · 추천 장소 캐시를 비우고, 토큰만 바뀌면 그대로 둔다', () => {
    signInMock();
    const client = new QueryClient();
    const stop = clearOnSignOut(client);
    client.setQueryData(queryKeys.places(1, 1), { recommendationNo: 1 });

    // 같은 사람의 토큰 교체
    session.set({ ...session.get()!, accessToken: 'next-access' });
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual({ recommendationNo: 1 });

    const cancel = vi.spyOn(client, 'cancelQueries');
    session.clear();
    expect(cancel).toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.places(1, 1))).toBeUndefined();
    stop();
  });

  it('로그인하지 않은 상태에서 로그인하면 비우지 않는다', () => {
    const client = new QueryClient();
    const stop = clearOnSignOut(client);
    client.setQueryData(queryKeys.places(1, 1), { recommendationNo: 1 });
    signInMock();
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual({ recommendationNo: 1 });
    stop();
  });
});
