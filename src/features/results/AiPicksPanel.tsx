import type { AiPicks } from '@/shared/api/queries/searches';
import { Note } from '@/shared/ui/Status';
import { ComboCard } from './ComboCard';
import type { ComboView } from './view';

interface AiPicksPanelProps {
  status: AiPicks['status'];
  summary?: string | null;
  combos: readonly ComboView[];
  /** 지금 고른 항공권과 숙소 */
  flightId: string;
  stayId: string;
  onPick: (combo: ComboView) => void;
}

/** 취향 반영 탭: AI 가 고른 항공권 + 숙소 조합. 조합이 없으면 까닭과 할 수 있는 일을 알린다 */
export function AiPicksPanel({
  status,
  summary,
  combos,
  flightId,
  stayId,
  onPick,
}: AiPicksPanelProps) {
  if (status === 'NO_TASTE') {
    return (
      <Note tone="b">
        취향을 알 수 없어 추천 조합을 만들지 않았습니다. 숙소 문장을 적거나 회원 정보에서 여행
        관심사를 고르고 다시 검색하면 취향에 맞는 조합을 추천합니다.
      </Note>
    );
  }
  if (status !== 'READY' || combos.length === 0) {
    return (
      <Note tone="y" icon="warning--alt">
        AI 추천을 만들지 못했습니다. 기본 추천에서 항공권과 숙소를 고를 수 있습니다.
      </Note>
    );
  }
  return (
    <section className="g12">
      <div className="g4">
        <h2 className="t-h3">{`추천 조합 ${combos.length}개`}</h2>
        {summary && <p className="t-sm c2">{summary}</p>}
        <p className="t-xs c3">제목과 추천 이유는 AI가 썼습니다.</p>
      </div>
      <div className="cmbs" role="radiogroup" aria-label="취향 반영 조합 고르기">
        {combos.map((c, i) => (
          <ComboCard
            key={c.id}
            combo={c}
            index={i}
            name="ai-pick"
            checked={c.flightId === flightId && c.stayId === stayId}
            onPick={() => onPick(c)}
          />
        ))}
      </div>
    </section>
  );
}
