/**
 * Wrong company, email or password stay one message (no hint about which).
 * A request the server refused before checking them, such as one from an
 * address it doesn't trust, says so instead of blaming the password.
 */
export async function passwordFailureMessage(response: Response) {
  if (response.status === 403) {
    try {
      const payload = (await response.json()) as { code?: unknown };
      if (payload.code === "INVALID_ORIGIN") {
        return "This address can't sign in to this Nidus backend. Open your company's Nidus address and sign in there.";
      }
    } catch {
      // Not JSON: fall through.
    }
    return "Sign-in was blocked before your password was checked. Try again, or open your company's Nidus address.";
  }
  return "Sign-in failed. Check the company, email and password.";
}
