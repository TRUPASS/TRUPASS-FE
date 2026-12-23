import { useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { LEGAL_DOCUMENTS, type LegalKey } from './documents';
import { LegalText } from './LegalText';

/**
 * 약관 옆의 [보기]. 글을 창으로 띄워, 가입 폼 · 재동의 창 · 설정에서 적거나 고르던 내용을 그대로 둔다.
 * label 은 스크린리더가 읽는 이름이다(어느 약관의 [보기]인지).
 */
export function LegalViewButton({ name, label }: { name: LegalKey; label: string }) {
  const [open, setOpen] = useState(false);
  const doc = LEGAL_DOCUMENTS[name];
  return (
    <>
      <button
        type="button"
        className="tbtn n t-sm fn"
        aria-label={`${label} 보기`}
        onClick={() => setOpen(true)}
      >
        보기
      </button>
      {open && (
        <Modal title={doc.title} onClose={() => setOpen(false)}>
          {/* 글이 길면 이 안에서 스크롤한다. 키보드로도 내릴 수 있게 초점을 받는다 */}
          <div className="lgl-scroll" role="region" aria-label={`${doc.title} 본문`} tabIndex={0}>
            <LegalText doc={doc} heading="h3" />
          </div>
        </Modal>
      )}
    </>
  );
}
