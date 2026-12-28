/**
 * 항공권 표에서 고른 것과 고르는 동작. 예시 화면(useChoice)과 API 화면(useOfferChoice)이 같은 모양으로 넘긴다.
 * 항공권은 하나, 숙소는 고른 항공권의 숙소 가운데 하나, 추가 선택은 고른 항공권에서만 켤 수 있다.
 */
export interface PickControl {
  flightId: string;
  stayId: string;
  /** 고른 숙소의 이름. 고른 항공권의 숙소 목록에 없는 숙소(취향 반영 조합)일 때 쓴다 */
  stayName?: string;
  /** 켠 추가 선택 */
  addOns: readonly string[];
  /** 숙소를 펼쳐 둔 항공권 */
  open: readonly string[];
  setOpen(flightId: string, on: boolean): void;
  pickFlight(flightId: string): void;
  pickStay(flightId: string, stayId: string): void;
  setAddOn(flightId: string, addOnId: string, on: boolean): void;
}
