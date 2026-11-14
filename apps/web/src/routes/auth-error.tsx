import { createFileRoute, Link } from "@tanstack/react-router";
import { RotateCcw, ShieldAlert } from "lucide-react";
import { AuthShell } from "~/components/email-link-pages";
import { Button } from "~/components/ui/button";

type Explanation = { title: string; body: string; hint?: string };

const RESTART: Explanation = {
  title: "Your sign-in timed out",
  body: "We couldn't match Microsoft's reply to the sign-in you started. That happens when the sign-in took too long, was started in another tab, or the browser blocked a cookie.",
  hint: "Start again from the sign-in page in this tab. If it keeps happening, allow cookies for nidus.sh.",
};

const EXPLANATIONS: Record<string, Explanation> = {
  state_mismatch: RESTART,
  state_not_found: RESTART,
  please_restart_the_process: RESTART,
  invalid_callback_request: RESTART,
  no_code: RESTART,
  access_denied: {
    title: "Sign-in was cancelled",
    body: "Microsoft didn't grant access. You may have cancelled the prompt, or your organization needs an admin to approve Nidus first.",
    hint: "Try again, or ask your Microsoft 365 admin to grant consent for Nidus.",
  },
  account_not_linked: {
    title: "This account isn't linked yet",
    body: "A Nidus account with this email already exists but isn't connected to Microsoft sign-in.",
    hint: "Sign in the way you did before, or ask a company admin to link your account.",
  },
  unable_to_link_account: {
    title: "We couldn't link your account",
    body: "Your Microsoft account couldn't be connected to your Nidus account.",
    hint: "Ask a company admin to check your account.",
  },
  email_not_found: {
    title: "No email on this Microsoft account",
    body: "Microsoft didn't share an email address, and Nidus needs one to find your account.",
    hint: "Ask your Microsoft 365 admin to make sure your account has a mailbox or UPN email.",
  },
  unable_to_get_user_info: {
    title: "Microsoft didn't answer",
    body: "We couldn't read your profile from Microsoft.",
    hint: "Wait a moment and try again.",
  },
  signup_disabled: {
    title: "No account for you yet",
    body: "Your Microsoft sign-in worked, but this company hasn't added you to Nidus.",
    hint: "Ask a company admin to invite you or map your Entra group to a role.",
  },
};

const FALLBACK: Explanation = {
  title: "Sign-in didn't finish",
  body: "Something went wrong between your browser, Microsoft and Nidus. No changes were made to your account.",
  hint: "Try again from the sign-in page. If it keeps failing, send the code below to your admin.",
};

function cleanCode(value: unknown) {
  if (typeof value !== "string") return undefined;
  const code = value.trim().slice(0, 80);
  return /^[\w.'-]+$/.test(code) ? code : undefined;
}

export const Route = createFileRoute("/auth-error")({
  validateSearch: (search: Record<string, unknown>): { error?: string } => {
    const error = cleanCode(search.error);
    return error ? { error } : {};
  },
  head: () => ({
    meta: [{ title: "Sign-in problem · Nidus" }, { name: "robots", content: "noindex" }],
  }),
  component: AuthErrorPage,
});

function AuthErrorPage() {
  const { error } = Route.useSearch();
  const code = error?.toLowerCase();
  const info = (code && EXPLANATIONS[code]) || FALLBACK;

  return (
    <AuthShell title={info.title}>
      <div className="flex flex-col gap-4 text-sm">
        <ShieldAlert className="size-8 text-destructive" aria-hidden />
        <p>{info.body}</p>
        {info.hint ? <p className="text-muted-foreground">{info.hint}</p> : null}
        {code ? (
          <p className="w-fit rounded-md border bg-muted/50 px-2 py-1 font-mono text-xs text-muted-foreground">
            Code: <span className="text-foreground">{code}</span>
          </p>
        ) : null}
        <Button asChild>
          <Link to="/sign-in">
            <RotateCcw aria-hidden />
            Try signing in again
          </Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/">Go to the home page</Link>
        </Button>
      </div>
    </AuthShell>
  );
}
