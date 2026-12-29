import { useState, type ReactNode } from 'react';
import { travelerName } from '@/features/travelers/form';
import { TravelerManager } from '@/features/travelers/TravelerManager';
import type { useTravelers } from '@/shared/api/queries/travelers';
import type { Traveler } from '@/shared/api/travelers';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Spinner, Status } from '@/shared/ui/Status';

/** 자동으로 결제할 여행의 여행자. [고르기 · 수정]은 결제 확인과 같은 창이다 */
export function TravelersField({
  travelers,
  picked,
  need,
  guide,
  busy,
  count,
  onChoose,
  children,
}: {
  travelers: ReturnType<typeof useTravelers>;
  picked: readonly Traveler[];
  /** 고를 수 있는 사람 수 */
  need: number;
  /** 몇 명을 고르는지 */
  guide: string;
  busy: boolean;
  /** 창 아래에 적는 고른 사람 수 */
  count: string;
  onChoose: (ids: number[]) => void;
  /** 목록 아래의 안내 */
  children?: ReactNode;
}) {
  const ids = picked.map((t) => t.travelerId);
  const [open, setOpen] = useState(false);
  return (
    <div className="g8">
      <div className="row jb g12">
        <h3 className="t-md w6">여행자</h3>
        <Button kind="txt" size="sm" disabled={busy} onClick={() => setOpen(true)}>
          고르기 · 수정
        </Button>
      </div>
      <p className="t-sm c2">{guide}</p>
      {travelers.isLoading && (
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-sm c2">여행자를 불러오는 중입니다</span>
        </div>
      )}
      {travelers.isError && !travelers.data && (
        <div className="row g12 wrap" role="alert">
          <span className="t-sm">여행자 목록을 불러오지 못했습니다.</span>
          <Button size="sm" icon="renew" onClick={() => void travelers.refetch()}>
            다시 시도
          </Button>
        </div>
      )}
      {travelers.data && picked.length === 0 && (
        <p className="t-sm c3">아직 고른 여행자가 없습니다.</p>
      )}
      {picked.length > 0 && (
        <ul className="g4" aria-label="자동 결제로 예약할 여행자">
          {picked.map((t) => (
            <li key={t.travelerId} className="row jb g12">
              <span className="t-md">{travelerName(t)}</span>
              <Status tone={t.passport ? 'ok' : 'warn'}>
                {t.passport ? '여권 정보 입력됨' : '여권 정보 없음'}
              </Status>
            </li>
          ))}
        </ul>
      )}
      {children}
      {open && (
        <Modal
          title="자동 결제로 예약할 여행자 고르기"
          sub={`${guide} 여기서 등록 · 수정한 여행자는 설정의 여행자 목록에도 저장됩니다.`}
          onClose={() => setOpen(false)}
          foot={
            <>
              <span className="t-sm c2 num grow">{count}</span>
              <Button kind="pri" onClick={() => setOpen(false)}>
                완료
              </Button>
            </>
          }
        >
          <TravelerManager pick={{ need, chosen: ids, onChange: onChoose }} />
        </Modal>
      )}
    </div>
  );
}
