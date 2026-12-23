/**
 * 토스페이먼츠 SDK 래퍼. 카드 등록창(빌링 인증)은 구현했고, 결제 요청은 아직 스텁이다.
 *
 * FE 에는 **클라이언트 키(공개 키)** 만 둔다. 시크릿 키와 빌링키 발급 · 결제 승인(confirm) 호출은 백엔드 몫이다.
 *
 * TODO: 결제 요청 흐름이 정해지면 구현한다.
 *  - `payment.requestPayment({ ..., successUrl: `${origin}/payments/success`, failUrl: `${origin}/payments/fail` })`
 *  - 금액·주문번호는 백엔드가 내려준 값을 그대로 쓴다 (FE 계산 금지).
 */
import { loadTossPayments, type TossPaymentsSDK } from '@tosspayments/tosspayments-sdk';
import { env } from './env';

let sdkPromise: Promise<TossPaymentsSDK> | null = null;

export function getTossPayments(): Promise<TossPaymentsSDK> {
  if (!env.tossClientKey) {
    return Promise.reject(new Error('VITE_TOSS_CLIENT_KEY 가 설정되지 않았습니다.'));
  }
  sdkPromise ??= loadTossPayments(env.tossClientKey).catch((error: unknown) => {
    // 실패한 결과를 남겨 두면 다시 눌러도 계속 실패한다
    sdkPromise = null;
    throw error;
  });
  return sdkPromise;
}

/**
 * 카드 등록창을 연다. PC 에서는 이 화면 위에 뜨고, 모바일에서는 토스 화면으로 이동한다.
 * 등록을 마치면 successUrl 에 authKey · customerKey 를, 실패하면 failUrl 에 code · message 를 붙여 이동한다.
 * 창을 열지 못했거나 사용자가 닫으면 토스 에러(code)를 던진다.
 * PC 의 창은 화면을 옮겨도 그대로 떠 있으므로, 화면을 떠날 때 signal 을 중단(abort)해 닫는다. 그러면 이 함수도 에러를 던진다.
 */
export async function openCardWindow(
  request: { customerKey: string; successUrl: string; failUrl: string },
  signal: AbortSignal,
): Promise<void> {
  const { customerKey, successUrl, failUrl } = request;
  const toss = await getTossPayments();
  // SDK 를 불러오는 사이 화면을 떠났으면 창을 열지 않는다
  signal.throwIfAborted();
  const payment = toss.payment({ customerKey });
  const close = async () => {
    try {
      await payment.destroy();
    } catch {
      // 이미 닫혀서 닫을 창이 없다 (NO_ACTIVE_PAYMENT_REQUEST)
    }
  };
  signal.addEventListener('abort', () => void close(), { once: true });
  await payment.requestBillingAuth({ method: 'CARD', successUrl, failUrl });
}

export function getPaymentRedirectUrls(origin: string = window.location.origin) {
  return {
    successUrl: `${origin}/payments/success`,
    failUrl: `${origin}/payments/fail`,
  };
}
