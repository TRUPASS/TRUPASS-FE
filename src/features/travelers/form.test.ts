import { ApiError } from '@/shared/api/client';
import { COUNTRY_CODES, countryName, isCountryCode } from './countries';
import {
  SELF_TAKEN,
  checkPassport,
  checkTraveler,
  createBody,
  emptyPassport,
  normalizeEnglishName,
  passportTouched,
  travelerFailure,
  updateBody,
  type TravelerDraft,
} from './form';

const TODAY = '2026-12-21';
const draft = (change: Partial<TravelerDraft> = {}): TravelerDraft => ({
  self: true,
  nameKo: '홍길동',
  familyName: 'hong',
  givenName: 'gil  dong',
  birthDate: '1994-03-22',
  gender: 'FEMALE',
  nationality: 'kr',
  ...change,
});
const failure = (status: number, code: string, result?: Record<string, string>) =>
  new ApiError(status, {
    isSuccess: false,
    code,
    message: '서버 문구',
    ...(result ? { result } : {}),
  });

describe('국가 코드', () => {
  it('백엔드(JDK Locale.getISOCountries)와 같은 249개이고, 없는 코드는 받지 않는다', () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(isCountryCode('kr')).toBe(true);
    expect(isCountryCode('ZZ')).toBe(false);
    expect(countryName('KR')).toBe('대한민국');
  });
});

describe('여행자 폼의 검사 (백엔드와 같은 규칙 · 문구)', () => {
  it('영문 이름은 백엔드처럼 공백을 줄이고 대문자로 바꾼다', () => {
    expect(normalizeEnglishName('  gil   dong ')).toBe('GIL DONG');
  });

  it('기본 정보: 영문 · 공백 · 하이픈만, 생년월일은 1900-01-01 ~ 오늘, 성별 · 국적은 필수', () => {
    expect(checkTraveler(draft(), TODAY)).toEqual({});
    expect(checkTraveler(draft({ familyName: 'Hong1', givenName: '' }), TODAY)).toEqual({
      familyName: '영문 성은 여권에 적힌 대로 영문 · 공백 · 하이픈으로 입력해 주세요.',
      givenName: '영문 이름을 입력해 주세요.',
    });
    expect(checkTraveler(draft({ givenName: 'A'.repeat(41) }), TODAY).givenName).toBe(
      '영문 이름은 40자 이하로 입력해 주세요.',
    );
    expect(checkTraveler(draft({ nameKo: '가'.repeat(21) }), TODAY).nameKo).toBe(
      '한글 이름은 20자 이하로 입력해 주세요.',
    );
    expect(checkTraveler(draft({ birthDate: '2026-12-22' }), TODAY).birthDate).toBe(
      '생년월일이 올바르지 않습니다.',
    );
    expect(checkTraveler(draft({ birthDate: TODAY }), TODAY)).toEqual({});
    expect(checkTraveler(draft({ gender: null, nationality: 'ZZ' }), TODAY)).toEqual({
      gender: '성별을 골라 주세요.',
      nationality: '국가는 두 글자 국가 코드로 보내 주세요(예: KR).',
    });
  });

  it('여권: 영문 · 숫자 6~20자, 만료일 당일까지 유효, 발급 국가는 두 글자 코드', () => {
    const passport = { number: 'm1234567', expiresOn: TODAY, issuingCountry: 'KR' };
    expect(checkPassport(passport, TODAY)).toEqual({});
    expect(checkPassport({ ...passport, number: 'M12-34' }, TODAY)).toEqual({
      'passport.number': '여권번호는 영문 · 숫자 6~20자로 입력해 주세요.',
    });
    expect(checkPassport({ ...passport, expiresOn: '2026-12-20' }, TODAY)).toEqual({
      'passport.expiresOn': '유효기간이 지난 여권입니다.',
    });
    expect(checkPassport(emptyPassport(), TODAY)).toEqual({
      'passport.number': '여권번호를 입력해 주세요.',
      'passport.expiresOn': '여권 만료일을 입력해 주세요.',
    });
  });

  it('여권은 번호나 만료일을 적었을 때만 함께 보낸다. 한글 이름을 비우면 null 이다', () => {
    expect(passportTouched(emptyPassport())).toBe(false);
    expect(createBody(draft({ nameKo: ' ' }), null)).toEqual({
      self: true,
      nameKo: null,
      familyName: 'HONG',
      givenName: 'GIL DONG',
      birthDate: '1994-03-22',
      gender: 'FEMALE',
      nationality: 'KR',
    });
    const withPassport = createBody(draft(), {
      number: ' m1234567 ',
      expiresOn: '2032-05-31',
      issuingCountry: 'jp',
    });
    expect(withPassport.passport).toEqual({
      number: 'M1234567',
      expiresOn: '2032-05-31',
      issuingCountry: 'JP',
    });
    // 수정 본문에는 여권이 없다
    expect(updateBody(draft())).not.toHaveProperty('passport');
  });
});

describe('저장이 거절됐을 때 (travelerFailure)', () => {
  it('칸 오류(COMMON400_1)는 서버 문구를 칸 경로 그대로 둔다. 여권만 보낼 때는 키에 passport. 를 붙인다', () => {
    expect(
      travelerFailure(failure(400, 'COMMON400_1', { 'passport.number': '여권번호 문구' })).fields,
    ).toEqual({ 'passport.number': '여권번호 문구' });
    expect(
      travelerFailure(failure(400, 'COMMON400_1', { number: '여권번호 문구' }), 'passport.').fields,
    ).toEqual({ 'passport.number': '여권번호 문구' });
  });

  it('범위 오류는 생년월일 · 만료일 칸에, 본인 중복은 본인 칸에 안내와 함께 둔다', () => {
    expect(travelerFailure(failure(400, 'TRAVELER400_1')).fields).toEqual({
      birthDate: '서버 문구',
    });
    expect(travelerFailure(failure(400, 'TRAVELER400_2')).fields).toEqual({
      'passport.expiresOn': '서버 문구',
    });
    expect(travelerFailure(failure(409, 'TRAVELER409_1')).fields).toEqual({ self: SELF_TAKEN });
  });

  it('없거나 남의 여행자(TRAVELER404_1) · 인원 초과(TRAVELER409_2)는 목록을 다시 불러온다', () => {
    expect(travelerFailure(failure(404, 'TRAVELER404_1'))).toMatchObject({
      refresh: true,
      gone: true,
    });
    expect(travelerFailure(failure(409, 'TRAVELER409_2'))).toMatchObject({
      refresh: true,
      gone: false,
      message: '서버 문구',
    });
  });
});
