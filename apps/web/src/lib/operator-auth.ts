export async function postOperatorAuth(path: string, body: Record<string, string>) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error("Operator sign-in failed.");
  }
  return (await response.json()) as { ok: boolean; next?: "enroll" | "totp" | null };
}
