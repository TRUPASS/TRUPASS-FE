import type { QueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';

/**
 * 로그아웃하거나(다른 탭 · 로그인 만료 포함) 다른 사람으로 바뀌면 받아 둔 값(검색 · 조합 · 추천 장소 등)을 모두 비운다.
 * 같은 탭을 다음 사람이 쓸 때 앞 사람의 숙소와 추천이 보이지 않게 한다. 돌려주는 함수로 구독을 끊는다.
 * 적어 둔 검색 문장도 함께 본다(prompts.sync): 직접 로그아웃했거나 탈퇴했거나 다른 사람이 로그인했으면 지우고, 만료 · 폐기면 남긴다.
 * 로그인을 저장하는 그 자리에서(session.set) 불리므로, 로그인한 뒤 적어 둔 문장으로 검색을 시작하러 가기(afterLogin) 전에 지워진다.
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
    prompts.sync();
  });
}
