import { authMode } from '@/shared/auth/mode';
import { SAMPLE_NOTE, SEARCH_SOURCES_NOTE } from '@/shared/ui/searchSources';

/**
 * 푸터 (앱 화면). 화면의 요금이 무엇인지 여기에 한 번 적는다: 예시이거나, 테스트 환경의 조회 결과다.
 * 로그인을 켠 설정에서도 검색 번호 없이 연 결과 · 장소 화면은 예시를 보여 주므로 그 화면이 sample 을 준다.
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
        <span>이용약관</span>
        <span>개인정보 처리방침</span>
        <span>전자금융거래 이용약관</span>
        <span>고객센터 1600-0000</span>
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">
          Rates By Exchange Rate API
        </a>
      </div>
    </footer>
  );
}
