import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';

interface ModalProps {
  /** 창 위의 제목 (스크린리더가 창 이름으로 읽는다) */
  title: string;
  /** 제목 아래의 설명 */
  sub?: ReactNode;
  /** 닫기(Esc · [닫기])를 눌렀을 때. 없으면 닫을 수 없는 창이다(예: 재동의) */
  onClose?: () => void;
  /** 창 아래에 붙는 버튼 줄 */
  foot?: ReactNode;
  children: ReactNode;
}

/** 열려 있는 창 수. 바탕 스크롤 잠금(html.mdl-open)은 마지막 창이 닫힐 때만 푼다 */
let openCount = 0;

/**
 * 화면 위에 띄우는 창. 브라우저의 <dialog>(showModal)를 써서 뒤의 화면을 누를 수 없게 하고 초점을 창 안에 둔다.
 * 연 동안에는 바탕 화면의 스크롤을 막고(창이 여럿이면 마지막 창이 닫힐 때 푼다), 닫으면 연 곳으로 초점을 돌려준다.
 * showModal 이 없는 환경(테스트의 jsdom)에서는 open 속성으로 연다.
 */
export function Modal({ title, sub, onClose, foot, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    openCount += 1;
    document.documentElement.classList.add('mdl-open');
    // Esc: 닫을 수 있는 창이면 닫고, 아니면 막는다
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current?.();
    };
    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      openCount -= 1;
      if (openCount === 0) document.documentElement.classList.remove('mdl-open');
      opener?.focus?.();
    };
  }, []);

  return (
    <dialog ref={ref} className="mdl" aria-labelledby={titleId} aria-modal="true">
      <div className="mdl-in">
        <div className="mdl-h">
          <div className="g4 grow">
            <h2 id={titleId} className="t-h3">
              {title}
            </h2>
            {sub && <p className="t-sm c2">{sub}</p>}
          </div>
          {onClose && <IconButton icon="close" kind="txt n" label="닫기" onClick={onClose} />}
        </div>
        <div className="mdl-b">{children}</div>
        {foot && <div className="mdl-f">{foot}</div>}
      </div>
    </dialog>
  );
}
