import { Note } from '@/shared/ui/Status';
import { ComboList, type ComboPick } from './ComboList';
import type { ComboView } from './view';

interface AlternativesProps extends ComboPick {
  /** 요청한 날짜의 조합과 대안 사이에 두는 서버 문구 */
  notice?: string | null;
  combos: readonly ComboView[];
}

/** 예산 안 조합이 없을 때 날짜를 바꿔 찾은 대안. 없으면 안내도 그리지 않는다 */
export function Alternatives({ notice, combos, ...pick }: AlternativesProps) {
  if (!combos.length) return null;
  return (
    <section className="g12" aria-label="날짜를 바꾼 대안">
      {notice && (
        <Note tone="b" icon="calendar">
          {notice}
        </Note>
      )}
      <ComboList combos={combos} label="날짜를 바꾼 조합 고르기" name="alternative" {...pick} />
    </section>
  );
}
