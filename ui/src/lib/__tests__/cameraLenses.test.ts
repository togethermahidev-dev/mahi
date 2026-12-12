import { findUltraWideLens, lensIds } from '../cameraLenses';

describe('camera lenses', () => {
  it('reads the lens list as names (camera 57) or as records (camera 58)', () => {
    expect(lensIds(['builtInWideAngleCamera', 'builtInUltraWideCamera'])).toEqual([
      'builtInWideAngleCamera',
      'builtInUltraWideCamera',
    ]);
    expect(
      lensIds([
        { deviceType: 'AVCaptureDeviceTypeBuiltInWideAngleCamera', localizedName: 'Back Camera' },
        {
          deviceType: 'AVCaptureDeviceTypeBuiltInUltraWideCamera',
          localizedName: 'Back Ultra Wide Camera',
        },
      ])
    ).toEqual([
      'AVCaptureDeviceTypeBuiltInWideAngleCamera',
      'AVCaptureDeviceTypeBuiltInUltraWideCamera',
    ]);
  });

  it('finds the ultra-wide lens whichever way it was named', () => {
    expect(findUltraWideLens(['builtInUltraWideCamera'])).toBe('builtInUltraWideCamera');
    expect(findUltraWideLens(['AVCaptureDeviceTypeBuiltInUltraWideCamera'])).toBe(
      'AVCaptureDeviceTypeBuiltInUltraWideCamera'
    );
  });

  it('has no ultra-wide lens on Android (empty list) or a phone without one', () => {
    expect(findUltraWideLens([])).toBeNull();
    expect(
      findUltraWideLens(lensIds([{ deviceType: 'AVCaptureDeviceTypeBuiltInWideAngleCamera' }]))
    ).toBeNull();
  });

  it('skips anything that is not a lens', () => {
    expect(lensIds([null, undefined, 3, {}] as never)).toEqual([]);
  });
});
