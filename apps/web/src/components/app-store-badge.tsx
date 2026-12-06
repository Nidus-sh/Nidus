/**
 * Apple's "Download on the App Store" badge, used exactly as Apple supplies it
 * (public/download-on-the-app-store.svg, 40 px high, never altered or
 * recreated). It links only to the App Store product page, with clear space
 * around it. Apple's credit line goes wherever the badge appears.
 */
export function AppStoreBadge({ href, className }: { href: string; className?: string }) {
  return (
    <a href={href} className={`inline-block shrink-0 rounded-md p-2.5 ${className ?? ""}`}>
      <img src="/download-on-the-app-store.svg" alt="Download on the App Store" width={120} height={40} className="block h-10 w-auto" />
    </a>
  );
}

export function AppStoreCredit() {
  return (
    <p className="text-xs text-muted-foreground">
      App Store is a service mark of Apple Inc., registered in the U.S. and other countries.
    </p>
  );
}
