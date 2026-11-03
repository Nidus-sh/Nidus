import { labelQrSvg } from "@itam/shared";

export function ScanLabel({ title, payload }: { title: string; payload: string }) {
  // labelQrSvg returns null unless the payload passes SAFE_LABEL_PAYLOAD.
  const svg = labelQrSvg(payload);
  return (
    <div className="flex items-center gap-3 rounded-md border p-3">
      {svg ? (
        <div
          className="h-24 w-24 shrink-0 [&_svg]:h-full [&_svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : null}
      <div>
        <p className="text-xs text-muted-foreground">{title}</p>
        <p className="font-mono text-sm">{payload}</p>
      </div>
    </div>
  );
}
