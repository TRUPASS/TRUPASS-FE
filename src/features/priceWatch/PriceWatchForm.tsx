import { AmountInput } from '@/features/mandate/AmountInput';
import { CardAndLimits } from '@/features/autoPay/CardAndLimits';
import { TravelersField } from '@/features/autoPay/TravelersField';
import { WaitField } from '@/features/autoPay/WaitField';
import type { TravelerSelection } from '@/features/pay/usePickTravelers';
import type { useMyMandate } from '@/shared/api/queries/mandates';
import { formatKrw } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Checkbox, RadioTile } from '@/shared/ui/Check';
import { Field, Input, Select } from '@/shared/ui/Field';
import { Note } from '@/shared/ui/Status';
import {
  FIELD_ID,
  hourOptions,
  INTERVALS,
  needsNight,
  type WatchDraft,
  type WatchErrors,
} from './terms';
import type { SigningStep } from './usePriceWatchSigning';

const INTERVAL_LABEL = { 12: ['12시간마다', '하루 두 번'], 24: ['24시간마다', '하루 한 번'] };

function Bad({ id, text }: { id?: string; text?: string }) {
  return text ? (
    <span className="hint bad" id={id}>
      {text}
    </span>
  ) : null;
}

/** 조건부 자동 결제의 조건을 정하는 칸들. 서명할 내용을 확인하는 동안에는 고칠 수 없다 */
export function PriceWatchForm({
  draft,
  onChange,
  errors,
  total,
  range,
  selection,
  mandate,
  step,
  onSubmit,
  onEdit,
}: {
  draft: WatchDraft;
  onChange: (changes: Partial<WatchDraft>) => void;
  errors: WatchErrors;
  /** 지금 고른 조합의 합계 */
  total: number;
  range: { min: string; max: string };
  selection: TravelerSelection;
  mandate: ReturnType<typeof useMyMandate>;
  step: SigningStep;
  onSubmit: () => void;
  onEdit: () => void;
}) {
  const locked = step !== 'edit';
  const hours = hourOptions(draft.interval);
  const need = selection.need ?? 0;
  return (
    <form
      className="pnl two-m su-form"
      aria-label="조건"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        // 이 폼 안에서 연 여행자 창의 [저장]도 여기까지 올라온다
        if (e.target === e.currentTarget) onSubmit();
      }}
    >
      <fieldset className="pnl-b g24" disabled={locked}>
        <div className="f2">
          <Field
            label="목표가"
            htmlFor={FIELD_ID.target}
            hint={`항공 + 숙소 합계. 지금 합계 ${formatKrw(total)}보다 낮게 적어 주세요.`}
            error={errors.target}
          >
            <AmountInput
              id={FIELD_ID.target}
              value={draft.target}
              invalid={errors.target !== undefined}
              onChange={(target) => onChange({ target })}
            />
          </Field>
          <Field
            label="기한"
            htmlFor={FIELD_ID.deadline}
            hint="내일부터 30일 안, 출발 전날까지. 이날까지 찾습니다."
            error={errors.deadline}
          >
            <Input
              id={FIELD_ID.deadline}
              className="num"
              type="date"
              min={range.min}
              max={range.max}
              value={draft.deadline}
              onChange={(e) => onChange({ deadline: e.target.value })}
              aria-invalid={errors.deadline !== undefined}
              hinted
            />
          </Field>
        </div>
        <Field label="다시 검색하는 간격">
          <div className="tiles t2">
            {INTERVALS.map((interval) => (
              <RadioTile
                key={interval}
                name="pw-interval"
                checked={draft.interval === interval}
                onChange={() =>
                  onChange({ interval, hour: draft.hour % interval, nightAgreed: false })
                }
              >
                {INTERVAL_LABEL[interval][0]}
                <span className="t-xs c3">{INTERVAL_LABEL[interval][1]}</span>
              </RadioTile>
            ))}
          </div>
        </Field>
        <div className="f2">
          <Field
            label="검색 시간대"
            htmlFor="pw-hour"
            hint="한국 시간. 정확한 분은 서명할 내용에서 확인합니다."
          >
            <Select
              id="pw-hour"
              hinted
              options={hours}
              value={hours[draft.hour]}
              onChange={(e) =>
                onChange({ hour: hours.indexOf(e.target.value), nightAgreed: false })
              }
            />
          </Field>
          <WaitField
            id="pw-wait"
            value={draft.waitMinutes}
            onChange={(waitMinutes) => onChange({ waitMinutes })}
          />
        </div>
        {needsNight(draft) && (
          <div className="g12">
            <div role="status">
              <Note tone="y" icon="warning--alt">
                밤(23시~8시)에 검색하는 시간대입니다. 자는 동안 결제될 수 있습니다.
              </Note>
            </div>
            <div className="g4">
              <Checkbox
                id={FIELD_ID.night}
                checked={draft.nightAgreed}
                aria-describedby={errors.night ? 'pw-night-h' : undefined}
                onChange={(e) => onChange({ nightAgreed: e.target.checked })}
              >
                밤에도 결제하는 데 동의합니다.
              </Checkbox>
              <Bad id="pw-night-h" text={errors.night} />
            </div>
          </div>
        )}
        <div className="g8" id={FIELD_ID.travelers} tabIndex={-1}>
          <TravelersField
            travelers={selection.query}
            picked={selection.picked}
            need={need}
            guide={`검색한 인원(성인 ${need}명)만큼 골라 주세요.`}
            busy={locked}
            count={`${selection.ids.length} / ${need}명 고름`}
            onChoose={selection.choose}
          />
          <Bad text={errors.travelers} />
        </div>
        <CardAndLimits mandate={mandate} />
        <div className="g4">
          <Checkbox
            id={FIELD_ID.agreed}
            className="top"
            checked={draft.agreed}
            aria-describedby={errors.agreed ? 'pw-agreed-h' : undefined}
            onChange={(e) => onChange({ agreed: e.target.checked })}
          >
            예약에 필요한 여행자 정보를 항공사와 숙소에 제공하는 데 동의합니다.
          </Checkbox>
          <Bad id="pw-agreed-h" text={errors.agreed} />
        </div>
      </fieldset>
      {/* key 로 두 줄을 서로 다른 요소로 둔다. 같은 버튼을 다시 쓰면 [조건 고치기]를 누르는 사이 제출된다 */}
      {step === 'edit' || step === 'preparing' ? (
        <div className="pnl-f" key="edit">
          <span className="t-sm c2">다음 단계에서 조건을 확인하고 패스키로 서명합니다.</span>
          <Button kind="pri" type="submit" disabled={locked}>
            {step === 'preparing' ? '조건 확인 중' : '조건 확인'}
          </Button>
        </div>
      ) : (
        <div className="pnl-f stack" key="review">
          <span className="t-sm c2">서명할 내용을 확인하고 서명해 주세요.</span>
          <Button icon="edit" disabled={step !== 'review'} onClick={onEdit}>
            조건 고치기
          </Button>
        </div>
      )}
    </form>
  );
}
