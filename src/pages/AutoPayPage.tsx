import { useLocation } from 'react-router';
import { AutoPayScreen } from '@/features/autoPay/AutoPayScreen';
import { OrderNotice } from '@/features/pay/OrderLookup';
import { PayShell } from '@/features/pay/PayShell';
import { readSearchKey } from '@/features/search/searchRef';
import { useSignedInUser } from '@/shared/auth/member';

/**
 * 자동 결제의 남은 시간과 결과. 주소의 검색 버전(?searchId=…&versionNo=…)에 켠 자동 결제를 보여 준다.
 * 로그인 없이 화면만 볼 때(off)나 검색 번호가 없으면 보여 줄 것이 없다고 적는다. 예시 데이터는 쓰지 않는다.
 */
export function AutoPayPage() {
  const user = useSignedInUser();
  const searchKey = readSearchKey(new URLSearchParams(useLocation().search));
  if (user && searchKey) {
    return (
      <AutoPayScreen key={`${searchKey.searchId}.${searchKey.versionNo}`} searchKey={searchKey} />
    );
  }
  return (
    <PayShell tab="자동 결제" head="자동 결제 상태를 확인합니다" current={3}>
      <OrderNotice text="확인할 자동 결제가 없습니다. 새 검색에서 자동 결제를 켜고 검색해 주세요." />
    </PayShell>
  );
}
