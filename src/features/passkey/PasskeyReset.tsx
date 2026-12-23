import { useRef, useState, type ReactNode } from 'react';
import { Loading, LoadFailed } from '@/features/trips/LoadNotice';
import { stampText } from '@/features/search/progressText';
import {
  cancelPasskeyReset,
  completePasskeyReset,
  requestPasskeyReset,
  type PasskeyReset as ResetState,
} from '@/shared/api/passkeyReset';
import { useEditPasskeyReset, usePasskeyReset } from '@/shared/api/queries/passkeyReset';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';
import { resetFailureMessage, resetNeedsLogin, type ResetAction } from './resetMessages';

/** 기다리는 시간과 끝내야 하는 기간 (백엔드 trupass.passkey.reset 의 기본값). 요청한 뒤에는 서버가 준 시각을 보여 준다 */
const WAIT_TEXT = '72시간';
const WINDOW_TEXT = '7일';

interface PasskeyResetProps {
  /** 화면을 연 사람. 모든 요청을 이 사람의 토큰으로만 보낸다 */
  owner: number;
  /** 등록된 패스키가 있는가 */
  hasPasskeys: boolean;
  /** 화면의 다른 일(등록 · 삭제)이 진행 중이다 */
  disabled: boolean;
  /** 이 부품이 일하는 동안 화면의 다른 버튼을 막는다 */
  onBusy: (busy: boolean) => void;
  /** 다시 로그인하러 간다. 로그인하면 이 화면으로 돌아온다 */
  onRelogin: () => void;
  /** 초기화를 끝냈다. 첫 패스키 등록으로 잇는다 */
  onDone: () => void;
}

/**
 * 패스키를 모두 잃었을 때의 초기화. 요청하고 72시간을 기다린 뒤 7일 안에 끝낸다.
 * 끝내면 패스키와 카드가 모두 지워지고 결제 권한이 폐기되므로, 요청할 때와 끝낼 때 모두 알리고 확인받는다.
 * 이 서버에서 초기화를 열지 않았으면(available=false) 새로 요청하거나 끝내는 버튼은 두지 않는다. 이미 요청한 것은 취소할 수 있다.
 */
export function PasskeyReset(props: PasskeyResetProps) {
  const { owner, hasPasskeys, disabled, onBusy, onRelogin, onDone } = props;
  const query = usePasskeyReset(owner);
  const edit = useEditPasskeyReset();
  const [busy, setBusy] = useState<ResetAction | null>(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; relogin?: boolean; ok?: boolean } | null>(
    null,
  );

  const heading = useRef<HTMLHeadingElement>(null);

  const run = async (action: ResetAction, send: () => Promise<ResetState | void>) => {
    if (busy || disabled) return;
    setBusy(action);
    onBusy(true);
    setNotice(null);
    try {
      // 다른 탭에서 계정을 바꾼 것을 이 탭이 아직 모를 수 있다. 되돌릴 수 없는 요청이라 저장소를 다시 읽고 보낸다
      if (session.reload()?.user.userId !== owner) throw new AccountChangedError();
      const next = await send();
      if (next) {
        await edit.put(owner, next);
        setOpen(false);
        if (action === 'cancel') setNotice({ text: '초기화 요청을 취소했습니다.', ok: true });
        // 누른 버튼이 사라진다. 바뀐 상태를 이어서 읽을 수 있게 제목으로 초점을 옮긴다
        heading.current?.focus();
      } else {
        await edit.forgetAll();
        onDone();
      }
    } catch (error) {
      setNotice({
        text: resetFailureMessage(action, error),
        relogin: resetNeedsLogin(error),
      });
      // 끝내기는 중간까지 됐을 수 있다 (결제 권한은 폐기됐는데 카드가 남는 등). 바뀔 수 있는 것을 모두 다시 읽는다
      await (action === 'complete' ? edit.reloadAll() : query.refetch());
    } finally {
      setBusy(null);
      onBusy(false);
    }
  };

  const reset = query.data;
  const status = reset?.status;
  const blocked = disabled || busy !== null;

  // 요청이 없으면: 패스키가 있고 이 서버에서 열려 있을 때만 시작할 수 있다
  const canAsk = status === 'NONE' && reset!.available && hasPasskeys;
  // 상태를 못 읽었으면, 잃어버릴 패스키가 있는 사람에게만 알린다. 요청이 없고 할 수 있는 일도 없으면 아무것도 두지 않는다
  const failed = query.isError && !reset;
  const nothing = !notice && (failed ? !hasPasskeys : !reset || (status === 'NONE' && !canAsk));
  if (nothing) return null;

  const cancelButton = (
    <Button disabled={blocked} onClick={() => void run('cancel', () => cancelPasskeyReset(owner))}>
      {busy === 'cancel' ? '취소하는 중' : '요청 취소'}
    </Button>
  );

  return (
    <section className="pnl" aria-labelledby="pk-reset-h">
      <div className="pnl-h">
        <div className="row g10">
          <Icon name="warning--alt" size={20} />
          <h2 id="pk-reset-h" className="t-h3" ref={heading} tabIndex={-1}>
            패스키 초기화
          </h2>
        </div>
      </div>
      <div className="pnl-b g12">
        {notice && (
          <div className="g12" role={notice.ok ? 'status' : 'alert'}>
            <Note
              tone={notice.ok ? 'g' : 'y'}
              icon={notice.ok ? 'checkmark--outline' : 'warning--alt'}
            >
              {notice.text}
            </Note>
            {notice.relogin && (
              <div className="row">
                <Button kind="pri" disabled={blocked} onClick={onRelogin}>
                  다시 로그인
                </Button>
              </div>
            )}
          </div>
        )}

        {failed && (
          <LoadFailed
            text="패스키 초기화 상태를 불러오지 못했습니다."
            retry={() => void query.refetch()}
            busy={query.isFetching}
          />
        )}
        {/* 요청의 답을 받지 못한 뒤일 수 있다. 앞서 받은 상태를 지금 상태처럼 보여 주지 않는다 */}
        {query.isError && reset && (
          <LoadFailed
            text="최신 상태를 불러오지 못해 앞서 받은 상태를 보여 줍니다."
            retry={() => void edit.reloadAll()}
            busy={query.isFetching}
          />
        )}
        {!reset && !failed && <Loading text="패스키 초기화 상태를 확인하는 중입니다" />}

        {canAsk && (
          <div className="row">
            <Button
              kind="txt"
              after={open ? 'chevron--up' : 'chevron--down'}
              aria-expanded={open}
              disabled={blocked}
              onClick={() => {
                setNotice(null);
                setOpen(!open);
              }}
            >
              패스키를 모두 잃어버렸나요?
            </Button>
          </div>
        )}

        {canAsk && open && (
          <Confirm
            // 확인한 것은 이 요청에만 쓴다
            key="request"
            text={
              <>
                <p className="t-md c2">
                  등록한 패스키를 하나도 쓸 수 없을 때만 초기화해 주세요. 다른 사람이 요청했을 때
                  알아채고 취소할 수 있도록, 요청하고 <b className="w6">{WAIT_TEXT}을 기다린 뒤</b>
                  에 끝낼 수 있습니다. 그 뒤 {WINDOW_TEXT} 안에 이 화면에서 끝내 주세요.
                </p>
                <Losses />
                <p className="t-sm c3">
                  기다리는 동안 등록한 패스키로 한 번이라도 인증하면 요청은 저절로 취소됩니다.
                </p>
              </>
            }
            check={`${WAIT_TEXT}을 기다려야 하고, 끝내면 카드와 결제 권한도 사라지는 것을 확인했습니다`}
            button={busy === 'request' ? '요청하는 중' : '초기화 요청'}
            blocked={blocked}
            onConfirm={() => void run('request', () => requestPasskeyReset(owner))}
          />
        )}

        {reset && status === 'WAITING' && (
          <div className="g12" role="status">
            <p className="t-md">
              <b className="w6 num">{stampText(reset.availableAt)}</b>부터 초기화할 수 있습니다.
            </p>
            <p className="t-md c2">
              그때까지는 패스키와 카드, 결제 권한이 그대로입니다. 등록한 패스키로 한 번 인증하면
              요청은 저절로 취소됩니다.
            </p>
          </div>
        )}

        {reset && status === 'READY' && (
          <p className="t-md" role="status">
            지금 초기화할 수 있습니다.{' '}
            <b className="w6 num">{`${stampText(reset.expiresAt)}까지`}</b> 끝내지 않으면 요청이
            사라집니다.
          </p>
        )}

        {reset && status === 'READY' && reset.available && (
          <Confirm
            // 그사이 다른 요청으로 바뀌었으면 처음부터 다시 확인받는다
            key={reset.requestedAt}
            text={<Losses />}
            check="패스키와 카드가 모두 지워지고 결제 권한이 폐기되는 것을 확인했습니다"
            button={busy === 'complete' ? '초기화하는 중' : '패스키 초기화'}
            blocked={blocked}
            onConfirm={() => void run('complete', () => completePasskeyReset(owner))}
          >
            {cancelButton}
          </Confirm>
        )}

        {(status === 'WAITING' || status === 'READY') && !reset!.available && (
          <Note tone="y" icon="warning--alt">
            지금은 패스키 초기화를 할 수 없습니다. 요청을 취소할 수는 있습니다.
          </Note>
        )}
        {(status === 'WAITING' || (status === 'READY' && !reset!.available)) && (
          <div className="row">{cancelButton}</div>
        )}

        {status === 'UNKNOWN' && (
          <Note tone="y" icon="warning--alt">
            패스키 초기화의 상태를 알 수 없습니다. 화면을 새로고침한 뒤 다시 확인해 주세요.
          </Note>
        )}
      </div>
    </section>
  );
}

/** 초기화하면 사라지는 것 */
function Losses() {
  return (
    <p className="t-md c2">
      초기화하면 <b className="w6">등록한 패스키와 카드가 모두 지워지고 결제 권한이 폐기</b>됩니다.
      되돌릴 수 없으며, 결제하려면 패스키와 카드, 결제 권한을 다시 등록해야 합니다. 이미 예약한
      여행은 그대로입니다.
    </p>
  );
}

/** 설명을 읽고 체크해야 눌리는 버튼 */
function Confirm({
  text,
  check,
  button,
  blocked,
  onConfirm,
  children,
}: {
  text: ReactNode;
  check: string;
  button: string;
  blocked: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="g12">
      {text}
      <Checkbox checked={agreed} disabled={blocked} onChange={(e) => setAgreed(e.target.checked)}>
        {check}
      </Checkbox>
      <div className="row g8 wrap">
        <Button kind="pri" disabled={!agreed || blocked} onClick={onConfirm}>
          {button}
        </Button>
        {children}
      </div>
    </div>
  );
}
