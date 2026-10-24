import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { formatWhen } from "~/components/operator/format";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { postOperatorAuth } from "~/lib/operator-auth";

export const Route = createFileRoute("/platform/_console/operators")({
  component: OperatorsPage,
});

function OperatorsPage() {
  const listed = useQuery(api.platformConsole.listOperators, {});
  const invite = useMutation(api.platformConsole.inviteOperator);
  const revoke = useMutation(api.platformConsole.revokeOperator);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [issued, setIssued] = useState<{ email: string; setupCode: string } | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const self = listed?.operators.find((operator) => operator.isSelf);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Operators</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Operators are not company users. An invite returns a setup code once. The invitee sets a password on the operator sign-in page.
          </p>
        </div>
        <Button type="button" onClick={() => setInviteOpen(true)}>
          Invite operator
        </Button>
      </div>
      {listed === undefined ? (
        <Skeleton className="h-40" />
      ) : listed.operators.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No operators</EmptyTitle>
            <EmptyDescription>The first operator is created from ITAM_PLATFORM_ADMIN_EMAIL.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Operator</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Passkeys</TableHead>
              <TableHead>Created</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {listed.operators.map((operator) => (
              <TableRow key={operator.id}>
                <TableCell>
                  <div className="font-medium">
                    {operator.displayName}
                    {operator.isSelf ? " · you" : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">{operator.email}</div>
                </TableCell>
                <TableCell className="flex flex-wrap gap-1">
                  {operator.disabled ? <Badge variant="destructive">Revoked</Badge> : <Badge variant="secondary">Active</Badge>}
                  {operator.totpEnrolled ? <Badge variant="outline">Two-factor</Badge> : <Badge variant="outline">Needs two-factor</Badge>}
                  {operator.setupPending ? <Badge variant="outline">Setup code pending</Badge> : null}
                </TableCell>
                <TableCell className="tabular-nums">{operator.passkeyCount}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{formatWhen(operator.createdAt)}</TableCell>
                <TableCell>
                  {!operator.isSelf && !operator.disabled ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setRevokeId(operator.id)}>
                      Revoke
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Your passkeys</CardTitle>
          <CardDescription>A passkey is an extra sign-in. Password plus the verification app stays the recovery path.</CardDescription>
        </CardHeader>
        <CardContent>
          <OperatorPasskeys />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your verification app</CardTitle>
          <CardDescription>
            {self?.totpEnrolled
              ? "Replacing it requires the current code. You leave the console and scan a new secret."
              : "Enroll from the operator sign-in page."}
          </CardDescription>
        </CardHeader>
        {self?.totpEnrolled ? (
          <CardContent className="flex max-w-sm flex-col gap-3">
            <Field>
              <FieldLabel htmlFor="replace-code">Current 6-digit code</FieldLabel>
              <Input
                id="replace-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Button type="button" variant="outline" disabled={code.trim().length < 6} onClick={() => setReplaceOpen(true)}>
              Replace verification app
            </Button>
          </CardContent>
        ) : null}
      </Card>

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
            <DialogTitle>{issued ? "Copy the setup code" : "Invite an operator"}</DialogTitle>
            <DialogDescription>
              {issued
                ? "This code is shown once. It is not stored and it is not written to the audit log. Closing this dialog hides it."
                : "The new operator is not a company user. They set a password of at least 12 characters on the sign-in page, with this code."}
            </DialogDescription>
          </DialogHeader>
          {issued ? (
            <Field>
              <FieldLabel htmlFor="setup-code">Setup code for {issued.email}</FieldLabel>
              <Input id="setup-code" readOnly value={issued.setupCode} />
            </Field>
          ) : (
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
                I copied the code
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
                        toast.success("Operator invited. Copy the setup code before closing.");
                      })
                      .catch((caught: unknown) => toast.error(readConvexError(caught, "Invite failed.")))
                      .finally(() => setPending(false));
                  }}
                >
                  {pending ? "Inviting…" : "Invite and show code"}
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
    </div>
  );
}
