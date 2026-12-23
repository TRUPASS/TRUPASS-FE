import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { PaymentsScreen } from '@/features/payments/PaymentsScreen';
import { useSignedInUser } from '@/shared/auth/member';
import { Note } from '@/shared/ui/Status';

/** 결제 내역. 상단 메뉴(모바일은 계정 메뉴)의 [결제 내역]으로 온다. 토스가 돌아오는 /payments/success · fail 과는 다른 화면이다 */
export function PaymentsPage() {
  const owner = useSignedInUser()?.userId;
  return (
    <>
      <title>결제 내역 | Trupass</title>
      <AppHeader on="결제 내역" />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">결제 내역</h1>
            </div>
            <p className="t-md c2 mw720">결제한 주문과 환불을 최근 순으로 보여 줍니다.</p>
          </div>
          {owner === undefined ? (
            <Note>로그인하지 않고 화면만 보는 중이라 결제 내역을 불러오지 않습니다.</Note>
          ) : (
            <PaymentsScreen owner={owner} />
          )}
        </div>
      </main>
      <AppFooter />
    </>
  );
}
