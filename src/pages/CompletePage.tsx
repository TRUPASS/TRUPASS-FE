import { useLocation } from 'react-router';
import { readCheckoutId } from '@/features/pay/checkoutRef';
import { CompleteScreen } from '@/features/pay/CompleteScreen';
import { PayComplete } from '@/features/pay/PayComplete';
import { PayShell } from '@/features/pay/PayShell';
import { useSignedInUser } from '@/shared/auth/member';

/**
 * 결제 완료. 결제 결과를 확인하는 화면이다.
 * 로그인했으면 주소의 주문(?checkoutId=…)을 확인해 보여 주고, 로그인 없이 화면만 볼 때는 예시를 그린다.
 */
export function CompletePage() {
  const params = new URLSearchParams(useLocation().search);
  const signedIn = useSignedInUser() !== null;
  if (signedIn) return <CompleteScreen checkoutId={readCheckoutId(params)} />;
  return (
    <PayShell tab="결제 완료" head="여행 준비가 끝났습니다" current={5}>
      <PayComplete />
    </PayShell>
  );
}
