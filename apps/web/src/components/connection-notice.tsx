import { useConvexConnectionState } from "convex/react";
import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";

/** How long the live connection may be missing before the page says so. */
const SLOW_AFTER_MS = 4000;

/**
 * Pages fill in over Convex's live connection, so until it is up they show
 * skeletons. On a slow or flaky network that can last a while with nothing to
 * say why. After a few seconds without a connection this says it is still
 * connecting (the client keeps retrying on its own) and offers a reload.
 */
export function ConnectionNotice() {
  const state = useConvexConnectionState();
  const down = !state.isWebSocketConnected;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!down) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [down]);
  if (!down || !slow) return null;
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2 text-sm">
      <WifiOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 text-muted-foreground">
        {state.hasEverConnected ? "Connection lost. Reconnecting…" : "Still connecting. This can take a moment on a slow network."}
      </span>
      <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}
