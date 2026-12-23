import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { TripDocuments } from '@/shared/api/tripDocuments';
import type { TripStatus } from '@/shared/api/trips';
import { Note } from '@/shared/ui/Status';
import { LoadFailed, Loading } from './LoadNotice';

/** 확인 중이거나 취소하는 중인 예약은 문서를 받을 수 없다는 안내 */
export const DocsHeld = ({ status }: { status: TripStatus }) => (
  <div className="pnl-b">
    <Note tone="y" icon="warning--alt">
      {status === 'CANCELLING'
        ? '예약을 취소하는 중이라 지금은 문서를 받을 수 없습니다. 취소가 끝나면 환불 내역이 적힌 영수증을 받을 수 있습니다.'
        : '예약을 확인하고 있어 영수증과 예약 확정서를 받을 수 없습니다. 확인이 끝날 때까지 기다려 주세요.'}
    </Note>
  </div>
);

/** 문서함을 읽었으면 children 을 그린다. 읽는 중 · 실패 · 문서를 받을 수 없는 예약은 그 칸에서만 알린다 */
export function DocsGate({
  query,
  status,
  what,
  children,
}: {
  query: Pick<UseQueryResult<TripDocuments>, 'data' | 'isError' | 'isFetching' | 'refetch'>;
  /** 이 여행의 상태. 서버가 문서를 주지 않은 까닭을 적는다 */
  status: TripStatus;
  /** 이 칸이 보여 주는 것 (문서함 · 메일 상태) */
  what: '문서함' | '메일 상태';
  children: (docs: TripDocuments) => ReactNode;
}) {
  const { data, isError, isFetching, refetch } = query;
  const eul = what === '문서함' ? '을' : '를';
  if (!data && !isError) {
    return (
      <div className="pnl-b">
        <Loading text={`${what}${eul} 불러오는 중입니다`} />
      </div>
    );
  }
  return (
    <>
      {isError && (
        <div className="pnl-b">
          <LoadFailed
            text={
              data
                ? '최신 메일 상태를 불러오지 못해 앞서 받은 상태를 보여 줍니다.'
                : `${what}${eul} 불러오지 못했습니다.`
            }
            retry={() => void refetch()}
            busy={isFetching}
          />
        </div>
      )}
      {data && (data.held ? <DocsHeld status={status} /> : children(data))}
    </>
  );
}
