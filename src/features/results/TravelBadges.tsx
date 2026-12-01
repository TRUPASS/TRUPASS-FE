import type { DestinationInfo } from '@/shared/api/queries/searches';
import { Tag } from '@/shared/ui/Status';

const TONE = { INFO: 'b', CAUTION: 'y', DANGER: 'r' } as const;

/** 목적지 여행 정보 표식. 외교부 여행경보와 무비자 일수를 결과 제목 아래에 붙인다. 값이 없는 표식은 그리지 않는다. */
export function TravelBadges({ info, at }: { info: DestinationInfo; at?: string }) {
  if (!info.advisoryLabel && !info.visaLabel) return null;
  return (
    <div className="g4">
      <ul className="row g6 wrap" aria-label={`${info.countryName} 여행 정보`}>
        {info.advisoryLabel ? (
          <li>
            <Tag tone={info.advisoryTone ? TONE[info.advisoryTone] : ''}>{info.advisoryLabel}</Tag>
          </li>
        ) : null}
        {info.visaLabel ? (
          <li>
            <Tag tone={info.visaFreeDays != null ? 'g' : ''}>{info.visaLabel}</Tag>
          </li>
        ) : null}
      </ul>
      <p className="t-xs c3">
        출처:{' '}
        <a className="lnk" href="https://www.0404.go.kr/" target="_blank" rel="noopener noreferrer">
          외교부 해외안전여행
        </a>
        {at ? ` · ${at} 기준` : ''}
      </p>
    </div>
  );
}
