import { companyText } from '@/features/terms/company';
import { LEGAL_DOCUMENTS, type LegalKey } from '@/features/terms/documents';
import { authMode } from '@/shared/auth/mode';
import { SAMPLE_NOTE, SEARCH_SOURCES_NOTE } from '@/shared/ui/searchSources';

const LINKS: readonly LegalKey[] = ['service', 'privacy', 'payment'];

/**
 * 푸터 (앱 화면). 화면의 요금이 무엇인지 여기에 한 번 적는다: 예시이거나, 테스트 환경의 조회 결과다.
 * 로그인을 켠 설정에서도 검색 번호 없이 연 결과 · 장소 화면은 예시를 보여 주므로 그 화면이 sample 을 준다.
 * 약관은 새 탭으로 연다: 가입 폼 · 결제 확인처럼 적거나 고르던 내용이 있는 화면에서도 그 내용이 사라지지 않는다.
 */
export function AppFooter({
  wide,
  sample = authMode === 'off',
}: {
  wide?: boolean;
  /** 이 화면이 예시 데이터를 보여 준다 */
  sample?: boolean;
}) {
  return (
    <footer className={wide ? 'ftr jb wide' : 'ftr jb'}>
      <span>© 2026 Trupass. {sample ? SAMPLE_NOTE : SEARCH_SOURCES_NOTE}</span>
      <div className="row g16 wrap">
        {LINKS.map((key) => {
          const { path, title } = LEGAL_DOCUMENTS[key];
          return (
            <a key={key} href={path} target="_blank" rel="noopener noreferrer">
              {title}
            </a>
          );
        })}
        <span>{`고객센터 ${companyText('phone')}`}</span>
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">
          Rates By Exchange Rate API
        </a>
      </div>
    </footer>
  );
}
