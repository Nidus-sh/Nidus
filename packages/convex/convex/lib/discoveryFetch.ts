import {
  DISCOVERY_DEVICE_CAP,
  DISCOVERY_PAGE_CAP,
  type SourceDevice,
} from "./discoveryModel";
import type { DattoRuntime, IntuneRuntime } from "./discoverySettings";
import { outboundFetch } from "./outbound";

function asRecord(value: unknown) {
  if (!value || typeof value !== "object") {
    return null;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

/** Trimmed, whitespace-collapsed text, or undefined when blank. */
function filled(value: unknown) {
  const trimmed = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return trimmed || undefined;
}

/**
 * The asset name for an Intune managed device: the device name as Intune
 * shows it (e.g. LT-KROFNRKAN), trimmed. Falls back to managedDeviceName,
 * then model + serial. Never the user's name. `nameFromDevice` is false for
 * the model/serial fallback so a resync never swaps a real name for it.
 */
export function intuneDeviceName(item: Record<string, unknown>) {
  const deviceName = filled(item.deviceName) ?? filled(item.managedDeviceName);
  if (deviceName) {
    return { name: deviceName, nameFromDevice: true };
  }
  const fallback = [filled(item.model), filled(item.serialNumber)].filter(Boolean).join(" ");
  return { name: fallback || "Unnamed device", nameFromDevice: false };
}

export function parseIntunePage(body: unknown): { devices: SourceDevice[]; nextUrl: string | null } {
  const record = asRecord(body);
  const rows = Array.isArray(record?.value) ? record.value : [];
  const devices: SourceDevice[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    if (!item) {
      continue;
    }
    const externalId = text(item.id);
    if (!externalId) {
      continue;
    }
    const { name, nameFromDevice } = intuneDeviceName(item);
    devices.push({
      externalId,
      name,
      nameFromDevice,
      serialRaw: text(item.serialNumber),
      manufacturer: text(item.manufacturer),
      model: text(item.model),
      operatingSystem: text(item.operatingSystem),
      userPrincipalName: text(item.userPrincipalName),
    });
  }
  const next = text(record?.["@odata.nextLink"]);
  const nextUrl = next && next.startsWith("https://graph.microsoft.com/") ? next : null;
  return { devices, nextUrl };
}

/** Datto's device `id` is a number in the API; keep it as a digit string. */
function dattoNumericId(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  return typeof value === "string" && /^[0-9]+$/.test(value.trim()) ? value.trim() : undefined;
}

export function parseDattoPage(body: unknown, apiOrigin: string): { devices: SourceDevice[]; nextUrl: string | null } {
  const record = asRecord(body);
  const rows = Array.isArray(record?.devices) ? record.devices : Array.isArray(record?.value) ? record.value : [];
  const devices: SourceDevice[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    if (!item) {
      continue;
    }
    const externalId = text(item.uid) ?? text(item.id) ?? text(item.deviceUid);
    // Devices in Datto's recycle bin are still listed, flagged `deleted`.
    if (!externalId || item.deleted === true) {
      continue;
    }
    devices.push({
      externalId,
      name: text(item.hostname) ?? text(item.deviceName) ?? text(item.name) ?? "Unnamed device",
      serialRaw: text(item.serialNumber) ?? text(item.serial),
      manufacturer: text(item.manufacturer),
      model: text(item.model),
      operatingSystem: text(item.operatingSystem),
      consoleDeviceId: dattoNumericId(item.id),
      portalUrl: text(item.portalUrl),
      // Datto has spelled this both ways across releases.
      webRemoteUrl: text(item.webRemoteUrl) ?? text(item.webRemoteURL),
      // Only Windows/Mac/Linux agents ("device") have a hardware audit; ESXi hosts and printers do not.
      dattoAuditable: (text(item.deviceClass) ?? "device") === "device",
    });
  }
  const page = asRecord(record?.pageDetails);
  const next = text(page?.nextPageUrl) ?? text(record?.nextPageUrl);
  let nextUrl: string | null = null;
  if (next) {
    try {
      const url = new URL(next);
      if (url.origin === apiOrigin && url.protocol === "https:") {
        nextUrl = url.toString();
      }
    } catch {
      nextUrl = null;
    }
  }
  return { devices, nextUrl };
}

/** Serial, make and model from a Datto device audit (`/api/v2/audit/device/{uid}`); the device list has none of them. */
export function parseDattoAudit(body: unknown) {
  const audit = asRecord(body);
  const bios = asRecord(audit?.bios);
  const system = asRecord(audit?.systemInfo);
  const board = asRecord(audit?.baseBoard);
  return {
    serialRaw: text(bios?.serialNumber) ?? text(board?.serialNumber),
    manufacturer: text(system?.manufacturer),
    model: text(system?.model),
  };
}

async function statusError(response: Response, label: string) {
  throw new Error(`${label} failed (${response.status}).`);
}

export async function fetchIntuneDevices(config: IntuneRuntime, fetchImpl: typeof fetch = outboundFetch) {
  const tokenResponse = await fetchImpl(
    `https://login.microsoftonline.com/${encodeURIComponent(config.directoryId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: "https://graph.microsoft.com/.default",
      }),
    },
  );
  if (!tokenResponse.ok) {
    await statusError(tokenResponse, "Intune token request");
  }
  const tokenBody = asRecord(await tokenResponse.json());
  const accessToken = text(tokenBody?.access_token);
  if (!accessToken) {
    throw new Error("Intune token request failed (no token).");
  }
  const devices: SourceDevice[] = [];
  let url: string | null =
    "https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$top=100";
  for (let page = 0; page < DISCOVERY_PAGE_CAP && url; page += 1) {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    });
    if (!response.ok) {
      await statusError(response, "Intune device list");
    }
    const parsed = parseIntunePage(await response.json());
    devices.push(...parsed.devices);
    url = devices.length >= DISCOVERY_DEVICE_CAP ? null : parsed.nextUrl;
  }
  return devices.slice(0, DISCOVERY_DEVICE_CAP);
}

function basicAuth(apiKey: string, apiSecret: string) {
  const bytes = new TextEncoder().encode(`${apiKey}:${apiSecret}`);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

const DATTO_AUDIT_CONCURRENCY = 4;

export async function fetchDattoDevices(config: DattoRuntime, fetchImpl: typeof fetch = outboundFetch) {
  const origin = new URL(config.apiUrl).origin;
  // Datto RMM's token endpoint uses the fixed client `public-client`/`public`;
  // the API key and API secret key go in as the username and password.
  const tokenResponse = await fetchImpl(`${config.apiUrl}/auth/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth("public-client", "public")}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "password",
      username: config.apiKey,
      password: config.apiSecret,
    }),
  });
  if (!tokenResponse.ok) {
    await statusError(tokenResponse, "Datto token request");
  }
  const tokenBody = asRecord(await tokenResponse.json());
  const accessToken = text(tokenBody?.access_token);
  if (!accessToken) {
    throw new Error("Datto token request failed (no token).");
  }
  const devices: SourceDevice[] = [];
  let url: string | null = `${config.apiUrl}/api/v2/account/devices?max=100`;
  for (let page = 0; page < DISCOVERY_PAGE_CAP && url; page += 1) {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    });
    if (!response.ok) {
      await statusError(response, "Datto device list");
    }
    const parsed = parseDattoPage(await response.json(), origin);
    devices.push(...parsed.devices);
    url = devices.length >= DISCOVERY_DEVICE_CAP ? null : parsed.nextUrl;
  }
  const capped = devices.slice(0, DISCOVERY_DEVICE_CAP);
  // The device list has no serial number, make or model, so serial matching
  // needs each device's audit. A failed audit leaves that device without them.
  const queue = capped.filter((device) => device.dattoAuditable);
  const worker = async () => {
    for (let device = queue.shift(); device; device = queue.shift()) {
      try {
        const response = await fetchImpl(`${config.apiUrl}/api/v2/audit/device/${encodeURIComponent(device.externalId)}`, {
          headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        });
        if (!response.ok) continue;
        const audit = parseDattoAudit(await response.json());
        device.serialRaw ??= audit.serialRaw;
        device.manufacturer ??= audit.manufacturer;
        device.model ??= audit.model;
      } catch {
        // Keep the device from the list.
      }
    }
  };
  await Promise.all(Array.from({ length: DATTO_AUDIT_CONCURRENCY }, worker));
  for (const device of capped) delete device.dattoAuditable;
  return capped;
}
