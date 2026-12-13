import { PROMPTS } from './data';
import { EXAMPLES, pickExample } from './examples';

const KINDS = ['flight', 'stay', 'exp'] as const;

/** 테스트용 저장소: 직전에 고른 번호(last)만 담는다 */
function memory(last?: string) {
  let value = last ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
}

/** 페이지를 새로 불러온 것처럼 모듈을 다시 읽는다 (고른 벌은 모듈이 기억한다) */
async function reload() {
  vi.resetModules();
  return import('./examples');
}

describe('예시 문구 10벌', () => {
  it('10벌이 있고 벌마다 도시가 다르다 (백엔드가 검색을 지원하는 도시)', () => {
    expect(EXAMPLES.map((set) => set.city)).toEqual([
      '도쿄',
      '오사카',
      '후쿠오카',
      '삿포로',
      '방콕',
      '타이베이',
      '홍콩',
      '싱가포르',
      '다낭',
      '제주',
    ]);
  });

  it('벌마다 항공 · 숙소 · 체험에 예시 문구 하나와 서로 다른 칩 세 개가 있다', () => {
    for (const set of EXAMPLES) {
      // 항공 문장은 그 벌의 도시로 간다
      expect(set.flight.ph).toContain(set.city);
      for (const kind of KINDS) {
        const { ph, egs } = set[kind];
        expect(ph).toMatch(/^예\) /);
        expect(new Set(egs).size).toBe(3);
        // 모바일 입력칸 · 칩에서 지금 문구보다 눈에 띄게 길어지지 않게
        expect(ph.length).toBeLessThanOrEqual(36);
        for (const eg of egs) expect(eg.length).toBeLessThanOrEqual(20);
      }
    }
  });

  it('도쿄 벌은 PROMPTS 에 적힌 예시와 같고, 항공 칩만 도쿄로 맞춘다', () => {
    for (const p of PROMPTS) {
      expect(EXAMPLES[0]![p.k].ph).toBe(p.ph);
      if (p.k !== 'flight') expect(EXAMPLES[0]![p.k].egs).toEqual(p.egs);
    }
  });

  it('항공 칩은 모두 그 벌의 도시를 말한다', () => {
    for (const set of EXAMPLES) {
      for (const eg of set.flight.egs) expect(eg).toContain(set.city);
    }
  });
});

describe('pickExample', () => {
  it('직전에 고른 벌이 없으면 10벌 가운데 무작위로 고르고 그 번호를 적어 둔다', () => {
    const store = memory();

    expect(pickExample(() => 0, memory())).toBe(0);
    expect(pickExample(() => 0.99, memory())).toBe(9);
    expect(pickExample(() => 0.45, store)).toBe(4);
    expect(store.getItem()).toBe('4');
  });

  it('직전에 고른 벌은 다시 고르지 않는다', () => {
    for (let last = 0; last < EXAMPLES.length; last += 1) {
      const picked = new Set<number>();
      for (let r = 0; r < 1; r += 0.01) picked.add(pickExample(() => r, memory(String(last))));

      // 직전 벌만 빠지고 나머지 9벌은 모두 나온다
      expect(picked.has(last)).toBe(false);
      expect(picked.size).toBe(EXAMPLES.length - 1);
    }
  });

  it('적어 둔 번호가 엉뚱하면 없는 것으로 본다', () => {
    expect(pickExample(() => 0, memory('10'))).toBe(0);
    expect(pickExample(() => 0, memory('도쿄'))).toBe(0);
  });

  it('저장소를 쓸 수 없으면 그냥 무작위로 고른다', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };

    expect(pickExample(() => 0.45, blocked)).toBe(4);
  });
});

describe('examplePrompts', () => {
  it('고른 벌의 예시(ph · egs)만 바꿔 넣고 나머지는 PROMPTS 그대로다', async () => {
    const { examplePrompts } = await reload();
    const shown = examplePrompts(() => 0.45, memory());

    expect(shown.map((p) => ({ ph: p.ph, egs: p.egs }))).toEqual(
      KINDS.map((kind) => EXAMPLES[4]![kind]),
    );
    expect(shown.map((p) => ({ ...p, ph: '', egs: [] }))).toEqual(
      PROMPTS.map((p) => ({ ...p, ph: '', egs: [] })),
    );
  });

  it('한 번 고른 벌은 페이지가 떠 있는 동안 바뀌지 않는다', async () => {
    const { examplePrompts } = await reload();
    const first = examplePrompts(() => 0.45, memory());

    expect(examplePrompts(() => 0.95, memory())).toBe(first);
    expect(examplePrompts()).toBe(first);
  });

  it('새로고침하면 다시 고르되, 난수가 같아도 직전 벌은 피한다', async () => {
    const first = (await reload()).examplePrompts(() => 0);
    expect(first[0]!.ph).toContain('도쿄');
    expect(sessionStorage.getItem('tp.example')).toBe('0');

    const second = (await reload()).examplePrompts(() => 0);
    expect(second[0]!.ph).toContain('오사카');
  });
});
