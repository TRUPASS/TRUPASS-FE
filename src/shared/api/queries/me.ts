import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { authMode } from '@/shared/auth/mode';
import { session, useSession } from '@/shared/auth/session';
import { fetchMe, fetchTerms, saveProfile, type Me, type ProfileBody } from '../profile';
import { queryKeys } from './keys';

/**
 * 내 정보(회원 정보 · 약관 동의 · 재동의 필요 여부). 로그인한 사람마다 따로 받는다.
 * 앱을 열 때 SessionSync 가 한 번 받고, 화면(설정 · 재동의)은 받아 둔 값을 함께 쓴다. 로그인 없이 화면만 볼 때(off)는 묻지 않는다.
 */
export function useMe({ enabled = true }: { enabled?: boolean } = {}) {
  const userId = useSession()?.user.userId;
  return useQuery({
    queryKey: queryKeys.me(userId ?? 0),
    queryFn: fetchMe,
    enabled: enabled && authMode !== 'off' && userId !== undefined,
  });
}

/**
 * 서버가 준 내 정보를 받아 둔 값과 로그인 상태에 넣는다. 받는 사이 다른 사람으로 바뀌었으면 넣지 않고 false.
 * 아직 오지 않은 GET /users/me 는 멈춘다: 저장하기 전에 보낸 조회가 늦게 와서 새 값을 덮지 않게 한다.
 */
export function useApplyMe() {
  const client = useQueryClient();
  return useCallback(
    async (me: Me) => {
      const key = queryKeys.me(me.user.userId);
      await client.cancelQueries({ queryKey: key });
      if (session.get()?.user.userId !== me.user.userId) return false;
      client.setQueryData(key, me);
      session.setUser(me.user, { confirmed: true });
      return true;
    },
    [client],
  );
}

/**
 * 회원 정보 입력 · 수정 · 재동의 · 마케팅 수신 변경(PUT /users/me/profile). 전체를 다시 보낸다.
 * 성공하면 응답(Me)으로 받아 둔 값과 로그인 상태를 바꾼다. 저장하는 사이 다른 사람으로 바뀌었으면 바꾸지 않는다(applied 가 false).
 */
export function useSaveProfile() {
  const apply = useApplyMe();
  return useMutation({
    mutationFn: async (body: ProfileBody) => {
      const owner = session.get()?.user.userId;
      const me = await saveProfile(body);
      const applied = me.user.userId === owner && (await apply(me));
      return { me, applied };
    },
  });
}

/** 약관마다 지금 판 (회원 정보 입력 · 재동의 화면의 약관 옆에 보인다). 자주 바뀌지 않아 한 번 받으면 다시 묻지 않는다 */
export function useTerms({ enabled = true }: { enabled?: boolean } = {}) {
  const signedIn = useSession() !== null;
  return useQuery({
    queryKey: queryKeys.terms,
    queryFn: fetchTerms,
    enabled: enabled && authMode !== 'off' && signedIn,
    staleTime: Infinity,
  });
}
