/**
 * A file chooser that reads clearly: a labelled button, what types are
 * accepted, and the chosen file's name, inside a drop zone. Replaces the
 * browser's bare "Choose File / No file chosen" input everywhere.
 */
import { FileText, Upload } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

export function FilePicker({
  id,
  accept,
  buttonLabel = "Choose file",
  hint,
  fileName,
  disabled,
  className,
  onFile,
}: {
  id?: string;
  accept?: string;
  /** e.g. "Choose CSV file". */
  buttonLabel?: string;
  /** Accepted types and size, e.g. "PDF, JPEG, PNG, or WebP, up to 25 MB." */
  hint?: string;
  /** Name to show as chosen. Omit to show the last file picked here. */
  fileName?: string | null;
  disabled?: boolean;
  className?: string;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const shown = fileName === undefined ? picked : fileName;

  function take(file: File | undefined) {
    if (!file) return;
    if (accept && !accepts(accept, file)) {
      toast.error(`${file.name} is not a file type this accepts.`);
      return;
    }
    setPicked(file.name);
    onFile(file);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!disabled) take(event.dataTransfer.files[0]);
  }

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-input bg-muted/30 px-3 py-3 transition-colors",
        dragging && "border-primary bg-primary/5",
        disabled && "opacity-60",
        className,
      )}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          take(event.target.files?.[0]);
          // Let the same file be chosen again after a change or a failure.
          event.target.value = "";
        }}
      />
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <Upload />
        {shown ? "Choose a different file" : buttonLabel}
      </Button>
      <div className="flex min-w-0 flex-1 flex-col text-sm">
        {shown ? (
          <span className="flex min-w-0 items-center gap-1.5 font-medium">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{shown}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">No file chosen yet. You can also drag a file here.</span>
        )}
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
    </div>
  );
}

/** Same matching as the input's accept attribute: extensions, exact types, and `type/*`. */
function accepts(accept: string, file: File) {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
    .some((token) => {
      if (token.startsWith(".")) return name.endsWith(token);
      if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
      return type === token;
    });
}
