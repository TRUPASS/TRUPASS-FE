import { Button } from '@/shared/ui/Button';
import { Note } from '@/shared/ui/Status';

/** 이 화면에 있는 약관 글의 판이 서버의 지금 판과 다를 때: 동의를 받지 않고 새로고침해 새 글을 받게 한다 */
export function TermsTextOutdated({
  names,
  losesInput = false,
}: {
  /** 판이 다른 약관의 이름 */
  names: readonly string[];
  /** 새로고침하면 적은 내용이 사라지는 화면 (가입 폼) */
  losesInput?: boolean;
}) {
  return (
    <div className="g8" role="alert">
      <Note tone="y" icon="warning--alt">
        {`${names.join(', ')}의 글이 지금 판과 달라 동의를 받을 수 없습니다. 새로고침해 새 글을 확인해 주세요.`}
        {losesInput && ' 적은 내용은 다시 입력해야 합니다.'}
      </Note>
      <div className="row">
        <Button size="sm" icon="renew" onClick={() => window.location.reload()}>
          새로고침
        </Button>
      </div>
    </div>
  );
}
