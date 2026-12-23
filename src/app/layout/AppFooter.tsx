import { authMode } from '@/shared/auth/mode';
import { SEARCH_SOURCES_NOTE } from '@/shared/ui/searchSources';

/** 푸터 (앱 화면). 화면의 요금이 무엇인지 여기에 한 번 적는다: 로그인 없이 보는 화면은 예시, 나머지는 테스트 환경의 조회 결과다 */
export function AppFooter({ wide }: { wide?: boolean }) {
  return (
    <footer className={wide ? 'ftr jb wide' : 'ftr jb'}>
      <span>
        © 2026 Trupass.{' '}
        {authMode === 'off'
          ? '화면의 항공권, 숙소, 요금과 회사 이름은 시안용 예시입니다.'
          : SEARCH_SOURCES_NOTE}
      </span>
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
