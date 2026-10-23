const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-f:]{3,64}$/;

/** First trustworthy client address, or null when the request does not carry one. */
export function clientIpFromRequest(request: Request | undefined) {
  if (!request) {
    return null;
  }
  return (
    normalizeClientIp(request.headers.get("cf-connecting-ip")) ??
    normalizeClientIp(request.headers.get("x-real-ip")) ??
    normalizeClientIp(request.headers.get("x-forwarded-for")?.split(",")[0])
  );
}

export function normalizeClientIp(value: string | null | undefined) {
  if (!value) {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  if (IPV4.test(trimmed)) {
    if (trimmed.split(".").some((part) => Number(part) > 255)) {
      return null;
    }
    return trimmed;
  }
  if (IPV6.test(trimmed) && trimmed.includes(":")) {
    return trimmed;
  }
  return null;
}
