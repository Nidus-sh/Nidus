import { Download, PlusSquare, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { applyUpdate, promptInstall, startPwa, usePwaState, useThemeColorSync } from "~/lib/pwa-client";

/** Mounted once in the root: service worker, install prompt capture, update toast, theme-color. */
export function PwaRoot({ pathname }: { pathname: string }) {
  const { updateReady } = usePwaState();
  useEffect(() => {
    startPwa();
  }, []);
  useThemeColorSync(pathname);
  useEffect(() => {
    if (!updateReady) return;
    toast("A new version of Nidus is ready.", {
      id: "pwa-update",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Reload", onClick: () => applyUpdate() },
    });
  }, [updateReady]);
  return null;
}

/** Whether "Install app" has anything to offer in this browser. */
export function useCanInstall() {
  const { canPrompt, iosSafari, standalone } = usePwaState();
  return !standalone && (canPrompt || iosSafari);
}

/** Show the native prompt, or the iOS steps when there is no prompt to show. */
export function useInstallAction() {
  const { canPrompt, iosSafari } = usePwaState();
  const [hintOpen, setHintOpen] = useState(false);
  const install = async () => {
    if (canPrompt) {
      const accepted = await promptInstall();
      if (accepted) toast.success("Nidus is installed. Open it from your home screen.");
      return;
    }
    if (iosSafari) setHintOpen(true);
  };
  return { install, hintOpen, setHintOpen };
}

export function InstallAppMenuItem({ onInstall }: { onInstall: () => void }) {
  const canInstall = useCanInstall();
  if (!canInstall) return null;
  return (
    <DropdownMenuItem onSelect={() => onInstall()}>
      <Download />
      Install app
    </DropdownMenuItem>
  );
}

export function IosInstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Nidus to your home screen</DialogTitle>
          <DialogDescription>Safari installs web apps from the Share menu.</DialogDescription>
        </DialogHeader>
        <ol className="grid gap-3 text-sm">
          <li className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted">
              <Share className="size-4" aria-hidden />
            </span>
            <span className="pt-1.5">
              Tap <strong>Share</strong> in the Safari toolbar.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted">
              <PlusSquare className="size-4" aria-hidden />
            </span>
            <span className="pt-1.5">
              Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </span>
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">
          The app opens full screen and keeps you signed in. Sign in once inside it: iOS keeps its storage
          separate from Safari.
        </p>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Got it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
