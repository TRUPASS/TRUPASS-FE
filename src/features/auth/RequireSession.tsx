import { Fragment, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { routes } from '@/app/routes';
import { authMode } from '@/shared/auth/mode';
import { useSession } from '@/shared/auth/session';
import { authEntryQuery, loginPathFrom, needsLogin } from './next';
import { relogin } from './relogin';

/**
 * 로그인해야 볼 수 있는 화면. 로그인 상태가 아니면 로그인 화면으로 보낸다.
 * 돌아올 곳(returnTo)은 두 경우에 붙인다: "다시 로그인"(signOutToLogin)으로 로그인 상태를 지웠을 때,
 * 로그인하지 않은 채 결제 · 내 여행 주소를 바로 열었을 때(needsLogin). 보고 있다가 로그아웃했으면 붙이지 않는다.
 * 로그인 없이 화면만 보는 설정(off)에서는 그대로 보여 준다.
 * 다른 사람으로 바뀌면(다른 탭에서 로그인) 화면을 새로 만들어 앞 사람의 목록과 입력이 남지 않게 한다.
 * 같은 사람의 토큰만 바뀌면 그대로 둔다.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const current = useSession();
  const { pathname, search } = useLocation();
  /** 이 화면을 연 때 로그인돼 있었나 */
  const [openedSignedIn] = useState(current !== null);
  if (authMode !== 'off' && !current) {
    const back =
      relogin.from() ??
      (!openedSignedIn && needsLogin(pathname, search) ? pathname + search : null);
    return (
      <Navigate
        to={back ? loginPathFrom(back) : `${routes.login}${authEntryQuery(search)}`}
        replace
      />
    );
  }
  return <Fragment key={current?.user.userId}>{children}</Fragment>;
}
