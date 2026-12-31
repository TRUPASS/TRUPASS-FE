import { Link } from 'react-router';
import { Note } from '@/shared/ui/Status';
import type { BlockGuide } from './blocked';

/** 켤 수 없는 까닭과 갈 곳. 바뀐 것을 알리는 영역(role)은 부르는 쪽이 둔다 */
export function BlockNote({ text, link }: BlockGuide) {
  return (
    <Note tone="y" icon="warning--alt">
      <div className="g4">
        <span>{text}</span>
        {link && (
          <Link className="lnk w5" to={link.to} state={link.state}>
            {link.label}
          </Link>
        )}
      </div>
    </Note>
  );
}
