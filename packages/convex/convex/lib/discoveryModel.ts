import { normalizeSerial } from "@itam/shared";

export const DISCOVERY_DEVICE_CAP = 200;
export const DISCOVERY_PAGE_CAP = 5;

export type DiscoveryProvider = "intune" | "datto";

export type SourceDevice = {
  externalId: string;
  name: string;
  /**
   * False when `name` is a fallback (model/serial or a placeholder) rather
   * than the device's own name. Undefined means it is the device's name.
   */
  nameFromDevice?: boolean;
  serialRaw?: string;
  manufacturer?: string;
  model?: string;
  operatingSystem?: string;
  userPrincipalName?: string;
};

export type NormalizedDevice = {
  externalId: string;
  name: string;
  nameFromDevice?: boolean;
  serialRaw: string | null;
  serialNormalized: string | null;
  manufacturer: string | null;
  model: string | null;
  operatingSystem: string | null;
  userPrincipalName: string | null;
};

export type DiscoveryBucket = "new" | "proposed" | "conflict" | "ignored" | "approved" | "absent";

const FIELD_KEYS = ["name", "manufacturer", "model"] as const;

export function cleanText(value: string | undefined, max: number) {
  const trimmed = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, max);
}

export function normalizeDevice(device: SourceDevice): NormalizedDevice | null {
  const externalId = cleanText(device.externalId, 200);
  if (!externalId) {
    return null;
  }
  const serialRaw = cleanText(device.serialRaw, 120);
  const serialNormalized = serialRaw ? normalizeSerial(serialRaw) : "";
  const name = cleanText(device.name, 200);
  return {
    externalId,
    name: name ?? "Unnamed device",
    nameFromDevice: Boolean(name) && device.nameFromDevice !== false,
    serialRaw,
    serialNormalized: serialNormalized || null,
    manufacturer: cleanText(device.manufacturer, 120),
    model: cleanText(device.model, 120),
    operatingSystem: cleanText(device.operatingSystem, 120),
    userPrincipalName: cleanText(device.userPrincipalName, 200),
  };
}

export function sourcePayload(source: DiscoveryProvider, device: NormalizedDevice) {
  return JSON.stringify({
    recordKind: "external_source",
    source,
    externalId: device.externalId,
    name: device.name,
    serialRaw: device.serialRaw,
    manufacturer: device.manufacturer,
    model: device.model,
    operatingSystem: device.operatingSystem,
    userPrincipalName: device.userPrincipalName,
  });
}

function comparable(value: string | null | undefined) {
  const trimmed = value?.trim().toLowerCase() ?? "";
  return trimmed || null;
}

export function valuesDiffer(left: string | null | undefined, right: string | null | undefined) {
  const a = comparable(left);
  const b = comparable(right);
  return a !== null && b !== null && a !== b;
}

export function disagreementFlags(
  device: Pick<NormalizedDevice, "name" | "manufacturer" | "model">,
  peers: Array<Pick<NormalizedDevice, "name" | "manufacturer" | "model"> & { source: string }>,
) {
  const flags: string[] = [];
  for (const key of FIELD_KEYS) {
    if (peers.some((peer) => valuesDiffer(device[key], peer[key]))) {
      flags.push(`disagree:${key}`);
    }
  }
  if (flags.length > 0) {
    flags.push("precedence:intune");
  }
  return flags;
}

export function assetFieldFlags(
  device: Pick<NormalizedDevice, "name" | "manufacturer" | "model">,
  asset: { name: string; make?: string; model?: string } | null,
) {
  if (!asset) {
    return [];
  }
  const flags: string[] = [];
  if (valuesDiffer(device.name, asset.name)) {
    flags.push("asset_field:name");
  }
  if (valuesDiffer(device.manufacturer, asset.make)) {
    flags.push("asset_field:make");
  }
  if (valuesDiffer(device.model, asset.model)) {
    flags.push("asset_field:model");
  }
  return flags;
}

export function classifyOpenCandidate(input: {
  serial: string | null;
  matchCount: number;
  disagreement: boolean;
  assetFieldMismatch: boolean;
}) {
  const flags: string[] = [];
  if (!input.serial) {
    flags.push("serial_missing");
  }
  if (input.serial && input.matchCount > 1) {
    flags.push("serial_ambiguous");
  }
  const conflict =
    flags.includes("serial_ambiguous") || input.disagreement || input.assetFieldMismatch;
  const propose = Boolean(input.serial) && input.matchCount === 1;
  return {
    status: conflict ? ("conflict" as const) : ("pending" as const),
    propose,
    flags,
  };
}

export function suggestAssetTag(source: DiscoveryProvider, device: NormalizedDevice, suffix: number) {
  const prefix = source === "intune" ? "INT" : "DAT";
  const body = (device.serialNormalized || device.externalId).replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
  const tail = suffix > 1 ? `-${suffix}` : "";
  return `${prefix}-${body || "DEVICE"}${tail}`.slice(0, 40);
}

export const SAMPLE_DEVICES: Record<DiscoveryProvider, SourceDevice[]> = {
  intune: [
    {
      externalId: "sample-intune-new",
      name: "SAMPLE-NEW-LAPTOP",
      serialRaw: "SAMPLE-NEW-001",
      manufacturer: "Dell",
      model: "Latitude 5450",
      operatingSystem: "Windows 11",
      userPrincipalName: "preview.user@nidus.localhost",
    },
    {
      externalId: "sample-intune-shared",
      name: "SAMPLE-SHARED-LAPTOP",
      serialRaw: "SAMPLE-SHARED-001",
      manufacturer: "Lenovo",
      model: "ThinkPad T14",
      operatingSystem: "Windows 11",
    },
  ],
  datto: [
    {
      externalId: "sample-datto-shared",
      name: "SAMPLE-SHARED-LAPTOP",
      serialRaw: "SAMPLE-SHARED-001",
      manufacturer: "Lenovo",
      model: "ThinkPad T14s",
      operatingSystem: "Windows 11",
    },
    {
      externalId: "sample-datto-only",
      name: "SAMPLE-DATTO-DESKTOP",
      serialRaw: "SAMPLE-DATTO-001",
      manufacturer: "Dell",
      model: "OptiPlex",
    },
  ],
};

export function sampleDevices(provider: DiscoveryProvider) {
  return SAMPLE_DEVICES[provider];
}

const INTUNE_DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Intune admin center URL for a managed device's Overview blade.
 * Takes the Intune managed device id (Graph deviceManagement/managedDevices/{id}),
 * not the Entra device object id. Returns null when the id is not a GUID, so a
 * bad or sample id never ends up in a link.
 */
export function intuneDeviceUrl(managedDeviceId: string): string | null {
  const id = managedDeviceId.trim();
  if (!INTUNE_DEVICE_ID.test(id)) {
    return null;
  }
  return `https://intune.microsoft.com/#view/Microsoft_Intune_Devices/DeviceSettingsMenuBlade/~/overview/mdmDeviceId/${id.toLowerCase()}`;
}
