/** Reads the Intune primary user stored on a linked source payload. Does not assign anyone. */
export function readIntunePrimaryUser(payloadJson: string) {
  try {
    const parsed = JSON.parse(payloadJson) as { userPrincipalName?: unknown };
    if (typeof parsed.userPrincipalName !== "string") {
      return null;
    }
    const userPrincipalName = parsed.userPrincipalName.replace(/\s+/g, " ").trim();
    if (!userPrincipalName || userPrincipalName.length > 200 || !userPrincipalName.includes("@")) {
      return null;
    }
    return userPrincipalName;
  } catch {
    return null;
  }
}

export function samePrincipal(left: string | null | undefined, right: string | null | undefined) {
  const a = left?.trim().toLowerCase() ?? "";
  const b = right?.trim().toLowerCase() ?? "";
  return a.length > 0 && a === b;
}
