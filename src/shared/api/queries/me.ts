import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { AccountChangedError } from '@/shared/auth/accountChanged';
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
      // 저장소를 다시 읽어서 본다: 다른 탭이 다른 계정으로 로그인한 뒤 storage 이벤트가 오기 전일 수 있다
      if (session.reload()?.user.userId !== me.user.userId) return false;
      client.setQueryData(key, me);
      session.setUser(me.user, { confirmed: true });
      return true;
    },
    [client],
  );
}

/** 회원 정보 저장을 한 줄로 세우는 이름 (useIsMutating 으로 저장 중인지 볼 때도 쓴다) */
export const SAVE_PROFILE_KEY = ['save-profile'] as const;

/** 보낼 본문을 만드는 함수. 저장 직전에 받은 최신 내 정보(latest)로 만든다 */
export type ProfileBuilder = (latest: Me) => ProfileBody | Promise<ProfileBody>;

/** 저장하려는 사이 필수 약관이 바뀌었다. 재동의 창에서 다시 동의한 뒤에 저장할 수 있다 */
export class ReconsentNeededError extends Error {
  constructor() {
    super('약관이 바뀌었습니다. 바뀐 약관에 다시 동의한 뒤 저장해 주세요.');
    this.name = 'ReconsentNeededError';
  }
}

/**
 * 회원 정보 입력 · 수정 · 재동의 · 마케팅 수신 변경(PUT /users/me/profile). 본문은 전체를 다시 보낸다.
 * - 저장은 화면이 여러 곳(회원 정보 · 마케팅 수신 · 재동의)이어도 한 번에 하나씩 차례로 보낸다(mutation scope).
 * - 본문은 저장 직전에 GET /users/me 로 받은 최신 값으로 만든다: 앞선 저장(다른 탭의 저장 포함)이 바꾼 칸을 오래된 값으로 되돌리지 않는다.
 * - 저장을 누른 사람(owner)에게 묶는다. 차례를 기다리거나 최신 값을 받는 사이 다른 탭에서 다른 계정으로 로그인했으면 보내지 않는다:
 *   요청에는 보내는 때의 토큰이 실려, 앞 사람의 회원 정보가 다음 사람에게 저장될 수 있다.
 * - 저장 직전에 보니 필수 약관이 지난 판이면 보내지 않고 재동의부터 받는다(ReconsentNeededError). 약관을 true 로 다시 보내면 서버가
 *   지금 판에 동의한 것으로 적어, 사용자가 새 판을 보지 못한 채 재동의가 끝난다. 재동의 창(reconsent)만 그대로 보낸다.
 * 성공하면 응답(Me)으로 받아 둔 값과 로그인 상태를 바꾼다. 저장하는 사이 다른 사람으로 바뀌었으면 바꾸지 않는다(applied 가 false).
 */
export function useSaveProfile({ reconsent = false }: { reconsent?: boolean } = {}) {
  const apply = useApplyMe();
  const save = useMutation({
    mutationKey: SAVE_PROFILE_KEY,
    scope: { id: SAVE_PROFILE_KEY[0] },
    mutationFn: async ({ build, owner }: { build: ProfileBuilder; owner: number | undefined }) => {
      const check = (userId: number | undefined) => {
        if (owner === undefined || userId !== owner) throw new AccountChangedError();
      };
      check(session.get()?.user.userId);
      const latest = await fetchMe();
      check(latest.user.userId);
      if (!reconsent && latest.agreements.reconsentRequired) {
        await apply(latest); // 받아 둔 값에 넣어 재동의 창(ReconsentGate)을 띄운다
        throw new ReconsentNeededError();
      }
      const body = await build(latest);
      check(session.get()?.user.userId); // 응답은 앞 사람 것이어도 지금 로그인한 사람은 바뀌었을 수 있다
      const me = await saveProfile(body, latest.user.userId);
      const applied = me.user.userId === owner && (await apply(me));
      return { me, applied };
    },
  });
  const { mutateAsync } = save;
  return {
    isPending: save.isPending,
    mutateAsync: (build: ProfileBuilder) =>
      mutateAsync({ build, owner: session.get()?.user.userId }),
  };
}

/** 회원 정보 저장이 진행 중이거나 차례를 기다리는가 (설정의 두 패널이 서로의 저장을 기다린다) */
export function useSavingProfile(): boolean {
  return useIsMutating({ mutationKey: SAVE_PROFILE_KEY }) > 0;
}

/**
 * 약관마다 지금 판 (회원 정보 입력 · 재동의 화면의 약관 옆에 보인다). 자주 바뀌지 않아 한 번 받으면 다시 묻지 않는다.
 * fresh: 창을 열 때마다 새로 받는다(재동의). 같은 탭에서 앞서 받은 판이 그사이 올라갔을 수 있어서다
 */
export function useTerms({
  enabled = true,
  fresh = false,
}: { enabled?: boolean; fresh?: boolean } = {}) {
  const signedIn = useSession() !== null;
  return useQuery({
    queryKey: queryKeys.terms,
    queryFn: fetchTerms,
    enabled: enabled && authMode !== 'off' && signedIn,
    staleTime: fresh ? 0 : Infinity,
    refetchOnMount: fresh ? 'always' : true,
  });
}
