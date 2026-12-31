import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/Button';
import { Status } from '@/shared/ui/Status';
import type { AutoPayStep } from './result';

/** 자동 결제의 상태 한 줄과 이어서 볼 화면. 결과 · 내 여행 · 알림 화면의 위쪽에 둔다 */
export function AutoPayLine({
  label = '자동 결제',
  tone,
  name,
  children,
  ticking,
  more,
  step,
  main,
}: {
  /** 이 칸의 이름 (스크린리더) */
  label?: string;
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
    <section className="ap-line" aria-label={label}>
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
