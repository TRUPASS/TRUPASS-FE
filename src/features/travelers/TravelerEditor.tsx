import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  createTraveler,
  deletePassport,
  updatePassport,
  updateTraveler,
  type Traveler,
} from '@/shared/api/travelers';
import { useEditTravelers } from '@/shared/api/queries/travelers';
import { session } from '@/shared/auth/session';
import { seoulDate } from '@/shared/lib/seoulDate';
import { Button } from '@/shared/ui/Button';
import { Checkbox, Radio } from '@/shared/ui/Check';
import { Field, Input } from '@/shared/ui/Field';
import { Icon } from '@/shared/ui/Icon';
import { Note, Status } from '@/shared/ui/Status';
import { countryName, countryOptions } from './countries';
import {
  BIRTH_MIN,
  NAME_KO_MAX,
  NAME_MAX,
  TRAVELER_FIELDS,
  checkPassport,
  checkTraveler,
  createBody,
  draftOf,
  emptyPassport,
  emptyTraveler,
  passportBody,
  passportLine,
  passportTouched,
  travelerFailure,
  updateBody,
  type PassportDraft,
  type TravelerDraft,
  type TravelerErrors,
  type TravelerField,
} from './form';

/** 칸마다 입력 칸의 id (에러가 난 첫 칸으로 커서를 옮긴다) */
const FIELD_ID: Record<TravelerField, string> = {
  self: 'tv-self',
  nameKo: 'tv-name-ko',
  familyName: 'tv-family',
  givenName: 'tv-given',
  birthDate: 'tv-birth',
  gender: 'tv-gender-FEMALE',
  nationality: 'tv-nation',
  'passport.number': 'tv-pp-number',
  'passport.expiresOn': 'tv-pp-expires',
  'passport.issuingCountry': 'tv-pp-country',
};

const { pinned, rest } = countryOptions();

/** 국가 고르는 칸: 자주 가는 나라 다음에 나머지를 이름 순으로 */
function CountrySelect({
  id,
  value,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (code: string) => void;
}) {
  return (
    <div className="inp">
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-describedby={`${id}-h`}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <optgroup label="자주 가는 나라">
          {pinned.map((c) => (
            <option key={c} value={c}>{`${countryName(c)} (${c})`}</option>
          ))}
        </optgroup>
        <optgroup label="전체">
          {rest.map((c) => (
            <option key={c} value={c}>{`${countryName(c)} (${c})`}</option>
          ))}
        </optgroup>
      </select>
      <Icon name="chevron--down" size={16} />
    </div>
  );
}

interface TravelerEditorProps {
  /** 고칠 여행자. 없으면 새로 등록한다 */
  traveler?: Traveler;
  /** 다른 여행자가 이미 본인인가 (안내만 한다. 저장은 서버가 가른다) */
  selfTaken: boolean;
  /** 저장했거나(saved) 그사이 지워졌다(null). 목록으로 돌아간다. changed 는 서버에 보낸 것이 있었는지다 */
  onDone: (saved: Traveler | null, changed: boolean) => void;
  onCancel: () => void;
}

/**
 * 여행자 등록 · 수정 폼. 영문 이름은 여권에 적힌 대로(영문 · 공백 · 하이픈, 서버가 대문자로 바꾼다), 생년월일은 1900-01-01 ~ 오늘(한국 날짜),
 * 성별은 여권의 성별, 국적 · 발급 국가는 두 글자 코드(기본 KR)다.
 * - 등록: 여권은 선택이다. 여권 칸을 적었으면 함께 보낸다(POST /travelers).
 * - 수정: 기본 정보와 여권을 따로 저장한다. 기본 정보가 바뀌었으면 PUT /travelers/{id}, 사용자가 여권을 새로 적었으면 PUT …/passport 만 보낸다.
 *   여권번호 전체는 다시 내려오지 않으므로 번호 칸은 비워 두고 가린 번호를 예시 글로 보인다. [여권 지우기]는 DELETE …/passport.
 * 서버가 거절하면 그 칸 아래에 서버 문구를 그대로 보인다. 여행자 · 여권 정보는 저장소나 로그에 남기지 않는다.
 */
export function TravelerEditor({ traveler, selfTaken, onDone, onCancel }: TravelerEditorProps) {
  const editing = traveler !== undefined;
  const cache = useEditTravelers();
  const [draft, setDraft] = useState<TravelerDraft>(() =>
    traveler ? draftOf(traveler) : emptyTraveler(!selfTaken),
  );
  // 발급 국가 칸의 처음 값: 등록한 여권이 있으면 그 나라, 없으면 기본값. 이 값에서 바꾸면 여권을 고친 것으로 본다
  const [initialCountry] = useState(
    () => traveler?.passport?.issuingCountry ?? emptyPassport().issuingCountry,
  );
  const [passport, setPassport] = useState<PassportDraft>(() => ({
    ...emptyPassport(),
    issuingCountry: initialCountry,
  }));
  /** 지금 서버에 있는 여권 (여권을 지우거나 바꾸면 바뀐다) */
  const [current, setCurrent] = useState(traveler?.passport ?? null);
  const [errors, setErrors] = useState<TravelerErrors>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [busy, setBusy] = useState<'save' | 'drop-passport' | null>(null);
  const [askDrop, setAskDrop] = useState(false);
  // 날짜 칸의 범위(오늘까지 · 오늘부터)는 연 때의 한국 날짜로 둔다. 확인은 저장할 때의 날짜로 다시 한다
  const [today] = useState(() => seoulDate(Date.now()));

  const change = (next: Partial<TravelerDraft>, clear: TravelerField[]) => {
    setDraft((d) => ({ ...d, ...next }));
    clearErrors(clear);
  };
  const changePassport = (next: Partial<PassportDraft>, clear: TravelerField[]) => {
    setPassport((p) => ({ ...p, ...next }));
    clearErrors(clear);
  };
  const clearErrors = (clear: TravelerField[]) =>
    setErrors((e) => {
      const left = { ...e };
      for (const key of clear) delete left[key];
      return left;
    });
  const focusFirst = (found: TravelerErrors) => {
    const first = TRAVELER_FIELDS.find((f) => found[f]);
    if (first) document.getElementById(FIELD_ID[first])?.focus();
  };

  /** 서버가 거절했다. 지워진 여행자면 목록으로 돌아간다 */
  const fail = (error: unknown, prefix = '') => {
    const failure = travelerFailure(error, prefix);
    if (failure.refresh) void cache.refresh();
    if (failure.gone) {
      onDone(null, false);
      return;
    }
    setErrors(failure.fields);
    if (failure.message) setMessage({ tone: 'warn', text: failure.message });
    // 잠금을 먼저 풀어 그린다: 잠긴 칸에는 커서를 옮길 수 없다
    flushSync(() => setBusy(null));
    focusFirst(failure.fields);
  };

  const save = async () => {
    if (busy) return;
    setMessage(null);
    const touched = passportTouched(passport, initialCountry);
    const now = seoulDate(Date.now());
    const found = {
      ...checkTraveler(draft, now),
      ...(touched ? checkPassport(passport, now) : {}),
    };
    setErrors(found);
    if (TRAVELER_FIELDS.some((f) => found[f])) {
      focusFirst(found);
      return;
    }
    const owner = session.get()?.user.userId;
    if (owner === undefined) return;
    setBusy('save');
    try {
      if (!traveler) {
        let created: Traveler;
        try {
          created = await createTraveler(createBody(draft, touched ? passport : null), owner);
        } catch (error) {
          fail(error);
          return;
        }
        await cache.put(owner, created);
        onDone(created, true);
        return;
      }
      // 수정: 바뀐 쪽만 보낸다
      let saved = traveler;
      const baseChanged =
        JSON.stringify(updateBody(draftOf(traveler))) !== JSON.stringify(updateBody(draft));
      if (baseChanged) {
        try {
          saved = await updateTraveler(traveler.travelerId, updateBody(draft), owner);
        } catch (error) {
          fail(error);
          return;
        }
        await cache.put(owner, saved);
      }
      if (touched) {
        try {
          saved = await updatePassport(traveler.travelerId, passportBody(passport), owner);
        } catch (error) {
          fail(error, 'passport.');
          if (baseChanged) {
            setMessage({
              tone: 'warn',
              text: '기본 정보는 저장했습니다. 여권 정보를 다시 확인해 주세요.',
            });
          }
          return;
        }
        await cache.put(owner, saved);
      }
      onDone(saved, baseChanged || touched);
    } finally {
      setBusy(null);
    }
  };

  const dropPassport = async () => {
    if (!traveler || busy) return;
    const owner = session.get()?.user.userId;
    if (owner === undefined) return;
    setBusy('drop-passport');
    setMessage(null);
    try {
      const saved = await deletePassport(traveler.travelerId, owner);
      await cache.put(owner, saved);
      setCurrent(saved.passport);
      setAskDrop(false);
      setMessage({ tone: 'ok', text: '여권 정보를 지웠습니다.' });
    } catch (error) {
      setAskDrop(false);
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  // 저장 · 여권 지우기 중에는 칸을 모두 잠근다: 보낸 값과 화면의 값이 달라지지 않게 한다
  const locked = busy !== null;
  const err = (f: TravelerField) => errors[f];
  const invalid = (f: TravelerField) => (errors[f] ? true : undefined);
  const section = (title: string, children: ReactNode, opt?: ReactNode) => (
    <div className="g16">
      <div className="row jb g12">
        <h3 className="t-md w6">{title}</h3>
        {opt}
      </div>
      {children}
    </div>
  );

  return (
    <form
      className="g24 tv-form"
      noValidate
      aria-busy={busy !== null}
      aria-label={editing ? '여행자 정보 수정' : '여행자 등록'}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {message && (
        <div role={message.tone === 'warn' ? 'alert' : 'status'}>
          <Note
            tone={message.tone === 'ok' ? 'g' : 'y'}
            icon={message.tone === 'ok' ? 'checkmark--outline' : 'warning--alt'}
          >
            {message.text}
          </Note>
        </div>
      )}
      {section(
        '기본 정보',
        <>
          <div className="g4">
            <Checkbox
              id={FIELD_ID.self}
              checked={draft.self}
              disabled={locked}
              aria-invalid={invalid('self')}
              aria-describedby="tv-self-h"
              onChange={(e) => change({ self: e.target.checked }, ['self'])}
            >
              회원 본인입니다
            </Checkbox>
            <span
              id="tv-self-h"
              className={err('self') ? 'hint bad' : 'hint'}
              role={err('self') ? 'alert' : undefined}
            >
              {err('self') ??
                (selfTaken && !traveler?.self
                  ? '이미 본인으로 등록한 여행자가 있습니다. 본인은 한 명만 둘 수 있습니다.'
                  : '본인은 한 명만 둘 수 있습니다.')}
            </span>
          </div>
          <Field
            label="한글 이름"
            htmlFor={FIELD_ID.nameKo}
            opt="선택 항목"
            hint="화면에 함께 보이는 이름입니다."
            error={err('nameKo')}
          >
            <Input
              id={FIELD_ID.nameKo}
              disabled={locked}
              value={draft.nameKo}
              maxLength={NAME_KO_MAX}
              autoComplete="off"
              hinted
              aria-invalid={invalid('nameKo')}
              onChange={(e) => change({ nameKo: e.target.value }, ['nameKo'])}
            />
          </Field>
          <div className="f2">
            <Field
              label="영문 성"
              htmlFor={FIELD_ID.familyName}
              hint="여권에 적힌 대로 (예: HONG)"
              error={err('familyName')}
            >
              <Input
                id={FIELD_ID.familyName}
                disabled={locked}
                value={draft.familyName}
                maxLength={NAME_MAX}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                hinted
                aria-invalid={invalid('familyName')}
                onChange={(e) => change({ familyName: e.target.value }, ['familyName'])}
              />
            </Field>
            <Field
              label="영문 이름"
              htmlFor={FIELD_ID.givenName}
              hint="여권에 적힌 대로 (예: GILDONG)"
              error={err('givenName')}
            >
              <Input
                id={FIELD_ID.givenName}
                disabled={locked}
                value={draft.givenName}
                maxLength={NAME_MAX}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                hinted
                aria-invalid={invalid('givenName')}
                onChange={(e) => change({ givenName: e.target.value }, ['givenName'])}
              />
            </Field>
          </div>
          <div className="f2">
            <Field
              label="생년월일"
              htmlFor={FIELD_ID.birthDate}
              hint="여권의 생년월일"
              error={err('birthDate')}
            >
              <Input
                id={FIELD_ID.birthDate}
                disabled={locked}
                type="date"
                min={BIRTH_MIN}
                max={today}
                value={draft.birthDate}
                hinted
                aria-invalid={invalid('birthDate')}
                onChange={(e) => change({ birthDate: e.target.value }, ['birthDate'])}
              />
            </Field>
            <Field
              label="국적"
              htmlFor={FIELD_ID.nationality}
              hint="여권의 국적"
              error={err('nationality')}
            >
              <CountrySelect
                id={FIELD_ID.nationality}
                disabled={locked}
                value={draft.nationality}
                invalid={Boolean(err('nationality'))}
                onChange={(nationality) => change({ nationality }, ['nationality'])}
              />
            </Field>
          </div>
          <Field label="성별" opt="여권의 성별" error={err('gender')}>
            <div className="radios">
              {(['FEMALE', 'MALE'] as const).map((g) => (
                <Radio
                  key={g}
                  id={`tv-gender-${g}`}
                  name="tv-gender"
                  checked={draft.gender === g}
                  disabled={locked}
                  onChange={() => change({ gender: g }, ['gender'])}
                >
                  {g === 'FEMALE' ? '여성' : '남성'}
                </Radio>
              ))}
            </div>
          </Field>
        </>,
      )}
      <div className="hr" />
      {section(
        '여권 정보',
        <>
          {editing && (
            <div className="row jb g12 wrap">
              {current ? (
                <div className="g2">
                  <Status tone="ok">여권 정보 입력됨</Status>
                  <span className="t-sm c2 num">{passportLine(current)}</span>
                </div>
              ) : (
                <Status tone="warn">여권 정보 없음</Status>
              )}
              {current &&
                (askDrop ? (
                  <div className="acts">
                    <Button
                      kind="pri"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void dropPassport()}
                    >
                      {busy === 'drop-passport' ? '지우는 중' : '여권 지우기 확인'}
                    </Button>
                    <Button
                      kind="txt n"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => setAskDrop(false)}
                    >
                      취소
                    </Button>
                  </div>
                ) : (
                  <Button
                    kind="txt n"
                    size="sm"
                    icon="trash-can"
                    disabled={busy !== null}
                    onClick={() => setAskDrop(true)}
                  >
                    여권 지우기
                  </Button>
                ))}
            </div>
          )}
          <p className="t-sm c3">
            {editing && current
              ? '여권을 바꿀 때만 새 여권번호와 만료일을 적어 주세요. 비워 두면 지금 여권을 그대로 둡니다.'
              : '해외 항공권에는 여권 정보가 필요합니다. 국내선만 이용하면 비워 두고 나중에 넣어도 됩니다.'}
          </p>
          <div className="f2">
            <Field
              label="여권번호"
              htmlFor={FIELD_ID['passport.number']}
              hint="영문 · 숫자 6~20자"
              error={err('passport.number')}
            >
              <Input
                id={FIELD_ID['passport.number']}
                disabled={locked}
                value={passport.number}
                maxLength={20}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={current ? current.numberMasked : 'M12345678'}
                hinted
                aria-invalid={invalid('passport.number')}
                onChange={(e) => changePassport({ number: e.target.value }, ['passport.number'])}
              />
            </Field>
            <Field
              label="만료일"
              htmlFor={FIELD_ID['passport.expiresOn']}
              hint="만료일 당일까지 쓸 수 있습니다."
              error={err('passport.expiresOn')}
            >
              <Input
                id={FIELD_ID['passport.expiresOn']}
                disabled={locked}
                type="date"
                min={today}
                value={passport.expiresOn}
                hinted
                aria-invalid={invalid('passport.expiresOn')}
                onChange={(e) =>
                  changePassport({ expiresOn: e.target.value }, ['passport.expiresOn'])
                }
              />
            </Field>
          </div>
          <Field
            label="발급 국가"
            htmlFor={FIELD_ID['passport.issuingCountry']}
            hint="여권을 발급한 나라"
            error={err('passport.issuingCountry')}
          >
            <CountrySelect
              id={FIELD_ID['passport.issuingCountry']}
              disabled={locked}
              value={passport.issuingCountry}
              invalid={Boolean(err('passport.issuingCountry'))}
              onChange={(issuingCountry) =>
                changePassport({ issuingCountry }, ['passport.issuingCountry'])
              }
            />
          </Field>
        </>,
      )}
      <div className="row jb g12 wrap">
        <Button kind="txt n" disabled={busy === 'save'} onClick={onCancel}>
          목록으로
        </Button>
        <Button kind="pri" type="submit" disabled={busy !== null}>
          {busy === 'save' ? '저장하는 중' : editing ? '저장' : '등록'}
        </Button>
      </div>
    </form>
  );
}
