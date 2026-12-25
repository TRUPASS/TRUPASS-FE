import { routes } from '@/app/routes';
import { prompts } from '@/shared/lib/prompts';
import {
  afterLogin,
  authEntryQuery,
  loginPathFrom,
  needsConsentFirst,
  needsLogin,
  needsProfileFirst,
  safeReturnTo,
  startsSearch,
} from './next';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

afterEach(() => {
  for (const key of ['flight', 'stay', 'exp'] as const) prompts.put(key, '');
});

describe('safeReturnTo (로그인한 뒤 돌아갈 경로)', () => {
  it.each([
    ['/results?searchId=12&versionNo=1', '/results?searchId=12&versionNo=1'],
    ['/places?searchId=12&versionNo=2', '/places?searchId=12&versionNo=2'],
    ['/trips', '/trips'],
    ['/payments', '/payments'],
    ['/notifications', '/notifications'],
    ['/', '/'],
    // 주소의 # 뒤는 싣지 않는다
    ['/results?searchId=1&versionNo=1#top', '/results?searchId=1&versionNo=1'],
    // 값 안에 다른 사이트 주소가 들어 있어도 경로가 앱 안이면 된다
    ['/search?next=https://evil.example', '/search?next=https://evil.example'],
    ['/loginx', '/loginx'],
  ])('앱 안의 경로 %s 는 받는다', (value, expected) => {
    expect(safeReturnTo(value)).toBe(expected);
  });

  it.each([
    ['빈 값', ''],
    ['다른 사이트', 'https://evil.example/results'],
    ['스킴', 'javascript:alert(1)'],
    ['스킴만 다른 주소', 'http:/results'],
    ['// 로 시작', '//evil.example'],
    ['/\\ 로 시작', '/\\evil.example'],
    ['\\ 로 시작', '\\\\evil.example'],
    ['경로 안의 역슬래시', '/results\\..\\..\\evil.example'],
    ['풀면 // 가 되는 경로', '/.//evil.example'],
    ['풀면 // 가 되는 경로 (..)', '/x/..//evil.example'],
    ['탭이 낀 //', '/\t/evil.example'],
    ['줄바꿈이 낀 //', '/\n/evil.example'],
    ['제어 문자', '/results\u0000'],
    ['/ 로 시작하지 않음', 'results?searchId=1&versionNo=1'],
    ['앞에 공백', ' /results'],
    ['로그인 화면', '/login'],
    ['로그인 화면 (쿼리)', '/login?returnTo=/login'],
    ['로그인 화면 (끝의 /)', '/login/'],
    ['로그인 화면 (대문자)', '/LOGIN'],
    ['로그인 화면 (퍼센트 인코딩)', '/%6Cogin'],
    ['로그인 화면 (점 경로)', '/x/../login'],
    ['회원 정보 입력', '/signup?from=search'],
    ['잘못된 퍼센트 인코딩', '/%E0%A4%A'],
  ])('%s 은(는) 받지 않는다', (_name, value) => {
    expect(safeReturnTo(value)).toBeNull();
  });

  it('값이 없으면 null', () => {
    expect(safeReturnTo(null)).toBeNull();
    expect(safeReturnTo(undefined)).toBeNull();
  });
});

describe('afterLogin (로그인한 뒤 갈 곳)', () => {
  it('돌아갈 경로가 있으면 그곳으로 간다', () => {
    const back = '/results?searchId=12&versionNo=1';
    expect(afterLogin(`?returnTo=${encodeURIComponent(back)}`)).toBe(back);
  });

  it.each(['//evil.example', 'https://evil.example', '/\\evil.example', '/login', '/signup'])(
    '돌아갈 경로가 %s 이면 쓰지 않고 새 검색 화면으로 간다',
    (value) => {
      expect(afterLogin(`?returnTo=${encodeURIComponent(value)}`)).toBe(routes.search);
    },
  );

  it('돌아갈 경로가 없으면 예전 그대로다: 새 검색 화면, 문장을 적고 왔으면 검색 시작', () => {
    expect(afterLogin('')).toBe(routes.search);
    expect(afterLogin('?from=search')).toBe(routes.search); // 적어 둔 문장이 없다

    prompts.put('flight', '부산에서 오사카');
    expect(afterLogin('?from=search')).toBe(`${routes.search}?start=1`);
  });

  it('회원 정보 입력으로 넘기는 쿼리에는 돌아갈 경로를 싣지 않는다 (신규 가입 흐름은 그대로다)', () => {
    expect(authEntryQuery('?returnTo=%2Fresults%3FsearchId%3D1%26versionNo%3D1')).toBe('');

    prompts.put('flight', '부산에서 오사카');
    expect(authEntryQuery('?from=search&returnTo=%2Ftrips')).toBe('?from=search');
  });
});

describe('loginPathFrom (세션이 끝나 로그인 화면으로 보낼 때의 주소)', () => {
  it('보던 경로를 returnTo 에 실어 보낸다. 다시 읽으면 같은 경로다', () => {
    const from = '/places?searchId=3&versionNo=2';
    const to = loginPathFrom(from);

    expect(to).toBe('/login?returnTo=%2Fplaces%3FsearchId%3D3%26versionNo%3D2');
    expect(afterLogin(to.slice(routes.login.length))).toBe(from);
  });

  it('돌아갈 곳으로 쓸 수 없는 경로면 붙이지 않는다', () => {
    expect(loginPathFrom('/login?returnTo=%2Ftrips')).toBe(routes.login);
    expect(loginPathFrom('//evil.example')).toBe(routes.login);
  });
});

describe('needsLogin (로그인해야 내용이 나오는 화면)', () => {
  it.each([routes.searching, routes.results, routes.places])(
    '%s 는 주소에 검색 번호가 있을 때만 그렇다',
    (path) => {
      expect(needsLogin(path, '?searchId=1&versionNo=1')).toBe(true);
      expect(needsLogin(`${path}/`, '?searchId=1&versionNo=1')).toBe(true);
      expect(needsLogin(path, '')).toBe(false); // 예시 화면
      expect(needsLogin(path, '?searchId=1')).toBe(false);
    },
  );

  it.each([
    routes.checkout,
    routes.autoPay,
    routes.paying,
    routes.complete,
    routes.trips,
    '/trips/7',
  ])('%s 는 늘 그렇다 (진행 중인 결제를 이어서 본다)', (path) => {
    expect(needsLogin(path, '?checkoutId=7')).toBe(true);
    expect(needsLogin(path, '')).toBe(true);
  });

  it.each(['/TRIPS/7', '/Pay/Processing', '/%74rips/7', '/trips/%'])(
    '%s 도 라우터가 같은 화면으로 맞추므로 그렇다',
    (path) => {
      expect(needsLogin(path, '')).toBe(true);
    },
  );

  it.each([routes.landing, routes.login, routes.signup, routes.search])(
    '%s 는 아니다 (로그인 없이 보거나, 스스로 로그인 화면으로 보낸다)',
    (path) => {
      expect(needsLogin(path, '?searchId=1&versionNo=1')).toBe(false);
    },
  );
});

describe('약관 화면은 동의하기 전에도 열어 둔다', () => {
  it.each([routes.terms, routes.privacy, routes.paymentTerms, routes.marketingTerms, '/Terms/'])(
    '%s 에서는 회원 정보 입력으로 보내지 않고 재동의 창도 띄우지 않으며, 로그인도 요구하지 않는다',
    (path) => {
      expect(needsProfileFirst(path)).toBe(false);
      expect(needsConsentFirst(path)).toBe(false);
      expect(needsLogin(path, '')).toBe(false);
    },
  );

  it('다른 회원 화면에서는 재동의 창을 띄운다', () => {
    expect(needsConsentFirst(routes.search)).toBe(true);
    expect(needsConsentFirst(routes.landing)).toBe(true);
    expect(needsConsentFirst(routes.signup)).toBe(false);
  });
});

describe('startsSearch (열자마자 검색을 시작하는 경로)', () => {
  it.each([
    '/search?start=1',
    '/search/?start=1',
    '/search?x=1&start=1',
    '/search?start=1&next=/trips',
    // 라우터가 같은 화면으로 여는 표기
    '/SEARCH?start=1',
    '/%73earch?start=1',
  ])('%s 는 검색을 시작한다', (path) => {
    expect(startsSearch(path)).toBe(true);
  });

  it.each(['/search', '/search?start=0', '/search?started=1', '/results?start=1', '/trips'])(
    '%s 는 검색을 시작하지 않는다',
    (path) => {
      expect(startsSearch(path)).toBe(false);
    },
  );
});
