import type { TripSummary } from '@/shared/api/trips';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Status';
import { useCalendar } from './docActions';
import { Problem } from './DocButtons';

/**
 * 확정된 여행의 일정을 캘린더 파일(.ics)로 받는다. 파일을 여는 것은 휴대폰이나 컴퓨터의 일이라,
 * 받은 뒤에도 캘린더에 담았다고 하지 않는다.
 */
export function AddToCalendar({ trip }: { trip: TripSummary }) {
  const { busy, done, problem, start } = useCalendar(trip);
  return (
    <div className="pnl-f stack">
      <div className="g2 grow">
        <p className="t-sm c2" role="status">
          {done
            ? '캘린더 파일을 받았습니다. 열면 캘린더에 담을 수 있습니다.'
            : '항공편과 숙소 일정을 캘린더 파일(.ics)로 받습니다.'}
        </p>
        <Problem text={problem} />
      </div>
      <Button
        icon={busy ? undefined : 'calendar'}
        disabled={busy}
        aria-busy={busy}
        onClick={() => void start()}
      >
        {busy && <Spinner />}
        {busy ? '캘린더 파일 받는 중' : '캘린더에 담기'}
      </Button>
    </div>
  );
}
