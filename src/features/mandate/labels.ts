import type {
  AllowedItem,
  Mandate,
  MandateApprovalMode,
  MandateTermType,
} from '@/shared/api/mandate';

// 결제 권한의 값을 화면에 적는 말. 입력 폼과 권한 증명서가 함께 쓴다
export const ITEM_LABEL: Record<AllowedItem, string> = {
  FLIGHT: '항공권',
  STAY: '숙소',
  EXPERIENCE: '체험 · 입장권',
};

/** 결제 권한이 허용한 항목 */
export const allowedItemsOf = (m: Mandate): AllowedItem[] => [
  ...(m.allowFlight ? (['FLIGHT'] as const) : []),
  ...(m.allowStay ? (['STAY'] as const) : []),
  ...(m.allowExperience ? (['EXPERIENCE'] as const) : []),
];

/** 항목들을 "항공권, 숙소" 로 적는다 */
export const itemsText = (items: readonly AllowedItem[]) =>
  items.map((item) => ITEM_LABEL[item]).join(', ');

export const TERM_LABEL: Record<MandateTermType, string> = {
  SIX_MONTHS: '6개월',
  ONE_YEAR: '1년',
  CUSTOM: '직접 입력',
};

export const APPROVAL_LABEL: Record<MandateApprovalMode | 'UNKNOWN', string> = {
  PASSKEY_EVERY_PAYMENT: '매 결제마다 패스키로 본인 확인',
  AUTO_WITHIN_LIMIT: '한도 안의 결제는 본인 확인 없이 진행',
  AUTO_AFTER_NOTICE: '조합을 메일로 알리고 3~7분 뒤 자동 결제 (검색할 때 켠 경우)',
  UNKNOWN: '이 화면이 모르는 승인 방식',
};

/** 'YYYY-MM-DD' 를 "2027.12.13" 으로 적는다 */
export const dotted = (date: string) => date.replaceAll('-', '.');
