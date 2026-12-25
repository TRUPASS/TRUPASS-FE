import { StopByMailScreen } from '@/features/autoPay/StopByMailScreen';

/** 메일에서 자동 결제 멈추기 (/auto-payment/stop#token=…). 주소는 메일에 들어 있어 바꿀 수 없다 */
export function StopByMailPage() {
  return <StopByMailScreen />;
}
