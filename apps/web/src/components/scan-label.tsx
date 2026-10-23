import { renderSVG } from "uqr";

const SAFE_PAYLOAD = /^[A-Za-z0-9:._/-]{1,80}$/;

export function ScanLabel({ title, payload }: { title: string; payload: string }) {
  const svg = SAFE_PAYLOAD.test(payload) ? renderSVG(payload, { ecc: "M", border: 1 }) : null;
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
