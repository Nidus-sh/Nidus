/**
 * Browser side of the PWA: service worker registration and updates, the
 * install prompt, and keeping `<meta name="theme-color">` in step with the
 * page. Everything here is a no-op during SSR.
 */
import { useEffect, useSyncExternalStore } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PwaState = {
  /** Chromium's deferred install prompt, when the browser offers one. */
  canPrompt: boolean;
  /** Already running as an installed app. */
  standalone: boolean;
  /** iPhone/iPad Safari, where installing is Share → Add to Home Screen. */
  iosSafari: boolean;
  /** A new service worker is installed and waiting. */
  updateReady: boolean;
};

const SERVER_STATE: PwaState = { canPrompt: false, standalone: false, iosSafari: false, updateReady: false };
let state: PwaState = SERVER_STATE;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;
let started = false;
const listeners = new Set<() => void>();

function set(next: Partial<PwaState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iOS/iPadOS Safari (not Chrome/Firefox/Edge on iOS, which cannot add to the home screen the same way). */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent);
  return ios && !otherBrowser && /Safari/.test(userAgent);
}

/** Start listening for install prompts and register the service worker (production only). */
export function startPwa() {
  if (started || typeof window === "undefined") return;
  started = true;
  // Through set(), so components that subscribed before this ran (the shell's install item) see it.
  set({
    standalone: isStandalone(),
    iosSafari: isIosSafari(navigator.userAgent, navigator.maxTouchPoints ?? 0),
  });
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    set({ canPrompt: false, standalone: true });
  });
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    void registerServiceWorker();
  } else if ("serviceWorker" in navigator) {
    // A dev server never runs the worker; drop one left from a production build on the same origin.
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) void registration.unregister();
    });
  }
}

const SEEN_VERSIONS_KEY = "nidus-sw-seen-versions";
const PAGE_LOADED_AT = typeof performance !== "undefined" ? performance.timeOrigin : 0;
let interacted = false;

/** Pages before sign-in. An update found here applies on the next page load instead of a toast. */
export function isPreAuthPath(pathname: string): boolean {
  return /^\/(sign-in|signup|start|forgot-password|reset-password|accept-invite|verify-email|sign-receipt|unsubscribe)(\/|$)/.test(pathname);
}

/**
 * What to do with a waiting worker. A build this browser already ran (a stale
 * edge answering with the previous sw.js) is ignored. A page that just loaded
 * and has not been touched switches quietly. Otherwise the toast asks.
 */
export function updateDecision(input: {
  version: string | null;
  seenVersions: readonly string[];
  pathname: string;
  msSinceLoad: number;
  interacted: boolean;
}): "ignore" | "apply" | "defer" | "prompt" {
  if (input.version && input.seenVersions.includes(input.version)) return "ignore";
  if (!input.interacted && input.msSinceLoad < 10_000) return "apply";
  if (isPreAuthPath(input.pathname)) return "defer";
  return "prompt";
}

function readSeenVersions(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SEEN_VERSIONS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function rememberVersion(version: string | null) {
  if (!version) return;
  try {
    const seen = readSeenVersions().filter((value) => value !== version);
    localStorage.setItem(SEEN_VERSIONS_KEY, JSON.stringify([version, ...seen].slice(0, 10)));
  } catch {
    // Storage blocked: the guard just does not apply.
  }
}

/** Ask a worker for its build version. Null when it does not answer (an older worker). */
function workerVersion(worker: ServiceWorker | null): Promise<string | null> {
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 2000);
    channel.port1.onmessage = (event: MessageEvent<{ version?: unknown }>) => {
      window.clearTimeout(timer);
      resolve(typeof event.data?.version === "string" ? event.data.version : null);
    };
    worker.postMessage({ type: "GET_VERSION" }, [channel.port2]);
  });
}

async function onUpdateWaiting(worker: ServiceWorker) {
  if (waitingWorker === worker) return;
  const decision = updateDecision({
    version: await workerVersion(worker),
    seenVersions: readSeenVersions(),
    pathname: window.location.pathname,
    msSinceLoad: Date.now() - PAGE_LOADED_AT,
    interacted,
  });
  if (decision === "ignore") return;
  waitingWorker = worker;
  if (decision === "apply") applyUpdate();
  else if (decision === "prompt") set({ updateReady: true });
  // "defer": leave it waiting. The next page load (after sign-in) applies it quietly.
}

async function registerServiceWorker() {
  const markInteracted = () => {
    interacted = true;
  };
  window.addEventListener("pointerdown", markInteracted, { once: true, capture: true });
  window.addEventListener("keydown", markInteracted, { once: true, capture: true });
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    void workerVersion(registration.active).then(rememberVersion);
    const track = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        // "installed" with an existing controller means an update is waiting.
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          void onUpdateWaiting(worker);
        }
      });
    };
    if (registration.waiting && navigator.serviceWorker.controller) {
      void onUpdateWaiting(registration.waiting);
    }
    track(registration.installing);
    registration.addEventListener("updatefound", () => track(registration.installing));
    // Installed apps can stay open for days; look for a new deploy hourly and when brought back.
    window.setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
    });
  } catch {
    // Private mode or a blocked worker: the site works the same without it.
  }
}

/** Switch to the waiting service worker, then reload once it takes control. */
export function applyUpdate() {
  if (!waitingWorker) {
    window.location.reload();
    return;
  }
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
}

/** Show the browser's install prompt. Returns true when the person accepted. */
export async function promptInstall(): Promise<boolean> {
  const prompt = deferredPrompt;
  if (!prompt) return false;
  deferredPrompt = null;
  set({ canPrompt: false });
  await prompt.prompt();
  const choice = await prompt.userChoice;
  return choice.outcome === "accepted";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePwaState(): PwaState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
}

/** Read a CSS color as `#rrggbb` (theme-color needs a color every browser parses). */
function toHex(color: string): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = "#000000";
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  if (a === 0) return null;
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

export const THEME_COLOR_META_ID = "nidus-theme-color";

/**
 * Keep the browser chrome (Android status bar, installed app title bar) the
 * same color as the page header: follows light/dark and the company tint.
 * `selector` picks the element whose background to copy (falls back to body).
 */
export function useThemeColorSync(trigger: unknown, selector = "[data-theme-color-source]") {
  useEffect(() => {
    const meta = document.getElementById(THEME_COLOR_META_ID) as HTMLMetaElement | null;
    if (!meta) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const source = document.querySelector<HTMLElement>(selector) ?? document.body;
        const hex = toHex(getComputedStyle(source).backgroundColor);
        if (hex && meta.content !== hex) meta.content = hex;
      });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]');
    if (wrapper) observer.observe(wrapper, { attributes: true, attributeFilter: ["class", "style"] });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [trigger, selector]);
}
