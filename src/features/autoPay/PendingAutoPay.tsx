import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { AutoPayment } from '@/shared/api/autoPayment';
import { queryKeys } from '@/shared/api/queries/keys';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { useSignedInUser } from '@/shared/auth/member';
import { AutoPayLine } from './AutoPayLine';
import { whilePending } from './countdown';
import { autoPayLink, autoPayWaiting } from './result';

function wording(auto: AutoPayment) {
  if (auto.status === 'PAYING')
    return { name: '자동 결제 진행 중', text: '자동 결제와 예약을 진행하고 있습니다.' };
  return autoPayWaiting(auto)
    ? {
        name: '자동 결제 켜짐',
        text: '자동 결제가 기다리고 있습니다. 결제하기 전에 확인하고 멈출 수 있습니다.',
      }
    : { name: '자동 결제', text: '끝나지 않은 자동 결제가 있습니다.' };
}

/**
 * 내 여행 · 알림 화면의 위쪽: 끝나지 않은 자동 결제가 있으면 남은 시간이나 결제 진행 화면으로 잇는다.
 * 이미 켠 것이라 서버가 자동 결제를 닫았어도 보여 준다. 없거나 조회하지 못했으면 아무것도 보이지 않는다.
 * 다시 읽지 못한 동안에도 앞의 값을 지금 상태처럼 보이지 않는다. 다시 읽으면 보인다.
 */
export function PendingAutoPay() {
  const owner = useSignedInUser()?.userId;
  const { data, isError } = useMyAutoPayment(owner, whilePending);
  const client = useQueryClient();
  const auto = data?.pending;
  const id = auto?.autoPaymentId;
  const last = useRef<{ owner?: number; id?: number }>({});

  // 보는 동안 끝났으면 그 결과(예약한 여행 · 알림)를 다시 읽는다. 회원마다 하나뿐이라 다른 것이 기다리면 앞의 것은 끝난 것이다.
  // 계정이 바뀌어 달라진 것은 끝난 것이 아니다
  const known = data !== undefined;
  useEffect(() => {
    if (!known) return;
    const before = last.current;
    last.current = { owner, id };
    if (before.owner !== owner || before.id === undefined || before.id === id) return;
    void client.invalidateQueries({ queryKey: queryKeys.trips });
    void client.invalidateQueries({ queryKey: queryKeys.notifications });
  }, [owner, id, known, client]);

  if (!auto || isError) return null;
  const { name, text } = wording(auto);
  return (
    <AutoPayLine
      tone="run"
      name={name}
      step={autoPayLink(auto)}
      main
      more={auto.orderName !== null && <p className="t-sm c3">{auto.orderName}</p>}
    >
      {text}
    </AutoPayLine>
  );
}
