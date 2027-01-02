import { describe, it, expect } from 'vitest';
import { OTP_MAX_LENGTH, isCompleteOtp, normalizeOtp, shouldAutoVerify } from './otpCode.ts';

describe('normalizeOtp', () => {
  it('keeps digits only, up to the longest length', () => {
    expect(normalizeOtp(' 12 34-56 ')).toBe('123456');
    expect(normalizeOtp('1234567890')).toBe('12345678');
    expect(OTP_MAX_LENGTH).toBe(8);
  });
});

describe('isCompleteOtp', () => {
  it('accepts 6 and 8 digits only', () => {
    expect(isCompleteOtp('123456')).toBe(true);
    expect(isCompleteOtp('12345678')).toBe(true);
    expect(isCompleteOtp('12345')).toBe(false);
    expect(isCompleteOtp('1234567')).toBe(false);
  });
});

describe('shouldAutoVerify', () => {
  it('verifies 8 digits however they arrived', () => {
    expect(shouldAutoVerify('12345678', '1234567')).toBe(true);
    expect(shouldAutoVerify('12345678', '')).toBe(true);
  });

  it('verifies a pasted 6-digit code, but not 6 typed digits', () => {
    expect(shouldAutoVerify('123456', '')).toBe(true);
    expect(shouldAutoVerify('123456', '12345')).toBe(false);
  });

  it('never verifies an incomplete code', () => {
    expect(shouldAutoVerify('1234567', '')).toBe(false);
    expect(shouldAutoVerify('1', '')).toBe(false);
  });
});
