import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TableSkeleton } from "~/components/loading";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, Section, StatGrid, StatTile, TableFrame, TableMessage } from "~/components/page-kit";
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
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { postOperatorAuth } from "~/lib/operator-auth";

export const Route = createFileRoute("/platform/_console/operators")({
  component: OperatorsPage,
});

function OperatorsPage() {
  const listed = useQuery(api.platformConsole.listOperators, {});
  const invite = useMutation(api.platformConsole.inviteOperator);
  const revoke = useMutation(api.platformConsole.revokeOperator);
  const signOutOthers = useMutation(api.platform.signOutOtherSessions);
  const resendInvite = useMutation(api.passwordReset.resendOperatorInvite);
  const emailStatus = useQuery(api.emails.emailStatus, {});
  const emailReady = emailStatus?.ready === true;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [issued, setIssued] = useState<{ email: string; setupCode: string | null; emailed: boolean } | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const self = listed?.operators.find((operator) => operator.isSelf);

  return (
    <Page>
      <PageHeader
        title="Operators"
        description={
          emailReady
            ? "Operators are not company users. An invite emails a link; the invitee sets a password, then adds two-factor."
            : "Operators are not company users. An invite returns a setup code once. The invitee sets a password on the operator sign-in page."
        }
        actions={
          <Button type="button" onClick={() => setInviteOpen(true)}>
            <UserPlus />
            Invite operator
          </Button>
        }
      />
      {listed ? (
        <StatGrid>
          <StatTile label="Active" value={listed.operators.filter((operator) => !operator.disabled).length} />
          <StatTile
            label="Needs two-factor"
            value={listed.operators.filter((operator) => !operator.disabled && !operator.totpEnrolled).length}
            tone={listed.operators.some((operator) => !operator.disabled && !operator.totpEnrolled) ? "warn" : undefined}
          />
          <StatTile
            label="Setup pending"
            value={listed.operators.filter((operator) => operator.setupPending).length}
          />
          <StatTile label="Revoked" value={listed.operators.filter((operator) => operator.disabled).length} />
        </StatGrid>
      ) : null}
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Operator</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden sm:table-cell">Passkeys</TableHead>
              <TableHead className="hidden md:table-cell">Created</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {listed === undefined ? (
              <TableSkeleton colSpan={5} label="Loading operators…" />
            ) : listed.operators.length === 0 ? (
              <TableMessage colSpan={5}>No operators. Invite the first operator to get started.</TableMessage>
            ) : (
              listed.operators.map((operator) => (
                <TableRow key={operator.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                        {operator.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {operator.displayName}
                          {operator.isSelf ? <span className="text-muted-foreground"> · you</span> : null}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{operator.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {operator.disabled ? <Badge variant="destructive">Revoked</Badge> : <Badge variant="secondary">Active</Badge>}
                      {operator.totpEnrolled ? <Badge variant="outline">Two-factor</Badge> : <Badge variant="outline">Needs two-factor</Badge>}
                      {operator.setupPending ? <Badge variant="outline">{emailReady ? "Invite pending" : "Setup code pending"}</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell className="hidden tabular-nums sm:table-cell">{operator.passkeyCount}</TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatWhen(operator.createdAt)}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    {emailReady && operator.setupPending && !operator.linked && !operator.disabled ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void resendInvite({ operatorId: operator.id })
                            .then((result) => toast.success(`Invite sent to ${result.email}`))
                            .catch((caught: unknown) => toast.error(readConvexError(caught, "Invite failed.")));
                        }}
                      >
                        Resend invite
                      </Button>
                    ) : null}
                    {!operator.isSelf && !operator.disabled ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => setRevokeId(operator.id)}>
                        Revoke
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Your passkeys"
          description="A passkey is an extra sign-in. Password plus the verification app stays the recovery path."
        >
          <div className="rounded-lg border bg-card p-4">
            <OperatorPasskeys />
          </div>
        </Section>

        <Section
          title="Your verification app"
          description={
            self?.totpEnrolled
              ? "Replacing it requires the current code. You leave the console and scan a new secret."
              : "Enroll from the operator sign-in page."
          }
        >
          {self?.totpEnrolled ? (
            <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <Field>
                <FieldLabel htmlFor="replace-code">Current 6-digit code</FieldLabel>
                <Input
                  id="replace-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  className="max-w-48"
                  onChange={(event) => setCode(event.target.value)}
                />
              </Field>
              <div>
                <Button type="button" variant="outline" disabled={code.trim().length < 6} onClick={() => setReplaceOpen(true)}>
                  Replace verification app
                </Button>
              </div>
            </div>
          ) : null}
        </Section>

        <Section
          title="Your other sessions"
          description="Sign out every other browser or device that is signed in as you. They also need a new two-factor code to open the console again."
        >
          <div className="rounded-lg border bg-card p-4">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setPending(true);
                void signOutOthers({})
                  .then((result) =>
                    toast.success(result.ended === 1 ? "Signed out 1 other session." : `Signed out ${result.ended} other sessions.`),
                  )
                  .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not sign out other sessions.")))
                  .finally(() => setPending(false));
              }}
            >
              Sign out other sessions
            </Button>
          </div>
        </Section>
      </div>

      <Dialog
        open={inviteOpen}
        onOpenChange={(open) => {
          if (pending) {
            return;
          }
          setInviteOpen(open);
          if (!open) {
            setIssued(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{issued ? (issued.emailed ? "Invite sent" : "Copy the setup code") : "Invite an operator"}</DialogTitle>
            <DialogDescription>
              {issued
                ? issued.emailed
                  ? `${issued.email} has a link to set their password. It expires in 3 days; you can resend it from the list.`
                  : "This code is shown once. It is not stored and it is not written to the audit log. Closing this dialog hides it."
                : emailReady
                  ? "The new operator is not a company user. They get an email with a link to set a password of at least 12 characters."
                  : "The new operator is not a company user. They set a password of at least 12 characters on the sign-in page, with this code."}
            </DialogDescription>
          </DialogHeader>
          {issued?.emailed ? null : issued?.setupCode ? (
            <Field>
              <FieldLabel htmlFor="setup-code">Setup code for {issued.email}</FieldLabel>
              <Input id="setup-code" readOnly value={issued.setupCode} />
            </Field>
          ) : issued ? null : (
            <div className="grid gap-3">
              <Field>
                <FieldLabel htmlFor="invite-name">Display name</FieldLabel>
                <Input id="invite-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                <Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </Field>
            </div>
          )}
          <DialogFooter>
            {issued ? (
              <Button type="button" onClick={() => { setInviteOpen(false); setIssued(null); }}>
                {issued.emailed ? "Done" : "I copied the code"}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" disabled={pending} onClick={() => setInviteOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={pending || displayName.trim().length < 2 || !email.includes("@")}
                  onClick={() => {
                    setPending(true);
                    void invite({ email, displayName })
                      .then((result) => {
                        setIssued(result);
                        setEmail("");
                        setDisplayName("");
                        toast.success(result.emailed ? `Invite emailed to ${result.email}.` : "Operator invited. Copy the setup code before closing.");
                      })
                      .catch((caught: unknown) => toast.error(readConvexError(caught, "Invite failed.")))
                      .finally(() => setPending(false));
                  }}
                >
                  {pending ? "Inviting…" : emailReady ? "Send invite" : "Invite and show code"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={revokeId !== null}
        title="Revoke this operator?"
        description="They lose email and password sign-in, the verification secret, and every passkey. You cannot revoke yourself or the last active operator. This writes an audit event."
        confirmLabel="Revoke operator"
        destructive
        pending={pending}
        onOpenChange={(open) => {
          if (!open) {
            setRevokeId(null);
          }
        }}
        onConfirm={() => {
          if (!revokeId) {
            return;
          }
          setPending(true);
          void revoke({ operatorId: revokeId as Id<"platformOperators"> })
            .then(() => {
              toast.success("Operator revoked.");
              setRevokeId(null);
            })
            .catch((caught: unknown) => toast.error(readConvexError(caught, "Revoke failed.")))
            .finally(() => setPending(false));
        }}
      />
      <ConfirmDialog
        open={replaceOpen}
        title="Replace your verification app?"
        description="The current secret is cleared. You sign in again and scan a new one. The code you typed is checked on the sign-in route and is not stored."
        confirmLabel="Replace and sign in again"
        destructive
        pending={pending}
        onOpenChange={setReplaceOpen}
        onConfirm={() => {
          setPending(true);
          void postOperatorAuth("/api/auth/operator/replace-totp", { code })
            .then(() => {
              window.location.assign("/platform/sign-in");
            })
            .catch((caught: unknown) => {
              toast.error(readConvexError(caught, "Operator sign-in failed."));
              setPending(false);
            });
        }}
      />
    </Page>
  );
}
