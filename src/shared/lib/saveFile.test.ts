import { catchSavedFiles } from '@/test/savedFiles';
import { FILE_URL_KEEP_MS, saveFile } from './saveFile';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('파일을 그 이름으로 저장하고, 저장을 시작한 뒤 파일 주소를 해제한다', () => {
  vi.useFakeTimers();
  const { saved, urls } = catchSavedFiles();
  const file = new Blob(['%PDF'], { type: 'application/pdf' });
  saveFile(file, 'trupass-1.pdf');
  expect(saved).toEqual([{ name: 'trupass-1.pdf', file }]);
  expect(document.querySelector('a')).toBeNull();
  expect(urls.size).toBe(1); // 저장이 시작되기 전에 해제하지 않는다
  vi.advanceTimersByTime(FILE_URL_KEEP_MS);
  expect(urls.size).toBe(0);
});
