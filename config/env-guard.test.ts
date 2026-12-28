import { describe, expect, it } from 'vitest';
import { checkEnv } from './env-guard';

const CLIENT_ID = '123456789012-abcdefghijklmnop0123456789abcdef.apps.googleusercontent.com';
const levels = (issues: ReturnType<typeof checkEnv>) => issues.map((i) => i.level);

describe('checkEnv', () => {
  it('비어 있으면(로그인 없이 화면만) 아무 문제 없다', () => {
    expect(checkEnv({}, 'production')).toEqual([]);
  });

  it('로컬 개발: 클라이언트 ID + localhost 백엔드는 통과한다', () => {
    expect(
      checkEnv({ VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_API_BASE_URL: 'http://localhost:8080' }),
    ).toEqual([]);
  });

  it('Google client secret 을 어느 VITE_ 변수에 넣어도 빌드를 멈춘다', () => {
    expect(levels(checkEnv({ VITE_GOOGLE_CLIENT_ID: 'GOCSPX-abc123' }))).toEqual(['error']);
    expect(levels(checkEnv({ VITE_GOOGLE_CLIENT_SECRET: 'GOCSPX-abc123' }))).toEqual(['error']);
  });

  it('VITE_ 가 아닌 변수(빌드에만 쓰이고 브라우저로 안 나가는 값)는 보지 않는다', () => {
    expect(checkEnv({ GOOGLE_CLIENT_SECRET: 'GOCSPX-abc123' })).toEqual([]);
  });

  it('토스 시크릿 키를 막고 클라이언트 키는 통과시킨다', () => {
    expect(levels(checkEnv({ VITE_TOSS_CLIENT_KEY: 'test_sk_abc' }))).toEqual(['error']);
    expect(levels(checkEnv({ VITE_TOSS_CLIENT_KEY: 'live_gsk_abc' }))).toEqual(['error']);
    expect(checkEnv({ VITE_TOSS_CLIENT_KEY: 'test_ck_abc' })).toEqual([]);
  });

  it('토스 라이브 키는 어느 환경에서든 막는다 (지금은 테스트 결제만 한다)', () => {
    for (const vercelEnv of [undefined, 'preview', 'production']) {
      const issues = checkEnv({ VITE_TOSS_CLIENT_KEY: ' live_ck_abc\n' }, vercelEnv);
      expect(levels(issues)).toEqual(['error']);
      expect(issues[0]!.message).toContain('라이브 키');
      // 키 값은 빌드 로그에 남기지 않는다
      expect(issues[0]!.message).not.toContain('live_ck_abc');
    }
    // 시크릿 키면 더 급한 쪽만 알린다
    expect(checkEnv({ VITE_TOSS_CLIENT_KEY: 'live_sk_abc' })[0]!.message).toContain('시크릿 키');
    expect(checkEnv({ VITE_TOSS_CLIENT_KEY: 'test_ck_abc' }, 'production')).toEqual([]);
  });

  it('클라이언트 ID 모양이 아니면 빌드를 멈춘다', () => {
    expect(levels(checkEnv({ VITE_GOOGLE_CLIENT_ID: '123456789012' }))).toEqual(['error']);
    expect(levels(checkEnv({ VITE_GOOGLE_CLIENT_ID: 'my-app.example.com' }))).toEqual(['error']);
  });

  it('앞뒤 공백은 괜찮다 (앱도 trim 해서 쓴다)', () => {
    expect(checkEnv({ VITE_GOOGLE_CLIENT_ID: `  ${CLIENT_ID}\n` })).toEqual([]);
  });

  describe('Vercel 배포', () => {
    it('운영: 클라이언트 ID + https 백엔드면 통과한다', () => {
      expect(
        checkEnv(
          { VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_API_BASE_URL: 'https://api.trupass.online' },
          'production',
        ),
      ).toEqual([]);
    });

    it('운영: 백엔드 주소가 없거나 localhost 면 빌드를 멈춘다 (이전 배포가 그대로 남는다)', () => {
      expect(levels(checkEnv({ VITE_GOOGLE_CLIENT_ID: CLIENT_ID }, 'production'))).toEqual([
        'error',
      ]);
      expect(
        levels(
          checkEnv(
            { VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_API_BASE_URL: 'http://localhost:8080' },
            'production',
          ),
        ),
      ).toEqual(['error']);
    });

    it('운영: http 백엔드는 막는다', () => {
      expect(
        levels(
          checkEnv(
            { VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_API_BASE_URL: 'http://api.trupass.online' },
            'production',
          ),
        ),
      ).toEqual(['error']);
    });

    it('운영: Mock 모드면 빌드를 멈춘다. 미리보기 · 로컬은 괜찮다', () => {
      const issues = checkEnv({ VITE_USE_MOCK: 'true' }, 'production');
      expect(levels(issues)).toEqual(['error']);
      expect(issues[0]!.message).toContain('VITE_USE_MOCK');
      expect(checkEnv({ VITE_USE_MOCK: 'false' }, 'production')).toEqual([]);
      expect(checkEnv({ VITE_USE_MOCK: 'true' }, 'preview')).toEqual([]);
      expect(checkEnv({ VITE_USE_MOCK: 'true' })).toEqual([]);
    });

    it('Mock 모드면 백엔드 주소를 보지 않는다', () => {
      expect(
        checkEnv({ VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_USE_MOCK: 'true' }, 'preview'),
      ).toEqual([]);
    });

    it('운영: 지도 키만 있고 지도 ID 가 없으면 경고한다 (시험용 DEMO_MAP_ID 로 그려진다)', () => {
      const issues = checkEnv({ VITE_GOOGLE_MAPS_API_KEY: 'maps-key' }, 'production');
      expect(levels(issues)).toEqual(['warning']);
      expect(issues[0]!.message).toContain('VITE_GOOGLE_MAPS_MAP_ID');
      expect(
        checkEnv(
          { VITE_GOOGLE_MAPS_API_KEY: 'maps-key', VITE_GOOGLE_MAPS_MAP_ID: 'abc123' },
          'production',
        ),
      ).toEqual([]);
      // 미리보기 · 로컬, 지도 키가 없을 때는 보지 않는다
      expect(checkEnv({ VITE_GOOGLE_MAPS_API_KEY: 'maps-key' }, 'preview')).toEqual([]);
      expect(checkEnv({ VITE_GOOGLE_MAPS_API_KEY: 'maps-key' })).toEqual([]);
      expect(checkEnv({ VITE_GOOGLE_MAPS_MAP_ID: '' }, 'production')).toEqual([]);
    });

    it('미리보기에 클라이언트 ID 가 있으면 경고한다', () => {
      expect(
        levels(
          checkEnv(
            { VITE_GOOGLE_CLIENT_ID: CLIENT_ID, VITE_API_BASE_URL: 'https://api.trupass.online' },
            'preview',
          ),
        ),
      ).toEqual(['warning']);
    });
  });
});
