import { ComboCard } from './ComboCard';
import type { ComboView } from './view';

export interface ComboPick {
  /** 지금 고른 항공권과 숙소 */
  flightId: string;
  stayId: string;
  onPick: (combo: ComboView) => void;
}

interface ComboListProps extends ComboPick {
  combos: readonly ComboView[];
  /** 묶음 이름 (스크린리더) */
  label: string;
  /** 라디오 이름. 화면의 다른 묶음과 달라야 한다 */
  name: string;
}

/** 조합 카드 묶음. 하나만 고른다 */
export function ComboList({ combos, label, name, flightId, stayId, onPick }: ComboListProps) {
  return (
    <div className="cmbs" role="radiogroup" aria-label={label}>
      {combos.map((c, i) => (
        <ComboCard
          key={c.id}
          combo={c}
          index={i}
          name={name}
          checked={c.flightId === flightId && c.stayId === stayId}
          onPick={() => onPick(c)}
        />
      ))}
    </div>
  );
}
