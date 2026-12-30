import { Field, Select } from '@/shared/ui/Field';

/** 안내 메일을 보낸 뒤 결제하기까지 기다리는 시간 (분). 계약: 3~7 */
const WAIT_MINUTES = [3, 4, 5, 6, 7] as const;
export const DEFAULT_WAIT = 3;

const label = (minutes: number) => `${minutes}분`;

/** [결제 전 대기]: 이 시간 동안 화면이나 메일에서 멈출 수 있다 */
export function WaitField({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: number;
  disabled?: boolean;
  onChange: (minutes: number) => void;
}) {
  return (
    <Field
      label="결제 전 대기"
      htmlFor={id}
      hint="조합 안내 메일을 보낸 뒤 멈출 수 있는 시간. 3~7분"
    >
      <Select
        id={id}
        hinted
        options={WAIT_MINUTES.map(label)}
        value={label(value)}
        disabled={disabled}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
      />
    </Field>
  );
}
