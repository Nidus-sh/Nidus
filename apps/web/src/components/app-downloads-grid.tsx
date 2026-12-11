import { api } from "@itam/convex/api";
import {
  DOWNLOAD_ARCH_LABELS,
  DOWNLOAD_ARCHES,
  DOWNLOAD_PLATFORM_LABELS,
  formatInstallerSize,
  readConvexError,
  type DownloadArch,
  type DownloadPlatform,
} from "@itam/shared";
import { useMutation } from "convex/react";
import { Download, Laptop, Monitor, Smartphone, Terminal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AppStoreBadge, AppStoreCredit } from "~/components/app-store-badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "~/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";

export type AppReleaseSummary = {
  arch: DownloadArch | null;
  version: string;
  fileName: string;
  size: number | null;
  sha256: string | null;
  externalUrl: string | null;
  notes: string | null;
  publishedAt: number;
} | null;

export type ArchReleases = Record<DownloadArch, AppReleaseSummary>;

export type AppDownloadsView = {
  appStoreUrl: string | null;
  downloadsEnabled: boolean;
  macEnabled: boolean;
  windowsEnabled: boolean;
  linuxEnabled: boolean;
  androidEnabled: boolean;
  mac: AppReleaseSummary;
  windows: AppReleaseSummary;
  windowsArches: ArchReleases;
  linux: AppReleaseSummary;
  linuxArches: ArchReleases;
  android: AppReleaseSummary;
};

const PLATFORM_SUMMARIES: Record<DownloadPlatform, string> = {
  android: "Scan, assign, and count on Android phones and tablets.",
  mac: "The full Nidus workspace for Mac, with on-device invoice reading.",
  windows: "The full Nidus workspace for Windows.",
  linux: "The full Nidus workspace for Linux as a Flatpak.",
};

function archOptionLabel(platform: DownloadPlatform, arch: DownloadArch): string {
  const base = DOWNLOAD_ARCH_LABELS[arch];
  return platform === "linux" ? `${base} · Flatpak` : base;
}

export function AppDownloadsGrid({
  view,
  isPublic = false,
}: {
  view: AppDownloadsView | undefined;
  isPublic?: boolean;
}) {
  if (!view) {
    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      <Card className="flex min-w-0 flex-col">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Smartphone className="size-5 shrink-0" aria-hidden /> iPhone and iPad
          </CardTitle>
          <CardDescription>Scan, assign, and count from the App Store app.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3">
          {view.appStoreUrl ? (
            <>
              <AppStoreBadge href={view.appStoreUrl} />
              <AppStoreCredit />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">The App Store link is not published yet.</p>
          )}
        </CardContent>
      </Card>
      {view.androidEnabled ? (
        <InstallerCard
          platform="android"
          icon={<Smartphone className="size-5" aria-hidden />}
          release={view.android}
          isPublic={isPublic}
        />
      ) : null}
      {view.downloadsEnabled ? (
        <>
          {view.macEnabled ? (
            <InstallerCard
              platform="mac"
              icon={<Laptop className="size-5" aria-hidden />}
              release={view.mac}
              isPublic={isPublic}
            />
          ) : null}
          {view.windowsEnabled ? (
            <InstallerCard
              platform="windows"
              icon={<Monitor className="size-5" aria-hidden />}
              release={view.windows}
              arches={view.windowsArches}
              isPublic={isPublic}
            />
          ) : null}
          {view.linuxEnabled ? (
            <InstallerCard
              platform="linux"
              icon={<Terminal className="size-5" aria-hidden />}
              release={view.linux}
              arches={view.linuxArches}
              isPublic={isPublic}
            />
          ) : null}
        </>
      ) : (
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Downloads are paused</CardTitle>
            <CardDescription>
              The Mac, Windows and Linux apps are temporarily unavailable. Ask your IT team for a copy, or check back later.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}

function InstallerCard({
  platform,
  icon,
  release,
  arches,
  isPublic,
}: {
  platform: DownloadPlatform;
  icon: ReactNode;
  release: AppReleaseSummary;
  arches?: ArchReleases;
  isPublic: boolean;
}) {
  const label = DOWNLOAD_PLATFORM_LABELS[platform];
  const link = useMutation(isPublic ? api.appDownloads.publicDownloadLink : api.appDownloads.downloadLink);
  const [selectedArch, setSelectedArch] = useState<DownloadArch>(() => (arches && !arches.x64 && arches.arm64 ? "arm64" : "x64"));
  const [pending, setPending] = useState(false);

  const activeRelease = arches ? arches[selectedArch] : release;
  const activeArch = arches ? selectedArch : undefined;

  const download = () => {
    setPending(true);
    void link({ platform, arch: activeArch })
      .then(({ url }) => {
        // A fresh link each time: signed R2 links expire within a day.
        window.location.assign(url);
      })
      .catch((caught: unknown) => toast.error(readConvexError(caught, "The download could not start.")))
      .finally(() => setPending(false));
  };

  const details = activeRelease
    ? [`Version ${activeRelease.version}`, activeRelease.size == null ? "Hosted on GitHub" : formatInstallerSize(activeRelease.size)].join(" · ")
    : "Not published yet.";

  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon} {label} app
        </CardTitle>
        <CardDescription>{details}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        {arches ? (
          <Select value={selectedArch} onValueChange={(value) => setSelectedArch(value as DownloadArch)}>
            <SelectTrigger aria-label={`${label} version`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOWNLOAD_ARCHES.map((arch) => (
                <SelectItem key={arch} value={arch}>
                  {archOptionLabel(platform, arch)}
                  {arches[arch] ? "" : " (not published)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {isPublic ? (
          <p className="text-muted-foreground">{PLATFORM_SUMMARIES[platform]}</p>
        ) : (
          <>
            {activeRelease?.notes ? (
              <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">{activeRelease.notes}</p>
            ) : null}
            {activeRelease?.sha256 ? (
              <p className="break-all font-mono text-xs text-muted-foreground" title="Compare this with the file you downloaded">
                SHA-256 {activeRelease.sha256}
              </p>
            ) : null}
          </>
        )}
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        {activeRelease?.externalUrl ? (
          <Button asChild>
            <a href={activeRelease.externalUrl} target="_blank" rel="noopener noreferrer">
              <Download aria-hidden /> Download for {label}
            </a>
          </Button>
        ) : (
          <Button type="button" disabled={!activeRelease || pending} onClick={download}>
            <Download aria-hidden /> {pending ? "Starting…" : `Download for ${label}`}
          </Button>
        )}
        {activeRelease ? <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{activeRelease.fileName}</p> : null}
      </CardFooter>
    </Card>
  );
}
