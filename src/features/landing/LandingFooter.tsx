import { Link } from 'react-router';
import { routes } from '@/app/routes';
import { useLogout } from '@/features/auth/useLogout';
import { COMPANY, companyText } from '@/features/terms/company';
import { LEGAL_DOCUMENTS } from '@/features/terms/documents';
import { useSignedInUser } from '@/shared/auth/member';
import { authMode } from '@/shared/auth/mode';
import { BrandMark } from '@/shared/ui/BrandMark';
import { brandName } from '@/shared/ui/brandName';
import { Button } from '@/shared/ui/Button';
import { Logo } from '@/shared/ui/Logo';
import { SAMPLE_NOTE, SEARCH_SOURCES, SEARCH_SOURCES_NOTE } from '@/shared/ui/searchSources';

interface LandingFooterProps {
  /** [검색 시작]: 첫 질문 자리로 */
  onStart: () => void;
  /** [이용 방법]: 이용 방법 상자로 */
  onHow: () => void;
  /** 로고: 맨 위로 */
  onTop: () => void;
}

/**
 * 랜딩의 푸터. 스크롤이 여기서 끝난다. 요금을 조회하는 곳과, 테스트 환경의 요금이라는 사실을 적는다
 * (로그인 없이 화면만 보는 설정이면 조회하지 않으므로 예시라고 적는다).
 * 고객센터 칸의 [로그인]은 로그인한 상태면 같은 자리 · 같은 모양의 [로그아웃]으로 바뀐다.
 */
export function LandingFooter({ onStart, onHow, onTop }: LandingFooterProps) {
  const signedIn = useSignedInUser() !== null;
  const logout = useLogout();

  return (
    <footer className="lp-ftr">
      <div className="ftr-win">
        <div className="ftr-t">
          <p className="ftr-h">문장 세 개면 항공권과 숙소, 여행 장소가 한 화면에 정리됩니다.</p>
          <Button
            size="lg"
            href="#search"
            onClick={(e) => {
              e.preventDefault();
              onStart();
            }}
          >
            검색 시작
          </Button>
        </div>
        <div className="ftr-g">
          <div className="ftr-c">
            <span className="k">검색 출처</span>
            <div className="ftr-src">
              {SEARCH_SOURCES.map((k) => (
                <span key={k} className="s">
                  <BrandMark name={k} />
                  <span>{brandName(k)}</span>
                </span>
              ))}
            </div>
            <span className="d">
              {authMode === 'off'
                ? SAMPLE_NOTE
                : `${SEARCH_SOURCES_NOTE} 장소와 후기는 Google 지도와 웹 검색 결과를 함께 조회합니다.`}
            </span>
          </div>
          <div className="ftr-c">
            <span className="k">안내</span>
            <a
              href="#how"
              onClick={(e) => {
                e.preventDefault();
                onHow();
              }}
            >
              이용 방법
            </a>
            {(['service', 'privacy', 'payment'] as const).map((key) => (
              <Link key={key} to={LEGAL_DOCUMENTS[key].path}>
                {LEGAL_DOCUMENTS[key].title}
              </Link>
            ))}
          </div>
          <div className="ftr-c">
            <span className="k">고객센터</span>
            <span className="v num">{companyText('phone')}</span>
            {COMPANY.hours && <span className="d">{COMPANY.hours}</span>}
            {signedIn ? (
              <button className="ftr-out" type="button" onClick={() => void logout()}>
                로그아웃
              </button>
            ) : (
              <Link to={routes.login}>로그인</Link>
            )}
          </div>
        </div>
        <div className="ftr-e">
          <Logo
            size={20}
            variant="duo"
            to={routes.landing}
            label="Trupass 맨 위로"
            onClick={(e) => {
              e.preventDefault();
              onTop();
            }}
          />
          <span>© 2026 Trupass</span>
          <span className="grow" />
          <a className="ul" href="/CREDITS.md">
            사진 · 지도 · 글꼴 · 회사 마크 출처
          </a>
        </div>
      </div>
    </footer>
  );
}
