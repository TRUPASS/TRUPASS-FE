import { useEffect, useState } from 'react';
import { seoulDate } from '@/shared/lib/seoulDate';

/** 날이 바뀌었는지 보는 간격. 다음 자정까지 재면 기기가 잠든 동안 타이머가 멈춰 늦는다 */
const CHECK_MS = 60_000;

/** 오늘의 한국 날짜 'YYYY-MM-DD'. 화면을 열어 둔 채 날이 바뀌면 새 날짜로 다시 그린다 */
export function useSeoulToday(): string {
  const [today, setToday] = useState(() => seoulDate(Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setToday(seoulDate(Date.now())), CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}
