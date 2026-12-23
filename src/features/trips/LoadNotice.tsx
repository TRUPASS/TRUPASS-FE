import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';

/** 불러오는 중 */
export function Loading({ text }: { text: string }) {
  return (
    <div className="row g8" role="status">
      <Spinner />
      <span className="t-md c2">{text}</span>
    </div>
  );
}

/** 불러오지 못했다는 안내와 다시 시도. retry 가 없으면 다시 물어도 같은 실패라 안내만 둔다 */
export function LoadFailed({
  text,
  retry,
  busy = false,
}: {
  text: string;
  retry?: () => void;
  busy?: boolean;
}) {
  return (
    <div className="g12">
      <div role="alert">
        <Note tone="y" icon="warning--alt">
          {text}
        </Note>
      </div>
      {retry && (
        <div className="row">
          <Button icon="renew" onClick={retry} disabled={busy}>
            {busy ? '불러오는 중' : '다시 시도'}
          </Button>
        </div>
      )}
    </div>
  );
}
