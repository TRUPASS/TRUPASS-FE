import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { DOCUMENT_OF } from '@/features/terms/documents';
import { LegalViewButton } from '@/features/terms/LegalViewButton';
import { TermsTextOutdated } from '@/features/terms/TermsTextOutdated';
import type { TermsType } from '@/shared/api/profile';
import { Button } from '@/shared/ui/Button';
import { Checkbox, OptionTile, Radio } from '@/shared/ui/Check';
import { Field, Input } from '@/shared/ui/Field';
import { Icon } from '@/shared/ui/Icon';
import { Note } from '@/shared/ui/Status';
import {
  FIELD_ID,
  GENDERS,
  INTERESTS,
  INTEREST_LABEL,
  MAX_INTERESTS,
  NICK_MAX,
  NO_TERMS,
  REQUIRED_TERMS,
  TERMS_LABEL,
  TERMS_ORDER,
  birthYears,
  checkDraft,
  firstField,
  termsName,
  type ProfileDraft,
  type ProfileErrors,
} from './form';
import { TermsLoadError } from './TermsLoadError';
import type { TermsState } from './terms';

/** 저장한 결과. 거절됐으면 칸 아래에 보여 줄 말과 폼 위에 보여 줄 말 */
export type SaveResult = {
  fields: ProfileErrors;
  message: string | null;
  /** 화면에 보인 약관이 그사이 바뀌었다: 체크를 풀어 새 판에 다시 동의하게 한다 */
  termsChanged?: boolean;
} | null;

interface ProfileFormProps {
  /** 로그인한 Google 계정의 이메일 (고칠 수 없다) */
  email: string;
  /** 처음 채워 둘 값 */
  initial: ProfileDraft;
  /** 올해 (출생 연도의 끝) */
  thisYear: number;
  /** 약관 칸을 둔다(회원 정보 입력). 설정의 회원 정보 수정에는 없다(마케팅 수신은 따로 바꾼다) */
  withTerms: boolean;
  /** 약관마다 지금 판 (GET /terms). 받기 전이거나 로그인 없이 볼 때는 비어 있다 */
  termsVersion?: Partial<Record<TermsType, string>>;
  /** 약관 판을 보여 줄 수 있는가. ready 가 아니면 약관을 체크할 수 없다 */
  termsState?: TermsState;
  /** 이 화면에 있는 글의 판이 서버의 지금 판과 달라 동의를 받지 않는 약관 */
  termsOutdated?: readonly TermsType[];
  /** 약관 판을 다시 받는다 (termsState 가 error 일 때) */
  onRetryTerms?: () => void;
  /** 확인을 통과한 값으로 저장한다. 거절됐으면 그 이유를 돌려준다 */
  onSave: (draft: ProfileDraft) => Promise<SaveResult>;
  submitLabel: string;
  busyLabel: string;
  /** 버튼 왼쪽의 안내 (데스크톱에서만 보인다) */
  footnote?: ReactNode;
  /** 버튼 옆에 더 둘 것 (취소 등) */
  extra?: ReactNode;
  /** 다른 저장이 끝나기를 기다리는 중이라 [저장]을 잠근다 (설정의 마케팅 수신 저장) */
  locked?: boolean;
}

/**
 * 회원 정보 폼. 입력 순서: 이메일(확인) → 닉네임 → 출생 연도 → 성별(선택) → 여행 관심사 → 약관(회원 정보 입력에만).
 * 칸은 전부 실제 input · select · checkbox · radio 다. 보내기 전에 백엔드와 같은 규칙으로 확인하고, 서버가 거절하면
 * 그 칸 아래에 서버 문구를 그대로 보여 준다. 고치는 대로 그 칸의 에러를 지운다.
 * 저장하는 동안에는 칸을 모두 잠근다: 보낸 값과 화면의 값이 달라지지 않게 한다.
 */
export function ProfileForm({
  email,
  initial,
  thisYear,
  withTerms,
  termsVersion = {},
  termsState = 'ready',
  termsOutdated = [],
  onRetryTerms,
  onSave,
  submitLabel,
  busyLabel,
  footnote,
  extra,
  locked = false,
}: ProfileFormProps) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = draft.interests.length >= MAX_INTERESTS;
  const termsError =
    errors['agreements.termsOfService'] ??
    errors['agreements.privacyCollection'] ??
    errors.agreements;

  const change = (next: Partial<ProfileDraft>, clear: (keyof ProfileErrors)[]) => {
    setDraft((d) => ({ ...d, ...next }));
    setErrors((e) => {
      const left = { ...e };
      for (const key of clear) delete left[key];
      return left;
    });
  };
  const setTerms = (terms: Partial<ProfileDraft['terms']>) =>
    change({ terms: { ...draft.terms, ...terms } }, [
      'agreements',
      'agreements.termsOfService',
      'agreements.privacyCollection',
    ]);

  const focus = (found: ProfileErrors) => {
    const first = firstField(found);
    if (first) document.getElementById(FIELD_ID[first])?.focus();
  };

  const submit = async () => {
    if (busy || locked) return;
    setMessage(null);
    const found = checkDraft(draft, thisYear, { checkTerms: withTerms });
    setErrors(found);
    if (firstField(found)) {
      focus(found);
      return;
    }
    setBusy(true);
    let failed: SaveResult;
    try {
      failed = await onSave(draft);
    } finally {
      // 잠금을 먼저 풀어 그린다: 잠긴 칸에는 커서를 옮길 수 없다
      flushSync(() => setBusy(false));
    }
    if (failed) {
      setErrors(failed.fields);
      setMessage(failed.message);
      if (failed.termsChanged) setDraft((d) => ({ ...d, terms: { ...NO_TERMS } }));
      focus(failed.fields);
    }
  };

  return (
    <form
      className="pnl su-form"
      noValidate
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="pnl-b g24">
        {message && (
          <div role="alert">
            <Note tone="y" icon="warning--alt">
              {message}
            </Note>
          </div>
        )}
        <Field label="이메일" htmlFor="su-mail" hint="영수증과 예약 확정서가 이 주소로 발송됩니다.">
          <Input
            id="su-mail"
            type="email"
            value={email}
            readOnly
            hinted
            after={<span className="t-xs c3 fn">Google 계정</span>}
          />
        </Field>
        <div className="f2">
          <Field
            label="닉네임"
            htmlFor="su-nick"
            hint="2~12자. 화면과 알림에 표시됩니다."
            error={errors.nickname}
          >
            <Input
              id="su-nick"
              value={draft.nickname}
              required
              maxLength={NICK_MAX}
              autoComplete="nickname"
              disabled={busy}
              hinted
              aria-invalid={errors.nickname ? true : undefined}
              onChange={(e) => change({ nickname: e.target.value }, ['nickname'])}
              after={
                <span className="t-xs c3 fn num">{`${draft.nickname.length} / ${NICK_MAX}`}</span>
              }
            />
          </Field>
          <Field
            label="출생 연도"
            htmlFor="su-birth"
            hint="연령대에 맞는 추천에 사용합니다."
            error={errors.birthYear}
          >
            <div className="inp">
              <select
                id="su-birth"
                required
                disabled={busy}
                value={draft.birthYear ?? ''}
                aria-describedby="su-birth-h"
                aria-invalid={errors.birthYear ? true : undefined}
                onChange={(e) =>
                  change({ birthYear: e.target.value ? Number(e.target.value) : null }, [
                    'birthYear',
                  ])
                }
              >
                <option value="">선택해 주세요</option>
                {birthYears(thisYear).map((y) => (
                  <option key={y} value={y}>{`${y}년`}</option>
                ))}
              </select>
              <Icon name="chevron--down" size={16} />
            </div>
          </Field>
        </div>
        <Field label="성별" opt="선택 항목" error={errors.gender}>
          <div className="radios">
            {GENDERS.map((g) => (
              <Radio
                key={g.label}
                id={`su-gender-${g.value ?? 'NONE'}`}
                name="gender"
                checked={draft.gender === g.value}
                disabled={busy}
                onChange={() => change({ gender: g.value }, ['gender'])}
              >
                {g.label}
              </Radio>
            ))}
          </div>
        </Field>
        <Field
          label="여행 관심사"
          opt={`최대 ${MAX_INTERESTS}개`}
          hint="추천 장소와 활동을 고르는 기준이 됩니다. 설정에서 언제든 바꿀 수 있습니다."
          error={errors.interests}
        >
          <div className="tiles t3">
            {INTERESTS.map((value) => {
              const on = draft.interests.includes(value);
              return (
                <OptionTile
                  key={value}
                  id={`su-int-${value}`}
                  checked={on}
                  // 정한 개수만큼 고르면 나머지 칸을 잠근다 (하나를 풀면 다시 열린다)
                  disabled={busy || (!on && full)}
                  onChange={(e) =>
                    change(
                      {
                        interests: e.target.checked
                          ? [...draft.interests, value]
                          : draft.interests.filter((x) => x !== value),
                      },
                      ['interests'],
                    )
                  }
                >
                  {INTEREST_LABEL[value]}
                </OptionTile>
              );
            })}
          </div>
        </Field>
      </div>
      {withTerms && (
        <>
          <div className="hr" />
          <div className="pnl-b g10">
            <Checkbox
              textClassName="w6"
              checked={TERMS_ORDER.every((t) => draft.terms[t])}
              disabled={busy || termsState !== 'ready' || termsOutdated.length > 0}
              onChange={(e) =>
                setTerms({
                  TERMS_OF_SERVICE: e.target.checked,
                  PRIVACY_COLLECTION: e.target.checked,
                  MARKETING: e.target.checked,
                })
              }
            >
              약관 전체 동의
            </Checkbox>
            <div className="hr" />
            {TERMS_ORDER.map((type) => (
              <div key={type} className="term">
                <Checkbox
                  id={`su-terms-${type}`}
                  checked={draft.terms[type]}
                  required={REQUIRED_TERMS.includes(type)}
                  disabled={busy || termsState !== 'ready' || termsOutdated.includes(type)}
                  onChange={(e) => setTerms({ [type]: e.target.checked })}
                >
                  {TERMS_LABEL[type]}
                </Checkbox>
                <div className="row g10">
                  {termsVersion[type] && (
                    <span className="t-xs c3 num" title="약관 판">
                      {termsVersion[type]}
                    </span>
                  )}
                  <LegalViewButton name={DOCUMENT_OF[type]} label={termsName(type)} />
                </div>
              </div>
            ))}
            {termsState === 'error' && onRetryTerms && <TermsLoadError onRetry={onRetryTerms} />}
            {termsOutdated.length > 0 && (
              <TermsTextOutdated names={termsOutdated.map(termsName)} losesInput />
            )}
            {termsError && (
              <span className="hint bad" role="alert">
                {termsError}
              </span>
            )}
          </div>
        </>
      )}
      <div className="pnl-f">
        {footnote ? <span className="t-sm c3 dt-only">{footnote}</span> : <span />}
        <div className="acts">
          {extra}
          <Button kind="pri" size="lg" type="submit" disabled={busy || locked}>
            {busy ? busyLabel : submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
