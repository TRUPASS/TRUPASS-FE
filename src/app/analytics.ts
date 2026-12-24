import { withoutCardKeys } from '@/features/paymentMethod/cardWindow';
import { routes } from './routes';

const SHARED = routes.shared.replace(':token', '');

/**
 * 공유받은 일정의 주소가 들어 있는가. 라우터처럼 %XX 를 풀어 대소문자 구분 없이 본다.
 * decodeURIComponent 는 잘못된 % 가 하나만 있어도 아무것도 풀지 못해 한 글자씩 푼다
 */
const isShared = (url: string) =>
  url
    .replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .toLowerCase()
    .includes(SHARED);

/**
 * 방문 통계 · 속도 측정(Vercel)에 보낼 기록. 보내지 않을 기록이면 null.
 * - 공유받은 일정의 주소에는 token 이 있고, token 을 알면 누구나 일정을 본다. 이 화면의 기록은 보내지 않는다
 * - 카드 등록창에서 돌아온 주소의 인증 키 · 고객 키는 뺀다
 */
export const forAnalytics = <T extends { url: string }>(event: T): T | null =>
  isShared(event.url) ? null : { ...event, url: withoutCardKeys(event.url) };
