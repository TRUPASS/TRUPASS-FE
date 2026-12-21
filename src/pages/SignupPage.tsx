import { Navigate, useLocation } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { afterLogin } from '@/features/auth/next';
import { RequireSession } from '@/features/auth/RequireSession';
import { SignupForm } from '@/features/signup/SignupForm';
import { useSignedInUser } from '@/shared/auth/member';
import { session } from '@/shared/auth/session';
import { useBodyClass } from '@/shared/hooks/useBodyClass';
import { U } from '@/shared/sample/data';

/**
 * 회원 정보 입력. Google 계정으로 가입한 뒤 입력을 마칠 때까지 거친다(profileCompleted = false). 가운데 한 줄로 내려가는 폼 하나만 둔다.
 * 이메일은 로그인한 Google 계정의 것을 보여 주고, 닉네임은 Google 계정의 이름으로 채워 둔다(로그인 없이 볼 때는 예시 값).
 * 저장하면(또는 이미 입력을 마친 것을 이 탭에서 서버로 확인하면) 다음 화면으로 넘어간다: 보던 경로, 적어 둔 문장의 검색, 새 검색 순.
 * 로그인하지 않았으면 로그인 화면으로 보낸다.
 */
export function SignupPage() {
  useBodyClass('veil-in'); // 구름 장막이 걷히며 열린다
  const { search } = useLocation();
  const user = useSignedInUser();
  const mail = user?.email ?? U.mail;
  const nick = user ? (user.nickname ?? user.name ?? '') : U.nick;
  // 저장한 결과로 넘어가는 곳도 여기 하나다: 폼과 화면이 함께 옮기면 검색이 두 번 시작될 수 있다
  const done = user?.profileCompleted === true && session.confirmed();
  return (
    <RequireSession>
      {done ? (
        <Navigate to={afterLogin(search)} replace />
      ) : (
        <>
          <title>회원 정보 입력 | Trupass</title>
          <AppHeader kind="bare" mail={mail} />
          <main className="main">
            <div className="cx w680 g24">
              <div className="g8 su-hd">
                <h1 className="t-h1">회원 정보 입력</h1>
                <p className="t-md c2">
                  Google 계정으로 처음 오셨습니다. 한 번만 입력하면 되며, 설정에서 언제든 바꿀 수
                  있습니다.
                </p>
              </div>
              <SignupForm email={mail} nickname={nick} />
            </div>
          </main>
          <AppFooter />
        </>
      )}
    </RequireSession>
  );
}
