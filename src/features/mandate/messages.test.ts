import { ApiError } from '@/shared/api/client';
import { mandateCertificateMessage } from './messages';

const apiError = (status: number, code?: string) =>
  new ApiError(status, code ? { isSuccess: false, code, message: '서버 문구' } : undefined);

describe('권한 증명서 조회 안내 (mandateCertificateMessage)', () => {
  it('없거나 남의 권한이면 결제 권한을 다시 확인하게 한다', () => {
    expect(mandateCertificateMessage(apiError(404, 'MANDATE404_1'))).toBe(
      '결제 권한을 찾을 수 없습니다. 결제 권한을 다시 확인해 주세요.',
    );
  });

  it.each([
    ['응답을 읽지 못함', apiError(200)],
    ['서버 오류', apiError(500, 'COMMON500')],
    ['연결 실패', new TypeError('Failed to fetch')],
  ])('그 밖에는 서버 문구 대신 다시 시도하게 한다: %s', (_, error) => {
    expect(mandateCertificateMessage(error)).toBe(
      '권한 증명서를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });
});
