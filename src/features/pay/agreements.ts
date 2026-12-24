/** 결제 전에 직접 체크해야 하는 것 */
export interface OrderAgreements {
  flightRules: boolean;
  stayRules: boolean;
  /** 판매자에게 여행자 개인정보를 제공하는 데 동의 (주문의 personalInfoAgreed) */
  personalInfo: boolean;
}

/** 이어받은 초안: 그 초안을 만들 때 모두 직접 체크했다 */
export const ALL_AGREED: OrderAgreements = {
  flightRules: true,
  stayRules: true,
  personalInfo: true,
};

export const NO_AGREEMENTS: OrderAgreements = {
  flightRules: false,
  stayRules: false,
  personalInfo: false,
};
