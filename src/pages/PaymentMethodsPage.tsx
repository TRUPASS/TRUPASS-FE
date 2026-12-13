import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { UNSUPPORTED_MESSAGE } from '@/features/passkey/messages';
import {
  cardWindowErrorCode,
  cardWindowMessage,
  isCardWindowCancel,
  readCardWindowReturn,
  requestCard,
  withoutWindowParams,
} from '@/features/paymentMethod/cardWindow';
import { cardRegisterMessage, cardRemoveMessage } from '@/features/paymentMethod/messages';
import { CardRegisterError, registerCard } from '@/features/paymentMethod/register';
import { CardRemoveError, removeCard } from '@/features/paymentMethod/remove';
import { ApiError } from '@/shared/api/client';
import type { CardRegistration, PaymentMethod } from '@/shared/api/paymentMethod';
import { usePasskeys, useRefreshPasskeys } from '@/shared/api/queries/passkeys';
import {
  useAddPaymentMethod,
  useDropPaymentMethod,
  usePaymentMethods,
  useRefreshPaymentMethods,
} from '@/shared/api/queries/paymentMethods';
import { authMode } from '@/shared/auth/mode';
import { StepUpError } from '@/shared/auth/stepUp';
import { cx } from '@/shared/lib/cx';
import { isPasskeySupported } from '@/shared/lib/passkey';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Note, Spinner, Tag } from '@/shared/ui/Status';

/** 화면 위쪽에 띄우는 알림. ok(마쳤다) · info(취소 등 에러가 아닌 것) · warn(하지 못했다) */
interface Notice {
  tone: 'ok' | 'info' | 'warn';
  text: string;
}

const NOTICE_LOOK = {
  ok: { tone: 'g', icon: 'checkmark--outline' },
  info: { tone: '', icon: 'information' },
  warn: { tone: 'y', icon: 'warning--alt' },
} as const;

const windowNotice = (code: string | null): Notice => ({
  tone: isCardWindowCancel(code) ? 'info' : 'warn',
  text: cardWindowMessage(code),
});

const two = (n: number) => String(n).padStart(2, '0');

/** 날짜를 "2026.12.13" 으로 적는다 (이 기기의 시간대) */
function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
}

/** 카드 종류, 유효기간("12/29", PG 가 주지 않으면 뺀다), 등록한 날 */
function detailOf({ cardType, expiryMonth, expiryYear, createdAt }: PaymentMethod): string {
  const expiry =
    expiryMonth !== null && expiryYear !== null
      ? `유효기간 ${two(expiryMonth)}/${two(expiryYear % 100)}`
      : null;
  return [cardType === 'CHECK' ? '체크카드' : '신용카드', expiry, `등록 ${day(createdAt)}`]
    .filter((part) => part !== null)
    .join(' · ');
}

interface PaymentMethodRowProps {
  method: PaymentMethod;
  /** 목록의 첫 줄: 위쪽 선을 긋지 않는다 */
  first: boolean;
  /** [삭제]를 눌러 한 번 더 묻는 중 */
  confirming: boolean;
  /** 이 카드를 삭제하는 중 */
  deleting: boolean;
  /** 버튼을 누를 수 없다 (다른 일을 하는 중이거나 패스키를 쓸 수 없다) */
  disabled: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

/** 카드 한 줄: 카드사와 끝 4자리, 종류 · 유효기간 · 등록한 날, 결제 권한 연결 여부, [삭제]. 연결된 카드는 삭제할 수 없다 */
function PaymentMethodRow({
  method,
  first,
  confirming,
  deleting,
  disabled,
  onAsk,
  onCancel,
  onDelete,
}: PaymentMethodRowProps) {
  const name = `${method.cardCompany} ···· ${method.cardLast4}`;
  return (
    <li className={cx('doc', first && 'first')}>
      <Icon name="purchase" size={20} className="c2" />
      <div className="g2 grow">
        <div className="row g8 wrap">
          <span className="t-md w5 num">{name}</span>
          {method.linkedToMandate && <Tag tone="b">결제 권한에 연결됨</Tag>}
        </div>
        <span className="t-md num">{detailOf(method)}</span>
      </div>
      {confirming ? (
        <div className="acts">
          <Button kind="pri" size="sm" disabled={disabled} onClick={onDelete}>
            {deleting ? '삭제하는 중' : '삭제 확인'}
          </Button>
          <Button kind="txt n" size="sm" disabled={disabled} onClick={onCancel}>
            취소
          </Button>
        </div>
      ) : (
        <Button
          kind="txt n"
          size="sm"
          icon="trash-can"
          aria-label={`${name} 삭제`}
          disabled={disabled || method.linkedToMandate}
          onClick={onAsk}
        >
          삭제
        </Button>
      )}
    </li>
  );
}

/**
 * 결제수단 관리. 계정 메뉴의 [결제수단 관리]를 누르면 온다. 등록한 카드를 최근 등록 순으로 보여 주고, 새 카드를 등록하거나 삭제한다.
 * - 등록 1단계: [카드 등록]으로 PG 카드 등록창을 연다. 마치면 인증 키가 붙은 이 화면 주소로 돌아온다.
 * - 등록 2단계: [본인 확인하고 등록]으로 패스키 창을 띄우고 등록한다. 패스키 창은 클릭해야 띄울 수 있어서 자동으로 이어 가지 않는다.
 * - 삭제: 한 번 더 묻고, 패스키로 본인을 확인한 뒤 삭제한다. 결제 권한에 연결된 카드는 삭제할 수 없다.
 * 패스키가 없으면 카드를 등록 · 삭제할 수 없으므로, 등록창을 열기 전에 패스키부터 등록하도록 안내한다.
 */
export function PaymentMethodsPage() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const supported = isPasskeySupported();
  // 로그인 없이 화면만 볼 때(off)는 조회하지 않고 빈 상태를 보여 준다
  const signedIn = authMode !== 'off';
  const query = usePaymentMethods({ enabled: signedIn });
  const passkeys = usePasskeys({ enabled: signedIn });
  const addToList = useAddPaymentMethod();
  const dropFromList = useDropPaymentMethod();
  const refresh = useRefreshPaymentMethods();
  const refreshPasskeys = useRefreshPasskeys();

  // 등록창에서 돌아온 결과는 처음 그릴 때 한 번만 읽는다
  const [returned] = useState(() => readCardWindowReturn(search));
  /** 등록창을 마치고 받은 값 (본인 확인을 기다린다). 새로고침하면 사라진다 */
  const [pending, setPending] = useState<CardRegistration | null>(
    returned?.status === 'success' ? returned.registration : null,
  );
  const [notice, setNotice] = useState<Notice | null>(
    returned?.status === 'fail' ? windowNotice(returned.code) : null,
  );
  const [busy, setBusy] = useState<'window' | 'register' | 'delete' | null>(null);
  /** [삭제]를 눌러 한 번 더 묻는 카드 */
  const [asking, setAsking] = useState<number | null>(null);

  // 인증 키가 주소와 방문 기록에 남지 않게 지운다
  useEffect(() => {
    if (readCardWindowReturn(search)) {
      void navigate(pathname + withoutWindowParams(search), { replace: true });
    }
  }, [navigate, pathname, search]);

  // 모바일에서 토스 화면으로 갔다가 [뒤로]로 오면 브라우저가 떠날 때의 화면을 그대로 되살린다. 버튼을 다시 누를 수 있게 한다
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(null);
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  // PC 의 등록창은 화면을 옮겨도 남으므로, 이 화면을 떠날 때 닫는다
  const cardWindow = useRef<AbortController | null>(null);
  useEffect(() => () => cardWindow.current?.abort(), []);

  const methods = query.data?.paymentMethods ?? [];
  const loading = signedIn && query.isPending;
  // 받아 둔 목록이 있으면 다시 불러오다 실패해도 그 목록을 그대로 보여 주고, 최신이 아닐 수 있다고 알린다
  const failed = signedIn && query.isError;
  const loadFailed = failed && query.data === undefined;
  const loaded = !loading && !loadFailed;
  // 패스키 목록을 불러오지 못했으면 막지 않는다. 등록 · 삭제할 때 서버가 다시 확인한다
  const noPasskey = passkeys.data?.length === 0;
  const customerKey = query.data?.customerKey;
  const linked = methods.some((m) => m.linkedToMandate);
  // 등록과 삭제 모두 패스키로 본인을 확인해야 한다
  const ready = supported && busy === null && !noPasskey;

  /** 1단계: 카드 등록창을 연다. 마치면 이 화면의 주소로 돌아온다 */
  const openWindow = async () => {
    if (!customerKey) return;
    const opened = new AbortController();
    cardWindow.current = opened;
    setBusy('window');
    setNotice(null);
    try {
      // 등록을 마치면 다른 주소로 이동하므로, 이동할 때까지 버튼을 막아 둔다
      await requestCard(customerKey, opened.signal);
    } catch (error) {
      if (opened.signal.aborted) return; // 화면을 떠나며 닫았다. 등록 실패가 아니다
      setNotice(windowNotice(cardWindowErrorCode(error)));
      setBusy(null);
    }
  };

  /** 2단계: 패스키로 본인을 확인하고 카드를 등록한다 */
  const register = async () => {
    if (!pending) return;
    setBusy('register');
    setNotice(null);
    try {
      addToList(pending.customerKey, await registerCard(pending));
      setPending(null);
      void refresh();
      setNotice({ tone: 'ok', text: '카드를 등록했습니다.' });
    } catch (error) {
      const cause = error instanceof CardRegisterError ? error.cause : error;
      const reason = cause instanceof StepUpError ? cause.reason : null;
      setNotice({
        tone: reason === 'cancelled' ? 'info' : 'warn',
        text: cardRegisterMessage(error),
      });
      // 그사이 패스키가 모두 지워졌다. 다시 불러오면 패스키 등록 안내가 나온다
      if (reason === 'no-passkey') void refreshPasskeys();
      if (!(error instanceof CardRegisterError && error.canRetry)) {
        // 인증 키를 다시 쓸 수 없다. 결과를 받지 못했을 때는 등록됐을 수도 있어 목록을 다시 불러온다
        setPending(null);
        void refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  /** 패스키로 본인을 확인하고 카드를 삭제한다 */
  const remove = async (paymentMethodId: number) => {
    setBusy('delete');
    setNotice(null);
    try {
      await removeCard(paymentMethodId);
      dropFromList(paymentMethodId);
      void refresh();
      setNotice({ tone: 'ok', text: '카드를 삭제했습니다.' });
    } catch (error) {
      const { sent, cause } =
        error instanceof CardRemoveError ? error : { sent: true, cause: error };
      const reason = cause instanceof StepUpError ? cause.reason : null;
      setNotice({ tone: reason === 'cancelled' ? 'info' : 'warn', text: cardRemoveMessage(error) });
      if (reason === 'no-passkey') void refreshPasskeys();
      // 다른 곳에서 이미 삭제한 카드다
      if (cause instanceof ApiError && cause.code === 'PAYMENT404_2') dropFromList(paymentMethodId);
      // 목록이 바뀌었거나(삭제됨 · 결제 권한에 연결됨) 결과를 받지 못했을 수 있다
      if (sent) void refresh();
    } finally {
      setAsking(null);
      setBusy(null);
    }
  };

  return (
    <>
      <title>결제수단 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">결제수단</h1>
            </div>
            <p className="t-md c2 mw720">결제 권한에 연결해 쓸 카드를 등록하고 관리합니다.</p>
          </div>

          {!supported && (
            <Note tone="y" icon="warning--alt">
              {UNSUPPORTED_MESSAGE}
            </Note>
          )}
          {supported && noPasskey && (
            <div className="g12">
              <Note tone="y" icon="warning--alt">
                카드를 등록하거나 삭제하려면 본인 확인에 쓸 패스키가 필요합니다. 패스키를 먼저
                등록해 주세요.
              </Note>
              <div className="row">
                <Button to={routes.passkeys} icon="fingerprint-recognition">
                  패스키 등록하러 가기
                </Button>
              </div>
            </div>
          )}
          {notice && (
            <div role={notice.tone === 'warn' ? 'alert' : 'status'}>
              <Note tone={NOTICE_LOOK[notice.tone].tone} icon={NOTICE_LOOK[notice.tone].icon}>
                {notice.text}
              </Note>
            </div>
          )}

          <section className="pnl">
            <div className="pnl-h jb">
              <div className="row g10">
                <Icon name="wallet" size={20} />
                <h2 className="t-h3">등록된 카드</h2>
              </div>
              {loaded && !failed && <span className="t-sm c3 num">{`${methods.length}장`}</span>}
            </div>

            {loading && (
              <div className="pnl-b">
                <div className="row g8" role="status">
                  <Spinner />
                  <span className="t-md c2">카드를 불러오는 중입니다</span>
                </div>
              </div>
            )}

            {failed && (
              <div className="pnl-b">
                <p className="t-md" role="alert">
                  {loadFailed
                    ? '카드 목록을 불러오지 못했습니다.'
                    : '최신 카드 목록을 불러오지 못했습니다.'}
                </p>
                <div className="row">
                  <Button
                    icon="renew"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    다시 시도
                  </Button>
                </div>
              </div>
            )}

            {loaded && !failed && methods.length === 0 && (
              <div className="pnl-b">
                <p className="t-md">등록된 카드가 없습니다</p>
              </div>
            )}

            {methods.length > 0 && (
              <ul>
                {methods.map((method, i) => (
                  <PaymentMethodRow
                    key={method.paymentMethodId}
                    method={method}
                    first={i === 0 && !failed}
                    confirming={asking === method.paymentMethodId}
                    deleting={busy === 'delete' && asking === method.paymentMethodId}
                    disabled={!ready}
                    onAsk={() => setAsking(method.paymentMethodId)}
                    onCancel={() => setAsking(null)}
                    onDelete={() => void remove(method.paymentMethodId)}
                  />
                ))}
              </ul>
            )}

            {pending ? (
              <div className="pnl-f stack">
                <span className="t-md">카드 확인을 마쳤습니다. 본인 확인 후 등록됩니다.</span>
                <div className="acts">
                  <Button kind="pri" disabled={!ready} onClick={() => void register()}>
                    {busy === 'register' ? '등록하는 중' : '본인 확인하고 등록'}
                  </Button>
                  <Button kind="txt n" disabled={busy !== null} onClick={() => setPending(null)}>
                    취소
                  </Button>
                </div>
              </div>
            ) : (
              loaded && (
                <div className="pnl-f stack">
                  <span className="t-sm c2">
                    카드 정보는 토스페이먼츠 등록창에서 입력하며, 카드 번호는 끝 4자리만 저장합니다.
                  </span>
                  <Button
                    kind="pri"
                    icon="add"
                    disabled={!ready || !customerKey || passkeys.isLoading}
                    onClick={() => void openWindow()}
                  >
                    {busy === 'window' ? '등록창 여는 중' : '카드 등록'}
                  </Button>
                </div>
              )
            )}
          </section>

          {linked && (
            <Note>
              결제 권한에 연결된 카드는 삭제할 수 없습니다. 결제 권한을 먼저 폐기하거나 다른 카드로
              결제 권한을 다시 등록해 주세요.
            </Note>
          )}
          <Note>
            카드를 등록하는 것만으로는 결제되지 않습니다. 결제 권한에 연결한 카드로만 결제됩니다.
          </Note>
        </div>
      </main>
      <AppFooter />
    </>
  );
}
