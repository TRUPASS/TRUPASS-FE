import {
  cardWindowErrorCode,
  cardWindowMessage,
  isCardWindowCancel,
  readCardWindowReturn,
  withoutCardKeys,
  withoutWindowParams,
} from './cardWindow';

describe('카드 등록창에서 돌아온 주소', () => {
  it('성공이면 인증 키와 고객 키를, 실패면 코드를 읽는다', () => {
    expect(readCardWindowReturn('?card=success&authKey=a%3D1&customerKey=c')).toEqual({
      status: 'success',
      registration: { authKey: 'a=1', customerKey: 'c' },
    });
    expect(readCardWindowReturn('?card=fail&code=REJECT_CARD_COMPANY&message=x')).toEqual({
      status: 'fail',
      code: 'REJECT_CARD_COMPANY',
    });
  });

  it('성공 주소인데 값이 빠졌으면 실패로 보고, 등록창에서 온 주소가 아니면 null 이다', () => {
    expect(readCardWindowReturn('?card=success&authKey=a')).toEqual({ status: 'fail', code: null });
    expect(readCardWindowReturn('')).toBeNull();
    expect(readCardWindowReturn('?authKey=a&customerKey=c')).toBeNull();
  });

  it('등록창이 붙인 값만 주소에서 뺀다', () => {
    expect(withoutWindowParams('?card=success&authKey=a&customerKey=c')).toBe('');
    expect(withoutWindowParams('?keep=1&card=fail&code=X&message=y')).toBe('?keep=1');
  });

  it('분석에 보내는 주소에서 인증 키와 고객 키를 뺀다', () => {
    const page = 'https://trupass.online/account/payment-methods';
    expect(withoutCardKeys(`${page}?card=success&authKey=a&customerKey=c`)).toBe(
      `${page}?card=success`,
    );
    expect(withoutCardKeys(`${page}?authKey=a`)).toBe(page);
    expect(withoutCardKeys(`${page}?searchId=1&q=%20a`)).toBe(`${page}?searchId=1&q=%20a`);
  });
});

describe('카드 등록창을 마치지 못한 이유', () => {
  it('취소는 PC 창을 닫은 것과 실패 주소로 돌아온 것을 모두 알아본다', () => {
    expect(isCardWindowCancel('USER_CANCEL')).toBe(true);
    expect(isCardWindowCancel('PAY_PROCESS_CANCELED')).toBe(true);
    expect(isCardWindowCancel(null)).toBe(false);
  });

  it('코드로 문장을 고르고, 모르는 코드면 다시 시도하라고 안내한다', () => {
    expect(cardWindowMessage('USER_CANCEL')).toBe('카드 등록을 취소했습니다.');
    expect(cardWindowMessage('REJECT_CARD_COMPANY')).toContain('카드사에서');
    expect(cardWindowMessage('toString')).toContain('마치지 못했습니다');
  });

  it('에러의 code 만 읽는다', () => {
    expect(cardWindowErrorCode({ code: 'USER_CANCEL' })).toBe('USER_CANCEL');
    expect(cardWindowErrorCode(new Error('x'))).toBeNull();
    expect(cardWindowErrorCode(undefined)).toBeNull();
  });
});
