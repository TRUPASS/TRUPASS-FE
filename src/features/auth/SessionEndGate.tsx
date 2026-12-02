import { Navigate, Outlet, useLocation } from 'react-router';
import { useSessionEnd } from '@/shared/auth/session';
import { loginPathFrom, needsLogin } from './next';

/**
 * 세션이 만료되거나 폐기돼 끝났을 때, 로그인해야 내용이 나오는 화면에 있으면 로그인 화면으로 보낸다.
 * 보던 경로를 주소에 실어 보내 로그인한 뒤 돌아오게 한다(returnTo). 안내 문구는 로그인 화면이 띄운다.
 * - 화면을 옮기는 곳은 여기 하나다. 옮기는 동안 화면(Outlet)을 그리지 않으므로, 진행 중이던 요청이 401 로 끝나도
 *   오류 문구가 잠깐 보이지 않는다.
 * - 직접 로그아웃했거나 다른 탭에서 로그아웃한 경우, 로그인 없이 볼 수 있는 화면에 있는 경우에는 아무것도 하지 않는다.
 *   새 검색 화면과 회원 정보 입력은 각자 로그인 화면으로 보낸다(useStartSearch · RequireSession).
 */
export function SessionEndGate() {
  const end = useSessionEnd();
  const { pathname, search } = useLocation();
  if ((end === 'expired' || end === 'revoked') && needsLogin(pathname, search))
    return <Navigate to={loginPathFrom(pathname + search)} replace />;
  return <Outlet />;
}
