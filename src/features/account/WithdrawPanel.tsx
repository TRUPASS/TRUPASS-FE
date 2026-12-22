import { useState } from 'react';
import { useNavigate } from 'react-router';
import { routes } from '@/app/routes';
import { forgetGoogleSelection } from '@/features/auth/gis';
import { signOutToLogin } from '@/features/auth/relogin';
import { logout } from '@/shared/api/auth';
import { usePasskeys } from '@/shared/api/queries/passkeys';
import { session } from '@/shared/auth/session';
import { StepUpError } from '@/shared/auth/stepUp';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';
import { needsRelogin, withdraw, withdrawFailureMessage } from './withdraw';

/**
 * 회원 탈퇴. 지워지는 것을 알리고 확인을 받은 뒤, 패스키로 본인을 다시 확인하고 DELETE /users/me 를 보낸다.
 * 패스키가 없는 계정은 재확인 없이 보내고, Google 로그인한 지 10분이 지났으면(PASSKEY403_6) 다시 로그인하도록 안내한다.
 * 탈퇴하면 서버가 개인정보 · 여행자 · 패스키를 지우고 토큰을 모두 폐기한다. 이 기기의 로그인 상태도 지우고 첫 화면으로 간다.
 */
export function WithdrawPanel() {
  const navigate = useNavigate();
  const passkeys = usePasskeys();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ text: string; relogin: boolean; info: boolean } | null>(
    null,
  );

  // 목록을 받지 못했으면 모르는 것으로 보고 재확인부터 시도한다 (서버가 패스키 유무를 가른다)
  const hasPasskeys = passkeys.data ? passkeys.data.length > 0 : undefined;

  const run = async () => {
    // 탈퇴를 시작한 사람. 보내는 요청과 끝난 뒤의 정리를 이 사람에게만 한다
    const owner = session.get()?.user.userId;
    if (!agreed || busy || owner === undefined) return;
    setBusy(true);
    setFailure(null);
    try {
      await withdraw(hasPasskeys, owner);
    } catch (error) {
      const cancelled = error instanceof StepUpError && error.reason === 'cancelled';
      setFailure({
        text: withdrawFailureMessage(error),
        relogin: needsRelogin(error),
        info: cancelled,
      });
      setBusy(false);
      return;
    }
    // 응답을 기다리는 사이 다른 탭에서 다른 계정으로 로그인했으면 그 사람의 로그인 상태는 건드리지 않는다.
    // 메모리 값이 아니라 저장소를 다시 읽어서 본다: 다른 탭이 저장소를 바꾼 뒤 storage 이벤트가 오기 전일 수 있다
    const stillOwner = () => session.reload()?.user.userId === owner;
    if (!stillOwner()) return;
    // 서버가 토큰을 모두 폐기했다. 화면을 먼저 옮긴 뒤 이 기기의 로그인 상태를 지운다.
    // 이동을 바로 그려 둔다(flushSync): 미뤄 그리는 사이 로그인 상태가 먼저 지워지면 이 화면(RequireSession)이 로그인 화면으로 보낸다
    forgetGoogleSelection();
    await navigate(routes.landing, { replace: true, flushSync: true });
    if (stillOwner()) session.end('signed-out');
  };

  /**
   * 다시 로그인하러 간다. 로그인 상태를 지우는 순간 이 화면(RequireSession)이 돌아올 곳(/account)을 붙여 로그인 화면으로 보낸다.
   * 서버 폐기(진행 중인 재발급을 기다릴 수 있다)를 기다리는 동안에도 돌아올 곳이 붙어 있다. 로그인을 마치면 이 화면으로 돌아온다
   */
  const signInAgain = async () => {
    setBusy(true);
    forgetGoogleSelection();
    await signOutToLogin(routes.account, logout);
  };

  return (
    <section className="pnl" aria-labelledby="acc-out-h">
      <div className="pnl-h">
        <div className="row g10">
          <Icon name="warning--alt" size={20} />
          <h2 id="acc-out-h" className="t-h3">
            회원 탈퇴
          </h2>
        </div>
      </div>
      <div className="pnl-b g12">
        <p className="t-md c2">
          탈퇴하면 이메일 · 이름 · 닉네임 · 출생 연도 · 성별 · 관심사와 함께
          <b className="w6"> 등록한 여행자(여권) 정보와 패스키가 함께 삭제</b>됩니다. 되돌릴 수
          없고, 같은 Google 계정으로 다시 로그인하면 새 회원으로 가입됩니다.
        </p>
        <p className="t-sm c3">
          {hasPasskeys === false
            ? '패스키가 없는 계정은 방금 로그인한 상태(10분 이내)에서만 탈퇴할 수 있습니다.'
            : '탈퇴 전에 패스키로 본인을 한 번 더 확인합니다.'}
        </p>
        <Checkbox checked={agreed} disabled={busy} onChange={(e) => setAgreed(e.target.checked)}>
          여행자(여권) 정보와 패스키가 함께 삭제되는 것을 확인했습니다
        </Checkbox>
        {failure && (
          <div className="g12" role={failure.info ? 'status' : 'alert'}>
            <Note
              tone={failure.info ? '' : 'y'}
              icon={failure.info ? 'information' : 'warning--alt'}
            >
              {failure.text}
            </Note>
            {failure.relogin && (
              <div className="row">
                <Button kind="pri" disabled={busy} onClick={() => void signInAgain()}>
                  다시 로그인
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="pnl-f">
        <span className="t-sm c3">탈퇴하면 이 기기에서도 로그아웃됩니다.</span>
        <Button kind="pri" disabled={!agreed || busy} onClick={() => void run()}>
          {busy ? '탈퇴하는 중' : '회원 탈퇴'}
        </Button>
      </div>
    </section>
  );
}
