import type { useRouter } from "expo-router";

type Router = ReturnType<typeof useRouter>;

/**
 * The scanner as a picker: a form opens `/scan?mode=pick` and awaits the code
 * (a location label, a serial…). Only one pick runs at a time.
 */
let pending: ((code: string | null) => void) | null = null;

export function pickCode(router: Router, title = "Scan"): Promise<string | null> {
  pending?.(null);
  return new Promise((resolve) => {
    pending = resolve;
    router.push({ pathname: "/scan", params: { mode: "pick", title } });
  });
}

/** Called by the scanner: true when a form was waiting for this code. */
export function deliverPickedCode(code: string | null) {
  if (!pending) return false;
  const resolve = pending;
  pending = null;
  resolve(code);
  return true;
}

export function isPicking() {
  return pending != null;
}

/**
 * Continuous scanning (counts): the scanner stays open and hands every new code
 * to `onCode`, which returns a short line to show ("Counted LT-1002").
 */
let multi: ((code: string) => string | null) | null = null;

export function startMultiScan(router: Router, onCode: (code: string) => string | null, title = "Scan") {
  multi = onCode;
  router.push({ pathname: "/scan", params: { mode: "multi", title } });
}

export function deliverMultiCode(code: string) {
  return multi ? multi(code) : null;
}

export function endMultiScan() {
  multi = null;
}
