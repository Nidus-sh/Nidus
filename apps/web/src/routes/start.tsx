import { api } from "@itam/convex/api";
import {
  CHECKOUT_PLANS,
  formatPriceMinor,
  planPriceMinor,
  PLANS,
  SIGNUP_TRIAL_DAYS,
  signupPlanProps,
  type BillingInterval,
} from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Check, MailCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { MarketingFooter, MarketingHeader } from "~/components/marketing/site-header";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { track } from "~/lib/analytics";
import { apexFromEnv } from "~/lib/company-host";
import {
  canSubmit,
  cleanSlugInput,
  planChoice,
  signupProblems,
  signupRequestBody,
  slugFromName,
  slugHint,
  type PlanPick,
  type SignupField,
  type SignupForm,
} from "~/lib/signup-form";
import { useDebounced } from "~/lib/use-debounced";
import { cn } from "~/lib/utils";

type StartSearch = { plan?: PlanPick; interval?: BillingInterval };

const PICKS: readonly PlanPick[] = ["trial", "free", ...CHECKOUT_PLANS];

export const Route = createFileRoute("/start")({
  head: () => ({
    meta: [
      { title: "Start your company · Nidus" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content: `Create your company on Nidus with email and password. ${SIGNUP_TRIAL_DAYS}-day Business trial, no card needed.`,
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): StartSearch => ({
    ...(typeof search.plan === "string" && (PICKS as readonly string[]).includes(search.plan) ? { plan: search.plan as PlanPick } : {}),
    ...(search.interval === "month" || search.interval === "year" ? { interval: search.interval } : {}),
  }),
  component: StartPage,
});

async function responseProblem(response: Response) {
  const payload = (await response.json().catch(() => null)) as { message?: unknown; field?: unknown } | null;
  return {
    message: typeof payload?.message === "string" && payload.message ? payload.message : "Signup did not go through. Try again.",
    field: typeof payload?.field === "string" ? (payload.field as SignupField | "closed") : null,
  };
}

function StartPage() {
  const search = Route.useSearch();
  const [form, setForm] = useState<SignupForm>({
    name: "",
    slug: "",
    ownerName: "",
    email: "",
    password: "",
    pick: search.plan ?? "trial",
    interval: search.interval ?? "month",
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<SignupField, boolean>>>({});
  const [serverProblem, setServerProblem] = useState<{ message: string; field: SignupField | "closed" | null } | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const checkedSlug = useDebounced(form.slug, 300);
  const check = useQuery(api.signup.check, checkedSlug.length >= 1 ? { slug: checkedSlug } : "skip");
  const closed = check?.signupEnabled === false;
  const problems = signupProblems(form, check, checkedSlug);
  const ready = canSubmit(form, check, checkedSlug);
  const hint = slugHint(form.slug, check, checkedSlug);
  const apex = apexFromEnv();

  function update<K extends keyof SignupForm>(key: K, value: SignupForm[K]) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "name" && !slugEdited) next.slug = slugFromName(String(value));
      return next;
    });
    if (serverProblem?.field === key) setServerProblem(null);
  }

  function problemFor(field: SignupField) {
    if (serverProblem?.field === field) return serverProblem.message;
    return touched[field] ? problems[field] : undefined;
  }

  async function submit() {
    setTouched({ name: true, slug: true, ownerName: true, email: true, password: true });
    if (!ready) return;
    const props = signupPlanProps(planChoice(form.pick, form.interval));
    track("signup_started", props);
    setPending(true);
    setServerProblem(null);
    try {
      const response = await fetch("/api/auth/signup/request", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(signupRequestBody(form)),
      });
      if (!response.ok) {
        setServerProblem(await responseProblem(response));
        return;
      }
      const payload = (await response.json().catch(() => null)) as { email?: string } | null;
      setSentTo(payload?.email ?? form.email.trim().toLowerCase());
    } catch {
      setServerProblem({ message: "Signup did not go through. Check your connection and try again.", field: null });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingHeader />
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]">
        <section>
          <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Get started</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Start your company on Nidus.</h1>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            {SIGNUP_TRIAL_DAYS} days of Business, every add-on included. No card needed. When the trial ends you pick a plan, or
            carry on with Free.
          </p>
          <ul className="mt-6 space-y-2 text-sm">
            {[
              "Your own subdomain, sign-in and branding",
              "Email and password sign-in. Microsoft Entra SSO can be turned on later in Admin.",
              "Assets, stock, people, audits and reports from day one",
            ].map((line) => (
              <li key={line} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-muted-foreground">
            Already have a company?{" "}
            <Link to="/sign-in" className="font-medium text-foreground underline underline-offset-4">
              Sign in
            </Link>
            . Want a look first?{" "}
            <Link to="/demo" className="font-medium text-foreground underline underline-offset-4">
              Try the demo
            </Link>
            .
          </p>
        </section>

        {sentTo ? (
          <Card>
            <CardHeader>
              <MailCheck aria-hidden className="size-8 text-primary" />
              <CardTitle className="mt-2">Check your email</CardTitle>
              <CardDescription>
                We sent a link to <span className="font-medium text-foreground">{sentTo}</span>. Open it on this device to create{" "}
                {form.name.trim() || "your company"} and sign in. It works once and expires in 24 hours.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
              <p>
                Your subdomain is not reserved until you confirm, so do it soon. Nothing arrived after a few minutes? Check spam, or send
                it again.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={pending} onClick={() => void submit()}>
                  {pending ? "Sending…" : "Send it again"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setSentTo(null)}>
                  Change details
                </Button>
              </div>
              {serverProblem ? (
                <Alert variant="destructive">
                  <AlertDescription>{serverProblem.message}</AlertDescription>
                </Alert>
              ) : null}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <form
              noValidate
              className="px-6 pb-6"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <FieldGroup>
                <fieldset className="grid gap-4">
                  <legend className="mb-1 text-sm font-medium">Company</legend>
                  <Field data-invalid={Boolean(problemFor("name")) || undefined}>
                    <FieldLabel htmlFor="start-name">Company name</FieldLabel>
                    <Input
                      id="start-name"
                      value={form.name}
                      autoComplete="organization"
                      maxLength={80}
                      onChange={(event) => update("name", event.target.value)}
                      onBlur={() => setTouched((current) => ({ ...current, name: true }))}
                      aria-invalid={Boolean(problemFor("name")) || undefined}
                    />
                    <FieldError>{problemFor("name")}</FieldError>
                  </Field>
                  <Field data-invalid={Boolean(problemFor("slug")) || undefined}>
                    <FieldLabel htmlFor="start-slug">Subdomain</FieldLabel>
                    <div className="flex items-center rounded-md border border-input bg-transparent shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
                      <Input
                        id="start-slug"
                        value={form.slug}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder="northwind"
                        className="border-0 shadow-none focus-visible:ring-0"
                        onChange={(event) => {
                          setSlugEdited(true);
                          update("slug", cleanSlugInput(event.target.value));
                        }}
                        onBlur={() => setTouched((current) => ({ ...current, slug: true }))}
                        aria-invalid={Boolean(problemFor("slug")) || undefined}
                        aria-describedby="start-slug-hint"
                      />
                      <span className="shrink-0 pr-3 font-mono text-sm text-muted-foreground">.{apex}</span>
                    </div>
                    <p
                      id="start-slug-hint"
                      aria-live="polite"
                      className={cn(
                        "text-xs",
                        hint.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : hint.tone === "bad" ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {serverProblem?.field === "slug" ? serverProblem.message : hint.text}
                    </p>
                  </Field>
                </fieldset>

                <fieldset className="grid gap-4">
                  <legend className="mb-1 text-sm font-medium">You (the owner)</legend>
                  <Field data-invalid={Boolean(problemFor("ownerName")) || undefined}>
                    <FieldLabel htmlFor="start-owner">Your name</FieldLabel>
                    <Input
                      id="start-owner"
                      value={form.ownerName}
                      autoComplete="name"
                      maxLength={80}
                      onChange={(event) => update("ownerName", event.target.value)}
                      onBlur={() => setTouched((current) => ({ ...current, ownerName: true }))}
                      aria-invalid={Boolean(problemFor("ownerName")) || undefined}
                    />
                    <FieldError>{problemFor("ownerName")}</FieldError>
                  </Field>
                  <Field data-invalid={Boolean(problemFor("email")) || undefined}>
                    <FieldLabel htmlFor="start-email">Work email</FieldLabel>
                    <Input
                      id="start-email"
                      type="email"
                      value={form.email}
                      autoComplete="email"
                      maxLength={120}
                      onChange={(event) => update("email", event.target.value)}
                      onBlur={() => setTouched((current) => ({ ...current, email: true }))}
                      aria-invalid={Boolean(problemFor("email")) || undefined}
                    />
                    <FieldError>{problemFor("email")}</FieldError>
                  </Field>
                  <Field data-invalid={Boolean(problemFor("password")) || undefined}>
                    <FieldLabel htmlFor="start-password">Password</FieldLabel>
                    <Input
                      id="start-password"
                      type="password"
                      value={form.password}
                      autoComplete="new-password"
                      maxLength={128}
                      onChange={(event) => update("password", event.target.value)}
                      onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                      aria-invalid={Boolean(problemFor("password")) || undefined}
                    />
                    {problemFor("password") ? (
                      <FieldError>{problemFor("password")}</FieldError>
                    ) : (
                      <p className="text-xs text-muted-foreground">At least 12 characters. You sign in with this email and password.</p>
                    )}
                  </Field>
                </fieldset>

                <PlanStep form={form} onPick={(pick) => update("pick", pick)} onInterval={(value) => update("interval", value)} />

                {closed ? (
                  <Alert>
                    <AlertTitle>Signup is closed right now</AlertTitle>
                    <AlertDescription>
                      <p>
                        <Link to="/contact" className="font-medium text-primary underline-offset-4 hover:underline">
                          Get in touch
                        </Link>{" "}
                        and we will set up your company.
                      </p>
                    </AlertDescription>
                  </Alert>
                ) : null}
                {serverProblem && serverProblem.field !== "slug" && !(serverProblem.field && serverProblem.field in problems) ? (
                  <Alert variant="destructive">
                    <AlertDescription>{serverProblem.message}</AlertDescription>
                  </Alert>
                ) : null}
                <Button type="submit" size="lg" disabled={pending || closed}>
                  {pending ? "Sending…" : form.pick === "trial" ? "Start free trial" : form.pick === "free" ? "Create free company" : "Continue"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  We email you a link to confirm. By continuing you agree to the{" "}
                  <Link to="/terms" className="underline underline-offset-2">
                    terms
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" className="underline underline-offset-2">
                    privacy policy
                  </Link>
                  .
                </p>
              </FieldGroup>
            </form>
          </Card>
        )}
      </main>
      <MarketingFooter />
    </div>
  );
}

function PlanOption({ selected, onSelect, title, price, children }: { selected: boolean; onSelect: () => void; title: string; price: string; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col gap-1 rounded-lg border p-3 text-left text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected ? "border-primary bg-primary/5" : "hover:bg-muted/50",
      )}
    >
      <span className="flex items-center justify-between gap-2 font-medium">
        {title}
        {selected ? <Check aria-hidden className="size-4 text-primary" /> : null}
      </span>
      <span className="font-semibold tabular-nums">{price}</span>
      <span className="text-xs text-muted-foreground">{children}</span>
    </button>
  );
}

function PlanStep({ form, onPick, onInterval }: { form: SignupForm; onPick: (pick: PlanPick) => void; onInterval: (value: BillingInterval) => void }) {
  const paid = form.pick !== "trial" && form.pick !== "free";
  const per = form.interval === "year" ? "/ year" : "/ month";
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">How do you want to start?</legend>
      <div role="radiogroup" aria-label="Start with" className="grid gap-3 sm:grid-cols-3">
        <PlanOption selected={form.pick === "trial"} onSelect={() => onPick("trial")} title={`${SIGNUP_TRIAL_DAYS}-day Business trial`} price="Free, no card">
          {PLANS.business.summary} Choose a plan before it ends, or drop to Free.
        </PlanOption>
        <PlanOption selected={form.pick === "free"} onSelect={() => onPick("free")} title="Free" price="$0, no end date">
          {PLANS.free.summary}
        </PlanOption>
        <PlanOption selected={paid} onSelect={() => onPick(paid ? form.pick : "team")} title="Pick a plan now" price="Pay by card">
          Go straight to a secure Stripe checkout after you confirm your email.
        </PlanOption>
      </div>
      {paid ? (
        <div className="flex flex-col gap-3 rounded-lg border p-3">
          <ToggleGroup
            type="single"
            variant="outline"
            value={form.interval}
            onValueChange={(value) => value && onInterval(value as BillingInterval)}
            className="w-fit"
            aria-label="Billing period"
          >
            <ToggleGroupItem value="month">Monthly</ToggleGroupItem>
            <ToggleGroupItem value="year">Yearly (2 months free)</ToggleGroupItem>
          </ToggleGroup>
          <div role="radiogroup" aria-label="Plan" className="grid gap-2 sm:grid-cols-3">
            {CHECKOUT_PLANS.map((key) => (
              <PlanOption key={key} selected={form.pick === key} onSelect={() => onPick(key)} title={PLANS[key].label} price={`${formatPriceMinor(planPriceMinor(key, form.interval))} ${per}`}>
                {PLANS[key].summary}
              </PlanOption>
            ))}
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
