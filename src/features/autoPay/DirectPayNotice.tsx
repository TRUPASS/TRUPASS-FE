import { Link } from 'react-router';
import type { AutoPayment } from '@/shared/api/autoPayment';
import type { SearchKey } from '@/shared/api/queries/searches';
import { Note } from '@/shared/ui/Status';
import { autoPayLink, autoPayWaiting } from './result';

/** 자동 결제가 결제하는 동안 직접 결제를 막는 까닭 */
export const AUTO_PAYING = '자동 결제가 진행 중입니다. 끝난 뒤에 직접 결제할 수 있습니다.';

/** 결제 확인 화면의 위쪽: 끝나지 않은 자동 결제가 있으면 여기서 결제할 때 어떻게 되는지 미리 알린다. 다른 검색의 것이어도 같다 */
export function DirectPayNotice({
  auto,
  stale,
  searchKey,
}: {
  auto: AutoPayment;
  /** 다시 읽지 못했다. auto 는 마지막으로 받은 값이다 */
  stale: boolean;
  searchKey: SearchKey;
}) {
  const whose = auto.searchId === searchKey.searchId ? '이 검색의' : '다른 검색의';
  const link = autoPayLink(auto);
  return (
    <div role="status">
      <Note tone="y" icon="warning--alt">
        <div className="g4">
          <span>
            {auto.status === 'PAYING'
              ? `${whose} ${AUTO_PAYING} 같은 여행을 두 번 결제하지 않게 진행 상태를 먼저 확인해 주세요.`
              : stale
                ? `${whose} 자동 결제의 지금 상태를 확인하지 못했습니다. 여기서 결제 금액을 확인하거나 승인하면 자동 결제가 멈출 수 있습니다.`
                : autoPayWaiting(auto)
                  ? `${whose} 자동 결제가 기다리고 있습니다. 여기서 결제 금액을 확인하거나 승인하면 자동 결제는 멈춥니다.`
                  : `${whose} 자동 결제가 끝나지 않았습니다. 여기서 결제 금액을 확인하거나 승인하면 자동 결제가 멈출 수 있습니다.`}
          </span>
          {auto.orderName !== null && (
            <span className="t-sm c2">{`자동 결제할 주문: ${auto.orderName}`}</span>
          )}
          <Link className="lnk w5" to={link.to}>
            {link.label}
          </Link>
        </div>
      </Note>
    </div>
  );
}
