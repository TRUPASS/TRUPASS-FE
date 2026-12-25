import type { ReactNode } from 'react';
import { Logo } from '@/shared/ui/Logo';
import { AppFooter } from './AppFooter';

/**
 * 로그인 없이 링크로 여는 화면의 틀 (공유받은 일정 · 메일에서 자동 결제 멈추기). 주소에 실려 온 토큰을 아는 사람은 누구나 쓸 수 있으므로
 * 주소가 밖으로 나가지 않게 한다.
 * - robots: 검색에 걸리지 않게 한다. index.html 의 것은 서비스를 열 때 빠지므로 여기에도 둔다
 * - referrer: 밖으로 나가는 링크와 요청에 주소를 싣지 않는다. 이 설정은 메타를 지워도 문서에 남아, 앱 안에서 넘어가면
 *   주소를 확인하는 Google 지도 · 로그인이 막힌다. 그래서 이 화면을 떠나는 링크는 문서를 새로 연다(reload)
 * - 받은 사람은 회원이 아니거나 로그인하지 않았을 수 있어 메뉴와 계정 자리를 두지 않는다
 */
export function OpenLinkShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <title>{`${title} | Trupass`}</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
      <header className="hdr jb">
        <Logo reload />
      </header>
      <main className="main">
        <div className="cx w680 g24">
          <h1 className="t-h1">{title}</h1>
          {children}
        </div>
      </main>
      <AppFooter sample={false} />
    </>
  );
}
