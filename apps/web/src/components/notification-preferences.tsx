import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsSection } from "~/components/account-settings";
import { SwitchField } from "~/components/switch-field";
import { Badge } from "~/components/ui/badge";
import { Skeleton } from "~/components/ui/skeleton";

type Prefs = { digest: boolean; email: boolean; push: boolean; mutedRules: string[]; billingEmails: boolean };

/** Profile → Notifications: a person's own digest, channels, and muted alerts. */
export function NotificationPreferences() {
  const data = useQuery(api.notifications.myPreferences, {});
  if (data === undefined) {
    return <Skeleton className="h-64 w-full" />;
  }
  const initial: Prefs = {
    digest: data.digest,
    email: data.email,
    push: data.push,
    mutedRules: data.rules.filter((rule) => rule.muted).map((rule) => rule.key),
    billingEmails: data.billingEmails,
  };
  return <PreferencesForm key={JSON.stringify(initial)} initial={initial} data={data} />;
}

function PreferencesForm({
  initial,
  data,
}: {
  initial: Prefs;
  data: FunctionReturnType<typeof api.notifications.myPreferences>;
}) {
  const update = useMutation(api.notifications.updateMyPreferences);
  const [prefs, setPrefs] = useState(initial);

  const save = (next: Prefs) => {
    const previous = prefs;
    setPrefs(next);
    update(next).catch((error: unknown) => {
      setPrefs(previous);
      toast.error(readConvexError(error, "Could not save your notification settings."));
    });
  };

  const toggleRule = (key: string, on: boolean) => {
    const muted = on ? prefs.mutedRules.filter((item) => item !== key) : [...prefs.mutedRules, key];
    save({ ...prefs, mutedRules: muted });
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        id="notifications"
        title="Daily digest"
        description={`One email each morning (after ${data.digestTimeUtc} UTC) that rolls up informational alerts held overnight. Turn it off and those alerts stay in your inbox only.`}
      >
        <SwitchField
          id="pref-digest"
          label="Send me the daily digest"
          checked={prefs.digest}
          onCheckedChange={(digest) => save({ ...prefs, digest })}
        />
      </SettingsSection>

      <SettingsSection
        title="How alerts reach you"
        description="Applies to the company alerts below. Everything still shows in your inbox. Approvals, scheduled reports, and service notices are not affected."
      >
        <SwitchField id="pref-email" label="Email" checked={prefs.email} onCheckedChange={(email) => save({ ...prefs, email })} />
        <SwitchField
          id="pref-push"
          label="Push to the Nidus app"
          checked={prefs.push}
          onCheckedChange={(push) => save({ ...prefs, push })}
        />
      </SettingsSection>

      {data.billingOwner ? (
        <SettingsSection
          title="Billing reminders"
          description="As the workspace owner you get an email before a trial or a free add-on ends. Billing receipts from Stripe are separate."
        >
          <SwitchField
            id="pref-billing"
            label="Email me before a trial or free add-on ends"
            checked={prefs.billingEmails}
            onCheckedChange={(billingEmails) => save({ ...prefs, billingEmails })}
          />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Alerts you receive"
        description="Turn off an alert to stop getting it at all, in your inbox and everywhere else. Admins choose which alerts the company sends."
      >
        {data.rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">Your role doesn't receive any company alerts.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {data.rules.map((rule) => (
              <li key={rule.key} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <SwitchField
                    id={`pref-rule-${rule.key}`}
                    label={rule.label}
                    checked={!prefs.mutedRules.includes(rule.key)}
                    disabled={!rule.companyEnabled}
                    onCheckedChange={(on) => toggleRule(rule.key, on)}
                  />
                  {rule.severity === "urgent" ? <Badge variant="secondary">Urgent</Badge> : null}
                  {rule.companyEnabled ? null : <Badge variant="outline">Off for the company</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{rule.description}</p>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </div>
  );
}
