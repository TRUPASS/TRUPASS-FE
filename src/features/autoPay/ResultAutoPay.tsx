import type { ReactNode } from 'react';
import { searchPaths } from '@/features/search/searchRef';
import { tripPath } from '@/features/trips/tripRef';
import { useSearchAutoPayment } from '@/shared/api/queries/autoPayments';
import type { SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { Button } from '@/shared/ui/Button';
import { Status } from '@/shared/ui/Status';
import { autoPayPoll, clockLeft, useSecondsLeft } from './countdown';
import { HAND_OFF_SECONDS, useHandOff } from './handOff';
import {
  autoPayLink,
  autoPayMoney,
  autoPayResult,
  autoPayUnpaid,
  autoPayWaiting,
  type AutoPayStep,
} from './result';

function Line({
  tone,
  name,
  children,
  ticking,
  more,
  step,
  main,
}: {
  tone?: 'run' | 'ok' | 'warn';
  name: string;
  children: ReactNode;
  /** 매초 바뀌는 문장. 상태가 바뀐 것만 읽히게 떼어 두고, children 은 화면에 보이지 않게 읽어만 준다 */
  ticking?: ReactNode;
  /** 아래에 덧붙이는 줄 */
  more?: ReactNode;
  step: AutoPayStep;
  main?: boolean;
}) {
  return (
    <section className="ap-line" aria-label="자동 결제">
      <div className="g2 grow">
        <div className="g2" role="status">
          <Status tone={tone}>{name}</Status>
          <p className={ticking ? 'vh' : 't-sm c2'}>{children}</p>
        </div>
        {ticking && <p className="t-sm c2">{ticking}</p>}
        {more}
      </div>
      <Button kind={main ? 'pri' : undefined} to={step.to}>
        {step.label}
      </Button>
    </section>
  );
}

/**
 * 결과 화면의 자동 결제. 켜지 않은 검색이거나 상태를 조회하지 못했으면 아무것도 보이지 않는다. 다시 읽다가 실패해도
 * 앞서 받은 상태를 믿지 않고 숨기고, 다시 받으면 보여 준다.
 * 기다리는 중이면 남은 시간 화면으로 가는 버튼을, 끝났으면 결과를 한 줄로 보여 준다.
 * 검색 중 화면에서 막 넘어왔으면 10초 뒤 남은 시간 화면으로 넘긴다 (useHandOff).
 */
export function ResultAutoPay({ searchKey }: { searchKey: SearchKey }) {
  const owner = useSignedInUser()?.userId;
  const { data, isError } = useSearchAutoPayment(owner, searchKey, autoPayPoll);
  const auto = isError ? null : data?.autoPayment;
  const going = useHandOff(auto ? autoPayWaiting(auto) : false, searchPaths.autoPay(searchKey));
  const left = useSecondsLeft(auto?.status === 'SCHEDULED' ? auto.scheduledAt : null, data);
  if (!auto) return null;

  if (autoPayWaiting(auto)) {
    return (
      <Line
        tone="run"
        name="자동 결제 켜짐"
        step={autoPayLink(auto)}
        main
        ticking={
          left ? (
            <>
              <span className="num w5" role="timer" aria-live="off">
                {clockLeft(left)}
              </span>
              {auto.amount === null
                ? ' 뒤 자동으로 결제합니다.'
                : ` 뒤 확정 금액 ${autoPayMoney(auto, auto.amount)}을 자동으로 결제합니다.`}
            </>
          ) : null
        }
        more={
          going !== null && (
            <>
              <p className="vh" role="status">
                {`${HAND_OFF_SECONDS}초 뒤 남은 시간 화면으로 넘어갑니다. 아무 키나 누르면 이 화면에 남습니다.`}
              </p>
              <p className="t-sm c2" aria-hidden="true">
                {`${going}초 뒤 남은 시간 화면으로 넘어갑니다. 화면을 누르거나 스크롤하면 넘어가지 않습니다.`}
              </p>
            </>
          )
        }
      >
        {left === null
          ? '메일로 조합을 알리기 전에 확정 금액과 조건을 확인하고 있습니다.'
          : left === 0
            ? '결제를 시작하고 있습니다.'
            : '결제까지 남은 시간을 세고 있습니다.'}
      </Line>
    );
  }
  if (autoPayUnpaid(auto)) {
    const { title, reason, money } = autoPayResult(auto);
    return (
      <Line
        tone={auto.status === 'CANCELLED' ? undefined : 'warn'}
        name={title}
        step={{ label: '자세히 보기', to: searchPaths.autoPay(searchKey) }}
      >
        {`${reason} ${money}`}
      </Line>
    );
  }
  if (auto.status === 'COMPLETED') {
    return (
      <Line
        tone="ok"
        name="자동 결제 완료"
        step={
          auto.checkoutId === null
            ? { label: '자세히 보기', to: searchPaths.autoPay(searchKey) }
            : { label: '예약 보기', to: tripPath(auto.checkoutId) }
        }
      >
        자동 결제로 항공권과 숙소 예약을 확정했습니다.
      </Line>
    );
  }
  return (
    <Line tone="run" name="자동 결제" step={autoPayLink(auto)} main>
      {auto.status === 'PAYING'
        ? '자동 결제와 예약을 진행하고 있습니다.'
        : '자동 결제 상태를 확인하고 있습니다.'}
    </Line>
  );
}
