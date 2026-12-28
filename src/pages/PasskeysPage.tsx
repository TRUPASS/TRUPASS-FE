import { useEffect, useId, useRef, useState } from 'react';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { forgetGoogleSelection } from '@/features/auth/gis';
import { signOutToLogin } from '@/features/auth/relogin';
import {
  FIRST_PASSKEY_MESSAGE,
  LAST_PASSKEY_MESSAGE,
  RELOGIN_MESSAGE,
  UNSUPPORTED_MESSAGE,
  passkeyFailureMessage,
} from '@/features/passkey/messages';
import { PasskeyReset } from '@/features/passkey/PasskeyReset';
import {
  PasskeyRegisterError,
  completeRegistration,
  prepareRegistration,
} from '@/features/passkey/register';
import { logout } from '@/shared/api/auth';
import { ApiError } from '@/shared/api/client';
import { deletePasskey, type Passkey } from '@/shared/api/passkey';
import { useOldCardsRemoval, usePasskeys, useRefreshPasskeys } from '@/shared/api/queries/passkeys';
import { useSignedInUser } from '@/shared/auth/member';
import { authMode } from '@/shared/auth/mode';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';
import { cx } from '@/shared/lib/cx';
import { isPasskeySupported } from '@/shared/lib/passkey';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Note, Spinner, Tag } from '@/shared/ui/Status';

/** 한 사람이 등록할 수 있는 패스키 수 (백엔드와 같다) */
const PASSKEY_LIMIT = 10;

/** 화면 위쪽에 띄우는 알림. ok(마쳤다) · info(취소 등 에러가 아닌 것) · warn(하지 못했다) */
interface Notice {
  tone: 'ok' | 'info' | 'warn';
  text: string;
}

const two = (n: number) => String(n).padStart(2, '0');

/** 시각을 "2026.12.02 12:04" 로 적는다 (이 기기의 시간대). 낯선 패스키를 알아볼 수 있게 시각까지 보여 준다 */
function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
  return `${day} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 패스키가 어디에 있는지 (인증기가 알려 준 연결 방식으로 짐작한다) */
function kindOf(transports: string[]): string {
  if (transports.includes('internal')) return '이 기기 또는 동기화된 패스키';
  if (transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble')) return '보안 키';
  if (transports.includes('hybrid')) return '휴대전화';
  return '패스키';
}

interface PasskeyRowProps {
  passkey: Passkey;
  /** 목록의 첫 줄: 위쪽 선을 긋지 않는다 */
  first: boolean;
  /** 하나 남은 패스키다. 지우기 전에 카드가 어떻게 되는지 알린다 */
  only: boolean;
  /** [삭제]를 눌러 한 번 더 묻는 중 */
  confirming: boolean;
  /** 이 패스키를 지우는 중 */
  deleting: boolean;
  /** 버튼을 누를 수 없다 (다른 일을 하는 중이거나 패스키를 쓸 수 없는 브라우저) */
  disabled: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

/** 패스키 한 줄: 종류, 등록 · 마지막 사용 시각, [삭제] */
function PasskeyRow({
  passkey,
  first,
  only,
  confirming,
  deleting,
  disabled,
  onAsk,
  onCancel,
  onDelete,
}: PasskeyRowProps) {
  const used = passkey.lastUsedAt ? `마지막 사용 ${stamp(passkey.lastUsedAt)}` : '사용 전';
  const warning = useId();
  const warn = confirming && only;
  return (
    <>
      <div className={cx('doc', first && 'first')}>
        <Icon name="fingerprint-recognition" size={20} className="c2" />
        <div className="g2 grow">
          <div className="row g8 wrap">
            <span className="t-md w5">{kindOf(passkey.transports)}</span>
            {passkey.backedUp && <Tag tone="b">동기화됨</Tag>}
          </div>
          <span className="t-md num">{`등록 ${stamp(passkey.createdAt)} · ${used}`}</span>
        </div>
        {confirming ? (
          <div className="acts">
            <Button
              kind="pri"
              size="sm"
              disabled={disabled}
              aria-describedby={warn ? warning : undefined}
              onClick={onDelete}
            >
              {deleting ? '삭제하는 중' : '삭제 확인'}
            </Button>
            <Button kind="txt n" size="sm" disabled={disabled} onClick={onCancel}>
              취소
            </Button>
          </div>
        ) : (
          <Button kind="txt n" size="sm" icon="trash-can" disabled={disabled} onClick={onAsk}>
            삭제
          </Button>
        )}
      </div>
      {warn && (
        <div className="pnl-b">
          <Note tone="y" icon="warning--alt">
            <span id={warning}>{LAST_PASSKEY_MESSAGE}</span>
          </Note>
        </div>
      )}
    </>
  );
}

/**
 * 패스키 관리. 계정 메뉴의 [패스키 관리]를 누르면 온다.
 * 등록한 패스키를 보여 주고, 새로 등록하거나 삭제한다. 패스키는 결제수단 변경 · 회원 탈퇴 같은 민감한 동작 전에 본인 확인에 쓴다.
 * - 첫 패스키: [패스키 등록] 한 번에 만든다 (방금 로그인한 상태여야 한다. 아니면 다시 로그인하도록 안내한다).
 *   예전 카드가 남아 있으면 서버가 카드를 지우고 결제 권한을 폐기한 뒤 등록한다. 누르기 전에 이것을 알리고, 카드 화면에 지워진 카드가
 *   남지 않게 함께 다시 읽는다.
 * - 추가: [패스키 추가]로 기존 패스키로 본인을 확인한 뒤, [새 패스키 만들기]로 만든다.
 *   한 번의 클릭에는 패스키 창을 하나만 띄운다 (Safari 는 두 번째 창을 막는다).
 * - 삭제: 한 번 더 묻고, 패스키로 본인을 확인한 뒤 지운다. 하나 남은 패스키면 지우기 전에 카드가 어떻게 되는지 알린다.
 * - 초기화: 등록한 패스키를 모두 잃었을 때 쓴다 (PasskeyReset). 끝내면 첫 패스키 등록으로 잇는다.
 */
export function PasskeysPage() {
  const supported = isPasskeySupported();
  // 로그인 없이 화면만 볼 때(off)는 조회하지 않고 빈 상태를 보여 준다
  const signedIn = authMode !== 'off';
  const query = usePasskeys({ enabled: signedIn });
  const refresh = useRefreshPasskeys();
  const oldCards = useOldCardsRemoval();
  const owner = useSignedInUser()?.userId;

  const [busy, setBusy] = useState<'register' | 'delete' | 'reset' | 'relogin' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [relogin, setRelogin] = useState(false);
  /** 본인 확인을 마치고 받은 생성 옵션 (추가 등록의 둘째 단계를 기다린다) */
  const [prepared, setPrepared] = useState<PublicKeyCredentialCreationOptionsJSON | null>(null);
  /** [삭제]를 눌러 한 번 더 묻는 패스키 */
  const [asking, setAsking] = useState<number | null>(null);

  /** 초기화를 막 끝냈다. 이어서 할 [패스키 등록]으로 초점을 옮긴다. 카드도 이미 지워졌으므로 등록하면 지워진다고 알리지 않는다 */
  const [resetDone, setResetDone] = useState(false);
  const registerButton = useRef<HTMLButtonElement>(null);
  const oldCardsNote = useId();

  const passkeys = signedIn ? (query.data ?? []) : [];
  const loading = signedIn && query.isPending;
  // 받아 둔 목록이 있으면 다시 불러오다 실패해도 그 목록을 그대로 보여 준다
  const loadFailed = signedIn && query.isError && query.data === undefined;
  const full = passkeys.length >= PASSKEY_LIMIT;
  const blocked = !supported || !signedIn || busy !== null;

  // 초기화한 뒤에 등록한 패스키가 보이면(다른 탭 · 기기에서 한 것도) 그 뒤로는 카드도 다시 있을 수 있다. 막 끝낸 상태를 마친다
  if (resetDone && passkeys.length > 0) setResetDone(false);

  const empty = !loading && !loadFailed && passkeys.length === 0;
  useEffect(() => {
    if (resetDone && empty) registerButton.current?.focus();
  }, [resetDone, empty]);

  /** 실패를 화면에 알린다. 돌려준 값은 실패한 이유(있으면)다 */
  const report = (error: unknown) => {
    const reason =
      error instanceof PasskeyRegisterError || error instanceof StepUpError ? error.reason : null;
    if (reason === 'relogin') {
      setNotice(null);
      setRelogin(true);
      return reason;
    }
    // 그사이 목록이 바뀌었다 (패스키가 모두 지워졌거나 지우려던 패스키가 이미 없다)
    const stale =
      reason === 'no-passkey' || (error instanceof ApiError && error.code === 'PASSKEY404_1');
    if (stale) void refresh();
    setNotice({
      tone: reason === 'cancelled' ? 'info' : 'warn',
      text: passkeyFailureMessage(error),
    });
    return reason;
  };

  const start = (kind: 'register' | 'delete') => {
    setBusy(kind);
    setNotice(null);
    setRelogin(false);
  };

  /** 첫 패스키: 클릭 한 번에 옵션을 받고 생성 창을 띄운다 */
  const registerFirst = async () => {
    start('register');
    try {
      await completeRegistration(await prepareRegistration(false));
      await oldCards.forgetAll();
      setNotice({ tone: 'ok', text: '패스키를 등록했습니다.' });
    } catch (error) {
      // 패스키 창만 닫았으면 서버에서 바뀐 것이 없다. 그 밖에는 등록하지 못했어도 예전 카드가 이미 지워졌을 수 있어 모두 다시 읽는다.
      // 낡은 빈 목록이었으면(다른 탭 · 기기에서 등록했다) 이때 [패스키 추가] 흐름으로 바뀐다
      if (report(error) !== 'cancelled') await oldCards.reloadAll();
    } finally {
      setBusy(null);
    }
  };

  /** 추가 1단계: 기존 패스키로 본인을 확인하고 생성 옵션을 받아 둔다 */
  const confirmForAdd = async () => {
    start('register');
    try {
      setPrepared(await prepareRegistration(true));
    } catch (error) {
      report(error);
    } finally {
      setBusy(null);
      // 패스키로 인증했으면 서버가 진행 중이던 초기화 요청을 취소한다. 마지막 사용 시각도 바뀐다
      void refresh();
    }
  };

  /** 추가 2단계: 받아 둔 옵션으로 생성 창을 띄운다 */
  const createPrepared = async () => {
    if (!prepared) return;
    start('register');
    try {
      await completeRegistration(prepared);
      setPrepared(null);
      await refresh();
      setNotice({ tone: 'ok', text: '패스키를 등록했습니다.' });
    } catch (error) {
      // 창만 닫았으면 받아 둔 옵션이 아직 유효하다. 그 밖에는 본인 확인부터 다시 한다
      if (report(error) !== 'cancelled') setPrepared(null);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (passkeyId: number) => {
    start('delete');
    try {
      await withStepUp('PASSKEY_DELETE', passkeyId, (stepUpToken) =>
        deletePasskey(passkeyId, stepUpToken),
      );
      setAsking(null);
      // 패스키를 지우면 서버가 진행 중이던 등록도 버린다
      setPrepared(null);
      await refresh();
      setNotice({ tone: 'ok', text: '패스키를 삭제했습니다.' });
    } catch (error) {
      setAsking(null);
      report(error);
      // 지우지 못했어도 본인 확인까지 했으면 초기화 요청이 취소됐을 수 있다
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  /**
   * 다시 로그인하러 간다. 로그인 상태를 지우는 순간 이 화면(RequireSession)이 돌아올 곳(returnTo)을 붙여 로그인 화면으로 보낸다.
   * 서버 폐기(진행 중인 재발급을 기다릴 수 있다)를 기다리는 동안에도 돌아올 곳이 붙어 있다. 로그인을 마치면 이 화면으로 돌아온다.
   */
  const signInAgain = async () => {
    setBusy('relogin');
    forgetGoogleSelection();
    await signOutToLogin(routes.passkeys, logout);
  };

  return (
    <>
      <title>패스키 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">패스키</h1>
            </div>
            <p className="t-md c2 mw720">
              결제수단 변경 · 회원 탈퇴 같은 민감한 동작 전에 본인 확인에 씁니다.
            </p>
          </div>

          {!supported && (
            <Note tone="y" icon="warning--alt">
              {UNSUPPORTED_MESSAGE}
            </Note>
          )}
          {relogin && (
            <div className="g12" role="alert">
              <Note tone="y" icon="warning--alt">
                {RELOGIN_MESSAGE}
              </Note>
              <div className="row">
                <Button kind="pri" disabled={busy !== null} onClick={() => void signInAgain()}>
                  다시 로그인
                </Button>
              </div>
            </div>
          )}
          {notice && (
            <div role={notice.tone === 'warn' ? 'alert' : 'status'}>
              <Note
                tone={notice.tone === 'ok' ? 'g' : notice.tone === 'warn' ? 'y' : ''}
                icon={
                  notice.tone === 'ok'
                    ? 'checkmark--outline'
                    : notice.tone === 'warn'
                      ? 'warning--alt'
                      : 'information'
                }
              >
                {notice.text}
              </Note>
            </div>
          )}

          <section className="pnl">
            <div className="pnl-h jb">
              <div className="row g10">
                <Icon name="fingerprint-recognition" size={20} />
                <h2 className="t-h3">등록된 패스키</h2>
              </div>
              {!loading && !loadFailed && (
                <span className="t-sm c3 num">{`${passkeys.length} / ${PASSKEY_LIMIT}개`}</span>
              )}
            </div>

            {loading && (
              <div className="pnl-b">
                <div className="row g8">
                  <Spinner />
                  <span className="t-md c2">패스키를 불러오는 중입니다</span>
                </div>
              </div>
            )}

            {loadFailed && (
              <div className="pnl-b">
                <p className="t-md">패스키 목록을 불러오지 못했습니다.</p>
                <div className="row">
                  <Button icon="renew" onClick={() => void query.refetch()}>
                    다시 시도
                  </Button>
                </div>
              </div>
            )}

            {empty && (
              <div className="pnl-b">
                <p className="t-md">등록된 패스키가 없습니다</p>
                {!resetDone && (
                  <Note>
                    <span id={oldCardsNote}>{FIRST_PASSKEY_MESSAGE}</span>
                  </Note>
                )}
                <div className="row">
                  <Button
                    ref={registerButton}
                    kind="pri"
                    icon="add"
                    disabled={blocked}
                    aria-describedby={resetDone ? undefined : oldCardsNote}
                    onClick={() => void registerFirst()}
                  >
                    {busy === 'register' ? '등록하는 중' : '패스키 등록'}
                  </Button>
                </div>
              </div>
            )}

            {passkeys.map((passkey, i) => (
              <PasskeyRow
                key={passkey.passkeyId}
                passkey={passkey}
                first={i === 0}
                only={passkeys.length === 1}
                confirming={asking === passkey.passkeyId}
                deleting={busy === 'delete' && asking === passkey.passkeyId}
                disabled={blocked}
                onAsk={() => setAsking(passkey.passkeyId)}
                onCancel={() => setAsking(null)}
                onDelete={() => void remove(passkey.passkeyId)}
              />
            ))}

            {passkeys.length > 0 &&
              (prepared ? (
                <div className="pnl-f stack">
                  <span className="t-md">본인 확인을 마쳤습니다. 새 패스키를 만들어 주세요.</span>
                  <div className="acts">
                    <Button
                      kind="pri"
                      icon="add"
                      disabled={blocked}
                      onClick={() => void createPrepared()}
                    >
                      {busy === 'register' ? '만드는 중' : '새 패스키 만들기'}
                    </Button>
                    <Button kind="txt n" disabled={blocked} onClick={() => setPrepared(null)}>
                      취소
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="pnl-f stack">
                  <span className="t-sm c2">
                    {full
                      ? `패스키는 ${PASSKEY_LIMIT}개까지 등록할 수 있습니다.`
                      : '추가하려면 등록한 패스키로 먼저 본인을 확인합니다.'}
                  </span>
                  <Button
                    icon="add"
                    disabled={blocked || full}
                    onClick={() => void confirmForAdd()}
                  >
                    {busy === 'register' ? '확인하는 중' : '패스키 추가'}
                  </Button>
                </div>
              ))}
          </section>

          {owner !== undefined && (
            <PasskeyReset
              // 계정이 바뀌면 앞 사람의 안내와 체크가 남지 않게 새로 시작한다
              key={owner}
              owner={owner}
              hasPasskeys={passkeys.length > 0}
              disabled={busy !== null && busy !== 'reset'}
              onBusy={(on) => {
                setBusy(on ? 'reset' : null);
                if (!on) return;
                setNotice(null);
                setRelogin(false);
                setResetDone(false);
              }}
              onRelogin={() => void signInAgain()}
              onDone={() => {
                setPrepared(null);
                setAsking(null);
                setResetDone(true);
                setNotice({
                  tone: 'ok',
                  text: '패스키를 초기화했습니다. 등록했던 패스키와 카드가 지워지고 결제 권한이 폐기됐습니다. 새 패스키를 등록해 주세요.',
                });
              }}
            />
          )}

          <Note>직접 등록하지 않은 패스키가 보이면 바로 삭제해 주세요.</Note>
        </div>
      </main>
      <AppFooter />
    </>
  );
}
