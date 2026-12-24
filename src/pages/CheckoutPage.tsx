import { useLocation } from 'react-router';
import { CheckoutScreen } from '@/features/pay/CheckoutScreen';
import { readCheckoutId } from '@/features/pay/checkoutRef';
import { SampleMandateCheck } from '@/features/pay/MandateCheck';
import { NO_CHECKOUT, OrderNotice } from '@/features/pay/OrderLookup';
import { PayItems } from '@/features/pay/PayItems';
import { PayRail } from '@/features/pay/PayRail';
import { PayShell } from '@/features/pay/PayShell';
import { PayTerms } from '@/features/pay/PayTerms';
import { SampleTravelers } from '@/features/pay/PayTravelers';
import { readSearchKey } from '@/features/search/searchRef';
import { useSignedInUser } from '@/shared/auth/member';

const TAB = '결제 확인';
const HEAD = '결제 내용을 확인해 주세요';

/**
 * 결제 확인. 숙소 위치와 추천 장소까지 확인한 뒤 결제로 넘어온 화면이다.
 * - 로그인했으면 주소의 검색 버전(?searchId=…&versionNo=…)에서 고른 조합을 주문으로 만든다:
 *   여행자를 고르고 규정에 동의한 뒤 [결제 금액 확인]으로 서버가 확정한 금액을 보고 승인한다.
 *   금액을 확인하면 주소에 checkoutId 를 적어, 새로고침해도 새 주문을 만들지 않고 이어서 승인한다.
 * - 로그인 없이 화면만 볼 때는 예시 결제를 그린다.
 */
export function CheckoutPage() {
  const params = new URLSearchParams(useLocation().search);
  const user = useSignedInUser();
  if (user) {
    const searchKey = readSearchKey(params);
    return (
      <PayShell
        tab={TAB}
        head={HEAD}
        sub="결제 금액을 확인하면 항공사와 숙소의 지금 금액으로 확정합니다. 승인하기 전에는 결제되지 않습니다."
        current={3}
      >
        {searchKey ? (
          <CheckoutScreen
            // 사람이 바뀌면 고른 여행자와 이어받은 초안을 버리고 처음부터 연다
            key={`${user.userId}.${searchKey.searchId}.${searchKey.versionNo}`}
            searchKey={searchKey}
            checkoutId={readCheckoutId(params)}
          />
        ) : (
          <OrderNotice text={NO_CHECKOUT} />
        )}
      </PayShell>
    );
  }
  return (
    <PayShell
      tab={TAB}
      head={HEAD}
      sub="서명해 둔 결제 권한과 이번 결제를 항목별로 대조했습니다. 패스키 승인 한 번으로 두 곳에 차례로 결제합니다."
      current={3}
    >
      <div className="two">
        <div className="two-m">
          <PayItems />
          <SampleTravelers />
          <SampleMandateCheck />
          <PayTerms />
        </div>
        <PayRail />
      </div>
    </PayShell>
  );
}
