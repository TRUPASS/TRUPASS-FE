import { routes } from '@/app/routes';
import { AutoPayLine } from '@/features/autoPay/AutoPayLine';
import { dotted } from '@/features/mandate/labels';
import { activeWatch, usePriceWatches } from '@/shared/api/queries/priceWatches';
import { useSignedInUser } from '@/shared/auth/member';
import { formatMoney } from '@/shared/lib/format';
import { nextText, WATCH_NAME } from './view';

/**
 * 내 여행 화면의 위쪽: 걸어 둔 조건부 자동 결제 한 줄. 이미 건 것이라 서버가 자동 결제를 닫았어도 보여 준다.
 * 목표가에 닿아 자동 결제로 넘어갔으면 그 줄(PendingAutoPay)이 있으므로 여기서는 보이지 않는다.
 */
export function PendingPriceWatch() {
  const { data, isError } = usePriceWatches(useSignedInUser()?.userId);
  const watch = activeWatch(data);
  if (!watch || isError || watch.status === 'BUYING') return null;
  const money = (amount: number) => formatMoney(amount, watch.currency);
  return (
    <AutoPayLine
      label={WATCH_NAME}
      tone="run"
      name={WATCH_NAME}
      step={{ label: '자세히 보기', to: routes.priceWatches }}
      main
      more={
        <p className="t-sm c3 num">
          {[
            watch.lastAmount !== null && `최근 확인 ${money(watch.lastAmount)}`,
            `${dotted(watch.deadline)}까지`,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      }
    >
      {`${watch.destination} 합계가 ${money(watch.targetAmount)} 이하가 되면 결제합니다. 다음 확인 ${nextText(watch)}`}
    </AutoPayLine>
  );
}
