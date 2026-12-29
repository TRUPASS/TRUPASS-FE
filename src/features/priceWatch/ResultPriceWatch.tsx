import { routes } from '@/app/routes';
import { searchPaths } from '@/features/search/searchRef';
import { useAutoPaymentOpen } from '@/shared/api/queries/autoPayments';
import { activeWatch, usePriceWatches } from '@/shared/api/queries/priceWatches';
import type { SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Kv, Status } from '@/shared/ui/Status';
import { buyingPath, nextText, shortStamp, tripDates, WATCH_NAME, WATCH_STATUS } from './view';

/**
 * 검색 결과의 [조건부 자동 결제] 칸. 걸기 전에는 조건을 정하러 가는 버튼을, 건 뒤에는 지금 상태를 보여 준다.
 * 자동 결제를 열지 않은 회원에게는 보이지 않는다. 걸었는지 확인하지 못했으면 칸을 두지 않는다.
 * offer: 새로 걸도록 권할지. 이 검색을 이미 자동 결제하는 중이거나 결제했으면 false 다
 */
export function ResultPriceWatch({ searchKey, offer }: { searchKey: SearchKey; offer: boolean }) {
  const owner = useSignedInUser()?.userId;
  const open = useAutoPaymentOpen(owner);
  const watches = usePriceWatches(owner, { enabled: open });
  const watch = activeWatch(watches.data);
  if (!open || !watches.data || (!watch && !offer)) return null;

  if (!watch) {
    return (
      <section className="pnl" aria-labelledby="pw-h">
        <div className="pnl-h jb">
          <h2 className="t-h3" id="pw-h">
            {WATCH_NAME}
          </h2>
        </div>
        <div className="pnl-b g12">
          <p className="t-md">가격이 내려가면 자동으로 결제할 수 있습니다.</p>
          <p className="t-sm c2">
            목표가와 기한을 정해 두면 같은 조건으로 하루 한두 번 다시 검색하고, 항공 + 숙소 합계가
            목표가 이하가 되면 메일로 알린 뒤 결제합니다.
          </p>
          <Button className="fill" to={searchPaths.priceWatch(searchKey)}>
            목표가 정하기
          </Button>
        </div>
      </section>
    );
  }

  const status = WATCH_STATUS[watch.status];
  const money = (amount: number) => formatMoney(amount, watch.currency);
  return (
    <section className="pnl" aria-labelledby="pw-h">
      <div className="pnl-h jb">
        <h2 className="t-h3" id="pw-h">
          {WATCH_NAME}
        </h2>
        <span role="status">
          <Status tone={status.tone}>{status.text}</Status>
        </span>
      </div>
      <div className="pnl-b pnl-kv num">
        {watch.sourceSearchId !== searchKey.searchId && (
          <Kv k="여행" line={false}>
            {watch.destination}
            <br />
            <span className="t-xs c3">{tripDates(watch.departureDate, watch.returnDate)}</span>
          </Kv>
        )}
        <Kv k="목표가" line={watch.sourceSearchId !== searchKey.searchId}>
          {`${money(watch.targetAmount)} 이하`}
        </Kv>
        <Kv k="최근 확인">
          {watch.lastCheckedAt ? (
            <>
              {watch.lastAmount === null ? '조건에 맞는 조합 없음' : money(watch.lastAmount)}{' '}
              <span className="t-xs c3">{shortStamp(watch.lastCheckedAt)}</span>
            </>
          ) : (
            '아직 확인하지 않음'
          )}
        </Kv>
        {watch.status !== 'BUYING' && <Kv k="다음 확인">{nextText(watch)}</Kv>}
      </div>
      <div className="pnl-f stack">
        {watch.status === 'BUYING' && watch.roundSearchId !== null && (
          <Button to={buyingPath(watch.roundSearchId)}>남은 시간 보기</Button>
        )}
        <Button to={routes.priceWatches}>자세히 보기</Button>
      </div>
    </section>
  );
}
