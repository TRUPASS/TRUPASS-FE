import { ApiError } from '@/shared/api/client';
import {
  birthYears,
  checkDraft,
  emptyDraft,
  initialNickname,
  saveFailure,
  toProfileBody,
  type ProfileDraft,
} from './form';

const filled = (change: Partial<ProfileDraft> = {}): ProfileDraft => ({
  nickname: '도쿄여행자',
  birthYear: 1994,
  gender: 'FEMALE',
  interests: ['CULTURE', 'ARCHITECTURE'],
  terms: { TERMS_OF_SERVICE: true, PRIVACY_COLLECTION: true, MARKETING: false },
  ...change,
});

describe('회원 정보 폼의 값', () => {
  it('닉네임 기본값은 제어 문자를 지우고 백엔드처럼 UTF-16 12자까지 자르며, 글자를 반으로 자르지 않는다', () => {
    expect(initialNickname('  김하림\n')).toBe('김하림');
    expect(initialNickname('Alexander Hamilton')).toBe('Alexander Ha');
    // 이모지 하나는 UTF-16 두 자리다: 11자 + 이모지(2) 는 13이라 이모지를 빼고 자른다
    expect(initialNickname('가나다라마바사아자차카😀')).toBe('가나다라마바사아자차카');
    expect(initialNickname('A')).toBe('');
    expect(initialNickname(null)).toBe('');
  });

  it('처음 입력하는 폼은 닉네임만 채우고, 출생 연도 · 관심사 · 약관은 비운다', () => {
    expect(emptyDraft('여행자')).toEqual({
      nickname: '여행자',
      birthYear: null,
      gender: null,
      interests: [],
      terms: { TERMS_OF_SERVICE: false, PRIVACY_COLLECTION: false, MARKETING: false },
    });
  });

  it('출생 연도는 올해부터 1900년까지다', () => {
    const years = birthYears(2026);
    expect(years[0]).toBe(2026);
    expect(years.at(-1)).toBe(1900);
    expect(years).toHaveLength(127);
  });

  it('보내기 전에 백엔드와 같은 규칙 · 문구로 확인한다', () => {
    expect(checkDraft(filled(), 2026)).toEqual({});
    expect(checkDraft(filled({ nickname: ' 가 ' }), 2026)).toEqual({
      nickname: '닉네임은 2~12자로 입력해 주세요.',
    });
    expect(checkDraft(filled({ nickname: '   ' }), 2026).nickname).toBe('닉네임을 입력해 주세요.');
    expect(checkDraft(filled({ nickname: '도쿄\t여행' }), 2026).nickname).toBe(
      '닉네임에 줄바꿈 같은 제어 문자는 쓸 수 없습니다.',
    );
    expect(checkDraft(filled({ birthYear: null }), 2026).birthYear).toBe(
      '출생 연도를 골라 주세요.',
    );
    expect(checkDraft(filled({ birthYear: 2027 }), 2026).birthYear).toBe(
      '출생 연도가 올바르지 않습니다.',
    );
    const noTerms = filled({
      terms: { TERMS_OF_SERVICE: false, PRIVACY_COLLECTION: true, MARKETING: true },
    });
    expect(checkDraft(noTerms, 2026)).toEqual({
      'agreements.termsOfService': '필수 약관에 동의해야 합니다.',
    });
    // 약관 칸이 없는 폼(설정의 회원 정보 수정)은 약관을 보지 않는다
    expect(checkDraft(noTerms, 2026, { checkTerms: false })).toEqual({});
  });

  it('보내는 본문: 닉네임 앞뒤 공백을 지우고, "선택 안 함"은 null, 관심사는 enum 이름이다', () => {
    expect(toProfileBody(filled({ nickname: ' 도쿄여행자 ', gender: null }))).toEqual({
      nickname: '도쿄여행자',
      birthYear: 1994,
      gender: null,
      interests: ['CULTURE', 'ARCHITECTURE'],
      agreements: { termsOfService: true, privacyCollection: true, marketing: false },
    });
  });
});

describe('저장이 거절됐을 때 (saveFailure)', () => {
  it('칸 오류(COMMON400_1)는 서버 문구를 그 칸에 그대로 둔다. 모르는 칸은 폼 위에 모은다', () => {
    const error = new ApiError(400, {
      isSuccess: false,
      code: 'COMMON400_1',
      message: '입력값이 올바르지 않습니다.',
      result: {
        nickname: '닉네임은 2~12자로 입력해 주세요.',
        'agreements.privacyCollection': '필수 약관에 동의해야 합니다.',
        'interests[]': '여행 관심사에 빈 값이 있습니다.',
        somethingElse: '알 수 없는 칸',
      },
    });
    expect(saveFailure(error)).toEqual({
      fields: {
        nickname: '닉네임은 2~12자로 입력해 주세요.',
        'agreements.privacyCollection': '필수 약관에 동의해야 합니다.',
        interests: '여행 관심사에 빈 값이 있습니다.',
      },
      message: '알 수 없는 칸',
    });
  });

  it('출생 연도가 올해보다 뒤면(USER400_1) 출생 연도 칸 아래에 둔다', () => {
    const error = new ApiError(400, {
      isSuccess: false,
      code: 'USER400_1',
      message: '출생 연도가 올바르지 않습니다.',
    });
    expect(saveFailure(error)).toEqual({
      fields: { birthYear: '출생 연도가 올바르지 않습니다.' },
      message: null,
    });
  });

  it('서버에 닿지 못했으면 다시 시도하라고 한다', () => {
    expect(saveFailure(new TypeError('Failed to fetch'))).toEqual({
      fields: {},
      message: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    });
  });
});
