import { api } from "@itam/convex/api";
import { ROLE_KEYS, type RoleKey } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { EditNameDialog } from "~/components/edit-name-dialog";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { track } from "~/lib/analytics";

export const Route = createFileRoute("/_app/admin/users")({
  component: UsersPage,
});

function UsersPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const data = useQuery(api.companyUsers.listUsers, allowed ? {} : "skip");
  const createUser = useMutation(api.companyUsers.createUser);
  const setRole = useMutation(api.companyUsers.setUserRole);
  const resetPassword = useMutation(api.companyUsers.resetUserPassword);
  const setName = useMutation(api.companyUsers.setUserDisplayName);
  const [renaming, setRenaming] = useState<NonNullable<typeof data>["users"][number] | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState<RoleKey>("viewer");
  const [newPasswords, setNewPasswords] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (access && !allowed) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>User management requires the Admin role.</AlertDescription>
      </Alert>
    );
  }
  // SSO-only once the add-on is enabled and a directory is configured;
  // until then password sign-in (and direct roles) stay available.
  const sso = (data?.ssoAddonEnabled ?? false) && (data?.ssoConfigured ?? false);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {sso
            ? "This company uses Microsoft Entra single sign-on. People sign in with Microsoft, and roles come from Entra group mappings."
            : "Add people for this company, set their first password, and assign a role directly. The same email in another company is a separate account."}
        </p>
      </div>
      {!sso ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a person</CardTitle>
            <CardDescription>They sign in on this company host with this email and password.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPending(true);
                setError(null);
                void createUser({ displayName, email, password, roleKey })
                  .then(() => { track("user_added"); setDisplayName(""); setEmail(""); setPassword(""); toast.success("User created"); })
                  .catch((c: unknown) => setError(c instanceof Error ? c.message : "User could not be created."))
                  .finally(() => setPending(false));
              }}
            >
              <FieldGroup>
                <Field><FieldLabel htmlFor="u-name">Name</FieldLabel><Input id="u-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required /></Field>
                <Field><FieldLabel htmlFor="u-email">Email</FieldLabel><Input id="u-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
                <Field><FieldLabel htmlFor="u-password">First password (12+ characters)</FieldLabel><Input id="u-password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
                <Field>
                  <FieldLabel>Role</FieldLabel>
                  <Select value={roleKey} onValueChange={(v) => setRoleKey(v as RoleKey)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectGroup>{ROLE_KEYS.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectGroup></SelectContent>
                  </Select>
                </Field>
                {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
                <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add person"}</Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader><CardTitle>People in this company</CardTitle><CardDescription>{data?.capped ? "Showing the first 50 people." : "Roles below are the effective Nidus roles."}</CardDescription></CardHeader>
        <CardContent>
          {data === undefined ? <p className="text-sm text-muted-foreground">Loading…</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Roles</TableHead>{!sso ? <><TableHead>Set role</TableHead><TableHead>Reset password</TableHead></> : null}</TableRow></TableHeader>
              <TableBody>
                {data.users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <span className="flex items-center gap-1">
                        <span>{u.displayName}{u.isOwner ? " (owner)" : ""}</span>
                        <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Edit name for ${u.displayName}`} onClick={() => setRenaming(u)}>
                          <Pencil />
                        </Button>
                      </span>
                    </TableCell>
                    <TableCell>{u.email ?? "—"}</TableCell>
                    <TableCell><span className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={`${r.key}-${r.source}`} variant="secondary">{r.key}</Badge>)}</span></TableCell>
                    {!sso ? (
                      <>
                        <TableCell>
                          <span className="flex items-center gap-2">
                            <Select value={u.roles[0]?.key ?? "viewer"} onValueChange={(v) => { void setRole({ userId: u.id, roleKey: v as RoleKey }).then(() => toast.success("Role saved")).catch((c: unknown) => toast.error(c instanceof Error ? c.message : "Role failed")); }}>
                              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                              <SelectContent><SelectGroup>{ROLE_KEYS.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectGroup></SelectContent>
                            </Select>
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="flex items-center gap-2">
                            <Input type="password" placeholder="New password" value={newPasswords[u.id] ?? ""} onChange={(e) => setNewPasswords((p) => ({ ...p, [u.id]: e.target.value }))} className="w-36" />
                            <Button type="button" variant="outline" size="sm" disabled={(newPasswords[u.id] ?? "").length < 12} onClick={() => { void resetPassword({ userId: u.id, password: newPasswords[u.id] ?? "" }).then(() => { toast.success("Password reset"); setNewPasswords((p) => ({ ...p, [u.id]: "" })); }).catch((c: unknown) => toast.error(c instanceof Error ? c.message : "Reset failed")); }}>Reset</Button>
                          </span>
                        </TableCell>
                      </>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <EditNameDialog
        open={renaming !== null}
        onOpenChange={(open) => (open ? undefined : setRenaming(null))}
        title={`Edit name for ${renaming?.displayName ?? ""}`}
        description="The new name shows everywhere in this company. This writes an audit event."
        currentName={renaming?.displayName ?? ""}
        directoryName={renaming?.fromDirectory ? renaming.directoryDisplayName : null}
        customName={renaming?.customName ?? false}
        onSave={async (name) => {
          if (!renaming) return;
          await setName({ userId: renaming.id, displayName: name });
          toast.success("Name saved");
        }}
      />
    </div>
  );
}
