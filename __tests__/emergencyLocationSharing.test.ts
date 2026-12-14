import {
  isEmergencyLocationOwner,
  isValidEmergencyCoordinates,
  isConfirmedEmergencyLocationSave,
} from '@/lib/emergencyLocationSharing';

describe('emergency location sharing safeguards', () => {
  it('requires a verified signed-in owner of the profile being shared', () => {
    expect(isEmergencyLocationOwner('a', 'a', 'a')).toBe(true);
    expect(isEmergencyLocationOwner('a', 'a', 'b')).toBe(false);
    expect(isEmergencyLocationOwner('a', 'b', 'a')).toBe(false);
    expect(isEmergencyLocationOwner(undefined, 'a', 'a')).toBe(false);
  });
  it('rejects non-finite or out-of-range GPS coordinates', () => {
    expect(isValidEmergencyCoordinates(28.4595, 77.0266)).toBe(true);
    expect(isValidEmergencyCoordinates(91, 12)).toBe(false);
    expect(isValidEmergencyCoordinates(28, -181)).toBe(false);
    expect(isValidEmergencyCoordinates(NaN, 12)).toBe(false);
  });
  it('requires a returned location identifier before reporting success', () => {
    expect(isConfirmedEmergencyLocationSave({ id: 42 })).toBe(true);
    expect(isConfirmedEmergencyLocationSave({ id: '42' })).toBe(true);
    expect(isConfirmedEmergencyLocationSave({})).toBe(false);
    expect(isConfirmedEmergencyLocationSave(null)).toBe(false);
  });
});
