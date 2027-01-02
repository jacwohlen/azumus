/**
 * The one-time sign-in code sent by e-mail. Supabase's `otp_length` is set per
 * project (8 digits recommended, 6 the old default), and club instances move
 * at their own pace, so the login page accepts both and does not need to know
 * which one its project sends.
 */
export const OTP_LENGTHS = [6, 8] as const;
export const OTP_MAX_LENGTH = Math.max(...OTP_LENGTHS);

/** Digits only, at most the longest accepted length. */
export function normalizeOtp(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, OTP_MAX_LENGTH);
}

/** Whether the code has one of the accepted lengths and can be verified. */
export function isCompleteOtp(code: string): boolean {
  return (OTP_LENGTHS as readonly number[]).includes(code.length);
}

/**
 * Whether to verify right away, without the button. A code at the longest
 * length cannot grow any more. A shorter complete code is verified only when
 * it arrived at once (pasted or filled in by the phone), because typed digits
 * may still be the start of a longer code.
 */
export function shouldAutoVerify(code: string, previous: string): boolean {
  if (code.length === OTP_MAX_LENGTH) return true;
  return previous.length === 0 && isCompleteOtp(code);
}
