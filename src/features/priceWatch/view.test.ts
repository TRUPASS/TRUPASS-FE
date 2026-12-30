import { destinationOf } from './view';

describe('destinationOf', () => {
  it.each([
    ['인천, 김포 → 오사카 (간사이, 이타미)', '오사카'],
    ['인천, 김포 → 제주', '제주'],
    ['오사카', null],
  ])('%s → %s', (value, destination) => {
    expect(destinationOf([{ label: '구간', value }])).toBe(destination);
  });

  it('구간이 없으면 null', () => {
    expect(destinationOf([{ label: '출발', value: '12.18 (금)' }])).toBeNull();
    expect(destinationOf(undefined)).toBeNull();
  });
});
