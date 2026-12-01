import type { QueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';

/**
 * 로그아웃하거나(다른 탭 · 로그인 만료 포함) 다른 사람으로 바뀌면 받아 둔 값(검색 · 조합 · 추천 장소 등)을 모두 비운다.
 * 같은 탭을 다음 사람이 쓸 때 앞 사람의 숙소와 추천이 보이지 않게 한다. 돌려주는 함수로 구독을 끊는다.
 */
export function clearOnSignOut(client: QueryClient): () => void {
  let userId = session.get()?.user.userId;
  return session.subscribe(() => {
    const next = session.get()?.user.userId;
    if (userId !== undefined && next !== userId) {
      // 진행 중인 요청이 비운 뒤에 돌아와 앞 사람의 값을 다시 넣지 않게 먼저 멈춘다
      void client.cancelQueries();
      client.clear();
    }
    userId = next;
  });
}
