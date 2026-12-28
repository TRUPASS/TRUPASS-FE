import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { routes } from '@/app/routes';
import { GoogleLogin } from '@/features/auth/GoogleLogin';
import { sessionEndMessage } from '@/features/auth/messages';
import { afterLogin, isSearchLogin } from '@/features/auth/next';
import { Recap } from '@/features/search/Recap';
import { authMode } from '@/shared/auth/mode';
import { session } from '@/shared/auth/session';
import { useBodyClass } from '@/shared/hooks/useBodyClass';
import { usePrompts } from '@/shared/lib/prompts';
import { Logo } from '@/shared/ui/Logo';
import { Note } from '@/shared/ui/Status';

/**
 * 로그인. 랜딩에서 세 번째 문장까지 적고 엔터를 누르면 여기로 온다(?from=search).
 * 그때는 왼쪽 창에 적어 둔 조건을 그대로 보여 주고, 오른쪽에는 버튼 하나만 둔다.
 * 헤더 · 푸터의 [로그인]처럼 문장 없이 들어오면 왼쪽 창에는 조건 대신 시작 안내 한 줄을 둔다.
 * 로그인 수단이 Google 계정 하나뿐이라 로그인과 회원가입을 나누지 않는다. 처음 온 계정이면 회원 정보 입력을 한 번 거친다.
 * 이미 로그인한 채로 오면(예: 로그인한 뒤 랜딩에서 문장을 다시 적음) 곧바로 다음 화면으로 보낸다.
 * 열어 둔 사이에 다른 탭에서 로그인했을 때도 그렇다(useGoogleLogin. 검색을 시작하는 경로는 이 화면에서 로그인할 때만 간다).
 * 세션이 만료되거나 폐기돼 여기로 왔으면 그 이유를 한 줄로 알린다. 한 번만 알린다(새로고침하면 다시 뜨지 않는다).
 */
export function LoginPage() {
  useBodyClass('veil-in'); // 구름 장막이 걷히며 열린다
  const { search } = useLocation();
  // 다른 사람이 로그인하면 앞 사람의 문장이 지워진다. 다음 화면으로 넘어가는 동안에도 조건 자리에 예시 문장이 보이지 않게 다시 본다
  usePrompts();
  const searching = isSearchLogin(search);
  // 처음 열 때의 상태만 본다. 그 뒤에 로그인 상태가 되면 로그인 처리(useGoogleLogin)가 갈 곳을 정한다:
  // 이 화면에서 로그인했으면 회원 정보 입력 등으로, 다른 탭에서 로그인했으면 여기와 같은 곳으로 보낸다
  const [signedIn] = useState(() => authMode !== 'off' && session.get() !== null);
  // 이 화면을 여는 때에 남아 있던 이유를 알리고, 알렸다고 적어 둔다 (다음에 열 때는 뜨지 않는다)
  const [notice] = useState(() => sessionEndMessage(session.ended()));
  useEffect(() => session.noticed(), []);
  if (signedIn) return <Navigate to={afterLogin(search)} replace />;
  return (
    <main className="auth">
      <title>로그인 | Trupass</title>
      <section className="auth-win">
        <div className="lyr" />
        <div className="auth-top">
          <Logo size={28} variant="inv" />
        </div>
        <div className="auth-btm">
          {searching ? (
            <>
              <p className="auth-h">
                적어 둔 조건으로
                <br />
                바로 검색을 시작합니다.
              </p>
              <Recap />
            </>
          ) : (
            <p className="auth-h">
              나에게 맞는 여행,
              <br />
              Trupass에서 시작하세요.
            </p>
          )}
        </div>
      </section>
      <section className="auth-side">
        <div className="auth-card">
          <div className="g10">
            {notice && (
              <div role="status">
                <Note tone="b">{notice}</Note>
              </div>
            )}
            <h1 className="t-h1">Google 계정으로 시작합니다</h1>
            <p className="t-md c2">
              처음이면 닉네임과 관심사를 한 번만 입력합니다. 비밀번호는 Trupass에 저장되지 않습니다.
            </p>
          </div>
          <GoogleLogin />
          <p className="t-xs c3">
            계속 진행하면{' '}
            <Link className="ul" to={routes.terms}>
              이용약관
            </Link>
            과{' '}
            <Link className="ul" to={routes.privacy}>
              개인정보 처리방침
            </Link>
            에 동의하는 것으로 봅니다.
          </p>
        </div>
      </section>
    </main>
  );
}
