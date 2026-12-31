import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { PriceWatchesScreen } from '@/features/priceWatch/PriceWatchesScreen';
import { WATCH_NAME } from '@/features/priceWatch/view';
import { useSignedInUser } from '@/shared/auth/member';
import { Note } from '@/shared/ui/Status';

/** 조건부 자동 결제 관리. 검색 결과 · 내 여행 · 알림 · 계정 메뉴에서 온다 */
export function PriceWatchesPage() {
  const owner = useSignedInUser()?.userId;
  return (
    <>
      <title>{`${WATCH_NAME} 관리 | Trupass`}</title>
      <AppHeader />
      <main className="main">
        <div className="cx g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">{WATCH_NAME}</h1>
            </div>
            <p className="t-md c2 mw720">
              한 번에 하나만 걸 수 있습니다. 조건을 바꾸려면 멈추고 다시 걸어 주세요.
            </p>
          </div>
          {owner === undefined ? (
            <Note>로그인하지 않고 화면만 보는 중이라 조건부 자동 결제를 불러오지 않습니다.</Note>
          ) : (
            <PriceWatchesScreen owner={owner} />
          )}
        </div>
      </main>
      <AppFooter />
    </>
  );
}
