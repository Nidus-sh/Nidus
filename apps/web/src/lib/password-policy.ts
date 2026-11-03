/**
 * Client-side copy of the company password policy, for instant feedback.
 * The server (packages/convex/convex/lib/tempPassword.ts companyPasswordProblem)
 * is the authority.
 */
export function localPasswordProblem(password: string, email: string | null): string | null {
  if (password.length < 12) return "Use at least 12 characters.";
  if (password.length > 128) return "Use 128 characters or fewer.";
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) {
    return "Your password cannot be your email address.";
  }
  return null;
}
