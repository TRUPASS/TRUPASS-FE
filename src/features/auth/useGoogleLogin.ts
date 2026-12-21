import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useLeave } from '@/app/layout/useLeave';
import { routes } from '@/app/routes';
import { loginWithGoogle } from '@/shared/api/auth';
import { queryKeys } from '@/shared/api/queries/keys';
import { useSession } from '@/shared/auth/session';
import { loginErrorMessage } from './messages';
import { afterLogin, authEntryQuery, startsSearch } from './next';

/**
 * Google 이 준 ID 토큰으로 로그인하고 다음 화면으로 넘어간다.
 * 회원 정보 입력을 마치지 않은 계정(profileCompleted = false)은 회원 정보 입력으로, 마친 계정은 검색으로 간다.
 * 처음 온 계정(newUser)만 보면 가입만 하고 입력을 마치지 않은 채 나간 사람을 놓친다.
 * 로그인 화면을 열어 둔 사이에 다른 탭에서 로그인하면 이 탭도 따라서 다음 화면으로 간다(검색을 시작하는 경로는 빼고).
 */
export function useGoogleLogin() {
  const leave = useLeave();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { search } = useLocation();
  const signedIn = useSession() !== null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // 이 탭에서 로그인하는 중이 아닌데 로그인 상태가 됐다: 다른 탭에서 로그인했다(예: 세션 만료로 여러 탭이 함께 로그인 화면에 왔다).
  // 이미 로그인한 채로 연 때처럼 다음 화면으로 보낸다. 이 탭에서 로그인했으면 busy 가 켜져 있어 아래 login 이 갈 곳을 정한다
  useEffect(() => {
    if (!signedIn || busy) return;
    const to = afterLogin(search);
    // 적어 둔 문장으로 검색을 시작하는 곳으로는 따라가지 않는다: 이 탭에서 누르지 않았는데 검색(POST /searches)이 시작된다
    if (!startsSearch(to)) void navigate(to, { replace: true });
  }, [signedIn, busy, navigate, search]);

  const login = useCallback(
    async (idToken: string) => {
      setBusy(true);
      setError('');
      try {
        const { profileCompleted, me } = await loginWithGoogle(idToken);
        // 로그인 응답의 user 가 GET /users/me 와 같은 모양이라 받아 둔다 (앱이 곧바로 다시 묻지 않는다)
        if (me) client.setQueryData(queryKeys.me(me.user.userId), me);
        // 넘어가는 동안 버튼을 다시 누르지 못하게 busy 는 그대로 둔다
        leave(profileCompleted ? afterLogin(search) : `${routes.signup}${authEntryQuery(search)}`);
      } catch (e) {
        setError(loginErrorMessage(e));
        setBusy(false);
      }
    },
    [client, leave, search],
  );

  return { busy, error, login };
}
