// 약관 · 개인정보 처리방침 · 푸터에 적는 회사 정보. 아직 정해지지 않은 값은 null 로 두고, 화면에는 "준비 중"으로 보인다.
// 값이 정해지면 여기만 고친다. 지어낸 값을 넣지 않는다.

export interface CompanyInfo {
  /** 상호 */
  name: string | null;
  /** 대표자 */
  representative: string | null;
  /** 사업자등록번호 */
  businessNo: string | null;
  /** 통신판매업 신고번호 */
  mailOrderNo: string | null;
  /** 주소 */
  address: string | null;
  /** 고객센터 전화번호 */
  phone: string | null;
  /** 고객센터 운영 시간 */
  hours: string | null;
  /** 문의 이메일 */
  email: string | null;
  /** 개인정보 보호책임자 (이름과 연락처) */
  privacyOfficer: string | null;
  /** 약관 네 개의 시행일 (YYYY.MM.DD) */
  effectiveDate: string | null;
}

export const COMPANY: CompanyInfo = {
  name: null,
  representative: null,
  businessNo: null,
  mailOrderNo: null,
  address: null,
  phone: null,
  hours: null,
  email: null,
  privacyOfficer: null,
  effectiveDate: null,
};

export const COMPANY_LABEL: Record<keyof CompanyInfo, string> = {
  name: '회사명',
  representative: '대표자',
  businessNo: '사업자등록번호',
  mailOrderNo: '통신판매업 신고번호',
  address: '주소',
  phone: '고객센터',
  hours: '고객센터 운영 시간',
  email: '문의 이메일',
  privacyOfficer: '개인정보 보호책임자',
  effectiveDate: '시행일',
};

/** 화면에 적을 값. 아직 없으면 "준비 중" */
export const companyText = (key: keyof CompanyInfo): string => COMPANY[key] ?? '준비 중';
