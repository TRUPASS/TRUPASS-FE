import { Navigate, useParams } from 'react-router';
import { routes } from '@/app/routes';
import { readTripId } from '@/features/trips/tripRef';
import { TripScreen } from '@/features/trips/TripsScreen';
import { useSignedInUser } from '@/shared/auth/member';

/** 여행 한 건의 일정 (/trips/:tripId). 로그인 없이 화면만 볼 때는 예시가 한 건뿐이라 내 여행으로 보낸다 */
export function TripPage() {
  const { tripId } = useParams();
  if (useSignedInUser() === null) return <Navigate to={routes.trips} replace />;
  return <TripScreen tripId={readTripId(tripId)} />;
}
