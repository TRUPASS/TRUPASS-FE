import { useId, useState } from 'react';
import { Link } from 'react-router';
import { allowedItemsOf, APPROVAL_LABEL, dotted, itemsText } from '@/features/mandate/labels';
import { mandateCertificateMessage } from '@/features/mandate/messages';
import { cardName } from '@/features/paymentMethod/card';
import { stampText } from '@/features/search/progressText';
import { searchPaths } from '@/features/search/searchRef';
import type { AllowedItem, Mandate, MandateStatus } from '@/shared/api/mandate';
import { useMandateCertificate, useMyMandate } from '@/shared/api/queries/mandates';
import type { SearchKey } from '@/shared/api/queries/searches';
import { formatKrw } from '@/shared/lib/format';
import { seoulDate } from '@/shared/lib/seoulDate';
import { MANDATE as M, U, V1 } from '@/shared/sample/data';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Kv, Note, Spinner, Status } from '@/shared/ui/Status';

/** 대조한 한 줄: [항목, 권한 설정, 이번 결제, 결과, 통과했는가]. 아직 대조할 값이 없으면 마지막이 null 이다 */
type Check = readonly [string, string, string, string, boolean | null];

// 로그인 없이 화면만 볼 때 보여 주는 예시 대조
const SAMPLE: Check[] = [
  ['1회 결제 한도', formatKrw(M.per), formatKrw(V1.total), '충족', true],
  ['월 누적 한도', formatKrw(M.month), `누적 ${formatKrw(V1.total)}`, '충족', true],
  ['허용 항목', M.scope, '항공권, 숙소', '충족', true],
  ['유효기간', `${M.until}까지`, '2026.11.10 결제', '유효', true],
  ['서명', `${U.name}, 기기 패스키`, '서명 검증 완료', '유효', true],
];

const STATUS_LABEL: Record<MandateStatus, string> = {
  ACTIVE: '유효',
  EXPIRED: '만료',
  REVOKED: '폐기',
};

/** 이번 결제: 서버가 확정한 금액과 결제할 항목. 아직 모르면 null */
interface Payment {
  total: number | null;
  items: readonly AllowedItem[] | null;
}

/** 금액 한 줄. 서버가 금액을 확정하기 전에는 대조하지 않는다 (검색할 때의 금액으로 통과했다고 적지 않는다) */
const limitCheck = (
  name: string,
  limit: number,
  amount: number | null,
  text: (amount: number) => string,
): Check =>
  amount === null
    ? [name, formatKrw(limit), '금액 확인 전', '확인 전', null]
    : [name, formatKrw(limit), text(amount), amount <= limit ? '충족' : '초과', amount <= limit];

/** 내 결제 권한과 이번 결제를 대조한다. 보여 주기만 한다: 결제를 막는 것은 서버다 */
function checksOf(m: Mandate, today: string, { total, items }: Payment): Check[] {
  const allowed = allowedItemsOf(m);
  const coversItems = items?.every((item) => allowed.includes(item)) ?? null;
  const inTerm = m.validFrom <= today && today <= m.validUntil;
  return [
    limitCheck('1회 결제 한도', m.perPaymentLimit, total, formatKrw),
    limitCheck(
      '월 누적 한도',
      m.monthlyLimit,
      total === null ? null : m.monthlyUsedAmount + total,
      (amount) => `누적 ${formatKrw(amount)}`,
    ),
    [
      '허용 항목',
      itemsText(allowed),
      items ? itemsText(items) : '확인 중',
      coversItems === null ? '확인 전' : coversItems ? '충족' : '허용 안 됨',
      coversItems,
    ],
    [
      '유효기간',
      `${dotted(m.validUntil)}까지`,
      `${dotted(today)} 결제`,
      inTerm ? '유효' : '기간 밖',
      inTerm,
    ],
    // 서명은 등록할 때 서버가 패스키로 검증했다
    ['서명', `${m.holderName}, 기기 패스키`, '등록할 때 검증함', '유효', true],
  ];
}

/** 대조 표와 그 위의 제목 · 결과 요약 */
function CheckTable({ checks }: { checks: Check[] }) {
  const failed = checks.filter(([, , , , passed]) => passed === false).length;
  const waiting = checks.some(([, , , , passed]) => passed === null);
  return (
    <>
      <div className="pnl-h jb">
        <div className="row g10">
          <Icon name="security" size={20} />
          <h2 className="t-h3">결제 권한 검증</h2>
        </div>
        {failed > 0 ? (
          <Status tone="bad">{`${failed}개 항목 확인 필요`}</Status>
        ) : waiting ? (
          <Status>금액 확인 전</Status>
        ) : (
          <Status tone="ok">{`${checks.length}개 항목 모두 통과`}</Status>
        )}
      </div>
      <table className="vt">
        <thead>
          <tr>
            <th scope="col">항목</th>
            <th scope="col">권한 설정</th>
            <th scope="col">이번 결제</th>
            <th scope="col" className="tr">
              결과
            </th>
          </tr>
        </thead>
        <tbody>
          {checks.map(([item, allowed, now, result, passed]) => (
            <tr key={item}>
              <th scope="row">{item}</th>
              <td className="num" data-l="권한 설정">
                {allowed}
              </td>
              <td className="num w5" data-l="이번 결제">
                {now}
              </td>
              <td className="tr">
                <Status tone={passed === null ? undefined : passed ? 'ok' : 'bad'}>{result}</Status>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** 서명한 원문. JSON 이면 읽기 쉽게 줄을 나눈다 */
function prettyPayload(payload: string): string {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2);
  } catch {
    return payload;
  }
}

/** [권한 보기]로 펼치는 권한 증명서. 펼칠 때 서버에서 받는다 */
function Certificate({ id, mandateId }: { id: string; mandateId: number }) {
  const certificate = useMandateCertificate(mandateId);
  if (certificate.isPending) {
    return (
      <div id={id} className="pnl-b row g8" role="status">
        <Spinner />
        <span className="t-sm c2">권한 증명서를 불러오는 중입니다</span>
      </div>
    );
  }
  if (certificate.isError) {
    return (
      <div id={id} className="pnl-b g12">
        <p className="t-sm" role="alert">
          {mandateCertificateMessage(certificate.error)}
        </p>
        <div>
          <Button size="sm" onClick={() => void certificate.refetch()}>
            다시 시도
          </Button>
        </div>
      </div>
    );
  }
  const c = certificate.data;
  return (
    <div id={id} className="pnl-b pnl-kv" role="region" aria-label="권한 증명서">
      <Kv k="권한 번호" line={false}>
        <span className="num">{c.mandateNo}</span>{' '}
        <Status tone={c.status === 'ACTIVE' ? 'ok' : 'bad'}>{STATUS_LABEL[c.status]}</Status>
      </Kv>
      <Kv k="발급 대상">{c.holderName}</Kv>
      <Kv k="결제수단">{cardName(c.paymentMethod)}</Kv>
      <Kv k="1회 한도">{formatKrw(c.perPaymentLimit)}</Kv>
      <Kv k="월 누적 한도">{formatKrw(c.monthlyLimit)}</Kv>
      <Kv k="허용 항목">{itemsText(allowedItemsOf(c))}</Kv>
      <Kv k="유효기간">{`${dotted(c.validFrom)} ~ ${dotted(c.validUntil)}`}</Kv>
      <Kv k="승인 방식">{APPROVAL_LABEL[c.approvalMode]}</Kv>
      <Kv k="서명">{`${stampText(c.signedAt) ?? c.signedAt} · ${c.passkeyDeviceName ?? '기기 패스키'}`}</Kv>
      {c.revokedAt && <Kv k="폐기">{stampText(c.revokedAt) ?? c.revokedAt}</Kv>}
      <Kv k="서명한 원문">
        <pre className="cert-raw t-xs">{prettyPayload(c.signedPayload)}</pre>
      </Kv>
    </div>
  );
}

/** 표 아래 줄: 권한 증명서 번호 · 서명한 때 · 승인 방식과 [권한 보기] */
function CertificateBar({ mandate }: { mandate: Mandate }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="addon">
        <span className="t-xs c3 grow">
          {`권한 증명서 ${mandate.mandateNo}, ${stampText(mandate.signedAt) ?? ''} 서명. ${APPROVAL_LABEL[mandate.approvalMode]}`}
        </span>
        <button
          type="button"
          className="tbtn t-xs w5 fn"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '권한 접기' : '권한 보기'}
        </button>
      </div>
      {open && <Certificate id={id} mandateId={mandate.mandateId} />}
    </>
  );
}

/** 결제 권한 검증 (로그인 없이 화면만 볼 때): 예시 권한과 예시 결제를 대조해 보여 준다 */
export function SampleMandateCheck() {
  return (
    <section className="pnl">
      <CheckTable checks={SAMPLE} />
      <div className="addon">
        <span className="t-xs c3 grow">{`권한 증명서 ${M.id}, ${M.signed} 서명. ${M.method}`}</span>
        <button type="button" className="tbtn t-xs w5 fn">
          권한 보기
        </button>
      </div>
    </section>
  );
}

/**
 * 결제 권한 검증: 지금 유효한 내 결제 권한(GET /mandates/me)의 한도 · 항목 · 유효기간 · 서명과 이번 결제를 한 줄씩 대조해 보여 준다.
 * 좁은 화면에서는 표가 줄마다 묶음으로 쌓이고, 칸의 이름(data-l)이 값 위에 붙는다.
 * - 이번 결제의 금액은 서버가 확정한 초안의 합계다. 초안이 없으면 금액 줄은 "금액 확인 전"이다.
 * - [권한 보기]로 권한 증명서(GET /mandates/{id})를 펼친다. 유효한 권한이 없으면 등록으로 안내한다.
 */
export function MandateCheck({ total, items, searchKey }: Payment & { searchKey: SearchKey }) {
  const mine = useMyMandate();
  // 오늘(한국 날짜). 이번 결제가 유효기간 안인지 본다
  const [today] = useState(() => seoulDate(Date.now()));

  const mandate = mine.data;
  if (mandate) {
    return (
      <section className="pnl">
        <CheckTable checks={checksOf(mandate, today, { total, items })} />
        <CertificateBar mandate={mandate} />
      </section>
    );
  }

  return (
    <section className="pnl">
      <div className="pnl-h">
        <div className="row g10">
          <Icon name="security" size={20} />
          <h2 className="t-h3">결제 권한 검증</h2>
        </div>
      </div>
      <div className="pnl-b g12">
        {mine.isPending ? (
          <div className="row g8" role="status">
            <Spinner />
            <span className="t-sm c2">결제 권한을 확인하는 중입니다</span>
          </div>
        ) : mine.isError ? (
          <>
            <p className="t-sm" role="alert">
              결제 권한을 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.
            </p>
            <div>
              <Button size="sm" onClick={() => void mine.refetch()}>
                다시 시도
              </Button>
            </div>
          </>
        ) : (
          <>
            <Note tone="y" icon="warning--alt">
              유효한 결제 권한이 없습니다. 결제하려면 결제 권한을 먼저 등록해 주세요.
            </Note>
            <div>
              <Link className="btn sm" to={searchPaths.mandate(searchKey)}>
                결제 권한 등록
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
