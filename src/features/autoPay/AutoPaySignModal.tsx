import { travelerNames } from '@/features/travelers/form';
import type { Traveler } from '@/shared/api/travelers';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Kv } from '@/shared/ui/Status';
import type { useAutoPaySigning } from './useAutoPaySigning';

/** 자동 결제를 켜고 검색하기 전에 띄우는 창. 서버가 확정한 조건을 그대로 보여 준다 */
export function AutoPaySignModal({
  review,
  travelers,
  onSign,
  onClose,
}: {
  review: NonNullable<ReturnType<typeof useAutoPaySigning>['review']>;
  travelers: readonly Traveler[];
  onSign: () => void;
  onClose: () => void;
}) {
  const { asserting, failure, signing } = review;
  const { terms } = signing;
  const written = (sentence: string) => sentence || <span className="c3">적지 않음</span>;
  return (
    <Modal
      title="서명할 내용"
      sub="이 조건에 패스키로 서명하면 자동 결제를 켜고 검색을 시작합니다. 5분 안에 서명해 주세요."
      onClose={asserting ? undefined : onClose}
      foot={
        <>
          <Button disabled={asserting} onClick={onClose}>
            고치기
          </Button>
          <Button
            kind="pri"
            icon="fingerprint-recognition"
            iconSize={20}
            disabled={asserting}
            onClick={onSign}
          >
            {asserting ? '서명 확인 중' : '서명하고 검색'}
          </Button>
        </>
      }
    >
      <div className="pnl-b pnl-kv">
        <Kv k="항공" line={false}>
          {written(terms.flightSentence)}
        </Kv>
        <Kv k="숙소">{written(terms.staySentence)}</Kv>
        <Kv k="체험">{written(terms.experienceSentence)}</Kv>
        <Kv k="여행자">{travelerNames(terms.travelerIds, travelers)}</Kv>
        <Kv k="최대 금액">
          <span className="num">{formatMoney(terms.maxAmount, terms.currency)}</span>
          <br />
          <span className="t-xs c3">결제 권한의 1회 한도. 넘으면 결제하지 않습니다.</span>
        </Kv>
        <Kv k="결제 전 대기">
          {`${terms.waitMinutes}분`}
          <br />
          <span className="t-xs c3">조합 안내 메일을 보낸 때부터 셉니다.</span>
        </Kv>
        {failure && (
          <p className="t-sm" role="alert">
            {failure}
          </p>
        )}
      </div>
    </Modal>
  );
}
