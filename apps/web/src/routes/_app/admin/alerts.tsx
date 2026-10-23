import { api } from "@itam/convex/api";
import { NOTIFICATION_SEVERITIES, readConvexError, type NotificationSeverity } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";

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
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Alerts</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Rules fan out only to people in this company. Info mail waits for the 07:15 UTC digest during quiet hours
          (20:00–07:00 UTC). Urgent alerts, including acknowledgment reminders, still go out. A missing device is
          flagged and is not retired.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Run a check</CardTitle>
          <CardDescription>
            {settings.sampleAllowed
              ? "Local preview records deliveries as a dry run and does not call email, Teams, or Expo."
              : "Live delivery still needs the email, Teams, or Expo credentials. In-app alerts are stored either way."}
          </CardDescription>
        </CardHeader>
        <CardContent>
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
        </CardContent>
      </Card>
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
    <Card>
      <CardHeader>
        <CardTitle>{rule.label}</CardTitle>
        <CardDescription>{rule.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Enabled
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Severity
          <select
            className="h-9 max-w-xs rounded-md border bg-background px-3"
            value={severity}
            onChange={(event) => setSeverity(event.target.value as NotificationSeverity)}
          >
            {NOTIFICATION_SEVERITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={email} onChange={(event) => setEmail(event.target.checked)} />
            Email
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={teams} onChange={(event) => setTeams(event.target.checked)} />
            Teams
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={push} onChange={(event) => setPush(event.target.checked)} />
            Mobile push
          </label>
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
      </CardContent>
    </Card>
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
    <Card>
      <CardHeader>
        <CardTitle>Teams webhook</CardTitle>
        <CardDescription>
          Write-only https URL for this company. {teams.configured && teams.last4 ? `Saved URL ends in ${teams.last4}.` : "No URL is stored yet."}{" "}
          Source: {teams.source}. Leave the field blank to keep the saved URL.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Enabled
        </label>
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
      </CardContent>
    </Card>
  );
}
