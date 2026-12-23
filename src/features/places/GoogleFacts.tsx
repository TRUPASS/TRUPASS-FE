import { Icon } from '@/shared/ui/Icon';
import type { GoogleFactsView } from './placeView';

/** Google Maps 에서 받은 값: 실제 도보 시간 · 평점(그 장소의 Google 지도로 가는 링크) · 출처. 출처 글자는 번역되지 않게 둔다 */
export function GoogleFacts({ facts: g }: { facts: GoogleFactsView }) {
  const stars = g.rating && (
    <>
      <Icon name="star--filled" size={14} className="star" />
      <span className="num">
        <span className="vh">평점 </span>
        <b>{g.rating.value}</b>
        {g.rating.count && (
          <span className="c3">
            {` (${g.rating.count}`}
            <span className="vh">명</span>)
          </span>
        )}
      </span>
    </>
  );
  return (
    <span className="g-facts">
      {g.walk && (
        <span className="i c2">
          <Icon name="pedestrian" size={14} />
          <span>{g.walk}</span>
        </span>
      )}
      {g.rating?.href ? (
        <a className="i" href={g.rating.href} target="_blank" rel="noopener noreferrer">
          {stars}
        </a>
      ) : (
        stars && <span className="i">{stars}</span>
      )}
      <span className="g-facts-by" translate="no">
        {g.by}
      </span>
    </span>
  );
}
