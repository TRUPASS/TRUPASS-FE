import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Status';
import type { MailAction, FileAction } from './docActions';
import type { MailView } from './mailView';

/** 하지 못한 이유. 누른 버튼 가까이에 둔다 */
export const Problem = ({ text }: { text: string | null }) =>
  text && (
    <p className="t-sm cbad" role="alert">
      {text}
    </p>
  );

/** PDF 받기. 받지 못했으면 같은 버튼으로 다시 시도한다 */
export function PdfButton({
  pdf,
  name,
  text = 'PDF로 받기',
  size,
}: {
  pdf: FileAction;
  /** 어느 문서의 버튼인지 (스크린리더가 읽는다) */
  name: string;
  text?: string;
  size?: 'sm';
}) {
  const shown = pdf.busy ? '받는 중' : pdf.problem ? '다시 시도' : text;
  return (
    <Button
      size={size}
      icon={pdf.busy ? undefined : pdf.problem ? 'renew' : 'download'}
      disabled={pdf.busy}
      aria-busy={pdf.busy}
      aria-label={`${name} ${shown}`}
      onClick={() => void pdf.start()}
    >
      {pdf.busy && <Spinner />}
      {shown}
    </Button>
  );
}

/** 메일 받기 · 다시 보내기 */
export function MailButton({ view, mail }: { view: MailView; mail: MailAction }) {
  if (!view.button) return null;
  return (
    <Button
      icon={mail.busy ? undefined : 'email'}
      disabled={mail.busy || view.button.off}
      aria-busy={mail.busy}
      onClick={() => void mail.send()}
    >
      {mail.busy && <Spinner />}
      {mail.busy ? '요청하는 중' : view.button.text}
    </Button>
  );
}
