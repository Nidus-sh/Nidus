import { api } from "@itam/convex/api";
import { NOTIFICATION_SEVERITIES, readConvexError, type NotificationSeverity } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { SwitchField } from "~/components/switch-field";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { PageHeader } from "~/components/page-kit";

export const Route = createFileRoute("/_app/admin/alerts")({
  component: AlertsPage,
});

function AlertsPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const settings = useQuery(api.alerts.listRules, allowed ? {} : "skip");
  const evaluate = useMutation(api.alerts.evaluateNow);

  if (access === undefined || (allowed && settings === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading alert rules…</p>;
  }
  if (!allowed || !settings) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>Alert rules require the Admin role.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Alerts"
        description={<>Rules fan out only to people in this company. Info mail waits for the 07:15 UTC digest during quiet hours (20:00–07:00 UTC). Urgent alerts, including acknowledgment reminders, still go out. A missing device is flagged and is not retired.</>}
      />
      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Run a check</h2>
          <p className="text-sm text-muted-foreground">
            {settings.sampleAllowed
              ? "Local preview records deliveries as a dry run and does not call email, Teams, or Expo."
              : "Live delivery still needs the email, Teams, or Expo credentials. In-app alerts are stored either way."}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <Button
            type="button"
            onClick={() => {
              void evaluate({})
                .then((result) => toast.success(`${result.created} new alerts.`))
                .catch((error: unknown) => toast.error(readConvexError(error, "Could not run alerts.")));
            }}
          >
            Run alert check
          </Button>
        </div>
      </section>
      {settings.rules.map((rule) => (
        <RuleCard key={`${rule.key}:${rule.updatedAt ?? "default"}`} rule={rule} />
      ))}
      <TeamsCard
        key={`${settings.teams.updatedAt ?? "none"}:${settings.teams.last4 ?? "none"}`}
        teams={settings.teams}
      />
    </div>
  );
}

function RuleCard({
  rule,
}: {
  rule: {
    key: "warranty_expiring" | "reliability_review" | "acknowledgment_reminder" | "discovery_backlog" | "source_absent" | "integration_failed";
    label: string;
    description: string;
    enabled: boolean;
    severity: NotificationSeverity;
    email: boolean;
    teams: boolean;
    push: boolean;
  };
}) {
  const update = useMutation(api.alerts.updateRule);
  const [enabled, setEnabled] = useState(rule.enabled);
  const [severity, setSeverity] = useState(rule.severity);
  const [email, setEmail] = useState(rule.email);
  const [teams, setTeams] = useState(rule.teams);
  const [push, setPush] = useState(rule.push);
  const [pending, setPending] = useState(false);

  return (
    <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">{rule.label}</h2>
        <p className="text-sm text-muted-foreground">{rule.description}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 -col">
        <SwitchField id={`${rule.key}-enabled`} label="Enabled" checked={enabled} onCheckedChange={setEnabled} />
        <Field className="max-w-xs">
          <FieldLabel htmlFor={`${rule.key}-severity`}>Severity</FieldLabel>
          <OptionSelect
            id={`${rule.key}-severity`}
            value={severity}
            onValueChange={(value) => setSeverity(value as NotificationSeverity)}
            options={NOTIFICATION_SEVERITIES.map((item) => ({ value: item, label: item }))}
          />
        </Field>
        <div className="flex flex-wrap gap-4">
          <SwitchField id={`${rule.key}-email`} label="Email" checked={email} onCheckedChange={setEmail} />
          <SwitchField id={`${rule.key}-teams`} label="Teams" checked={teams} onCheckedChange={setTeams} />
          <SwitchField id={`${rule.key}-push`} label="Mobile push" checked={push} onCheckedChange={setPush} />
        </div>
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            setPending(true);
            void update({ key: rule.key, enabled, severity, email, teams, push })
              .then(() => toast.success("Alert rule saved."))
              .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the rule.")))
              .finally(() => setPending(false));
          }}
        >
          Save rule
        </Button>
      </div>
    </section>
  );
}

function TeamsCard({
  teams,
}: {
  teams: {
    enabled: boolean;
    source: "database" | "environment" | "unconfigured";
    configured: boolean;
    last4: string | null;
    updatedAt: number | null;
  };
}) {
  const update = useMutation(api.alerts.updateTeams);
  const [enabled, setEnabled] = useState(teams.enabled);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">Teams webhook</h2>
        <p className="text-sm text-muted-foreground">
          Write-only https URL for this company. {teams.configured && teams.last4 ? `Saved URL ends in ${teams.last4}.` : "No URL is stored yet."}{" "}
          Source: {teams.source}. Leave the field blank to keep the saved URL.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 -col">
        <SwitchField id="teams-enabled" label="Enabled" checked={enabled} onCheckedChange={setEnabled} />
        <Input
          type="password"
          autoComplete="off"
          value={webhookUrl}
          placeholder="https://"
          onChange={(event) => setWebhookUrl(event.target.value)}
        />
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            setPending(true);
            void update({ enabled, webhookUrl })
              .then(() => {
                setWebhookUrl("");
                toast.success("Teams webhook saved.");
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the webhook.")))
              .finally(() => setPending(false));
          }}
        >
          Save webhook
        </Button>
      </div>
    </section>
  );
}
