import { api } from "@itam/convex/api";
import { defaultTenets, readConvexError, type PlatformTenets } from "@itam/shared";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { CheckField } from "~/components/check-field";
import { OptionSelect } from "~/components/option-select";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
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
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="ghost" size="sm">
            <Link to="/">Marketing site</Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void authClient.signOut().then(() => window.location.assign("/platform/sign-in"));
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <OperatorPasskeys />

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Companies</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Company</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Directory</TableHead>
              <TableHead>Address</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {companies?.companies.map((company) => (
              <TableRow key={company.id}>
                <TableCell>
                  <div className="font-medium">{company.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{company.slug}</div>
                </TableCell>
                <TableCell>
                  <Badge variant={company.status === "active" ? "secondary" : "outline"}>{company.status}</Badge>
                </TableCell>
                <TableCell>
                  <span className="font-mono text-xs">{company.brandName}</span>
                  <span
                    className="ml-2 inline-block size-3 rounded-full align-middle"
                    style={{ background: company.primaryColor }}
                  />
                </TableCell>
                <TableCell className="font-mono text-xs">{company.entraDirectoryId ?? "—"}</TableCell>
                <TableCell className="font-mono text-xs">{company.url ?? "preview"}</TableCell>
                <TableCell>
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
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {companies?.capped ? <p className="text-xs text-muted-foreground">Showing the first 50 companies.</p> : null}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold">Product tenets</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Empty settings keep today’s safe behavior. Saving writes an audit event. Asset tags stay unique per company.
          </p>
        </div>
        <TenetFields value={draft} onChange={setDraft} includeSignup idPrefix="global" />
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
        <Field className="max-w-sm">
          <FieldLabel htmlFor="override-slug">Company slug</FieldLabel>
          <Input
            id="override-slug"
            value={slug}
            placeholder="northwind"
            onChange={(event) => setSlug(event.target.value.trim().toLowerCase())}
          />
        </Field>
        {override && slug ? (
          <>
            <TenetFields value={override} onChange={setOverride} includeSignup={false} idPrefix="company" />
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
  idPrefix,
}: {
  value: PlatformTenets;
  onChange: (next: PlatformTenets) => void;
  includeSignup: boolean;
  idPrefix: string;
}) {
  function patch<K extends keyof PlatformTenets>(section: K, next: PlatformTenets[K]) {
    onChange({ ...value, [section]: next });
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TenetCard title="Discovery">
        <CheckField
          id={`${idPrefix}-tenet-approval`}
          label="Require human approval before an asset is created or linked"
          checked={value.discovery.requireHumanApproval}
          onCheckedChange={(requireHumanApproval) => patch("discovery", { ...value.discovery, requireHumanApproval })}
        />
        <CheckField
          id={`${idPrefix}-tenet-absence`}
          label="Never auto-retire or archive when a source disappears"
          checked={value.discovery.neverAutoRetireOnAbsence}
          onCheckedChange={(neverAutoRetireOnAbsence) =>
            patch("discovery", { ...value.discovery, neverAutoRetireOnAbsence })
          }
        />
      </TenetCard>
      <TenetCard title="Freshdesk">
        <NumberField
          id={`${idPrefix}-window-days`}
          label="Window days"
          value={value.freshdesk.windowDays}
          onChange={(windowDays) => patch("freshdesk", { ...value.freshdesk, windowDays })}
        />
        <NumberField
          id={`${idPrefix}-qualifying-count`}
          label="Qualifying count"
          value={value.freshdesk.qualifyingCount}
          onChange={(qualifyingCount) => patch("freshdesk", { ...value.freshdesk, qualifyingCount })}
        />
        <NumberField
          id={`${idPrefix}-recurring`}
          label="Recurring signal threshold (0 off)"
          value={value.freshdesk.recurringThreshold}
          onChange={(recurringThreshold) => patch("freshdesk", { ...value.freshdesk, recurringThreshold })}
        />
        <CheckField
          id={`${idPrefix}-tenet-reviews`}
          label="Reviews never auto-retire or archive"
          checked={value.freshdesk.reviewsNeverAutoRetire}
          onCheckedChange={(reviewsNeverAutoRetire) => patch("freshdesk", { ...value.freshdesk, reviewsNeverAutoRetire })}
        />
      </TenetCard>
      <TenetCard title="Custody">
        <CheckField
          id={`${idPrefix}-tenet-ack`}
          label="Acknowledgment required"
          checked={value.custody.acknowledgmentRequired}
          onCheckedChange={(acknowledgmentRequired) => patch("custody", { ...value.custody, acknowledgmentRequired })}
        />
        <CheckField
          id={`${idPrefix}-tenet-intune`}
          label="Intune primary user is a suggestion only"
          checked={value.custody.intunePrimaryUserSuggestionOnly}
          onCheckedChange={(intunePrimaryUserSuggestionOnly) =>
            patch("custody", { ...value.custody, intunePrimaryUserSuggestionOnly })
          }
        />
      </TenetCard>
      <TenetCard title="Operations">
        <CheckField
          id={`${idPrefix}-tenet-counts`}
          label="Count sync never auto-creates assets, stock, or locations"
          checked={value.operations.countSyncNeverAutoCreates}
          onCheckedChange={(countSyncNeverAutoCreates) =>
            patch("operations", { ...value.operations, countSyncNeverAutoCreates })
          }
        />
        <CheckField
          id={`${idPrefix}-tenet-adjust`}
          label="Stock adjustments need approval"
          checked={value.operations.adjustmentsNeedApproval}
          onCheckedChange={(adjustmentsNeedApproval) =>
            patch("operations", { ...value.operations, adjustmentsNeedApproval })
          }
        />
      </TenetCard>
      <TenetCard title="Catalog">
        <CheckField
          id={`${idPrefix}-tenet-archive`}
          label="Soft archive only"
          checked={value.catalog.softArchiveOnly}
          onCheckedChange={(softArchiveOnly) => patch("catalog", { ...value.catalog, softArchiveOnly })}
        />
        <CheckField
          id={`${idPrefix}-tenet-serial`}
          label="Serial number optional"
          checked={value.catalog.serialOptional}
          onCheckedChange={(serialOptional) => patch("catalog", { ...value.catalog, serialOptional })}
        />
        <CheckField
          id={`${idPrefix}-tenet-tag`}
          label="Asset tag unique per company"
          checked={value.catalog.tagUniquePerCompany}
          onCheckedChange={(tagUniquePerCompany) => patch("catalog", { ...value.catalog, tagUniquePerCompany })}
        />
      </TenetCard>
      <TenetCard title="Notifications">
        <NumberField
          id={`${idPrefix}-quiet-start`}
          label="Quiet hours start (UTC)"
          value={value.notifications.quietHourStartUtc}
          onChange={(quietHourStartUtc) => patch("notifications", { ...value.notifications, quietHourStartUtc })}
        />
        <NumberField
          id={`${idPrefix}-quiet-end`}
          label="Quiet hours end (UTC)"
          value={value.notifications.quietHourEndUtc}
          onChange={(quietHourEndUtc) => patch("notifications", { ...value.notifications, quietHourEndUtc })}
        />
        <NumberField
          id={`${idPrefix}-digest-hour`}
          label="Digest hour (UTC)"
          value={value.notifications.digestHourUtc}
          onChange={(digestHourUtc) => patch("notifications", { ...value.notifications, digestHourUtc })}
        />
        <NumberField
          id={`${idPrefix}-digest-minute`}
          label="Digest minute (UTC)"
          value={value.notifications.digestMinuteUtc}
          onChange={(digestMinuteUtc) => patch("notifications", { ...value.notifications, digestMinuteUtc })}
        />
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-ack-hours`}>Acknowledgment reminders (hours, comma separated)</FieldLabel>
          <Input
            id={`${idPrefix}-ack-hours`}
            value={value.notifications.ackReminderHours.join(", ")}
            onChange={(event) => {
              const ackReminderHours = event.target.value
                .split(",")
                .map((part) => Number(part.trim()))
                .filter((part) => Number.isInteger(part));
              patch("notifications", { ...value.notifications, ackReminderHours });
            }}
          />
        </Field>
      </TenetCard>
      {includeSignup ? (
        <TenetCard title="Signup">
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-signup`}>Public self-serve</FieldLabel>
            <OptionSelect
              id={`${idPrefix}-signup`}
              value={value.signup.publicEnabled === null ? "inherit" : value.signup.publicEnabled ? "on" : "off"}
              onValueChange={(next) => {
                const publicEnabled = next === "inherit" ? null : next === "on";
                patch("signup", { ...value.signup, publicEnabled });
              }}
              options={[
                { value: "inherit", label: "Follow ITAM_SIGNUP_ENABLED / first company" },
                { value: "on", label: "Open" },
                { value: "off", label: "Closed" },
              ]}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-apex`}>Apex domain</FieldLabel>
            <Input
              id={`${idPrefix}-apex`}
              value={value.signup.apexDomain}
              placeholder="itam.example"
              onChange={(event) => patch("signup", { ...value.signup, apexDomain: event.target.value })}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Leave the apex empty to use ITAM_APEX_DOMAIN, then itam.localhost. Set VITE_APEX_DOMAIN to the same value on the web app.
          </p>
        </TenetCard>
      ) : null}
    </div>
  );
}

function TenetCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type="number" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </Field>
  );
}
