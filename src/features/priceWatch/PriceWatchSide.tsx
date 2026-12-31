import { useEffect, useRef } from 'react';
import { dotted } from '@/features/mandate/labels';
import { parseAmount } from '@/features/mandate/terms';
import { travelerNames } from '@/features/travelers/form';
import type { PriceWatchTerms } from '@/shared/api/priceWatch';
import type { Traveler } from '@/shared/api/travelers';
import { formatKrw, formatMoney } from '@/shared/lib/format';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { Button } from '@/shared/ui/Button';
import { Kv, Note } from '@/shared/ui/Status';
import { hourOptions, needsNight, type WatchDraft } from './terms';
import type { SigningStep } from './usePriceWatchSigning';
import { timesText, tripDates } from './view';

const EMPTY = '입력 전';

/** 오른쪽 칸: 서명할 내용. 서버가 확정한 조건(terms)이 오기 전에는 적은 값을 미리 보여 준다 */
export function PriceWatchSide({
  terms,
  draft,
  trip,
  travelers,
  picked,
  step,
  failure,
  onSign,
}: {
  terms: PriceWatchTerms | null;
  draft: WatchDraft;
  /** 서버가 조건을 확정하기 전에 적어 두는 여행 */
  trip: { destination: string | null; dates: string };
  travelers: readonly Traveler[];
  /** 지금 고른 여행자 번호 */
  picked: readonly number[];
  step: SigningStep;
  failure: string | null;
  onSign: () => void;
}) {
  // 조건이 확인되면 그 자리로 간다. 모바일에서는 폼 아래에 있어 그대로 두면 보이지 않는다
  const title = useRef<HTMLHeadingElement>(null);
  const ready = terms !== null;
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);

  const target = parseAmount(draft.target);
  const ids = terms?.travelerIds ?? picked;
  const night = terms ? terms.nightPaymentAgreed : needsNight(draft) && draft.nightAgreed;
  return (
    <aside className="two-r">
      <section className="pnl" aria-labelledby="pw-sign-h">
        <div className="pnl-h jb">
          <h2 className="t-h3" id="pw-sign-h" ref={title} tabIndex={-1}>
            서명할 내용
          </h2>
          <span className="t-xs c3">{ready ? '조건 확인됨' : '미리보기'}</span>
        </div>
        <div className="pnl-b pnl-kv num">
          <Kv k="여행" line={false}>
            {terms?.destination ?? trip.destination ?? '검색한 여행'}
            <br />
            <span className="t-xs c3">
              {terms ? tripDates(terms.departureDate, terms.returnDate) : trip.dates}
            </span>
          </Kv>
          <Kv k="목표가">
            {terms
              ? `${formatMoney(terms.targetAmount, terms.currency)} 이하`
              : target === null
                ? EMPTY
                : `${formatKrw(target)} 이하`}
          </Kv>
          <Kv k="기한">
            {terms
              ? `${dotted(terms.deadline)}까지`
              : isCalendarDate(draft.deadline)
                ? `${dotted(draft.deadline)}까지`
                : EMPTY}
          </Kv>
          <Kv k="다시 검색">
            {terms ? timesText(terms) : `매일 ${hourOptions(draft.interval)[draft.hour]}`}
          </Kv>
          <Kv k="결제 전 대기">{`${terms?.waitMinutes ?? draft.waitMinutes}분`}</Kv>
          <Kv k="밤 결제">{night ? '동의함' : '하지 않음'}</Kv>
          <Kv k="여행자">{ids.length ? travelerNames(ids, travelers) : '고르기 전'}</Kv>
        </div>
        {ready && (
          <div className="pnl-b g12">
            <Button
              kind="pri"
              size="lg"
              icon="fingerprint-recognition"
              iconSize={20}
              disabled={step !== 'review'}
              onClick={onSign}
            >
              {step === 'signing'
                ? '서명 확인 중'
                : step === 'checking'
                  ? '걸렸는지 확인 중'
                  : '패스키로 서명하고 시작'}
            </Button>
            {failure && (
              <p className="t-sm" role="alert">
                {failure}
              </p>
            )}
            <span className="t-xs c3">
              5분 안에 서명해 주세요. 조건을 고치면 다시 확인해야 합니다.
            </span>
          </div>
        )}
      </section>
      <Note>
        다시 검색한 결과의 1순위 조합을 결제합니다. 지금 고른 항공권 · 숙소와 다를 수 있습니다.
      </Note>
    </aside>
  );
}
