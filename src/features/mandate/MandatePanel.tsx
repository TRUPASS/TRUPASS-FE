import { useState } from 'react';
import { routes } from '@/app/routes';
import { cardName } from '@/features/paymentMethod/card';
import { ApiError } from '@/shared/api/client';
import { revokeMandate, type Mandate } from '@/shared/api/mandate';
import {
  useClearMyMandate,
  useMyMandate,
  useRefreshMyMandate,
} from '@/shared/api/queries/mandates';
import {
  useRefreshPaymentMethods,
  useUnlinkPaymentMethod,
} from '@/shared/api/queries/paymentMethods';
import { session } from '@/shared/auth/session';
import { formatKrw } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Kv, Note, Status } from '@/shared/ui/Status';
import { allowedItemsOf, APPROVAL_LABEL, dotted, itemsText } from './labels';
import { mandateRevokeMessage } from './messages';

/** 서버가 폐기할 수 없다고 한 권한(없음 · 이미 폐기하거나 만료됨). 화면에서도 뺀다 */
const isGone = (error: unknown) =>
  error instanceof ApiError && (error.code === 'MANDATE404_1' || error.code === 'MANDATE409_1');

/**
 * 결제수단 관리의 결제 권한 칸. 지금 유효한 결제 권한을 보여 주고, 한 번 더 물은 뒤 폐기한다.
 * 권한을 줄이는 동작이라 패스키로 본인을 확인하지 않는다. 유효한 권한이 없으면 등록으로 안내한다.
 * enabled 가 false 면(로그인 없이 화면만 볼 때) 조회하지 않고 권한이 없는 것으로 그린다.
 */
export function MandatePanel({ enabled }: { enabled: boolean }) {
  const mine = useMyMandate({ enabled });
  const clearMine = useClearMyMandate();
  const unlink = useUnlinkPaymentMethod();
  const refreshMine = useRefreshMyMandate();
  const refreshMethods = useRefreshPaymentMethods();
  /** [폐기]를 눌러 한 번 더 묻는 권한. 묻는 사이 권한이 바뀌면 다시 묻는다 */
  const [asking, setAsking] = useState<number | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // 다시 확인하지 못했으면 받아 둔 권한이 이미 끝났을 수 있어 보여 주지 않는다
  const failed = enabled && mine.isError;
  const mandate = enabled && !failed ? mine.data : null;

  const revoke = async (target: Mandate) => {
    setRevoking(true);
    setNotice(null);
    // 응답을 기다리는 사이 다른 사람으로 바뀌었으면 그 사람의 값을 고치지 않는다
    const owner = session.get()?.user.userId;
    const drop = () => {
      if (session.get()?.user.userId !== owner) return;
      clearMine(target.mandateId);
      unlink(target);
    };
    try {
      await revokeMandate(target.mandateId);
      drop();
      setNotice({ ok: true, text: '결제 권한을 폐기했습니다.' });
    } catch (error) {
      if (isGone(error)) drop();
      setNotice({ ok: false, text: mandateRevokeMessage(error) });
    } finally {
      // 결과를 받지 못했어도 폐기됐을 수 있어 늘 다시 불러온다
      void refreshMine();
      void refreshMethods();
      setAsking(null);
      setRevoking(false);
    }
  };

  return (
    <section className="pnl" aria-label="결제 권한">
      <div className="pnl-h jb">
        <div className="row g10">
          <Icon name="security" size={20} />
          <h2 className="t-h3">결제 권한</h2>
        </div>
        {failed ? (
          <Status>확인 못 함</Status>
        ) : mandate ? (
          <Status tone="ok">등록됨</Status>
        ) : mandate === null ? (
          <Status tone="warn">미등록</Status>
        ) : (
          <Status>확인 중</Status>
        )}
      </div>

      {notice && (
        <div className="pnl-b" role={notice.ok ? 'status' : 'alert'}>
          <Note
            tone={notice.ok ? 'g' : 'y'}
            icon={notice.ok ? 'checkmark--outline' : 'warning--alt'}
          >
            {notice.text}
          </Note>
        </div>
      )}

      {failed && (
        <div className="pnl-b">
          <p className="t-md" role="alert">
            결제 권한을 확인하지 못했습니다.
          </p>
          <div className="row">
            <Button
              icon="renew"
              aria-label="결제 권한 다시 확인"
              disabled={mine.isFetching}
              onClick={() => void mine.refetch()}
            >
              다시 시도
            </Button>
          </div>
        </div>
      )}

      {!failed && mandate === undefined && (
        <div className="pnl-b">
          <p className="t-md c2">결제 권한을 확인하고 있습니다.</p>
        </div>
      )}

      {!failed && mandate === null && (
        <div className="pnl-f stack">
          <span className="t-sm c2">
            유효한 결제 권한이 없습니다. 결제하려면 한도와 허용 항목을 정하고 패스키로 서명해
            주세요.
          </span>
          <Button to={routes.mandate}>결제 권한 등록</Button>
        </div>
      )}

      {mandate && (
        <>
          <div className="pnl-b pnl-kv">
            <Kv k="권한 번호" line={false}>
              {mandate.mandateNo}
            </Kv>
            <Kv k="결제수단">{cardName(mandate.paymentMethod)}</Kv>
            <Kv k="1회 한도">{formatKrw(mandate.perPaymentLimit)}</Kv>
            <Kv k="월 누적 한도">{formatKrw(mandate.monthlyLimit)}</Kv>
            <Kv k="허용 항목">{itemsText(allowedItemsOf(mandate))}</Kv>
            <Kv k="유효기간">{`${dotted(mandate.validUntil)}까지`}</Kv>
            <Kv k="승인 방식">{APPROVAL_LABEL[mandate.approvalMode]}</Kv>
          </div>
          <div className="pnl-f stack">
            {asking === mandate.mandateId ? (
              <>
                <span className="t-md" role="status">
                  결제 권한을 폐기할까요? 되돌릴 수 없고, 다시 결제하려면 새로 등록해야 합니다.
                </span>
                <div className="acts">
                  <Button kind="pri" disabled={revoking} onClick={() => void revoke(mandate)}>
                    {revoking ? '폐기하는 중' : '폐기 확인'}
                  </Button>
                  <Button kind="txt n" disabled={revoking} onClick={() => setAsking(null)}>
                    취소
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span className="t-sm c2">
                  한도나 카드를 바꾸려면 폐기한 뒤 새로 등록해 주세요. 이미 승인된 결제에는 영향이
                  없습니다.
                </span>
                <Button
                  icon="trash-can"
                  aria-label="결제 권한 폐기"
                  onClick={() => {
                    setNotice(null);
                    setAsking(mandate.mandateId);
                  }}
                >
                  폐기
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
