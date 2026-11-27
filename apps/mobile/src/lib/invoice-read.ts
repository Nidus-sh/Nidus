export { READ_BY, readOnDevice, unavailableReason } from "../../modules/invoice-reader/src";

/** "Apple Intelligence on a device", "anthropic claude-…". */
export function readByLabel(readBy: string | null | undefined) {
  if (!readBy) return null;
  return readBy.startsWith("apple:") ? "Apple Intelligence on a device" : readBy.replace(/:/g, " ");
}
