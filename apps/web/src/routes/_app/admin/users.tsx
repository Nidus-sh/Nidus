import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { ROLE_DETAILS, ROLE_KEYS, type RoleKey } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, Pencil, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EditNameDialog } from "~/components/edit-name-dialog";
import { Initials } from "~/components/initials";
import { OptionSelect } from "~/components/option-select";
import {
  Page,
  PageHeader,
  SearchInput,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  Toolbar,
  clickableRow,
} from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { track } from "~/lib/analytics";

export const Route = createFileRoute("/_app/admin/users")({
  component: UsersPage,
});

const roleName = (key: string) => (ROLE_DETAILS as Record<string, { name: string } | undefined>)[key]?.name ?? key;
const roleOptions = ROLE_KEYS.map((key) => ({ value: key, label: roleName(key) }));

function UsersPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const data = useQuery(api.companyUsers.listUsers, allowed ? {} : "skip");
  const setName = useMutation(api.companyUsers.setUserDisplayName);
  const [renaming, setRenaming] = useState<NonNullable<typeof data>["users"][number] | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [role, setRoleFilter] = useState<RoleKey | "">("");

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
  const users = data?.users ?? [];
  const term = search.trim().toLowerCase();
  const visible = users
    .filter((user) => !role || user.roles.some((row) => row.key === role))
    .filter((user) => !term || user.displayName.toLowerCase().includes(term) || (user.email ?? "").toLowerCase().includes(term));
  const withRole = (key: RoleKey) => users.filter((user) => user.roles.some((row) => row.key === key)).length;
  const noRole = users.filter((user) => user.roles.length === 0).length;
  const current = users.find((user) => user.id === selected) ?? null;
  const pick = (key: RoleKey) => setRoleFilter((now) => (now === key ? "" : key));

  return (
    <Page>
      <PageHeader
        title="Users"
        description={
          sso
            ? "People sign in with Microsoft. Roles come from Entra group mappings."
            : "People who can sign in to this company, and the role each one has."
        }
        actions={
          !sso ? (
            <Button type="button" onClick={() => setAdding(true)}>
              <UserPlus />
              Add person
            </Button>
          ) : null
        }
      />

      <StatGrid>
        <StatTile label="Users" value={data ? users.length : null} onClick={() => setRoleFilter("")} active={role === ""} />
        <StatTile label="Admins" value={data ? withRole("admin") : null} onClick={() => pick("admin")} active={role === "admin"} />
        <StatTile label="Techs" value={data ? withRole("tech") : null} onClick={() => pick("tech")} active={role === "tech"} />
        <StatTile label="No role" value={data ? noRole : null} tone={noRole > 0 ? "warn" : undefined} hint="Cannot see company data" />
      </StatGrid>

      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Search name or email" />
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data === undefined ? (
                <TableMessage colSpan={3}>Loading users…</TableMessage>
              ) : visible.length === 0 ? (
                <TableMessage colSpan={3}>No user matches these filters.</TableMessage>
              ) : (
                visible.map((user) => (
                  <TableRow key={user.id} {...clickableRow(() => setSelected(user.id))}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Initials name={user.displayName} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {user.displayName}
                            {user.isOwner ? <span className="ml-2 text-xs font-normal text-muted-foreground">Owner</span> : null}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{user.email ?? "—"}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap gap-1">
                        {user.roles.length === 0 ? <ToneBadge tone="muted">No role</ToneBadge> : null}
                        {user.roles.map((row) => (
                          <ToneBadge key={`${row.key}-${row.source}`} tone={row.key === "admin" ? "info" : "neutral"}>
                            {roleName(row.key)}
                          </ToneBadge>
                        ))}
                      </span>
                    </TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
        {data?.capped ? <p className="text-sm text-muted-foreground">Showing the first 50 people.</p> : null}
      </div>

      <Sheet open={current !== null} onOpenChange={(open) => (open ? null : setSelected(null))}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {current ? (
            <UserDetail user={current} sso={sso} emailReady={data?.emailReady === true} onRename={() => setRenaming(current)} />
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a person</DialogTitle>
            <DialogDescription>
              They sign in on this company host with this email and a password. The same email in another company is a separate
              account.
            </DialogDescription>
          </DialogHeader>
          <AddUserForm emailReady={data?.emailReady === true} onDone={() => setAdding(false)} />
        </DialogContent>
      </Dialog>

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
    </Page>
  );
}

function UserDetail({
  user,
  sso,
  emailReady,
  onRename,
}: {
  user: {
    id: Id<"users">;
    displayName: string;
    email: string | null;
    isOwner: boolean;
    hasPassword: boolean;
    invitePending: boolean;
    emailVerified: boolean;
    roles: Array<{ key: string; source: string }>;
  };
  sso: boolean;
  emailReady: boolean;
  onRename: () => void;
}) {
  const setRole = useMutation(api.companyUsers.setUserRole);
  const resetPassword = useMutation(api.companyUsers.resetUserPassword);
  const sendLink = useMutation(api.passwordReset.sendCompanyResetLink);
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex items-center gap-3">
          <Initials name={user.displayName} className="size-10 text-sm" />
          <div className="min-w-0">
            <SheetTitle className="truncate text-lg">{user.displayName}</SheetTitle>
            <SheetDescription className="truncate">
              {user.email ?? "No email"}
              {user.isOwner ? " · Company owner" : ""}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>
      <div className="flex flex-col gap-6 p-4">
        <Button type="button" variant="outline" className="self-start" onClick={onRename}>
          <Pencil />
          Edit name
        </Button>
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Role</h3>
          {sso ? (
            <div className="flex flex-wrap gap-1">
              {user.roles.length === 0 ? <ToneBadge tone="muted">No role</ToneBadge> : null}
              {user.roles.map((row) => (
                <ToneBadge key={`${row.key}-${row.source}`}>{roleName(row.key)}</ToneBadge>
              ))}
              <p className="w-full text-xs text-muted-foreground">Set by Entra group mappings.</p>
            </div>
          ) : (
            <OptionSelect
              ariaLabel="Role"
              value={user.roles[0]?.key ?? "viewer"}
              onValueChange={(value) => {
                void setRole({ userId: user.id, roleKey: value as RoleKey })
                  .then(() => toast.success("Role saved"))
                  .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Role failed"));
              }}
              options={roleOptions}
            />
          )}
        </section>
        {!sso && user.hasPassword ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Sign-in email</h3>
            <div className="flex flex-wrap items-center gap-2">
              {user.invitePending ? (
                <ToneBadge tone="warn">Invite not accepted</ToneBadge>
              ) : user.emailVerified ? (
                <ToneBadge tone="good">Email confirmed</ToneBadge>
              ) : (
                <ToneBadge tone="muted">Email not confirmed</ToneBadge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {user.invitePending
                ? "They have not set a password from their invite yet."
                : user.emailVerified
                  ? "They can reset a forgotten password themselves from the sign-in page."
                  : "Self-service reset stays off until they confirm their email from their profile."}
            </p>
            {emailReady ? (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                disabled={sending}
                onClick={() => {
                  setSending(true);
                  void sendLink({ userId: user.id })
                    .then((result) => toast.success(result.kind === "invite" ? `Invite sent to ${result.email}` : `Reset link sent to ${result.email}`))
                    .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Email failed"))
                    .finally(() => setSending(false));
                }}
              >
                {sending ? "Sending…" : user.invitePending ? "Resend invite" : "Email a reset link"}
              </Button>
            ) : null}
          </section>
        ) : null}
        {!sso ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{emailReady ? "Or set a password yourself" : "Reset password"}</h3>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void resetPassword({ userId: user.id, password })
                  .then(() => {
                    toast.success("Password reset");
                    setPassword("");
                  })
                  .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Reset failed"));
              }}
            >
              <Input
                type="password"
                aria-label="New password"
                placeholder="New password (12+ characters)"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <Button type="submit" variant="outline" disabled={password.length < 12}>
                Reset
              </Button>
            </form>
          </section>
        ) : null}
      </div>
    </>
  );
}

function AddUserForm({ emailReady, onDone }: { emailReady: boolean; onDone: () => void }) {
  const createUser = useMutation(api.companyUsers.createUser);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [method, setMethod] = useState<"invite" | "password">(emailReady ? "invite" : "password");
  const invite = emailReady && method === "invite";
  const [roleKey, setRoleKey] = useState<RoleKey>("viewer");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        void createUser({ displayName, email, roleKey, ...(invite ? {} : { password }) })
          .then((result) => {
            track("user_added");
            toast.success(result.invited ? `Invite sent to ${result.email}` : "User created");
            onDone();
          })
          .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "User could not be created."))
          .finally(() => setPending(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="u-name">Name</FieldLabel>
          <Input id="u-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="u-email">Email</FieldLabel>
          <Input id="u-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </Field>
        {emailReady ? (
          <Field>
            <FieldLabel htmlFor="u-method">Password</FieldLabel>
            <OptionSelect
              id="u-method"
              value={method}
              onValueChange={(value) => setMethod(value as "invite" | "password")}
              options={[
                { value: "invite", label: "Email them an invite link" },
                { value: "password", label: "Set a first password now" },
              ]}
            />
          </Field>
        ) : null}
        {!invite ? (
          <Field>
            <FieldLabel htmlFor="u-password">First password</FieldLabel>
            <Input
              id="u-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              placeholder="12+ characters"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="u-role">Role</FieldLabel>
          <OptionSelect id="u-role" value={roleKey} onValueChange={(value) => setRoleKey(value as RoleKey)} options={roleOptions} />
        </Field>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : invite ? "Add and send invite" : "Add person"}
        </Button>
      </div>
    </form>
  );
}
