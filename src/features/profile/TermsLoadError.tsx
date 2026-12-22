import { Button } from '@/shared/ui/Button';
import { Note } from '@/shared/ui/Status';

/** 약관 판을 받지 못했을 때: 동의를 받지 않고 다시 시도를 둔다 */
export function TermsLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="g8" role="alert">
      <Note tone="y" icon="warning--alt">
        약관 판을 확인하지 못했습니다. 다시 시도해 주세요.
      </Note>
      <div className="row">
        <Button size="sm" icon="renew" onClick={onRetry}>
          다시 시도
        </Button>
      </div>
    </div>
  );
}
