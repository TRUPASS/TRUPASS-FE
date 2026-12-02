import { render } from '@testing-library/react';
import { PlacesPanel } from './PlacesPanel';
import { placeRowId, samplePlaces } from './placeView';

describe('맞춤 추천 장소 (PlacesPanel)', () => {
  it('장소 줄마다 번호로 찾는 id 가 있고, 평소에는 초점을 받지 않는다', () => {
    const { container } = render(<PlacesPanel />);
    const numbers = samplePlaces().groups.flatMap((g) => g.items.map((p) => p.no));
    const rows = [...container.querySelectorAll('.pc')];

    expect(rows.map((el) => el.id)).toEqual(numbers.map(placeRowId));
    expect(new Set(rows.map((el) => el.id)).size).toBe(rows.length);
    for (const el of rows) {
      expect(el).not.toHaveAttribute('tabindex');
      expect(el.querySelector('.pno')).toHaveTextContent(el.id.replace('place-', ''));
    }
  });
});
