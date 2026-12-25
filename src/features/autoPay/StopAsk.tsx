import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AutoPayment } from '@/shared/api/autoPayment';
import { queryKeys } from '@/shared/api/queries/keys';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { autoPayWaiting } from './result';

/** 하려는 일. 자동 결제를 멈추는 일마다 문장이 다르다 */
interface Deed {
  /** 창의 제목: "자동 결제를 멈추고 조합을 바꿀까요?" */
  title: string;
  /** 하면 멈춘다: "조합을 바꾸면" */
  when: string;
  /** 확인 버튼: "멈추고 조합 바꾸기" */
  yes: string;
  /** 직접 결제다. 자동 결제가 결제하는 중이면 하지 않는다 */
  direct?: boolean;
}

export const STOP_DEEDS = {
  combination: {
    title: '자동 결제를 멈추고 조합을 바꿀까요?',
    when: '조합을 바꾸면',
    yes: '멈추고 조합 바꾸기',
  },
  revision: {
    title: '자동 결제를 멈추고 다시 검색할까요?',
    when: '수정 요청을 보내면',
    yes: '멈추고 다시 검색',
  },
  quote: {
    title: '자동 결제를 멈추고 직접 결제할까요?',
    when: '결제 금액을 확인하면',
    yes: '멈추고 금액 확인',
    direct: true,
  },
  approve: {
    title: '자동 결제를 멈추고 직접 결제할까요?',
    when: '이 주문을 승인하면',
    yes: '멈추고 승인',
    direct: true,
  },
} as const satisfies Record<string, Deed>;

/** 하려던 일. 끝난 때를 알려 주면 그때까지는 다시 묻지 않는다 */
type Run = () => Promise<unknown> | void;

/** 멈춰질 수 있는 자동 결제. 모르는 상태면 기다리는 중일 수도 있으므로 묻는다 */
const mayStop = (auto: AutoPayment | null | undefined): auto is AutoPayment =>
  auto != null && (autoPayWaiting(auto) || auto.status === 'UNKNOWN');

/**
 * 자동 결제를 멈추게 되는 일(조합 바꾸기 · 수정 요청 · 직접 결제)을 하기 전에 묻는다. 확인한 뒤에만 run 을 부른다.
 * - 기다리는 자동 결제가 없거나 조회하지 못했으면 묻지 않고 바로 한다. 처음 읽는 중이면 답을 받고 정한다.
 * - 자동 결제가 결제하는 중이면 직접 결제는 하지 않는다. 까닭은 화면이 따로 보여 준다.
 * - 전에는 기다리고 있었는데 다시 읽지 못했으면(stale) 멈춘다고 단정하지 않고 묻는다. 한 번 확인받았으면 다시 읽을 때까지 또 묻지 않는다.
 * - 확인하고 한 일이 끝나면 자동 결제의 상태를 다시 읽는다. 그때까지 이어서 한 일은 다시 묻지 않는다.
 * - 묻는 사이 다른 자동 결제로 바뀌었으면 창을 닫는다. 서버는 그때 기다리는 것을 멈추므로 새로 물어야 한다.
 * 돌려주는 ask 를 화면 아무 곳에나 그린다.
 */
export function useStopAsk({
  auto,
  loading,
  stale,
  reread,
}: {
  /** 지금 아는 자동 결제 */
  auto: AutoPayment | null | undefined;
  /** 처음 읽는 중이라 아직 모른다 */
  loading: boolean;
  /** 다시 읽지 못했다. auto 는 마지막으로 받은 값이라 지금은 다를 수 있다 */
  stale: boolean;
  /** 읽던 것을 마저 읽어 준다. 실패했으면 undefined */
  reread: () => Promise<AutoPayment | null | undefined>;
}): { before: (deed: keyof typeof STOP_DEEDS, run: Run) => void; ask: ReactNode } {
  const client = useQueryClient();
  const [asked, setAsked] = useState<{ deed: Deed; run: Run; auto: AutoPayment } | null>(null);
  /** 멈춘다고 확인받은 자동 결제. 한 일이 끝나고 상태를 다시 읽을 때까지만 둔다 */
  const agreed = useRef<number | null>(null);
  useEffect(() => {
    if (!stale) agreed.current = null;
  }, [stale]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const readAgain = () => client.invalidateQueries({ queryKey: queryKeys.autoPayments });

  const before = (kind: keyof typeof STOP_DEEDS, run: Run) => {
    const deed: Deed = STOP_DEEDS[kind];
    const decide = (now: AutoPayment | null | undefined) => {
      if (deed.direct && now?.status === 'PAYING') return;
      if (mayStop(now) && agreed.current !== now.autoPaymentId) setAsked({ deed, run, auto: now });
      // 조회하지 못했으면 자동 결제가 있었는지 모른다. 멈췄을 수 있으므로 한 뒤에 다시 읽는다
      else if (now === undefined) void Promise.resolve(run()).finally(readAgain);
      else void run();
    };
    if (!loading) return decide(auto);
    void reread().then((now) => {
      if (alive.current) decide(now);
    });
  };

  const confirm = async () => {
    if (!asked) return;
    const { run, auto: target } = asked;
    setAsked(null);
    agreed.current = target.autoPaymentId;
    try {
      await run();
    } finally {
      await readAgain();
      const unread = client
        .getQueryCache()
        .findAll({ queryKey: queryKeys.autoPayments })
        .some((query) => query.state.status === 'error');
      if (!unread && agreed.current === target.autoPaymentId) agreed.current = null;
    }
  };

  // 묻는 사이 자동 결제가 끝났거나, 결제가 시작됐거나, 다른 것으로 바뀌었으면 물은 것이 맞지 않는다. 창을 닫고 바뀐 상태를 보게 한다
  if (asked && !loading && (!mayStop(auto) || auto.autoPaymentId !== asked.auto.autoPaymentId)) {
    setAsked(null);
  }

  const close = () => setAsked(null);
  return {
    before,
    ask: asked && (
      <Modal
        title={asked.deed.title}
        onClose={close}
        foot={
          <>
            <Button onClick={close}>그대로 두기</Button>
            <Button kind="pri" onClick={() => void confirm()}>
              {asked.deed.yes}
            </Button>
          </>
        }
      >
        <div className="pnl-b g8 t-md">
          <p>
            {autoPayWaiting(asked.auto) && !stale
              ? `${asked.deed.when} 기다리고 있는 자동 결제가 멈춥니다.`
              : `자동 결제의 지금 상태를 확인하지 못했습니다. ${asked.deed.when} 자동 결제가 멈출 수 있습니다.`}
          </p>
          {asked.auto.orderName !== null && (
            <p className="t-sm c2">{`자동 결제할 주문: ${asked.auto.orderName}`}</p>
          )}
          <p className="t-sm c2">
            멈춘 자동 결제는 다시 켤 수 없습니다. 그 뒤에는 직접 결제하거나, 새로 검색할 때 다시 켜
            주세요.
          </p>
        </div>
      </Modal>
    ),
  };
}
