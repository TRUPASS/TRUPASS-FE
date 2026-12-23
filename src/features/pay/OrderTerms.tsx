import { Checkbox } from '@/shared/ui/Check';
import type { OrderAgreements } from './agreements';

/** 결제 전에 확인하는 규정과 개인정보 제공 동의. 끈 채로 시작하고, 셋 다 직접 체크해야 금액을 확인할 수 있다 */
export function OrderTerms({
  value,
  onChange,
  sellers,
  disabled,
}: {
  value: OrderAgreements;
  onChange: (value: OrderAgreements) => void;
  /** 개인정보를 받는 곳 (항공사 · 숙소). 아직 모르면 비운다 */
  sellers: string[];
  disabled?: boolean;
}) {
  const box = (key: keyof OrderAgreements) => ({
    checked: value[key],
    disabled,
    onChange: (e: { target: { checked: boolean } }) =>
      onChange({ ...value, [key]: e.target.checked }),
  });
  return (
    <section className="pnl" aria-label="규정 확인과 동의">
      <div className="pnl-b g10">
        <Checkbox {...box('flightRules')}>
          항공 운임 규정과 취소 · 환불 규정을 확인했습니다.
        </Checkbox>
        <Checkbox {...box('stayRules')}>숙소 취소 규정을 확인했습니다.</Checkbox>
        <Checkbox className="top" {...box('personalInfo')}>
          {`예약에 필요한 개인정보를 ${sellers.join(', ') || '항공사와 숙소'}에 제공하는 데 동의합니다.`}
        </Checkbox>
      </div>
    </section>
  );
}
