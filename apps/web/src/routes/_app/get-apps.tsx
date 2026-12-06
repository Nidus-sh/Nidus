import { api } from "@itam/convex/api";
import { DOWNLOAD_PLATFORM_LABELS, formatInstallerSize, readConvexError, type DownloadPlatform } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Download, Laptop, Monitor, Smartphone, Terminal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AppStoreBadge, AppStoreCredit } from "~/components/app-store-badge";
import { Page, PageHeader } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/_app/get-apps")({
  head: () => ({ meta: [{ title: "Get the apps · Nidus" }] }),
  component: GetAppsPage,
});

function GetAppsPage() {
  const view = useQuery(api.appDownloads.downloads, {});
  return (
    <Page>
      <PageHeader
        title="Get the apps"
        description="Nidus runs on iPhone, iPad, Android, Mac, Windows, and Linux. Sign in with your company account on each one."
      />
      {view ? (
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Smartphone className="size-5" aria-hidden /> iPhone and iPad
              </CardTitle>
              <CardDescription>Scan, assign, and count from the App Store app.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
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
            <InstallerCard platform="android" icon={<Smartphone className="size-5" aria-hidden />} release={view.android} />
          ) : null}
          {view.downloadsEnabled ? (
            <>
              {view.macEnabled ? (
                <InstallerCard platform="mac" icon={<Laptop className="size-5" aria-hidden />} release={view.mac} />
              ) : null}
              {view.windowsEnabled ? (
                <InstallerCard platform="windows" icon={<Monitor className="size-5" aria-hidden />} release={view.windows} />
              ) : null}
              {view.linuxEnabled ? (
                <InstallerCard platform="linux" icon={<Terminal className="size-5" aria-hidden />} release={view.linux} />
              ) : null}
            </>
          ) : (
            <Card className="lg:col-span-2 xl:col-span-3">
              <CardHeader>
                <CardTitle>Downloads are paused</CardTitle>
                <CardDescription>
                  The Mac, Windows and Linux apps are temporarily unavailable. Ask your IT team for a copy, or check back later.
                </CardDescription>
              </CardHeader>
            </Card>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-56 rounded-lg" />
          <Skeleton className="h-56 rounded-lg" />
          <Skeleton className="h-56 rounded-lg" />
        </div>
      )}
    </Page>
  );
}

type Release = {
  version: string;
  fileName: string;
  size: number | null;
  sha256: string | null;
  externalUrl: string | null;
  notes: string | null;
  publishedAt: number;
} | null;

function InstallerCard({ platform, icon, release }: { platform: DownloadPlatform; icon: ReactNode; release: Release }) {
  const label = DOWNLOAD_PLATFORM_LABELS[platform];
  const link = useMutation(api.appDownloads.downloadLink);
  const [pending, setPending] = useState(false);

  const download = () => {
    setPending(true);
    void link({ platform })
      .then(({ url }) => {
        // A fresh link each time: the link expires within a day.
        window.location.assign(url);
      })
      .catch((caught: unknown) => toast.error(readConvexError(caught, "The download could not start.")))
      .finally(() => setPending(false));
  };

  const details = release
    ? [`Version ${release.version}`, release.size == null ? "Hosted on GitHub" : formatInstallerSize(release.size)].join(" · ")
    : "Not published yet.";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon} {label} app
        </CardTitle>
        <CardDescription>{details}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {release?.notes ? <p className="text-muted-foreground">{release.notes}</p> : null}
        {release?.sha256 ? (
          <p className="break-all font-mono text-xs text-muted-foreground" title="Compare this with the file you downloaded">
            SHA-256 {release.sha256}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        {release?.externalUrl ? (
          <Button asChild>
            <a href={release.externalUrl} target="_blank" rel="noopener noreferrer">
              <Download aria-hidden /> Download for {label}
            </a>
          </Button>
        ) : (
          <Button type="button" disabled={!release || pending} onClick={download}>
            <Download aria-hidden /> {pending ? "Starting…" : `Download for ${label}`}
          </Button>
        )}
        {release ? <p className="text-xs text-muted-foreground">{release.fileName}</p> : null}
      </CardFooter>
    </Card>
  );
}
