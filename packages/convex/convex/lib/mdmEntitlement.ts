import { MDM_SOURCES, type ExternalSource, type MdmSource } from "@itam/shared";

export function isMdmSource(provider: string): provider is MdmSource {
  return (MDM_SOURCES as readonly string[]).includes(provider);
}

/**
 * Which plan entitlement a device source needs. Intune comes with the Entra
 * add-on; Datto, Jamf, Kandji and Google Workspace share the Datto (RMM/MDM)
 * add-on, so billing needs no new product. See DECISIONS.md.
 */
export function entitlementFor(provider: ExternalSource): "intune" | "datto" {
  return provider === "intune" ? "intune" : "datto";
}
