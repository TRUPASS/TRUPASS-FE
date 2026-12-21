import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { TravelerManager } from '@/features/travelers/TravelerManager';
import { authMode } from '@/shared/auth/mode';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';

/**
 * 탑승객 · 투숙객 관리. 계정 메뉴의 [탑승객 · 투숙객]으로 온다. 결제하기 전에 여행자를 미리 등록해 두면 결제 확인 화면에서 고르기만 하면 된다.
 * 결제 확인 화면의 창과 같은 목록 · 편집(TravelerManager)을 쓴다. 로그인 없이 화면만 볼 때(off)는 비어 있다.
 */
export function TravelersPage() {
  return (
    <>
      <title>탑승객 · 투숙객 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">탑승객 · 투숙객</h1>
            </div>
            <p className="t-md c2 mw720">
              예약에 들어갈 사람을 여권에 적힌 대로 등록해 둡니다. 결제할 때 인원만큼 고릅니다.
            </p>
          </div>
          {authMode === 'off' && (
            <Note>로그인하지 않고 화면만 보는 중이라 여행자를 불러오지 않습니다.</Note>
          )}
          <section className="pnl">
            <div className="pnl-h">
              <div className="row g10">
                <Icon name="user--multiple" size={20} />
                <h2 className="t-h3">등록된 여행자</h2>
              </div>
            </div>
            <TravelerManager />
          </section>
          <Note>
            여권번호는 끝 4자리만 보입니다. 여권을 바꾸려면 [수정]에서 새 번호를 적어 주세요.
          </Note>
        </div>
      </main>
      <AppFooter />
    </>
  );
}
