import { withoutCardKeys } from '@/features/paymentMethod/cardWindow';
import { routes } from './routes';

/** 주소에 실린 토큰만 알면 누구나 쓸 수 있는 화면: 공유받은 일정과 메일에서 자동 결제 멈추기 */
const WITH_TOKEN = [routes.shared.replace(':token', ''), routes.stopAutoPay];

/**
 * 토큰이 실릴 수 있는 화면의 주소가 들어 있는가. 라우터처럼 %XX 를 풀어 대소문자 구분 없이 본다.
 * decodeURIComponent 는 잘못된 % 가 하나만 있어도 아무것도 풀지 못해 한 글자씩 푼다
 */
function hasToken(url: string): boolean {
  const plain = url
    .replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .toLowerCase();
  return WITH_TOKEN.some((path) => plain.includes(path));
}

/**
 * 방문 통계 · 속도 측정(Vercel)에 보낼 기록. 보내지 않을 기록이면 null.
 * - 공유받은 일정과 메일에서 멈추기의 주소에는 token 이 있고, token 을 알면 누구나 일정을 보거나 자동 결제를 멈춘다. 두 화면의 기록은 보내지 않는다.
 *   멈추기 화면은 주소에서 token 을 바로 지우지만, 첫 방문 기록이 그보다 먼저 나갈 수 있다
 * - 카드 등록창에서 돌아온 주소의 인증 키 · 고객 키는 뺀다
 */
export const forAnalytics = <T extends { url: string }>(event: T): T | null =>
  hasToken(event.url) ? null : { ...event, url: withoutCardKeys(event.url) };
