import { Link } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { MarketingPanel } from '@/features/account/MarketingPanel';
import { ProfilePanel } from '@/features/account/ProfilePanel';
import { WithdrawPanel } from '@/features/account/WithdrawPanel';
import { useMe } from '@/shared/api/queries/me';
import { authMode } from '@/shared/auth/mode';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import type { IconName } from '@/shared/ui/icons';
import { Note, Spinner } from '@/shared/ui/Status';

const LINKS: readonly { to: string; icon: IconName; label: string; text: string }[] = [
  {
    to: routes.travelers,
    icon: 'user--multiple',
    label: '탑승객 · 투숙객',
    text: '결제 전에 여행자와 여권 정보를 등록해 둡니다',
  },
  { to: routes.paymentMethods, icon: 'wallet', label: '결제수단', text: '결제 권한에 연결할 카드' },
  {
    to: routes.passkeys,
    icon: 'fingerprint-recognition',
    label: '패스키',
    text: '결제수단 변경 · 회원 탈퇴 전 본인 확인',
  },
];

/**
 * 설정. 계정 메뉴의 [설정]으로 온다. 회원 정보 수정(회원 정보 입력 폼을 그대로 씀) · 여행 혜택 · 알림 수신 · 회원 탈퇴와
 * 여행자 · 결제수단 · 패스키 관리로 가는 길을 둔다. 내 정보는 앱을 열 때 받은 값(GET /users/me)을 함께 쓴다.
 */
export function AccountPage() {
  const me = useMe();
  const offline = authMode === 'off';
  return (
    <>
      <title>설정 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">설정</h1>
            </div>
            <p className="t-md c2 mw720">
              회원 정보와 알림 수신, 여행자 · 결제수단 · 패스키를 관리합니다.
            </p>
          </div>

          <section className="pnl" aria-label="관리">
            {LINKS.map((l, i) => (
              <Link key={l.to} to={l.to} className={i === 0 ? 'doc first' : 'doc'}>
                <Icon name={l.icon} size={20} className="c2" />
                <div className="g2 grow">
                  <span className="t-md w5">{l.label}</span>
                  <span className="t-sm c3">{l.text}</span>
                </div>
                <Icon name="chevron--right" size={16} className="c3" />
              </Link>
            ))}
          </section>

          {offline && (
            <Note>로그인하지 않고 화면만 보는 중이라 회원 정보를 불러오지 않습니다.</Note>
          )}
          {!offline && me.isPending && (
            <div className="row g8" role="status">
              <Spinner />
              <span className="t-md c2">회원 정보를 불러오는 중입니다</span>
            </div>
          )}
          {!offline && me.isError && !me.data && (
            <div className="g12" role="alert">
              <p className="t-md">회원 정보를 불러오지 못했습니다.</p>
              <div className="row">
                <Button icon="renew" onClick={() => void me.refetch()}>
                  다시 시도
                </Button>
              </div>
            </div>
          )}
          {me.data && (
            <>
              <div className="g12">
                <h2 className="t-h3">회원 정보</h2>
                <ProfilePanel key={me.data.user.userId} me={me.data} />
              </div>
              <MarketingPanel me={me.data} />
              <WithdrawPanel />
            </>
          )}
        </div>
      </main>
      <AppFooter />
    </>
  );
}
