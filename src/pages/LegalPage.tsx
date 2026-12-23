import { Link } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { LEGAL_DOCUMENTS, LEGAL_ORDER, type LegalKey } from '@/features/terms/documents';
import { LegalText } from '@/features/terms/LegalText';

/** 이용약관 · 개인정보 처리방침 · 전자금융거래 이용약관 · 마케팅 정보 수신. 로그인 없이 열린다 */
export function LegalPage({ name }: { name: LegalKey }) {
  const doc = LEGAL_DOCUMENTS[name];
  return (
    <>
      <title>{`${doc.title} | Trupass`}</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <h1 className="t-h1">{doc.title}</h1>
          <nav className="row g16 wrap" aria-label="약관">
            {LEGAL_ORDER.map((key) => {
              const { path, title } = LEGAL_DOCUMENTS[key];
              return key === name ? (
                <Link key={key} to={path} className="w6" aria-current="page">
                  {title}
                </Link>
              ) : (
                <Link key={key} to={path} className="ul c2">
                  {title}
                </Link>
              );
            })}
          </nav>
          <article className="pnl pnl-b">
            <LegalText doc={doc} heading="h2" />
          </article>
        </div>
      </main>
      <AppFooter />
    </>
  );
}
