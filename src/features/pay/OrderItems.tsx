import type { ReactNode } from 'react';
import { searchPaths } from '@/features/search/searchRef';
import { listOf, legView, offerStayView, cabinText, type LegView } from '@/features/results/view';
import { apiErrorText, shortDate } from '@/features/search/progressText';
import type { CheckoutDraft, CheckoutDraftItem, OfferCategory } from '@/shared/api/checkout';
import {
  useSearchOffers,
  type Combination,
  type SearchKey,
  type useCombination,
} from '@/shared/api/queries/searches';
import { cx } from '@/shared/lib/cx';
import { formatKrw, formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import type { IconName } from '@/shared/ui/icons';
import { Note, Spinner, Tag } from '@/shared/ui/Status';

// 한 구간: 날짜, 출발 시각과 공항 → 도착 시각과 공항 (모두 공항 현지 시각)
const legLine = (l: LegView) => `${l.date} ${l.dep} ${l.depCode} → ${l.arr} ${l.arrCode}`;

/** 한 줄의 금액: 초안 전에는 검색에서 본 금액, 초안 뒤에는 판매자가 확정한 금액 */
function ItemPrice({
  item,
  currency,
  searched,
}: {
  item?: CheckoutDraftItem;
  currency: string;
  searched: number;
}) {
  if (!item) {
    return (
      <div className="pr">
        <span className="t-h3 num">{formatKrw(searched)}</span>
        <span className="t-xs c3">검색할 때 금액</span>
      </div>
    );
  }
  const changed = item.amount !== item.searchedAmount;
  return (
    <div className="pr">
      <span className="t-h3 num">{formatMoney(item.amount, currency)}</span>
      {changed ? <Tag tone="y">금액 변경</Tag> : <span className="t-xs c3">판매자 확정</span>}
    </div>
  );
}

function Row({
  icon,
  first,
  name,
  lines,
  price,
}: {
  icon: IconName;
  first?: boolean;
  name: string;
  lines: (string | null | undefined)[];
  price: ReactNode;
}) {
  return (
    <div className={cx('li', first && 'first')}>
      <Icon name={icon} size={20} className="c2" />
      <div className="g2 grow">
        <span className="t-md w6">{name}</span>
        {lines.filter(Boolean).map((line) => (
          <span key={line} className="t-sm c2 num">
            {line}
          </span>
        ))}
      </div>
      {price}
    </div>
  );
}

/** 고른 조합의 항공권 · 숙소. 날짜와 시각은 결과 목록에서 찾고, 못 찾으면 뺀다 */
function Lines({
  c,
  draft,
  searchKey,
}: {
  c: Combination;
  draft: CheckoutDraft | null;
  searchKey: SearchKey;
}) {
  const offers = useSearchOffers(searchKey.searchId, searchKey.versionNo).data;
  const flight = [...(offers?.flights ?? []), ...listOf(offers?.moreFlights)].find(
    (f) => f.flightOfferId === c.flight.flightOfferId,
  );
  const offer = [...(flight?.stays ?? []), ...listOf(flight?.moreStays)].find(
    (s) => s.stayOfferId === c.stay.stayOfferId,
  );
  const stay = offer && offerStayView(offer, 0);
  const of = (category: OfferCategory) => draft?.items.find((i) => i.category === category);
  const { airlineName, outboundFlightNo, inboundFlightNo, cabinClass, passengerCount } = c.flight;
  const currency = draft?.currency ?? c.currency;
  return (
    <>
      <Row
        icon="plane"
        first
        name={
          inboundFlightNo
            ? `${airlineName} ${outboundFlightNo} / ${inboundFlightNo}`
            : `${airlineName} ${outboundFlightNo}`
        }
        lines={[
          flight && legLine(legView(flight.outbound)),
          flight?.inbound && legLine(legView(flight.inbound)),
          [
            cabinText(cabinClass),
            `${passengerCount}명 ${inboundFlightNo ? '왕복' : '편도'}`,
            flight?.baggage,
          ]
            .filter(Boolean)
            .join(', '),
        ]}
        price={<ItemPrice item={of('FLIGHT')} currency={currency} searched={c.flightAmount} />}
      />
      <Row
        icon="hotel"
        name={c.stay.hotelName}
        lines={[
          [
            offer && `${shortDate(offer.checkIn)} ~ ${shortDate(offer.checkOut)}`,
            `${c.stay.nights}박`,
            c.stay.roomType,
            c.stay.breakfastIncluded ? '조식 포함' : '조식 불포함',
          ]
            .filter(Boolean)
            .join(', '),
          stay?.place || c.stay.address,
          stay?.cancel,
        ]}
        price={<ItemPrice item={of('STAY')} currency={currency} searched={c.stayAmount} />}
      />
      {c.addons.length > 0 && (
        <div className="addon">
          <span className="t-sm c2 grow">
            {`이번 결제에는 항공권과 숙소만 들어갑니다. 고른 추가 선택(${c.addons
              .map((a) => a.name)
              .join(', ')})은 결제하지 않습니다.`}
          </span>
        </div>
      )}
    </>
  );
}

/**
 * 결제 내용: 검색 버전에서 지금 고른 조합(GET …/combination)의 항공권과 숙소.
 * 추가 선택(수하물 · 조식)은 주문에 들어가지 않으므로 조합의 합계(totalAmount)를 결제 금액으로 보여 주지 않는다.
 */
export function OrderItems({
  combination,
  draft,
  searchKey,
  onRetry = () => void combination.refetch(),
}: {
  combination: ReturnType<typeof useCombination>;
  draft: CheckoutDraft | null;
  searchKey: SearchKey;
  /** 조합을 불러오지 못했을 때의 [다시 시도]. 없으면 조합만 다시 읽는다 */
  onRetry?: () => void;
}) {
  const c = combination.data;
  return (
    <section className="pnl" aria-labelledby="pay-items-h">
      <div className="pnl-h jb">
        <h2 id="pay-items-h" className="t-h3">
          결제 내용
        </h2>
        {c && <span className="t-sm c3">예약 2건, 판매자 2곳</span>}
      </div>
      {c ? (
        <Lines c={c} draft={draft} searchKey={searchKey} />
      ) : combination.isError ? (
        <div className="pnl-b g12" role="alert">
          <Note tone="y" icon="warning--alt">
            {apiErrorText(combination.error, '고른 조합을 불러오지 못했습니다.')}
          </Note>
          <div className="row g8">
            <Button icon="renew" disabled={combination.isFetching} onClick={onRetry}>
              다시 시도
            </Button>
            <Button kind="txt" to={searchPaths.results(searchKey)}>
              검색 결과로
            </Button>
          </div>
        </div>
      ) : (
        <div className="pnl-b">
          <div className="row g8" role="status">
            <Spinner />
            <span className="t-md c2">고른 항공권과 숙소를 불러오는 중입니다</span>
          </div>
        </div>
      )}
    </section>
  );
}
