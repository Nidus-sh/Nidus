import {
  dymoLabelXml,
  dymoPagePlans,
  dymoPrintParamsXml,
  parseDymoPrinters,
  type DymoLabelPlan,
  type DymoPagePlan,
  type DymoPrinter,
  type DymoTwinTurboRoll,
  type LabelContent,
  type LabelSizeId,
} from "@itam/shared";

/**
 * Client for DYMO Connect's web service, which runs on the user's own
 * computer (https://127.0.0.1:41951-41960, or localhost on older installs).
 * It lists LabelWriters and prints a label file straight to one, with no
 * print dialog. Nothing is sent anywhere but this machine.
 */

const PATH = "DYMO/DLS/Printing";
const FIRST_PORT = 41951;
const LAST_PORT = 41960;
const HOSTS = ["127.0.0.1", "localhost"] as const;
const CHECK_TIMEOUT_MS = 3000;
const COMMAND_TIMEOUT_MS = 10_000;
const PRINT_TIMEOUT_MS = 30_000;
const SERVICE_KEY = "itam.dymoService.v1";

export type DymoService = { host: (typeof HOSTS)[number]; port: number };

function serviceUrl(service: DymoService, command: string) {
  return `https://${service.host}:${service.port}/${PATH}/${command}`;
}

/** The service answers with JSON when it can (`true`, a quoted XML string) and plain text otherwise. */
async function readResult(response: Response) {
  const body = await response.text();
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
}

async function command(service: DymoService, name: string, init: RequestInit = {}, timeoutMs = COMMAND_TIMEOUT_MS) {
  const response = await fetch(serviceUrl(service, name), {
    ...init,
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`DYMO Connect could not ${name === "PrintLabel" ? "print the label" : "answer"} (${response.status}).`);
  }
  return await readResult(response);
}

async function isRunning(service: DymoService) {
  try {
    const result = await command(service, "StatusConnected", {}, CHECK_TIMEOUT_MS);
    return result === true || result === "true";
  } catch {
    return false;
  }
}

function readCachedService(): DymoService | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(SERVICE_KEY) ?? "null") as Partial<DymoService> | null;
    if (
      value &&
      (HOSTS as readonly string[]).includes(value.host ?? "") &&
      typeof value.port === "number" &&
      value.port >= FIRST_PORT &&
      value.port <= LAST_PORT
    ) {
      return value as DymoService;
    }
  } catch {
    // Unreadable storage: probe again.
  }
  return null;
}

function cacheService(service: DymoService | null) {
  try {
    if (service) {
      window.localStorage.setItem(SERVICE_KEY, JSON.stringify(service));
    } else {
      window.localStorage.removeItem(SERVICE_KEY);
    }
  } catch {
    // Private mode: probe again next time.
  }
}

/** Finds the running service: the last port that worked, then every port on 127.0.0.1, then localhost. */
export async function findDymoService(): Promise<DymoService | null> {
  const cached = readCachedService();
  if (cached && (await isRunning(cached))) {
    return cached;
  }
  for (const host of HOSTS) {
    const candidates: DymoService[] = [];
    for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) {
      candidates.push({ host, port });
    }
    try {
      const found = await Promise.any(
        candidates.map(async (service) => {
          if (await isRunning(service)) return service;
          throw new Error("not running");
        }),
      );
      cacheService(found);
      return found;
    } catch {
      // None on this host.
    }
  }
  cacheService(null);
  return null;
}

/** LabelWriter printers DYMO Connect knows about, connected ones first. */
export async function listDymoPrinters(service: DymoService): Promise<DymoPrinter[]> {
  const result = await command(service, "GetPrinters");
  const printers = parseDymoPrinters(typeof result === "string" ? result : "");
  return printers.sort((left, right) => Number(right.isConnected) - Number(left.isConnected));
}

function drawLabel(ctx: CanvasRenderingContext2D, label: DymoLabelPlan) {
  ctx.fillStyle = "#000";
  for (const op of label.ops) {
    if (op.kind === "qr") {
      op.matrix.forEach((row, r) => {
        row.forEach((dark, c) => {
          if (dark) ctx.fillRect(op.x + c * op.module, op.y + r * op.module, op.module, op.module);
        });
      });
      continue;
    }
    ctx.font = `600 ${op.fontPx}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = op.align;
    const top = op.y + (op.height - op.lines.length * op.lineHeightPx) / 2;
    const x = op.align === "center" ? op.x + op.width / 2 : op.x;
    op.lines.forEach((line, index) => {
      // maxWidth squeezes a line rather than letting a wider system font spill off the label.
      ctx.fillText(line, x, top + op.lineHeightPx * (index + 0.5), op.width);
    });
  }
}

/**
 * Draws one printed page at the LabelWriter's 300 dpi and returns it as
 * base64 PNG. Pixels are thresholded to pure black and white, which is all a
 * thermal head prints, so DYMO does not dither grey text edges.
 */
export function renderDymoPage(plan: DymoPagePlan): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(plan.width);
  canvas.height = Math.ceil(plan.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("This browser cannot draw the label.");
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const slot of plan.slots) {
    ctx.save();
    ctx.translate(slot.x, slot.y);
    if (slot.rotate === -90) ctx.rotate(-Math.PI / 2);
    drawLabel(ctx, slot.label);
    ctx.restore();
  }
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const ink = (pixels[i] ?? 255) * 0.299 + (pixels[i + 1] ?? 255) * 0.587 + (pixels[i + 2] ?? 255) * 0.114 < 160 ? 0 : 255;
    pixels[i] = ink;
    pixels[i + 1] = ink;
    pixels[i + 2] = ink;
    pixels[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}

export type DymoPrintJob = {
  labels: LabelContent[];
  sizeId: LabelSizeId;
  copies: number;
  printerName: string;
  roll?: DymoTwinTurboRoll;
  title?: string;
  onProgress?: (done: number, total: number) => void;
};

/**
 * Prints straight to a LabelWriter on the right paper. One request per
 * distinct page, with DYMO doing the copies. Returns the physical label count.
 */
export async function printWithDymo(service: DymoService, job: DymoPrintJob) {
  const plan = dymoPagePlans({ labels: job.labels, sizeId: job.sizeId, copies: job.copies });
  if (!plan.ok) {
    throw new Error(plan.error);
  }
  for (const [index, page] of plan.pages.entries()) {
    const body = new URLSearchParams({
      printerName: job.printerName,
      printParamsXml: dymoPrintParamsXml({ copies: page.copies, jobTitle: job.title, roll: job.roll }),
      labelXml: dymoLabelXml(job.sizeId, renderDymoPage(page)),
      labelSetXml: "",
    });
    await command(service, "PrintLabel", { method: "POST", body }, PRINT_TIMEOUT_MS);
    job.onProgress?.(index + 1, plan.pages.length);
  }
  return { labelCount: plan.labelCount, rejected: plan.rejected };
}
