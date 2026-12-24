import type { CheckoutDraft, OfferCategory } from '@/shared/api/checkout';
import type { Combination } from '@/shared/api/queries/searches';
import type { Traveler } from '@/shared/api/travelers';

/** 새로고침하고 다시 받은 승인 전 주문 */
export interface SavedOrder {
  draft: CheckoutDraft;
  /** 초안을 만든 시각 */
  createdAt: string;
}

/** 서버가 항목 제목을 자르는 길이. 잘린 제목으로는 뒤쪽 이름을 견줄 수 없고, 꼭 이 길이면 잘린 것인지 알 수 없다 */
const TITLE_MAX = 200;

// 서버가 초안의 항목에 붙이는 제목 (백엔드 CheckoutDraftService 의 flightTitle · stayTitle)
const flightTitle = ({ flight: f }: Combination) => {
  const inbound = f.inboundFlightNo?.trim() ? ` · ${f.inboundFlightNo}` : '';
  return `${f.airlineName} ${f.outboundFlightNo}${inbound} (${f.passengerCount}명)`;
};
const stayTitle = ({ stay: s }: Combination) =>
  `${s.hotelName} ${s.nights}박${s.roomType?.trim() ? ` · ${s.roomType}` : ''}`;

/** 초안의 항목이 지금 고른 항공권 · 숙소인가 */
function sameCombination({ items }: CheckoutDraft, c: Combination): boolean {
  const same = (category: OfferCategory, title: string, amount: number) => {
    const item = items.find((i) => i.category === category);
    return title.length < TITLE_MAX && item?.title === title && item.searchedAmount === amount;
  };
  return (
    items.length === 2 &&
    same('FLIGHT', flightTitle(c), c.flightAmount) &&
    same('STAY', stayTitle(c), c.stayAmount)
  );
}

/** 초안의 여행자가 지금 고른 여행자와 같은 사람이고 이름 · 여권번호도 그대로인가 */
function sameTravelers({ travelers }: CheckoutDraft, picked: Traveler[]): boolean {
  return (
    travelers.length === picked.length &&
    travelers.every((d) => {
      const now = picked.find((t) => t.travelerId === d.travelerId);
      return (
        now !== undefined &&
        now.nameKo === d.nameKo &&
        now.familyName === d.familyName &&
        now.givenName === d.givenName &&
        (now.passport?.numberMasked ?? null) === d.passportNumberMasked
      );
    })
  );
}

/**
 * 다시 받은 초안이 지금 고른 조합 · 여행자로 만든 것인가. 확인할 수 없으면 아닌 것으로 본다.
 * - 초안을 만든 뒤에 조합을 바꾸거나 여행자를 고쳤으면 아니다. 끝 네 자리가 같은 여권으로 바꾼 것처럼 초안의 값만으로는 알 수 없는 것도 여기서 걸린다.
 * - 초안에는 검색 버전과 상품 번호가 없어, 다른 검색의 초안인지는 항목 제목 전체와 검색할 때의 금액으로 견준다.
 */
export function sameOrder(
  { draft, createdAt }: SavedOrder,
  c: Combination,
  picked: Traveler[],
): boolean {
  const madeAt = Date.parse(createdAt);
  const untouched = (updatedAt: string | null) =>
    updatedAt !== null && Date.parse(updatedAt) <= madeAt;
  return (
    untouched(c.updatedAt) &&
    picked.every((t) => untouched(t.updatedAt)) &&
    sameCombination(draft, c) &&
    sameTravelers(draft, picked)
  );
}
