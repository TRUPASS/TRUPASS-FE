import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { routes } from '@/app/routes';
import { wantsMandateAgain } from '@/features/mandate/again';
import { mandateRegisterMessage, mandateSigningMessage } from '@/features/mandate/messages';
import { MandateRegisterError, signMandate } from '@/features/mandate/register';
import {
  FIELD_ID,
  INITIAL_DRAFT,
  readDraft,
  type MandateDraft,
  type MandateField,
} from '@/features/mandate/terms';
import { UNSUPPORTED_MESSAGE } from '@/features/passkey/messages';
import { MandateForm } from '@/features/pay/MandateForm';
import { MandateSide } from '@/features/pay/MandateSide';
import { PayShell } from '@/features/pay/PayShell';
import { readSearchKey, searchPaths } from '@/features/search/searchRef';
import { ApiError } from '@/shared/api/client';
import { prepareMandateSigning, type MandateSigning } from '@/shared/api/mandate';
import type { PaymentMethod } from '@/shared/api/paymentMethod';
import { useAutoPaymentOpen } from '@/shared/api/queries/autoPayments';
import { useMyMandate, useRefreshMyMandate, useSetMyMandate } from '@/shared/api/queries/mandates';
import { usePasskeys, useRefreshPasskeys } from '@/shared/api/queries/passkeys';
import {
  useLinkPaymentMethod,
  usePaymentMethods,
  useRefreshPaymentMethods,
} from '@/shared/api/queries/paymentMethods';
import { useSignedInUser } from '@/shared/auth/member';
import { authMode } from '@/shared/auth/mode';
import { session } from '@/shared/auth/session';
import { formatKrw } from '@/shared/lib/format';
import { isPasskeySupported } from '@/shared/lib/passkey';
import { seoulDate } from '@/shared/lib/seoulDate';
import { SAMPLE_CARD, V1 } from '@/shared/sample/data';
import { Button } from '@/shared/ui/Button';
import type { IconName } from '@/shared/ui/icons';
import { Note, Spinner } from '@/shared/ui/Status';

const SAMPLE_CARDS: PaymentMethod[] = [SAMPLE_CARD];
const NO_CARDS: PaymentMethod[] = [];
const AUTO_PAYMENT_CLOSED =
  '지금은 자동 결제를 고를 수 없어 결제 승인 방식을 처음 값으로 되돌렸습니다. 내용을 확인하고 다시 진행해 주세요.';

/** 먼저 해야 할 일과 그 화면으로 가는 버튼 */
function Before({
  text,
  to,
  icon,
  label,
}: {
  text: string;
  to: string;
  icon: IconName;
  label: string;
}) {
  return (
    <div className="g12">
      <Note tone="y" icon="warning--alt">
        {text}
      </Note>
      <div className="row">
        <Button to={to} icon={icon}>
          {label}
        </Button>
      </div>
    </div>
  );
}

/**
 * 결제 권한 등록. 결제 권한이 없는 회원이 첫 결제에 들어가면 한 번 거친다. 이후 결제는 이 화면을 건너뛴다.
 * - 1단계: 카드 · 한도 · 허용 항목 · 유효기간 · 승인 방식을 정하고 [서명할 내용 확인]을 누르면 서버가 권한 증명서를 만든다.
 * - 2단계: 증명서를 확인하고 패스키로 서명하면 결제 권한이 등록되고 결제 확인으로 넘어간다. 적은 값이 아니라 서버가 만든 증명서를 보여 주어, 보이는 것에 서명하게 한다.
 * 이미 유효한 결제 권한이 있으면 이 화면을 건너뛰고 결제 확인으로 간다. 결제 확인에서 한도 · 허용 항목 때문에 막혀 왔으면(MANDATE_AGAIN)
 * 건너뛰지 않고 다시 등록하게 한다. 확인하지 못했으면 등록하게 둔다(다시 등록하면 새 권한이 이전 권한을 대신한다).
 * 로그인 없이 화면만 볼 때(off)는 예시 카드로 폼을 보여 주고, 서버를 거치지 않고 결제 확인으로 넘어간다.
 */
export function MandatePage() {
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const again = wantsMandateAgain(state);
  // 장소 화면에서 검색 번호를 달고 왔으면 결제 확인에도 이어 준다 (검색 인원만큼 탑승객 · 투숙객을 고른다)
  const searchKey = readSearchKey(new URLSearchParams(search));
  const signedIn = authMode !== 'off';
  // 등록한 뒤 갈 곳. 결제할 조합 없이 왔으면(설정 · 새 검색에서 등록) 결제 확인에 보여 줄 것이 없어 새 검색으로 간다
  const nextPath = searchKey
    ? searchPaths.checkout(searchKey)
    : signedIn
      ? routes.search
      : routes.checkout;
  const supported = isPasskeySupported();
  const methods = usePaymentMethods({ enabled: signedIn });
  const passkeys = usePasskeys({ enabled: signedIn });
  const mine = useMyMandate({ enabled: signedIn });
  const autoPaymentOpen = useAutoPaymentOpen(useSignedInUser()?.userId);
  /**
   * 이미 결제 권한이 있어 이 화면을 건너뛸지. 화면을 열고 처음 받은 답으로 한 번만 정한다
   * (받아 둔 값은 낡았을 수 있다. 정한 뒤에 다른 탭에서 등록하거나 여기서 등록해도 쓰던 화면을 갑자기 떠나지 않는다)
   */
  const [skip, setSkip] = useState<boolean | null>(again ? false : null);
  if (signedIn && skip === null && mine.isFetchedAfterMount && !mine.isFetching) {
    // 확인하지 못했으면 받아 둔 값이 있어도 등록하게 둔다. 다시 등록하면 새 권한이 이전 권한을 대신한다
    setSkip(!mine.isError && Boolean(mine.data));
  }
  const refreshMethods = useRefreshPaymentMethods();
  const linkMethod = useLinkPaymentMethod();
  const setMyMandate = useSetMyMandate();
  const refreshMyMandate = useRefreshMyMandate();
  const refreshPasskeys = useRefreshPasskeys();

  const [draft, setDraft] = useState<MandateDraft>(INITIAL_DRAFT);
  const [today, setToday] = useState(() => seoulDate(Date.now()));
  /** 한 번이라도 제출했다. 그때부터 칸별 에러를 보여 주고, 고치는 대로 지운다 */
  const [tried, setTried] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setSigning] = useState<MandateSigning | null>(null);
  // 받는 사이 승인 방식이 바뀐 증명서에는 서명하지 않는다
  const signing = prepared?.document.approvalMode === draft.approvalMode ? prepared : null;
  /** 패스키로 서명하고 등록하는 중 */
  const [registering, setRegistering] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // 등록하는 사이 이 화면을 떠났으면 결제 확인으로 데려가지 않는다
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const cards = signedIn ? (methods.data?.paymentMethods ?? NO_CARDS) : SAMPLE_CARDS;
  // 고르기 전이거나 고른 카드가 목록에서 사라졌으면 가장 최근에 등록한 카드로 한다
  const card = cards.find((c) => c.paymentMethodId === draft.paymentMethodId) ?? cards[0];
  const values: MandateDraft = { ...draft, paymentMethodId: card?.paymentMethodId ?? null };
  const checked = readDraft(values, today);
  const errors = tried && 'errors' in checked ? checked.errors : {};
  // 패스키 목록을 불러오지 못했으면 막지 않는다. 서버가 다시 확인한다
  const noPasskey = signedIn && supported && passkeys.data?.length === 0;

  // 고른 뒤에 자동 결제가 닫혔으면 보이지 않는 승인 방식으로 등록하지 않는다. 받아 둔 증명서도 버리고 알린다
  // (서명을 보내는 중이면 결과를 기다린다)
  if (draft.approvalMode === 'AUTO_AFTER_NOTICE' && !autoPaymentOpen && !registering) {
    setDraft((current) => ({ ...current, approvalMode: INITIAL_DRAFT.approvalMode }));
    setSigning(null);
    setFailure(AUTO_PAYMENT_CLOSED);
  }

  const change = (changes: Partial<MandateDraft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setSigning(null);
    setFailure(null);
  };

  const sign = async () => {
    if (!signing || registering) return;
    setRegistering(true);
    setFailure(null);
    // 등록을 시작한 사람. 응답을 기다리는 사이 다른 사람으로 바뀌었으면 받은 권한을 그 사람의 값에 쓰지 않는다
    const owner = session.get()?.user.userId;
    try {
      const mandate = await signMandate(signing);
      if (session.get()?.user.userId !== owner) return;
      // 다시 불러오지 못해도 등록한 권한과 연결된 카드가 맞게 보이도록 받아 둔 값을 먼저 고친다
      // (먼저 등록한 권한의 응답이 늦게 왔으면 고치지 않는다)
      linkMethod(mandate);
      setMyMandate(mandate);
      void refreshMethods();
      void refreshMyMandate();
      if (here.current) void navigate(nextPath);
    } catch (error) {
      setFailure(mandateRegisterMessage(error));
      // 패스키 창을 닫았으면 같은 증명서에 다시 서명할 수 있다
      if (error instanceof MandateRegisterError && error.canSignAgain) return;
      // 보낸 서명 요청은 다시 쓸 수 없고, 서명에 실패했으면 증명서부터 다시 받는다. 값을 고치는 단계로 돌아간다 (적은 값은 그대로 둔다)
      setSigning(null);
      setToday(seoulDate(Date.now()));
      // 패스키나 카드가 지워졌거나, 응답을 받지 못했지만 등록됐을 수 있다
      void refreshPasskeys();
      void refreshMethods();
      void refreshMyMandate();
    } finally {
      setRegistering(false);
    }
  };

  const submit = async () => {
    // 자정을 넘겨 제출했을 수 있다
    const now = seoulDate(Date.now());
    setToday(now);
    setTried(true);
    setFailure(null);
    const read = readDraft(values, now);
    if ('errors' in read) {
      const first = Object.keys(read.errors)[0] as MandateField;
      document.getElementById(FIELD_ID[first])?.focus();
      return;
    }
    if (!signedIn) {
      void navigate(nextPath);
      return;
    }
    setPreparing(true);
    try {
      setSigning(await prepareMandateSigning(read.terms));
    } catch (error) {
      setFailure(mandateSigningMessage(error));
      const code = error instanceof ApiError ? error.code : undefined;
      // 그사이 패스키나 카드가 지워졌다. 목록을 다시 불러와 안내와 선택을 맞춘다
      if (code === 'PASSKEY403_1') void refreshPasskeys();
      if (code === 'PAYMENT404_2') void refreshMethods();
    } finally {
      setPreparing(false);
    }
  };

  if (skip) return <Navigate to={nextPath} replace />;
  const checking = signedIn && skip === null;

  return (
    <PayShell
      tab="결제 권한 등록"
      head="결제 범위를 먼저 정합니다"
      sub={
        again
          ? '한도와 허용 항목을 다시 정합니다. 새로 등록하면 지금 쓰는 결제 권한을 대신합니다.'
          : '첫 결제 때 한 번 등록합니다. 이후 결제는 여기서 정한 한도와 항목 안에서만 실행됩니다.'
      }
      current={3}
    >
      {!checking && signedIn && !supported && (
        <Note tone="y" icon="warning--alt">
          {UNSUPPORTED_MESSAGE}
        </Note>
      )}
      {!checking && noPasskey && (
        <Before
          text="결제 권한에 서명하려면 패스키가 필요합니다. 패스키를 먼저 등록해 주세요."
          to={routes.passkeys}
          icon="fingerprint-recognition"
          label="패스키 등록하러 가기"
        />
      )}
      {/* 결제 권한을 확인하는 동안에는 폼을 그리지 않는다. 이미 있으면 바로 건너뛴다 */}
      {(checking || (signedIn && methods.isPending)) && (
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-md c2">
            {checking ? '결제 권한을 확인하는 중입니다' : '등록된 카드를 불러오는 중입니다'}
          </span>
        </div>
      )}
      {!checking && signedIn && methods.isError && !methods.data && (
        <div className="g12">
          <p className="t-md" role="alert">
            등록된 카드를 불러오지 못했습니다.
          </p>
          <div className="row">
            <Button
              icon="renew"
              disabled={methods.isFetching}
              onClick={() => void methods.refetch()}
            >
              다시 시도
            </Button>
          </div>
        </div>
      )}
      {!checking && methods.data && cards.length === 0 && (
        <Before
          text="결제 권한에 연결할 카드가 없습니다. 카드를 먼저 등록해 주세요."
          to={routes.paymentMethods}
          icon="wallet"
          label="카드 등록하러 가기"
        />
      )}
      {!checking && card && (
        <div className="two">
          <MandateForm
            draft={values}
            onChange={change}
            cards={cards}
            errors={errors}
            today={today}
            perHint={
              signedIn
                ? '이 금액을 넘는 결제는 실행되지 않습니다.'
                : `이번 결제 예정 금액은 ${formatKrw(V1.total)}입니다.`
            }
            step={registering ? 'signing' : signing ? 'review' : preparing ? 'preparing' : 'edit'}
            submitLabel={signedIn ? '서명할 내용 확인' : '패스키로 서명하고 등록'}
            autoPaymentOpen={autoPaymentOpen}
            blocked={signedIn && (!supported || noPasskey)}
            failure={signing ? null : failure}
            onSubmit={() => void submit()}
            onEdit={() => {
              setSigning(null);
              setFailure(null);
            }}
          />
          <MandateSide
            document={signing?.document ?? null}
            draft={values}
            card={card}
            today={today}
            signing={registering}
            failure={failure}
            onSign={() => void sign()}
          />
        </div>
      )}
    </PayShell>
  );
}
