import { verifyPassword } from "./password";
import { totpMatchCounter } from "./totp";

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
  return (await recoveryCredentialsCounter(material, attempt)) !== null;
}

/** Like `recoveryCredentialsMatch`, but returns the TOTP step that matched so the commit can reject a replay. */
export async function recoveryCredentialsCounter(
  material: { email: string | null; passwordHash: string | null; totpSecret: string | null },
  attempt: { email: string; password: string; code: string; nowMs: number },
) {
  const emailOk = normalizeRecoveryEmail(attempt.email) === material.email;
  const passwordOk = await verifyPassword(material.passwordHash ?? "", attempt.password);
  if (!emailOk || !passwordOk || !material.totpSecret) {
    return null;
  }
  return await totpMatchCounter(material.totpSecret, attempt.code, attempt.nowMs);
}
