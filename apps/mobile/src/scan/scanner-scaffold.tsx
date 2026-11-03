import { BarcodeScanner } from "./barcode-scanner";

/** @deprecated Use BarcodeScanner. Kept so older imports still mount the one scanner. */
export function ScannerScaffold({ onCode }: { onCode?: (code: string) => void }) {
  return <BarcodeScanner onCode={(code) => onCode?.(code)} />;
}
