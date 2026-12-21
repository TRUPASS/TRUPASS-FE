// 결제 권한의 순서 기록. 서버는 등록한 순서대로 번호를 붙이므로, 이미 지나간 번호보다 작으면 낡은 응답이다.
import type { QueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';

/** 지금 로그인한 사람. 로그인하지 않았으면 undefined */
export const currentUserId = () => session.get()?.user.userId;

/**
 * 캐시와 사람마다 지금까지 지나간 가장 큰 결제 권한 번호를 적어 두는 기록을 만든다.
 * 로그아웃하면 캐시는 비우지만 QueryClient 는 그대로 쓴다. 앞 사람의 번호로 다음 사람의 권한을 낡았다고 보지 않게 사람별로 나눈다.
 */
export function createMandateOrder() {
  const records = new WeakMap<QueryClient, Map<number | undefined, number>>();
  /** userId 의 이 번호가 지나갔다고 적는다. 이미 더 큰 번호가 지나갔으면 적지 않고 false 를 돌려준다 */
  return function note(
    queryClient: QueryClient,
    mandateId: number,
    userId: number | undefined = currentUserId(),
  ): boolean {
    const byUser = records.get(queryClient) ?? new Map<number | undefined, number>();
    records.set(queryClient, byUser);
    if (mandateId < (byUser.get(userId) ?? 0)) return false;
    byUser.set(userId, mandateId);
    return true;
  };
}
