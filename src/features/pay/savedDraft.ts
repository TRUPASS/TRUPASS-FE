import type { CheckoutDraft, OfferCategory } from '@/shared/api/checkout';
import type { Combination } from '@/shared/api/queries/searches';
import type { Traveler } from '@/shared/api/travelers';

/** 서버가 항목 제목을 자르는 길이. 잘린 제목으로는 뒤쪽 이름을 견줄 수 없다 */
const TITLE_MAX = 200;

const names = (title: string, parts: (string | null | undefined)[]) =>
  title.length >= TITLE_MAX || parts.every((part) => !part || title.includes(part));

/** 초안의 항목이 지금 고른 항공권 · 숙소인가 */
function sameCombination({ items }: CheckoutDraft, { flight, stay, ...c }: Combination): boolean {
  const of = (category: OfferCategory) => items.find((i) => i.category === category);
  const air = of('FLIGHT');
  const room = of('STAY');
  return (
    items.length === 2 &&
    air?.searchedAmount === c.flightAmount &&
    room?.searchedAmount === c.stayAmount &&
    names(air.title, [flight.outboundFlightNo, flight.inboundFlightNo]) &&
    names(room.title, [stay.hotelName, `${stay.nights}박`, stay.roomType])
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
 * 새로고침하고 다시 받은 초안이 지금 고른 조합 · 여행자로 만든 것인가. 아니면 초안을 쓰지 않는다.
 * 초안에는 검색 버전과 상품 번호가 없어, 검색할 때의 금액과 제목에 적힌 편명 · 숙소로 견준다.
 */
export const sameOrder = (draft: CheckoutDraft, c: Combination, picked: Traveler[]) =>
  sameCombination(draft, c) && sameTravelers(draft, picked);
