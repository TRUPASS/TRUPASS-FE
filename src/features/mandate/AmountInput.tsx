import { Input } from '@/shared/ui/Field';
import { parseAmount } from './terms';

/** 금액 칸: 칸을 떠날 때 쉼표를 찍는다 */
export function AmountInput({
  id,
  value,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  invalid: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      id={id}
      className="num"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        const amount = parseAmount(value);
        if (amount !== null) onChange(amount.toLocaleString('ko-KR'));
      }}
      inputMode="numeric"
      autoComplete="off"
      aria-invalid={invalid}
      disabled={disabled}
      hinted
      after={<span className="c3 fn">원</span>}
    />
  );
}
