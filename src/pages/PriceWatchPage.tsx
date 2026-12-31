import { useLocation } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { OrderNotice } from '@/features/pay/OrderLookup';
import { PriceWatchSetup } from '@/features/priceWatch/PriceWatchSetup';
import { WATCH_NAME } from '@/features/priceWatch/view';
import { readSearchKey } from '@/features/search/searchRef';
import { useSignedInUser } from '@/shared/auth/member';

/** 조건부 자동 결제 걸기. 주소의 검색 버전(?searchId=…&versionNo=…)에서 여행 조건을 가져온다. 예시 데이터는 쓰지 않는다 */
export function PriceWatchPage() {
  const owner = useSignedInUser()?.userId;
  const searchKey = readSearchKey(new URLSearchParams(useLocation().search));
  return (
    <>
      <title>{`${WATCH_NAME} | Trupass`}</title>
      <AppHeader on="새 검색" />
      <main className="main">
        <div className="cx g24">
          {owner !== undefined && searchKey ? (
            <PriceWatchSetup
              key={`${owner}.${searchKey.searchId}.${searchKey.versionNo}`}
              owner={owner}
              searchKey={searchKey}
            />
          ) : (
            <>
              <h1 className="t-h1">{WATCH_NAME}</h1>
              <OrderNotice text="조건을 가져올 검색이 없습니다. 검색 결과에서 [목표가 정하기]를 눌러 주세요." />
            </>
          )}
        </div>
      </main>
      <AppFooter />
    </>
  );
}
