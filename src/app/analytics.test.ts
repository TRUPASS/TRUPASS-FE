import { forAnalytics } from './analytics';

describe('방문 통계에 보낼 기록', () => {
  it.each([
    'https://trupass.online/shared/abc_DEF-123',
    'https://trupass.online/shared/abc?utm_source=kakao',
    'https://trupass.online/SHARED/abc',
    'https://trupass.online/%73hared/abc',
    'https://trupass.online/%73hared/abc?x=%',
    'https://trupass.online/%73hared/ab%c',
    '/shared/abc',
    'https://trupass.online/auto-payment/stop#token=abc_DEF-123',
    'https://trupass.online/auto-payment/stop',
    'https://trupass.online/Auto-Payment/%73top#token=abc',
    '/auto-payment/stop#token=abc',
  ])('토큰이 실리는 화면(%s)의 기록은 보내지 않는다', (url) => {
    expect(forAnalytics({ type: 'pageview', url })).toBeNull();
  });

  it('카드 등록창에서 돌아온 주소의 키를 뺀다. 다른 화면은 그대로 보낸다', () => {
    const cards = 'https://trupass.online/account/payment-methods';
    expect(forAnalytics({ url: `${cards}?card=success&authKey=a&customerKey=b` })).toEqual({
      url: `${cards}?card=success`,
    });
    const trip = { type: 'vital', url: 'https://trupass.online/trips/7' };
    expect(forAnalytics(trip)).toEqual(trip);
    // 풀 수 없는 주소가 와도 멈추지 않는다
    expect(forAnalytics({ url: 'https://trupass.online/%E0%A4%A' })).not.toBeNull();
  });
});
