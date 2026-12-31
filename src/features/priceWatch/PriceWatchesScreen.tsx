import { routes } from '@/app/routes';
import { stopFailureText } from '@/features/autoPay/stop';
import { dotted } from '@/features/mandate/labels';
import { searchPaths } from '@/features/search/searchRef';
import { LoadFailed, Loading } from '@/features/trips/LoadNotice';
import type { PriceWatch } from '@/shared/api/priceWatch';
import { useCancelPriceWatch, usePriceWatches } from '@/shared/api/queries/priceWatches';
import { cx } from '@/shared/lib/cx';
import { formatMoney } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Kv, Status } from '@/shared/ui/Status';
import {
  buyingPath,
  endedText,
  nextText,
  shortStamp,
  timesText,
  tripDates,
  WATCH_STATUS,
} from './view';

const tripName = (w: PriceWatch) => `${w.destination} ${tripDates(w.departureDate, w.returnDate)}`;

function Figure({ name, value, note }: { name: string; value: string; note?: string }) {
  return (
    <div className="g2">
      <span className="t-sm c2">{name}</span>
      <span className="t-h1 num">{value}</span>
      {note && <span className="t-sm c3 num">{note}</span>}
    </div>
  );
}

/** 진행 중인 한 건: 목표가와 확인한 합계, 다음 확인, 멈추기 */
function Active({
  watch,
  stop,
}: {
  watch: PriceWatch;
  stop: ReturnType<typeof useCancelPriceWatch>;
}) {
  const { targetAmount, lastAmount, lowestAmount, lastCheckedAt, roundSearchId } = watch;
  const money = (amount: number) => formatMoney(amount, watch.currency);
  const status = WATCH_STATUS[watch.status];
  const buying = watch.status === 'BUYING';
  return (
    <section className="pnl" aria-labelledby="pw-active-h">
      <div className="pnl-h jb">
        <h2 className="t-h3 num" id="pw-active-h">
          {tripName(watch)}
        </h2>
        <span role="status">
          <Status tone={status.tone}>{status.text}</Status>
        </span>
      </div>
      <div className="pnl-b">
        <div className="f2">
          <Figure name="목표가" value={money(targetAmount)} />
          <Figure
            name="최근 확인한 합계"
            value={lastAmount === null ? '없음' : money(lastAmount)}
            note={
              lastAmount === null
                ? lastCheckedAt === null
                  ? '아직 확인하지 않았습니다'
                  : '조건에 맞는 조합이 없었습니다'
                : lastAmount > targetAmount
                  ? `목표가까지 ${money(lastAmount - targetAmount)}`
                  : undefined
            }
          />
          <Figure
            name="지금까지 최저"
            value={lowestAmount === null ? '없음' : money(lowestAmount)}
          />
        </div>
      </div>
      <div className="pnl-b pnl-kv num">
        <Kv k={buying ? '목표가 확인' : '다음 확인'} line={false}>
          {buying
            ? `${shortStamp(lastCheckedAt) ?? '방금'}에 목표가에 닿아 결제를 준비하고 있습니다`
            : nextText(watch)}
        </Kv>
        <Kv k="다시 검색">{`${timesText(watch)}, 지금까지 ${watch.roundCount}번 확인`}</Kv>
        <Kv k="기한">{`${dotted(watch.deadline)}까지`}</Kv>
        <Kv k="결제 전 대기">
          {`${watch.waitMinutes}분, ${watch.nightPaymentAgreed ? '밤에도 결제' : '밤에는 결제하지 않음'}`}
        </Kv>
      </div>
      <div className="pnl-f">
        {buying && roundSearchId !== null ? (
          <Button kind="pri" to={buyingPath(roundSearchId)}>
            남은 시간 보기
          </Button>
        ) : (
          <Button
            to={searchPaths.results({
              searchId: watch.sourceSearchId,
              versionNo: watch.sourceVersionNo,
            })}
          >
            처음 검색 결과 보기
          </Button>
        )}
        <Button disabled={stop.isPending} onClick={() => stop.mutate(watch.priceWatchId)}>
          {stop.isPending ? '멈추는 중' : '멈추기'}
        </Button>
      </div>
      {stop.isError && !stop.isPending && (
        <div className="pnl-b">
          <p className="t-sm" role="alert">
            {stopFailureText(stop.error)}
          </p>
        </div>
      )}
    </section>
  );
}

/** 조건부 자동 결제 관리: 진행 중인 한 건과 지난 내역 */
export function PriceWatchesScreen({ owner }: { owner: number }) {
  const { data, isError, isFetching, refetch } = usePriceWatches(owner);
  const stop = useCancelPriceWatch(owner);
  if (!data) {
    return isError ? (
      <LoadFailed
        text="조건부 자동 결제를 불러오지 못했습니다."
        busy={isFetching}
        retry={() => void refetch()}
      />
    ) : (
      <Loading text="조건부 자동 결제를 불러오는 중입니다" />
    );
  }
  const active = data.find((w) => w.active);
  const past = data.filter((w) => !w.active);
  // 누르기 전에 기한이 지나 끝난 것도 멈추기는 성공으로 답한다. 정말 멈춘 것만 멈췄다고 한다
  const stopped = data.some((w) => w.priceWatchId === stop.variables && w.status === 'CANCELLED');
  return (
    <>
      {isError && (
        <p className="t-sm c2" role="status">
          지금 상태를 다시 확인하지 못했습니다. 마지막으로 받은 내용입니다.
        </p>
      )}
      <p className="vh" role="status">
        {stopped ? '조건부 자동 결제를 멈췄습니다.' : ''}
      </p>
      {active ? (
        <Active watch={active} stop={stop} />
      ) : (
        <section className="pnl">
          <div className="pnl-b g12">
            <p className="t-md">지금 걸어 둔 것이 없습니다.</p>
            <p className="t-sm c2">검색 결과에서 [목표가 정하기]를 누르면 걸 수 있습니다.</p>
            <div className="row">
              <Button to={routes.search}>새 검색</Button>
            </div>
          </div>
        </section>
      )}
      {past.length > 0 && (
        <div className="g12">
          <h2 className="t-h3" id="pw-past-h">
            지난 내역
          </h2>
          <section className="pnl clip">
            <ul aria-labelledby="pw-past-h">
              {past.map((w, i) => {
                const { tone, text } = WATCH_STATUS[w.status];
                return (
                  <li key={w.priceWatchId} className={cx('li pay-row', i === 0 && 'first')}>
                    <div className="g2 grow">
                      <div className="row g10 wrap">
                        <span className="t-md w6 num">{tripName(w)}</span>
                        <Status tone={tone}>{text}</Status>
                      </div>
                      <span className="t-sm c2 num">{endedText(w)}</span>
                    </div>
                    <span className="t-md w6 num fn">
                      {`목표가 ${formatMoney(w.targetAmount, w.currency)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
