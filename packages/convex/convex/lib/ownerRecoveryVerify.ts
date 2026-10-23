import { verifyPassword } from "./password";
import { totpMatches } from "./totp";

export function normalizeRecoveryEmail(email: string) {
  return email.trim().toLowerCase();
}

export function acceptableRecoveryPassword(password: string) {
  return password.length >= 12 && password.length <= 128 && !/[\u0000-\u001f]/.test(password);
}

/**
 * Compares a sign-in attempt with material already loaded inside this process.
 * Callers must not pass the password or one-time code into a Convex function.
 */
export async function recoveryCredentialsMatch(
  material: { email: string | null; passwordHash: string | null; totpSecret: string | null },
  attempt: { email: string; password: string; code: string; nowMs: number },
) {
  const emailOk = normalizeRecoveryEmail(attempt.email) === material.email;
  const passwordOk = await verifyPassword(material.passwordHash ?? "", attempt.password);
  if (!emailOk || !passwordOk || !material.totpSecret) {
    return false;
  }
  return await totpMatches(material.totpSecret, attempt.code, attempt.nowMs);
}
