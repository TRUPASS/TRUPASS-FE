import { useEffect, useRef, useState } from 'react';
import { routes } from '@/app/routes';
import { TestPaymentNote } from '@/features/autoPay/TestPaymentNote';
import { APPROVAL_LABEL, dotted, ITEM_LABEL, TERM_LABEL } from '@/features/mandate/labels';
import {
  FIELD_ID,
  parseAmount,
  validUntilOf,
  type MandateDraft,
  type MandateFieldErrors,
} from '@/features/mandate/terms';
import { cardFacts, cardName } from '@/features/paymentMethod/card';
import type { MandateApprovalMode, MandateTermType } from '@/shared/api/mandate';
import type { PaymentMethod } from '@/shared/api/paymentMethod';
import { lastDayOfTerm } from '@/shared/lib/seoulDate';
import { Button } from '@/shared/ui/Button';
import { OptionTile, Radio } from '@/shared/ui/Check';
import { Field, Input } from '@/shared/ui/Field';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';

const TERMS: MandateTermType[] = ['SIX_MONTHS', 'ONE_YEAR', 'CUSTOM'];
const MODES: MandateApprovalMode[] = ['PASSKEY_EVERY_PAYMENT', 'AUTO_WITHIN_LIMIT'];
const MODES_WITH_AUTO: MandateApprovalMode[] = [...MODES, 'AUTO_AFTER_NOTICE'];

interface MandateFormProps {
  draft: MandateDraft;
  onChange: (changes: Partial<MandateDraft>) => void;
  /** 고를 수 있는 카드 (한 장 이상) */
  cards: PaymentMethod[];
  errors: MandateFieldErrors;
  /** 오늘 (한국 날짜 'YYYY-MM-DD') */
  today: string;
  /** 1회 한도 칸의 도움말 */
  perHint: string;
  /** edit(입력 중) · preparing(서명할 내용을 만드는 중) · review(서명할 내용을 확인하는 중. 고칠 수 없다) · signing(서명하고 등록하는 중) */
  step: 'edit' | 'preparing' | 'review' | 'signing';
  submitLabel: string;
  /** 서버가 자동 결제를 이 회원에게 열었다. 아니면 자동 결제 승인 방식을 보여 주지 않는다 */
  autoPaymentOpen: boolean;
  /** 제출할 수 없다 (패스키가 없거나 쓸 수 없다) */
  blocked: boolean;
  /** 서명할 내용을 만들지 못했거나 결제 권한을 등록하지 못한 이유 */
  failure: string | null;
  onSubmit: () => void;
  /** 확인을 멈추고 다시 고친다 */
  onEdit: () => void;
}

/** 금액 칸: 칸을 떠날 때 쉼표를 찍는다 */
function AmountInput({
  id,
  value,
  invalid,
  onChange,
}: {
  id: string;
  value: string;
  invalid: boolean;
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
      hinted
      after={<span className="c3 fn">원</span>}
    />
  );
}

/** 결제수단: 고른 카드를 보여 주고, [변경]을 누르면 다른 카드를 고른다 */
function CardField({
  cards,
  selectedId,
  locked,
  onPick,
}: {
  cards: PaymentMethod[];
  selectedId: number | null;
  locked: boolean;
  onPick: (paymentMethodId: number) => void;
}) {
  const [picking, setPicking] = useState(false);
  const selected = cards.find((c) => c.paymentMethodId === selectedId);
  if (selected && (!picking || locked)) {
    return (
      <div className="cardrow jb">
        <div className="row g12">
          <Icon name="purchase" size={20} className="c2" />
          <div className="g2">
            <span className="t-md w5 num">{cardName(selected)}</span>
            <span className="t-xs c3 num">{cardFacts(selected).join(', ')}</span>
          </div>
        </div>
        {!locked && (
          <Button
            id={FIELD_ID.paymentMethodId}
            kind="txt"
            size="sm"
            aria-label="결제수단 변경"
            onClick={() => setPicking(true)}
          >
            변경
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="g12">
      <div className="rlist">
        {cards.map((card, i) => (
          <Radio
            key={card.paymentMethodId}
            id={i === 0 ? FIELD_ID.paymentMethodId : undefined}
            name="card"
            autoFocus={card.paymentMethodId === selectedId}
            checked={card.paymentMethodId === selectedId}
            onChange={() => onPick(card.paymentMethodId)}
          >
            <span className="num">{`${cardName(card)} (${cardFacts(card).join(', ')})`}</span>
          </Radio>
        ))}
      </div>
      <div className="row">
        <Button to={routes.paymentMethods} size="sm" icon="wallet">
          결제수단 관리
        </Button>
      </div>
    </div>
  );
}

/** 결제 권한 등록 폼: 결제수단, 1회 · 월 누적 한도, 허용 항목, 유효기간, 결제 승인 방식 */
export function MandateForm({
  draft,
  onChange,
  cards,
  errors,
  today,
  perHint,
  step,
  submitLabel,
  autoPaymentOpen,
  blocked,
  failure,
  onSubmit,
  onEdit,
}: MandateFormProps) {
  const locked = step !== 'edit';
  const until = validUntilOf(draft, today);
  const yearEnd = lastDayOfTerm(today, 12);
  // 실패를 알릴 때 그 자리로 간다. 모바일에서는 서명 버튼이 폼 아래에 있어 그대로 두면 보이지 않는다
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure) alert.current?.focus();
  }, [failure]);

  return (
    <form
      className="pnl two-m su-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!locked && !blocked) onSubmit();
      }}
    >
      <fieldset className="pnl-b g24" disabled={locked}>
        <Field
          label="결제수단"
          hint="권한에 묶인 결제수단으로만 결제됩니다."
          error={errors.paymentMethodId}
        >
          <CardField
            cards={cards}
            selectedId={draft.paymentMethodId}
            locked={locked}
            onPick={(paymentMethodId) => onChange({ paymentMethodId })}
          />
        </Field>
        <div className="f2">
          <Field
            label="1회 결제 한도"
            htmlFor={FIELD_ID.perPaymentLimit}
            hint={perHint}
            error={errors.perPaymentLimit}
          >
            <AmountInput
              id={FIELD_ID.perPaymentLimit}
              value={draft.perPaymentLimit}
              invalid={!!errors.perPaymentLimit}
              onChange={(perPaymentLimit) => onChange({ perPaymentLimit })}
            />
          </Field>
          <Field
            label="월 누적 한도"
            htmlFor={FIELD_ID.monthlyLimit}
            hint="매월 1일에 누적 금액이 초기화됩니다."
            error={errors.monthlyLimit}
          >
            <AmountInput
              id={FIELD_ID.monthlyLimit}
              value={draft.monthlyLimit}
              invalid={!!errors.monthlyLimit}
              onChange={(monthlyLimit) => onChange({ monthlyLimit })}
            />
          </Field>
        </div>
        <Field
          label="허용 항목"
          hint="선택하지 않은 항목은 조합에 들어 있어도 결제되지 않습니다."
          error={errors.allowedItems}
        >
          <div className="tiles t3">
            <OptionTile
              id={FIELD_ID.allowedItems}
              checked={draft.allowFlight}
              onChange={(e) => onChange({ allowFlight: e.target.checked })}
            >
              {ITEM_LABEL.FLIGHT}
            </OptionTile>
            <OptionTile
              checked={draft.allowStay}
              onChange={(e) => onChange({ allowStay: e.target.checked })}
            >
              {ITEM_LABEL.STAY}
            </OptionTile>
            <OptionTile
              checked={draft.allowExperience}
              onChange={(e) => onChange({ allowExperience: e.target.checked })}
            >
              {ITEM_LABEL.EXPERIENCE}
            </OptionTile>
          </div>
        </Field>
        <Field
          label="유효기간"
          hint={
            until
              ? `${dotted(today)} ~ ${dotted(until)}`
              : `${dotted(yearEnd)}까지 정할 수 있습니다.`
          }
          error={errors.validUntil}
        >
          <div className="radios">
            {TERMS.map((termType) => (
              <Radio
                key={termType}
                name="term"
                checked={draft.termType === termType}
                onChange={() => onChange({ termType })}
              >
                {TERM_LABEL[termType]}
              </Radio>
            ))}
          </div>
          {draft.termType === 'CUSTOM' && (
            <Input
              id={FIELD_ID.validUntil}
              type="date"
              className="num"
              aria-label="유효기간이 끝나는 날짜"
              aria-invalid={!!errors.validUntil}
              min={today}
              max={yearEnd}
              value={draft.validUntil}
              onChange={(e) => onChange({ validUntil: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="결제 승인 방식"
          hint="본인 확인 없이 진행하도록 바꾸면 [이 조합으로 결제]를 누르는 즉시 결제됩니다."
        >
          <div className="rlist">
            {(autoPaymentOpen ? MODES_WITH_AUTO : MODES).map((approvalMode) => (
              <Radio
                key={approvalMode}
                name="approve"
                checked={draft.approvalMode === approvalMode}
                onChange={() => onChange({ approvalMode })}
              >
                {APPROVAL_LABEL[approvalMode]}
              </Radio>
            ))}
          </div>
          {autoPaymentOpen && (
            <div className="g8" role="status">
              {draft.approvalMode === 'AUTO_AFTER_NOTICE' && (
                <>
                  <Note tone="y" icon="warning--alt">
                    <strong>버튼을 누르지 않아도 등록한 카드로 결제됩니다.</strong> 검색할 때 자동
                    결제를 켠 경우에만 그렇고, 조합 안내 메일을 보낸 뒤 3~7분(검색할 때 고릅니다)
                    안에 화면이나 메일에서 멈출 수 있습니다. 항공권과 숙소를 모두 허용해야 합니다.
                    이 권한으로 직접 결제할 때는 패스키로 본인을 확인합니다.
                  </Note>
                  <TestPaymentNote />
                </>
              )}
            </div>
          )}
        </Field>
        {failure && (
          <div role="alert" ref={alert} tabIndex={-1}>
            <Note tone="y" icon="warning--alt">
              {failure}
            </Note>
          </div>
        )}
      </fieldset>
      {/* key 로 두 줄을 서로 다른 요소로 둔다. 같은 버튼을 다시 쓰면 [내용 수정]을 누르는 사이 제출 버튼으로 바뀌어 폼이 제출된다 */}
      {step === 'review' || step === 'signing' ? (
        <div className="pnl-f stack" key="review">
          <span className="t-sm c2">서명할 내용을 확인하고 서명해 주세요.</span>
          <Button icon="edit" disabled={step === 'signing'} onClick={onEdit}>
            내용 수정
          </Button>
        </div>
      ) : (
        <div className="pnl-f" key="edit">
          <span className="t-sm c3 dt-only">
            서명에는 이 기기의 패스키(지문 · 얼굴 인식)를 사용합니다.
          </span>
          <Button kind="pri" size="lg" type="submit" disabled={blocked || locked}>
            {step === 'preparing' ? '서명할 내용 준비 중' : submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}
