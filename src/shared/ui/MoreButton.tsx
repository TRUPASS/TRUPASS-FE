import { Button } from './Button';
import { Spinner } from './Status';

/** 목록 아래의 [더 보기]. 다음 쪽이 없으면 두지 않고, 받지 못했으면 같은 버튼으로 다시 시도한다 */
export function MoreButton({
  list,
  what,
}: {
  list: {
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  /** 무엇을 더 보는지 (스크린리더가 읽는다) */
  what: string;
}) {
  const { isFetchingNextPage: busy, isFetchNextPageError: failed } = list;
  if (!list.hasNextPage) return null;
  const shown = busy ? '불러오는 중' : failed ? '다시 시도' : '더 보기';
  return (
    <div className="pnl-f stack">
      {failed && !busy && (
        <p className="t-sm cbad" role="alert">
          다음 내용을 불러오지 못했습니다.
        </p>
      )}
      <Button
        disabled={list.isFetching}
        aria-busy={busy}
        aria-label={`${what} ${shown}`}
        onClick={() => void list.fetchNextPage()}
      >
        {busy && <Spinner />}
        {shown}
      </Button>
    </div>
  );
}
