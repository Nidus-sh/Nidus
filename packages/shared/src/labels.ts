export function assetLabelPayload(assetTag: string) {
  return assetTag.trim().toUpperCase();
}

export function stockLabelPayload(sku: string) {
  return `SKU:${sku.trim().toUpperCase()}`;
}

export function locationLabelPayload(code: string) {
  return `LOC:${code.trim().toUpperCase()}`;
}
