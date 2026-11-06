import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { LOCAL_PREVIEW_SLUG, readConvexError, type PlatformTenets } from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import { ChevronDown, ChevronLeft, KeyRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { SsoSetupDialog } from "~/components/operator/sso-setup-dialog";
import { TempPasswordResult, type TempPasswordOutcome } from "~/components/operator/temp-password-result";
import { ceiling, formatWhen, StageBadge } from "~/components/operator/format";
import { TenetFields } from "~/components/operator/tenet-fields";
import { TenantLifecycleCard } from "~/components/operator/tenant-lifecycle";
import { TenantUsersPanel } from "~/components/operator/tenant-users";
import { auditLabel } from "~/lib/tenant-lifecycle";
import { Page, PageHeader, Section, StatGrid, StatTile } from "~/components/page-kit";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/platform/_console/tenants/$slug")({
  component: TenantDetailPage,
});

function TenantDetailPage() {
  const { slug } = Route.useParams();
  const exists = useQuery(api.tenantLifecycle.tenantExists, { slug });
  if (exists === false) {
    return (
      <Page>
        <PageHeader
          eyebrow={
            <Link to="/platform/tenants" className="inline-flex items-center gap-1 hover:text-foreground">
              <ChevronLeft className="size-4" />
              Tenants
            </Link>
          }
          title="Company not found"
          description={
            <>
              There is no company at <span className="font-mono">{slug}</span>. It may have been deleted, or its subdomain changed.
            </>
          }
        />
      </Page>
    );
  }
  return <TenantDetail key={slug} slug={slug} skip={exists !== true} />;
}

function TenantDetail({ slug, skip }: { slug: string; skip: boolean }) {
  const navigate = useNavigate();
  const detail = useQuery(api.platformConsole.companyDetail, skip ? "skip" : { slug });
  const tenets = useQuery(api.platform.companyTenets, skip ? "skip" : { slug });
  // The server refuses tenant activity for the localhost preview company.
  const isPreview = slug === LOCAL_PREVIEW_SLUG;
  const audit = useQuery(api.operatorTenantUsers.tenantAudit, skip || isPreview ? "skip" : { slug });
  const setStatus = useMutation(api.platform.setCompanyStatus);
  const setLimits = useMutation(api.platformConsole.setCompanyLimits);
  const resetRecovery = useMutation(api.platformConsole.resetOwnerRecovery);
  const transfer = useMutation(api.platformConsole.transferOwner);
  const emailReset = useAction(api.platformNotice.emailOwnerRecoveryReset);
  const resetTempPassword = useAction(api.platformConsole.resetOwnerTempPassword);
  const [tempOutcome, setTempOutcome] = useState<TempPasswordOutcome | null>(null);
  const [ssoOpen, setSsoOpen] = useState(false);
  const updateCompany = useMutation(api.platform.updateCompanyTenets);
  const clearCompany = useMutation(api.platform.clearCompanyTenets);
  const [draft, setDraft] = useState<PlatformTenets | null>(null);
  const [syncKey, setSyncKey] = useState("");
  const [plan, setPlan] = useState<"standard" | "internal">("standard");
  const [userLimit, setUserLimit] = useState("");
  const [assetLimit, setAssetLimit] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [pending, setPending] = useState(false);
  const [dialog, setDialog] = useState<"suspend" | "limits" | "reset" | "tempPassword" | "transfer" | "tenets" | "clear" | null>(null);

  useEffect(() => {
    if (!tenets) {
      return;
    }
    const key = `${tenets.slug}:${JSON.stringify(tenets.effective)}`;
    if (key !== syncKey) {
      setDraft(tenets.effective);
      setSyncKey(key);
    }
  }, [tenets, syncKey]);

  useEffect(() => {
    if (!detail) {
      return;
    }
    setPlan(detail.plan);
    setUserLimit(detail.userLimit === null ? "" : String(detail.userLimit));
    setAssetLimit(detail.assetLimit === null ? "" : String(detail.assetLimit));
  }, [detail]);

  if (detail === undefined) {
    return (
      <Page>
        <Skeleton className="h-12 w-72" />
        <StatGrid>
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-[5.5rem] rounded-lg" />
          ))}
        </StatGrid>
        <Skeleton className="h-64 rounded-lg" />
      </Page>
    );
  }

  const archived = detail.status === "archived";
  const managed = detail.stage !== "preview" && !archived;
  const goToSlug = (next: string) => void navigate({ to: "/platform/tenants/$slug", params: { slug: next }, replace: true });
  const nextStatus = detail.status === "active" ? "suspended" : "active";
  const candidates = detail.admins.filter((admin) => !admin.isOwner);
  // Mirrors lib/sso.ts passwordSignInEnabled: password sign-in is off once the
  // SSO add-on is on and the Entra app is configured.
  const passwordSignIn = !(detail.ssoAddonEnabled && detail.entra.configured);

  async function run(work: () => Promise<void>) {
    setPending(true);
    try {
      await work();
      setDialog(null);
    } catch (caught) {
      toast.error(readConvexError(caught, "That change failed."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Page>
      <PageHeader
        eyebrow={
          <Link to="/platform/tenants" className="inline-flex items-center gap-1 hover:text-foreground">
            <ChevronLeft className="size-4" />
            Tenants
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            {detail.logoUrl ? (
              <img
                src={detail.logoUrl}
                alt=""
                className="size-9 shrink-0 rounded-md border object-contain p-0.5"
                style={detail.logoBackgroundColor ? { backgroundColor: detail.logoBackgroundColor } : undefined}
              />
            ) : (
              <span
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-sm font-semibold text-white"
                style={{ background: detail.primaryColor }}
              >
                {detail.name.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="truncate">{detail.name}</span>
          </span>
        }
        description={
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <span className="font-mono">{detail.lifecycle.originalSlug ?? detail.slug}</span>
            <StageBadge stage={detail.stage} />
            {detail.lifecycle.slugReleasedAt ? <Badge variant="outline">Subdomain released</Badge> : null}
          </span>
        }
        actions={
          managed ? (
            <>
              <Button type="button" variant="outline" onClick={() => setSsoOpen(true)}>
                <KeyRound />
                {detail.ssoAddonEnabled ? "Edit SSO" : "Set up SSO"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline">
                    Manage
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem onSelect={() => setDialog("limits")}>Edit plan and ceilings</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setDialog("transfer")}>Transfer owner</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setDialog("reset")}>Reset owner recovery</DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!detail.owner || !passwordSignIn}
                    title={!passwordSignIn ? "Password sign-in is off while SSO is configured." : undefined}
                    onSelect={() => setDialog("tempPassword")}
                  >
                    Reset owner temp password
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant={nextStatus === "suspended" ? "destructive" : "default"}
                    onSelect={() => setDialog("suspend")}
                  >
                    {nextStatus === "suspended" ? "Suspend company" : "Reactivate company"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null
        }
      />
      <StatGrid>
        <StatTile
          label="Users"
          value={`${detail.userCount}${detail.userCountCapped ? "+" : ""}`}
          hint={`Ceiling: ${ceiling(detail.userLimit)}`}
          tone={detail.userLimit !== null && detail.userCount >= detail.userLimit ? "warn" : undefined}
        />
        <StatTile
          label="Assets"
          value={`${detail.assetCount}${detail.assetCountCapped ? "+" : ""}`}
          hint={`Ceiling: ${ceiling(detail.assetLimit)}`}
          tone={detail.assetLimit !== null && detail.assetCount >= detail.assetLimit ? "warn" : undefined}
        />
        <StatTile label="Plan" value={<span className="capitalize">{detail.plan}</span>} hint={`Created ${formatWhen(detail.createdAt)}`} />
        <StatTile
          label="Owner recovery"
          value={
            detail.recovery.enrolled
              ? "Enrolled"
              : detail.recovery.passwordSet || detail.recovery.totpEnrolled
                ? "Incomplete"
                : "Not enrolled"
          }
          tone={detail.recovery.enrolled ? "good" : "warn"}
          hint={detail.owner ? detail.owner.displayName : "No owner yet"}
        />
      </StatGrid>
      <Tabs defaultValue="profile">
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:w-auto">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="tenets">Tenets</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Company" description={`Created ${formatWhen(detail.createdAt)}`}>
              <Row label="Address" value={detail.url ?? (detail.stage === "preview" ? "Local preview" : "Not routed")} mono />
              <Row label="Plan" value={detail.plan} />
              <Row label="Contact" value={detail.primaryContactName ?? "—"} />
              <Row label="Contact email" value={detail.primaryContactEmail ?? "—"} />
              <Row label="Directory" value={detail.entraDirectoryId ?? "—"} mono />
            </Panel>
            <Panel title="Branding" description={detail.brandName}>
              <div className="flex flex-wrap items-center gap-4">
                {detail.logoUrl ? (
                  <img
                    src={detail.logoUrl}
                    alt=""
                    className={detail.logoBackgroundColor ? "size-12 rounded-md border object-contain p-1" : "size-12 rounded-md border object-contain"}
                    style={detail.logoBackgroundColor ? { backgroundColor: detail.logoBackgroundColor } : undefined}
                  />
                ) : null}
                <Swatch label="Primary" color={detail.primaryColor} />
                <Swatch label="Accent" color={detail.accentColor} />
              </div>
            </Panel>
            <Panel
              title={
                <span className="flex items-center gap-2">
                  Single sign-on
                  <Badge variant="outline">Paid add-on</Badge>
                </span>
              }
              description={
                detail.ssoAddonEnabled
                  ? "Microsoft Entra app. The client secret is not shown. Last four characters only."
                  : "Off. People sign in with email and password. Use Set up SSO to turn on Microsoft sign-in."
              }
            >
              <div className="flex gap-2">
                <Badge variant={detail.ssoAddonEnabled ? "secondary" : "outline"}>
                  {detail.ssoAddonEnabled ? "Add-on on" : "Add-on off"}
                </Badge>
                <Badge variant={detail.entra.configured ? "secondary" : "outline"}>
                  {detail.entra.configured ? "Configured" : detail.entra.status}
                </Badge>
              </div>
              <Row label="Client ID" value={detail.entra.clientId ?? "—"} mono />
              <Row
                label="Secret"
                value={detail.entra.clientSecretConfigured ? `Set · ····${detail.entra.clientSecretLast4 ?? ""}` : "Not set"}
                mono
              />
              {detail.entra.problem ? <p className="text-muted-foreground">{detail.entra.problem}</p> : null}
            </Panel>
            <Panel title="People and records">
              <Row
                label="Owner"
                value={detail.owner ? `${detail.owner.displayName}${detail.owner.email ? ` · ${detail.owner.email}` : ""}` : "No owner yet"}
              />
              <Row label="Users" value={`${detail.userCount}${detail.userCountCapped ? "+" : ""} / ${ceiling(detail.userLimit)}`} />
              <Row label="Assets" value={`${detail.assetCount}${detail.assetCountCapped ? "+" : ""} / ${ceiling(detail.assetLimit)}`} />
              <Row
                label="Owner recovery"
                value={
                  detail.recovery.enrolled
                    ? "Enrolled"
                    : detail.recovery.passwordSet || detail.recovery.totpEnrolled
                      ? "Incomplete"
                      : "Not enrolled"
                }
              />
            </Panel>
          </div>
          {detail.stage === "preview" ? (
            <p className="text-sm text-muted-foreground">The localhost preview company is not managed from this screen.</p>
          ) : null}
          {detail.stage !== "preview" ? (
            <TenantLifecycleCard
              slug={detail.slug}
              name={detail.name}
              status={detail.status}
              lifecycle={detail.lifecycle}
              onSlugChange={goToSlug}
            />
          ) : null}
        </TabsContent>
        <TabsContent value="people" className="mt-4 flex flex-col gap-4">
          {detail.stage === "preview" ? (
            <p className="text-sm text-muted-foreground">The localhost preview company is not managed from this screen.</p>
          ) : (
            <TenantUsersPanel
              slug={detail.slug}
              readOnly={detail.lifecycle.deletionStartedAt !== null}
              passwordSignIn={passwordSignIn && !archived}
              onOwnerTempPassword={() => setDialog("tempPassword")}
            />
          )}
        </TabsContent>
        <TabsContent value="activity" className="mt-4 flex flex-col gap-4">
          <Section title="Operator activity" description="The latest 25 operator actions on this company. The full log is under Audit.">
            {isPreview ? (
              <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                The localhost preview company is not managed from this screen.
              </p>
            ) : audit === undefined ? (
              <Skeleton className="h-24 rounded-lg" />
            ) : audit.events.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">No operator actions yet.</p>
            ) : (
              <ul className="divide-y rounded-lg border" data-testid="tenant-audit">
                {audit.events.map((event) => (
                  <li key={event.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium">{auditLabel(event.action)}</p>
                      {event.summary ? <p className="break-all font-mono text-xs text-muted-foreground">{event.summary}</p> : null}
                    </div>
                    <p className="shrink-0 text-xs text-muted-foreground">
                      {event.actor} · {formatWhen(event.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="tenets" className="mt-4 flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {detail.hasTenetOverride
              ? "This company stores its own override. Signup stays on the global settings."
              : "This company follows the global tenets. Saving here stores a full override."}
          </p>
          {draft ? <TenetFields value={draft} onChange={setDraft} includeSignup={false} idPrefix={`company-${detail.slug}`} /> : <Skeleton className="h-40" />}
          {managed && draft ? (
            <div className="flex gap-2">
              <Button type="button" onClick={() => setDialog("tenets")}>
                Save company override
              </Button>
              <Button type="button" variant="outline" onClick={() => setDialog("clear")}>
                Clear override
              </Button>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={dialog === "suspend"}
        title={nextStatus === "suspended" ? `Suspend ${detail.name}?` : `Reactivate ${detail.name}?`}
        description="Company users cannot use a suspended company. This writes an audit event."
        confirmLabel={nextStatus === "suspended" ? "Suspend" : "Reactivate"}
        destructive={nextStatus === "suspended"}
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "suspend" : null)}
        onConfirm={() =>
          void run(async () => {
            await setStatus({ slug: detail.slug, status: nextStatus });
            toast.success(nextStatus === "suspended" ? "Company suspended." : "Company reactivated.");
          })
        }
      />
      <ConfirmDialog
        open={dialog === "limits"}
        title="Save plan and ceilings"
        description="Unset ceilings mean no limit. A set ceiling blocks new assets or new directory users once it is reached. Existing records stay. This writes an audit event."
        confirmLabel="Save ceilings"
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "limits" : null)}
        onConfirm={() =>
          void run(async () => {
            const users = parseCeiling(userLimit);
            const assets = parseCeiling(assetLimit);
            if (users === "invalid" || assets === "invalid") {
              toast.error("Ceilings are empty or a whole number from 1 to 5000.");
              return;
            }
            await setLimits({ slug: detail.slug, plan, userLimit: users, assetLimit: assets });
            toast.success("Plan and ceilings saved.");
          })
        }
      >
        <Field>
          <FieldLabel htmlFor="limit-plan">Plan label</FieldLabel>
          <OptionSelect
            id="limit-plan"
            value={plan}
            onValueChange={(next) => setPlan(next === "internal" ? "internal" : "standard")}
            options={[
              { value: "standard", label: "Standard" },
              { value: "internal", label: "Internal" },
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="limit-users">User ceiling</FieldLabel>
          <Input id="limit-users" inputMode="numeric" value={userLimit} placeholder="Unlimited" onChange={(event) => setUserLimit(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="limit-assets">Asset ceiling</FieldLabel>
          <Input id="limit-assets" inputMode="numeric" value={assetLimit} placeholder="Unlimited" onChange={(event) => setAssetLimit(event.target.value)} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "reset"}
        title="Reset owner recovery?"
        description="This clears the recovery password and verification secret and tells the owner in the app. Email is sent only when outbound email is configured. No secret is included."
        confirmLabel="Reset recovery"
        destructive
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "reset" : null)}
        onConfirm={() =>
          void run(async () => {
            const result = await resetRecovery({ slug: detail.slug });
            if (!result.reset) {
              toast.message("No recovery credentials were stored.");
              return;
            }
            const mailed = await emailReset({ slug: detail.slug }).catch(() => ({ emailed: false }));
            toast.success(
              mailed.emailed
                ? "Recovery reset. The owner was emailed."
                : "Recovery reset. The owner was notified in the app. Email was not sent.",
            );
          })
        }
      />
      <ConfirmDialog
        open={dialog === "tempPassword"}
        title="Issue a new owner temporary password?"
        description="This replaces the owner's current password with a new temporary one. They must change it after signing in. It is emailed when outbound email is set up; otherwise it is shown once here. The password is never logged or stored in plain text. This writes an audit event."
        confirmLabel="Issue temporary password"
        destructive
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "tempPassword" : null)}
        onConfirm={() =>
          void run(async () => {
            const result = await resetTempPassword({ slug: detail.slug });
            setTempOutcome(result);
          })
        }
      />
      <Dialog open={tempOutcome !== null} onOpenChange={(open) => (open ? undefined : setTempOutcome(null))}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Owner temporary password</DialogTitle>
            <DialogDescription>Closing this window clears the password from the page.</DialogDescription>
          </DialogHeader>
          {tempOutcome ? <TempPasswordResult outcome={tempOutcome} signInUrl={detail.url ?? undefined} /> : null}
          <DialogFooter>
            <Button type="button" onClick={() => setTempOutcome(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {ssoOpen ? (
        <SsoSetupDialog
          open={ssoOpen}
          onOpenChange={setSsoOpen}
          slug={detail.slug}
          companyName={detail.name}
          current={{
            ssoAddonEnabled: detail.ssoAddonEnabled,
            entraDirectoryId: detail.entraDirectoryId,
            clientId: detail.entra.clientId,
            clientSecretConfigured: detail.entra.clientSecretConfigured,
          }}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === "transfer"}
        title="Transfer ownership"
        description="The next owner must already be an active Admin in this company. Recovery credentials are cleared. This writes an audit event."
        confirmLabel="Transfer owner"
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "transfer" : null)}
        onConfirm={() =>
          void run(async () => {
            if (!ownerId) {
              toast.error("Choose an Admin.");
              return;
            }
            await transfer({ slug: detail.slug, userId: ownerId as Id<"users"> });
            toast.success("Ownership transferred.");
            setOwnerId("");
          })
        }
      >
        {candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No other active Admin is available in the first 50 users.</p>
        ) : (
          <Field>
            <FieldLabel htmlFor="transfer-owner">New owner</FieldLabel>
            <OptionSelect
              id="transfer-owner"
              value={ownerId}
              onValueChange={setOwnerId}
              placeholder="Choose an Admin"
              options={candidates.map((admin) => ({
                value: admin.id,
                label: admin.email ? `${admin.displayName} · ${admin.email}` : admin.displayName,
              }))}
            />
          </Field>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "tenets"}
        title="Save this company’s tenets?"
        description="Signup stays global. Tag uniqueness stays on. The override is audited."
        confirmLabel="Save override"
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "tenets" : null)}
        onConfirm={() =>
          void run(async () => {
            if (!draft) {
              return;
            }
            const { signup: _signup, ...rest } = draft;
            await updateCompany({ slug: detail.slug, override: rest });
            toast.success("Company override saved.");
          })
        }
      />
      <ConfirmDialog
        open={dialog === "clear"}
        title="Clear this company’s override?"
        description="The company returns to the global tenets. This writes an audit event."
        confirmLabel="Clear override"
        pending={pending}
        onOpenChange={(open) => setDialog(open ? "clear" : null)}
        onConfirm={() =>
          void run(async () => {
            await clearCompany({ slug: detail.slug });
            toast.success("Override cleared.");
          })
        }
      />
    </Page>
  );
}

function parseCeiling(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (!/^\d+$/.test(trimmed)) {
    return "invalid";
  }
  const value = Number(trimmed);
  if (value < 1 || value > 5000) {
    return "invalid";
  }
  return value;
}

/** A bordered block of label/value rows, like the side cards on the company dashboard. */
function Panel({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="grid gap-2 text-sm">{children}</div>
    </section>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? "text-right font-mono text-xs" : "text-right"}>{value}</span>
    </div>
  );
}

function Swatch({ label, color }: { label: string; color: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="size-8 rounded-md border" style={{ background: color }} />
      <span>
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className="font-mono text-xs">{color}</span>
      </span>
    </div>
  );
}
