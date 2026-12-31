import type { useMyMandate } from '@/shared/api/queries/mandates';
import { formatKrw } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';

/** 결제할 카드와 한도. 지금 결제 권한에 적힌 값 그대로다 */
export function CardAndLimits({ mandate }: { mandate: ReturnType<typeof useMyMandate> }) {
  const mine = mandate.isError ? undefined : mandate.data;
  return (
    <div className="g8">
      <h3 className="t-md w6">결제할 카드와 한도</h3>
      {mine ? (
        <div className="g4 num">
          <span className="t-md">
            {`${mine.paymentMethod.cardCompany} ···· ${mine.paymentMethod.cardLast4}`}
          </span>
          <span className="t-sm c2">
            {`1회 ${formatKrw(mine.perPaymentLimit)} · 월 ${formatKrw(mine.monthlyLimit)} (이번 달 ${formatKrw(mine.monthlyUsedAmount)} 사용)`}
          </span>
          <span className="t-sm c2">확정 금액이 1회 한도를 넘으면 결제하지 않습니다.</span>
        </div>
      ) : mandate.isFetching ? (
        <p className="t-sm c2" role="status">
          결제 권한을 확인하는 중입니다.
        </p>
      ) : (
        <div className="row g12 wrap" role="alert">
          <span className="t-sm">결제할 카드와 한도를 확인하지 못했습니다.</span>
          <Button size="sm" icon="renew" onClick={() => void mandate.refetch()}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}
