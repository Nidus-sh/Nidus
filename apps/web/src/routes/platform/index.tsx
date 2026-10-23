import { api } from "@itam/convex/api";
import { defaultTenets, readConvexError, type PlatformTenets } from "@itam/shared";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { apexFromEnv } from "~/lib/company-host";
import { setCompanySlug } from "~/lib/company-session";
import { authClient } from "~/lib/auth-client";

export const Route = createFileRoute("/platform/")({
  beforeLoad: ({ context }) => {
    if (!context.isAuthenticated) {
      throw redirect({ to: "/platform/sign-in" });
    }
  },
  component: PlatformConsole,
});

function PlatformConsole() {
  const session = useQuery(api.platform.session, {});
  const tenets = useQuery(api.platform.getTenets, session?.state === "ready" ? {} : "skip");
  const companies = useQuery(api.platform.listCompanies, session?.state === "ready" ? {} : "skip");
  const updateTenets = useMutation(api.platform.updateTenets);
  const setStatus = useMutation(api.platform.setCompanyStatus);
  const updateCompany = useMutation(api.platform.updateCompanyTenets);
  const clearCompany = useMutation(api.platform.clearCompanyTenets);
  const [draft, setDraft] = useState<PlatformTenets | null>(null);
  const [slug, setSlug] = useState("");
  const companyTenets = useQuery(
    api.platform.companyTenets,
    session?.state === "ready" && slug ? { slug } : "skip",
  );
  const [override, setOverride] = useState<PlatformTenets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setCompanySlug("");
  }, []);

  useEffect(() => {
    if (session && session.state !== "ready") {
      window.location.assign("/platform/sign-in");
    }
  }, [session]);

  useEffect(() => {
    if (tenets && !draft) {
      setDraft(tenets.tenets);
    }
  }, [tenets, draft]);

  useEffect(() => {
    if (companyTenets) {
      setOverride(companyTenets.effective);
    }
  }, [companyTenets]);

  if (session === undefined || session.state !== "ready" || !draft) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-sm text-muted-foreground">Checking the operator session…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Platform</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Operator console</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Signed in as {session.displayName} ({session.email}). Host routing on this web build uses{" "}
            <span className="font-mono">{apexFromEnv()}</span>. Company links below use the saved apex
            {tenets ? ` (${tenets.apexDomain})` : ""}.
          </p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link to="/" className="underline">
            Marketing site
          </Link>
          <button
            type="button"
            className="underline"
            onClick={() => {
              void authClient.signOut().then(() => window.location.assign("/platform/sign-in"));
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm">{notice}</p> : null}

      <OperatorPasskeys />

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Companies</h2>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs tracking-wide uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Company</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Brand</th>
                <th className="px-3 py-2 font-medium">Directory</th>
                <th className="px-3 py-2 font-medium">Address</th>
                <th className="px-3 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {companies?.companies.map((company) => (
                <tr key={company.id} className="border-t">
                  <td className="px-3 py-2">
                    <div className="font-medium">{company.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{company.slug}</div>
                  </td>
                  <td className="px-3 py-2">{company.status}</td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-xs">{company.brandName}</span>
                    <span className="ml-2 inline-block size-3 rounded-full align-middle" style={{ background: company.primaryColor }} />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{company.entraDirectoryId ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs">{company.url ?? "preview"}</td>
                  <td className="px-3 py-2">
                    {company.kind === "customer" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setError(null);
                          const next = company.status === "active" ? "suspended" : "active";
                          void setStatus({ slug: company.slug, status: next }).catch((caught: unknown) => {
                            setError(readConvexError(caught, "Status change failed."));
                          });
                        }}
                      >
                        {company.status === "active" ? "Suspend" : "Reactivate"}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {companies?.capped ? <p className="text-xs text-muted-foreground">Showing the first 50 companies.</p> : null}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Product tenets</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Empty settings keep today’s safe behavior. Saving writes an audit event. Asset tags stay unique per company.
          </p>
        </div>
        <TenetFields value={draft} onChange={setDraft} includeSignup />
        <Button
          type="button"
          onClick={() => {
            setError(null);
            setNotice(null);
            void updateTenets({ tenets: draft })
              .then((result) => {
                setDraft(result.tenets);
                setNotice("Global tenets saved.");
              })
              .catch((caught: unknown) => setError(readConvexError(caught, "Save failed.")));
          }}
        >
          Save global tenets
        </Button>
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Company override</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Signup stays global. Saving here stores a full override for the selected company. Clear returns it to the global defaults.
          </p>
        </div>
        <label className="flex max-w-sm flex-col gap-2 text-sm">
          Company slug
          <Input value={slug} placeholder="northwind" onChange={(event) => setSlug(event.target.value.trim().toLowerCase())} />
        </label>
        {override && slug ? (
          <>
            <TenetFields value={override} onChange={setOverride} includeSignup={false} />
            <div className="flex gap-3">
              <Button
                type="button"
                onClick={() => {
                  setError(null);
                  const { signup: _signup, ...rest } = override;
                  void updateCompany({ slug, override: rest })
                    .then(() => setNotice(`Override saved for ${slug}.`))
                    .catch((caught: unknown) => setError(readConvexError(caught, "Override failed.")));
                }}
              >
                Save company override
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setError(null);
                  void clearCompany({ slug })
                    .then(() => {
                      setOverride(tenets?.tenets ?? defaultTenets());
                      setNotice(`Override cleared for ${slug}.`);
                    })
                    .catch((caught: unknown) => setError(readConvexError(caught, "Clear failed.")));
                }}
              >
                Clear override
              </Button>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}

function TenetFields({
  value,
  onChange,
  includeSignup,
}: {
  value: PlatformTenets;
  onChange: (next: PlatformTenets) => void;
  includeSignup: boolean;
}) {
  function patch<K extends keyof PlatformTenets>(section: K, next: PlatformTenets[K]) {
    onChange({ ...value, [section]: next });
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Discovery">
        <Toggle
          label="Require human approval before an asset is created or linked"
          checked={value.discovery.requireHumanApproval}
          onChange={(requireHumanApproval) => patch("discovery", { ...value.discovery, requireHumanApproval })}
        />
        <Toggle
          label="Never auto-retire or archive when a source disappears"
          checked={value.discovery.neverAutoRetireOnAbsence}
          onChange={(neverAutoRetireOnAbsence) => patch("discovery", { ...value.discovery, neverAutoRetireOnAbsence })}
        />
      </Card>
      <Card title="Freshdesk">
        <NumberField
          label="Window days"
          value={value.freshdesk.windowDays}
          onChange={(windowDays) => patch("freshdesk", { ...value.freshdesk, windowDays })}
        />
        <NumberField
          label="Qualifying count"
          value={value.freshdesk.qualifyingCount}
          onChange={(qualifyingCount) => patch("freshdesk", { ...value.freshdesk, qualifyingCount })}
        />
        <NumberField
          label="Recurring signal threshold (0 off)"
          value={value.freshdesk.recurringThreshold}
          onChange={(recurringThreshold) => patch("freshdesk", { ...value.freshdesk, recurringThreshold })}
        />
        <Toggle
          label="Reviews never auto-retire or archive"
          checked={value.freshdesk.reviewsNeverAutoRetire}
          onChange={(reviewsNeverAutoRetire) => patch("freshdesk", { ...value.freshdesk, reviewsNeverAutoRetire })}
        />
      </Card>
      <Card title="Custody">
        <Toggle
          label="Acknowledgment required"
          checked={value.custody.acknowledgmentRequired}
          onChange={(acknowledgmentRequired) => patch("custody", { ...value.custody, acknowledgmentRequired })}
        />
        <Toggle
          label="Intune primary user is a suggestion only"
          checked={value.custody.intunePrimaryUserSuggestionOnly}
          onChange={(intunePrimaryUserSuggestionOnly) =>
            patch("custody", { ...value.custody, intunePrimaryUserSuggestionOnly })
          }
        />
      </Card>
      <Card title="Operations">
        <Toggle
          label="Count sync never auto-creates assets, stock, or locations"
          checked={value.operations.countSyncNeverAutoCreates}
          onChange={(countSyncNeverAutoCreates) =>
            patch("operations", { ...value.operations, countSyncNeverAutoCreates })
          }
        />
        <Toggle
          label="Stock adjustments need approval"
          checked={value.operations.adjustmentsNeedApproval}
          onChange={(adjustmentsNeedApproval) => patch("operations", { ...value.operations, adjustmentsNeedApproval })}
        />
      </Card>
      <Card title="Catalog">
        <Toggle
          label="Soft archive only"
          checked={value.catalog.softArchiveOnly}
          onChange={(softArchiveOnly) => patch("catalog", { ...value.catalog, softArchiveOnly })}
        />
        <Toggle
          label="Serial number optional"
          checked={value.catalog.serialOptional}
          onChange={(serialOptional) => patch("catalog", { ...value.catalog, serialOptional })}
        />
        <Toggle
          label="Asset tag unique per company"
          checked={value.catalog.tagUniquePerCompany}
          onChange={(tagUniquePerCompany) => patch("catalog", { ...value.catalog, tagUniquePerCompany })}
        />
      </Card>
      <Card title="Notifications">
        <NumberField
          label="Quiet hours start (UTC)"
          value={value.notifications.quietHourStartUtc}
          onChange={(quietHourStartUtc) => patch("notifications", { ...value.notifications, quietHourStartUtc })}
        />
        <NumberField
          label="Quiet hours end (UTC)"
          value={value.notifications.quietHourEndUtc}
          onChange={(quietHourEndUtc) => patch("notifications", { ...value.notifications, quietHourEndUtc })}
        />
        <NumberField
          label="Digest hour (UTC)"
          value={value.notifications.digestHourUtc}
          onChange={(digestHourUtc) => patch("notifications", { ...value.notifications, digestHourUtc })}
        />
        <NumberField
          label="Digest minute (UTC)"
          value={value.notifications.digestMinuteUtc}
          onChange={(digestMinuteUtc) => patch("notifications", { ...value.notifications, digestMinuteUtc })}
        />
        <label className="flex flex-col gap-1 text-sm">
          Acknowledgment reminders (hours, comma separated)
          <Input
            value={value.notifications.ackReminderHours.join(", ")}
            onChange={(event) => {
              const ackReminderHours = event.target.value
                .split(",")
                .map((part) => Number(part.trim()))
                .filter((part) => Number.isInteger(part));
              patch("notifications", { ...value.notifications, ackReminderHours });
            }}
          />
        </label>
      </Card>
      {includeSignup ? (
        <Card title="Signup">
          <label className="flex flex-col gap-1 text-sm">
            Public self-serve
            <select
              className="h-9 rounded-md border bg-background px-2"
              value={value.signup.publicEnabled === null ? "inherit" : value.signup.publicEnabled ? "on" : "off"}
              onChange={(event) => {
                const publicEnabled =
                  event.target.value === "inherit" ? null : event.target.value === "on";
                patch("signup", { ...value.signup, publicEnabled });
              }}
            >
              <option value="inherit">Follow ITAM_SIGNUP_ENABLED / first company</option>
              <option value="on">Open</option>
              <option value="off">Closed</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Apex domain
            <Input
              value={value.signup.apexDomain}
              placeholder="itam.example"
              onChange={(event) => patch("signup", { ...value.signup, apexDomain: event.target.value })}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Leave the apex empty to use ITAM_APEX_DOMAIN, then itam.localhost. Set VITE_APEX_DOMAIN to the same value on the web app.
          </p>
        </Card>
      ) : null}
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card px-4 py-4">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm leading-5">
      <input
        type="checkbox"
        className="mt-1 size-4"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <Input
        type="number"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
