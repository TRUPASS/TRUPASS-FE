import type { ReactNode } from 'react';
import { routes } from '@/app/routes';
import { ApiError } from '@/shared/api/client';
import { checkoutGone } from '@/shared/api/queries/checkouts';
import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';

/** 화면 한 칸짜리 안내와 이어서 갈 곳 */
export function OrderNotice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <section className="pnl">
      <div className="pnl-b g12">
        <Note tone="y" icon="warning--alt">
          {text}
        </Note>
        <div className="row g8 wrap">
          {children}
          <Button to={routes.search}>새 검색</Button>
        </div>
      </div>
    </section>
  );
}

/** 주소에 주문 번호가 없다 */
export const NO_CHECKOUT = '확인할 결제가 없습니다. 검색 결과에서 조합을 고르고 결제해 주세요.';

/** 조회가 실패했지만 다시 읽고 있다. 결제가 실패한 것으로 보이지 않게 적는다 */
export const RECHECKING =
  '진행 상태를 불러오지 못해 다시 확인하고 있습니다. 결제는 서버에서 계속 진행됩니다.';

/** 주문 상태를 아직 받지 못한 동안 보여 줄 것: 불러오는 중 · 다시 확인하는 중 · 없는 주문 */
export function OrderLookup({ error, failed }: { error: unknown; failed: boolean }) {
  if (checkoutGone(error)) {
    const message = error instanceof ApiError ? error.serverMessage : undefined;
    return <OrderNotice text={message ?? '주문을 찾을 수 없습니다.'} />;
  }
  return (
    <section className="pnl">
      <div className="pnl-b">
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-md c2">
            {failed ? RECHECKING : '결제 진행 상태를 불러오는 중입니다'}
          </span>
        </div>
      </div>
    </section>
  );
}
