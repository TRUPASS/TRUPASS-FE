import airlines from '@/assets/brands/airlines.json';
import { asset } from '@/shared/lib/assets';

describe('항공사 로고', () => {
  it('airlines.json 의 항공사마다 로고 파일이 있고, IATA 코드는 겹치지 않으며, 로고는 줄 높이 안에 든다', () => {
    const entries = Object.entries(airlines);
    for (const [key, a] of entries) {
      expect(() => asset(`brands/${key}.svg`)).not.toThrow();
      expect(a.iata).toMatch(/^[A-Z0-9]{2}$/);
      expect(a.h).toBeLessThanOrEqual(20);
      expect(a.w).toBeLessThanOrEqual(112);
    }
    expect(new Set(entries.map(([, a]) => a.iata)).size).toBe(entries.length);
  });
});
