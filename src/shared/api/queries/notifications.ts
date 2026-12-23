import { useCallback, useRef } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';
import { getUnreadCount, listNotifications, markRead } from '../notifications';
import { queryKeys } from './keys';
import { retryTrip } from './trips';

/** 내 알림. 화면을 열 때마다 다시 묻는다. 다음 쪽은 [더 보기]로 받는다 */
export const useNotifications = (owner: number) =>
  useInfiniteQuery({
    queryKey: queryKeys.notificationList(owner),
    queryFn: ({ pageParam }) => listNotifications(owner, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore,
    staleTime: 0,
    retry: retryTrip,
  });

/** 읽지 않은 알림 수. 실시간 알림이 없어 종이 새로 그려질 때(화면을 옮길 때)마다 묻는다. 실패하면 알던 수를 그대로 둔다 */
export const useUnreadCount = (owner: number) =>
  useQuery({
    queryKey: queryKeys.unreadCount(owner),
    queryFn: () => getUnreadCount(owner),
    staleTime: 0,
    retry: false,
  });

/** 알림을 읽은 것으로 하고 종의 수를 맞춘다. 받아 둔 목록은 그대로 둔다: 보고 있는 동안 어느 것이 새 알림인지 남긴다 */
export function useMarkRead() {
  const client = useQueryClient();
  const sent = useRef(0);
  return useCallback(
    async (owner: number, upTo: number) => {
      const turn = (sent.current += 1);
      const unread = await markRead(owner, upTo);
      const queryKey = queryKeys.unreadCount(owner);
      // 읽기 전에 물은 옛 수가 나중에 돌아와 덮지 않게 한다
      await client.cancelQueries({ queryKey });
      // 읽음을 이어서 보냈으면 마지막 답만 쓴다. 먼저 보낸 답이 늦게 와서 그 뒤에 온 알림을 지우지 않게 한다
      if (turn !== sent.current || session.get()?.user.userId !== owner) return;
      client.setQueryData(queryKey, unread);
    },
    [client],
  );
}
