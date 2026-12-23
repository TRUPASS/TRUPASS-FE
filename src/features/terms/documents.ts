// 약관 · 개인정보 처리방침 네 개의 이름 · 주소 · 판. 글은 text/ 에 문서마다 한 파일로 둔다.
import { routes } from '@/app/routes';
import type { TermsType } from '@/shared/api/profile';
import type { CompanyInfo } from './company';
import { MARKETING_TEXT } from './text/marketing';
import { PAYMENT_TEXT } from './text/payment';
import { PRIVACY_TEXT } from './text/privacy';
import { SERVICE_TEXT } from './text/service';

/** 글 한 토막: 문단 · 목록 · 이름과 값의 표 · 회사 정보(없는 값은 "준비 중") */
export type LegalBlock =
  | { p: string }
  | { list: readonly string[] }
  | { rows: readonly (readonly [name: string, value: string])[] }
  | { company: readonly (keyof CompanyInfo)[] };

export interface LegalSection {
  title: string;
  blocks: readonly LegalBlock[];
}

export interface LegalDocument {
  title: string;
  path: string;
  /** 이 글의 판. 글을 고쳐 다시 동의를 받아야 하면 백엔드의 판(GET /terms)과 함께 올린다 */
  version: string;
  sections: readonly LegalSection[];
}

export const LEGAL_DOCUMENTS = {
  service: {
    title: '이용약관',
    path: routes.terms,
    version: 'v1',
    sections: SERVICE_TEXT,
  },
  privacy: {
    title: '개인정보 처리방침',
    path: routes.privacy,
    version: 'v1',
    sections: PRIVACY_TEXT,
  },
  payment: {
    title: '전자금융거래 이용약관',
    path: routes.paymentTerms,
    version: 'v1',
    sections: PAYMENT_TEXT,
  },
  marketing: {
    title: '마케팅 정보 수신',
    path: routes.marketingTerms,
    version: 'v1',
    sections: MARKETING_TEXT,
  },
} as const satisfies Record<string, LegalDocument>;

export type LegalKey = keyof typeof LEGAL_DOCUMENTS;
export const LEGAL_ORDER: readonly LegalKey[] = ['service', 'privacy', 'payment', 'marketing'];

/** 동의를 받는 약관마다 보여 주는 글. 전자금융거래 이용약관은 서버에 동의 항목이 없어 읽기만 한다 */
export const DOCUMENT_OF: Record<TermsType, LegalKey> = {
  TERMS_OF_SERVICE: 'service',
  PRIVACY_COLLECTION: 'privacy',
  MARKETING: 'marketing',
};
