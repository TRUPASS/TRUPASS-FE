import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { PendingAutoPay } from '@/features/autoPay/PendingAutoPay';
import { NotificationsScreen } from '@/features/notifications/NotificationsScreen';
import { useSignedInUser } from '@/shared/auth/member';
import { Note } from '@/shared/ui/Status';

/** 알림. 상단의 종을 누르면 온다. 실시간으로 오지 않고 화면을 옮길 때 읽지 않은 수를 다시 묻는다 */
export function NotificationsPage() {
  const owner = useSignedInUser()?.userId;
  return (
    <>
      <title>알림 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">알림</h1>
            </div>
            <p className="t-md c2 mw720">
              예약 · 취소의 결과와 출발 전 안내, 패스키 초기화 소식을 최근 순으로 보여 줍니다.
            </p>
          </div>
          {owner === undefined ? (
            <Note>로그인하지 않고 화면만 보는 중이라 알림을 불러오지 않습니다.</Note>
          ) : (
            <>
              <PendingAutoPay />
              <NotificationsScreen owner={owner} />
            </>
          )}
        </div>
      </main>
      <AppFooter />
    </>
  );
}
