import { useParams } from 'react-router';
import { SharedTripScreen } from '@/features/trips/SharedTripScreen';

/** 공유받은 일정 (/shared/:token). 다른 링크를 열면 앞 일정이 남지 않게 새로 그린다 */
export function SharedTripPage() {
  const { token = '' } = useParams();
  return <SharedTripScreen key={token} token={token} />;
}
