import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { routes } from '@/app/routes';
import { AutoPayLine } from '@/features/autoPay/AutoPayLine';
import { whilePending } from '@/features/autoPay/countdown';
import { dotted } from '@/features/mandate/labels';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { queryKeys } from '@/shared/api/queries/keys';
import { activeWatch, usePriceWatches } from '@/shared/api/queries/priceWatches';
import { useSignedInUser } from '@/shared/auth/member';
import { formatMoney } from '@/shared/lib/format';
import { nextText, WATCH_NAME } from './view';

/** 자동 결제로 넘어간 동안 내 자동 결제를 다시 읽는 간격 */
const BUYING_MS = 10_000;

/**
 * 내 여행 화면의 위쪽: 걸어 둔 조건부 자동 결제 한 줄. 이미 건 것이라 서버가 자동 결제를 닫았어도 보여 준다.
 * 목표가에 닿아 자동 결제로 넘어갔으면 그 줄(PendingAutoPay)에 맡긴다. 그 줄이 보일 때까지는 여기서 알린다.
 */
export function PendingPriceWatch() {
  const owner = useSignedInUser()?.userId;
  const { data, isError } = usePriceWatches(owner);
  const watch = activeWatch(data);
  const buying = watch?.status === 'BUYING';
  // 기다리는 자동 결제가 없으면 PendingAutoPay 는 다시 읽지 않는다. 넘어간 것을 알았으면 여기서 읽게 한다
  const mine = useMyAutoPayment(owner, (now) => (buying ? BUYING_MS : whilePending(now)));
  const client = useQueryClient();
  const missed = buying && mine.data !== undefined && !mine.data.pending;
  useEffect(() => {
    if (missed) void client.invalidateQueries({ queryKey: queryKeys.autoPayments });
  }, [missed, client]);
  if (!watch || isError) return null;
  if (buying && !missed && !mine.isError) return null;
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
      {buying
        ? `${watch.destination} 합계가 목표가에 닿아 결제를 준비하고 있습니다. 결제하기 전에 확인하고 멈출 수 있습니다.`
        : `${watch.destination} 합계가 ${money(watch.targetAmount)} 이하가 되면 결제합니다. 다음 확인 ${nextText(watch)}`}
    </AutoPayLine>
  );
}
