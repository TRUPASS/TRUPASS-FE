import { useEffect, useRef } from 'react';
import { APPROVAL_LABEL, dotted, ITEM_LABEL } from '@/features/mandate/labels';
import { parseAmount, validUntilOf, type MandateDraft } from '@/features/mandate/terms';
import { cardName } from '@/features/paymentMethod/card';
import type { AllowedItem, MandateDocument } from '@/shared/api/mandate';
import type { PaymentMethod } from '@/shared/api/paymentMethod';
import { useMember } from '@/shared/auth/member';
import { formatKrw } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Kv, Note } from '@/shared/ui/Status';

const EMPTY = '입력 전';

interface MandateSideProps {
  /** 서버가 만든 권한 증명서. 아직 없으면 폼에 적은 값을 미리 보여 준다 */
  document: MandateDocument | null;
  draft: MandateDraft;
  card: PaymentMethod | undefined;
  /** 오늘 (한국 날짜 'YYYY-MM-DD') */
  today: string;
  /** 서명하고 등록하는 중 */
  signing: boolean;
  /** 패스키 창에서 멈춘 이유. 같은 증명서에 다시 서명할 수 있다 */
  failure: string | null;
  /** 증명서에 서명한다 */
  onSign: () => void;
}

/** 결제 권한 등록의 오른쪽 칸: 서명할 내용(권한 증명서)과 서명이 어떻게 쓰이는지에 대한 안내 */
export function MandateSide({
  document,
  draft,
  card,
  today,
  signing,
  failure,
  onSign,
}: MandateSideProps) {
  const member = useMember();
  // 증명서가 준비되면 그 자리로 간다. 모바일에서는 폼 아래에 있어 그대로 두면 보이지 않는다
  const title = useRef<HTMLHeadingElement>(null);
  const ready = document !== null;
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);

  const krw = (text: string) => {
    const amount = parseAmount(text);
    return amount === null ? EMPTY : formatKrw(amount);
  };
  const picked: AllowedItem[] = [
    ...(draft.allowFlight ? (['FLIGHT'] as const) : []),
    ...(draft.allowStay ? (['STAY'] as const) : []),
    ...(draft.allowExperience ? (['EXPERIENCE'] as const) : []),
  ];
  const items = (document?.allowedItems ?? picked).map((item) => ITEM_LABEL[item]).join(', ');
  const until = document?.validUntil ?? validUntilOf(draft, today);

  return (
    <aside className="two-r">
      <div className="pnl">
        <div className="pnl-h jb">
          <h2 className="t-h3" ref={title} tabIndex={-1}>
            서명할 내용
          </h2>
          <span className="t-xs c3">{ready ? '권한 증명서' : '미리보기'}</span>
        </div>
        <div className="pnl-b pnl-kv">
          <Kv k="발급 대상" line={false}>
            {document?.holderName ?? member.name}
            <br />
            <span className="t-xs c3">{document?.email ?? member.email}</span>
          </Kv>
          <Kv k="결제수단">{document ? cardName(document) : card ? cardName(card) : EMPTY}</Kv>
          <Kv k="1회 한도">
            {document ? formatKrw(document.perPaymentLimit) : krw(draft.perPaymentLimit)}
          </Kv>
          <Kv k="월 누적 한도">
            {document ? formatKrw(document.monthlyLimit) : krw(draft.monthlyLimit)}
          </Kv>
          <Kv k="허용 항목">{items || EMPTY}</Kv>
          <Kv k="유효기간">{until ? `${dotted(until)}까지` : EMPTY}</Kv>
          <Kv k="승인 방식">{APPROVAL_LABEL[document?.approvalMode ?? draft.approvalMode]}</Kv>
        </div>
        {ready && (
          <div className="pnl-b g12">
            <Button
              kind="pri"
              size="lg"
              icon="fingerprint-recognition"
              iconSize={20}
              disabled={signing}
              onClick={onSign}
            >
              {signing ? '서명 확인 중' : '패스키로 서명하고 등록'}
            </Button>
            {failure && (
              <p className="t-sm" role="alert">
                {failure}
              </p>
            )}
            <span className="t-xs c3">
              5분 안에 서명해 주세요. 지나면 내용을 다시 확인해야 합니다.
            </span>
          </div>
        )}
      </div>
      <Note icon="security">
        권한 증명서는 회원님의 기기에서 서명됩니다. Trupass와 판매자는 서명을 검증만 할 수 있으며,
        범위를 벗어난 결제는 실행되지 않습니다. 설정에서 언제든 바꾸거나 폐기할 수 있습니다.
      </Note>
    </aside>
  );
}
