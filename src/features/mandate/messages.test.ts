import { ApiError } from '@/shared/api/client';
import { mandateCertificateMessage, mandateRevokeMessage } from './messages';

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

describe('결제 권한 폐기 안내 (mandateRevokeMessage)', () => {
  it.each([
    [404, 'MANDATE404_1', '결제 권한을 찾을 수 없습니다. 결제 권한을 다시 확인해 주세요.'],
    [409, 'MANDATE409_1', '이미 폐기되거나 만료된 결제 권한입니다.'],
    [500, 'COMMON500', '서버 문구'],
  ])('서버가 거절하면 이유를 알린다: %i %s', (status, code, message) => {
    expect(mandateRevokeMessage(apiError(status, code))).toBe(message);
  });

  it('서버 문구도 없으면 오류 번호를 알린다', () => {
    expect(mandateRevokeMessage(apiError(502))).toBe(
      '결제 권한을 폐기하지 못했습니다 (오류 502). 잠시 뒤 다시 시도해 주세요.',
    );
  });

  it.each([
    ['응답을 읽지 못함', apiError(200)],
    ['연결 실패', new TypeError('Failed to fetch')],
  ])('결과를 알 수 없으면 폐기됐을 수 있다고 알린다: %s', (_, error) => {
    expect(mandateRevokeMessage(error)).toContain('폐기됐는지 확인하지 못했습니다');
  });
});
