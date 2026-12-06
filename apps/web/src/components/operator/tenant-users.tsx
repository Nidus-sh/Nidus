import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError, ROLE_KEYS, type RoleKey } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { EditNameDialog } from "~/components/edit-name-dialog";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { formatWhen } from "~/components/operator/format";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Field, FieldLabel } from "~/components/ui/field";
import { Skeleton } from "~/components/ui/skeleton";

export const ROLE_LABELS: Record<RoleKey, string> = {
  admin: "Admin",
  manager: "Manager",
  tech: "Tech",
  inventory: "Inventory",
  viewer: "Viewer",
};

type TenantUser = NonNullable<ReturnType<typeof useTenantUsers>>["users"][number];
type Pending = { kind: "role" | "name" | "deactivate" | "reactivate" | "owner"; user: TenantUser } | null;

function useTenantUsers(slug: string) {
  return useQuery(api.operatorTenantUsers.listTenantUsers, { slug });
}

/** Directory-managed roles (Entra groups) are listed but only direct roles change here. */
function managedRole(user: TenantUser): RoleKey | "none" {
  const direct = user.roles.find((role) => role.source !== "entra_group");
  return (direct?.key as RoleKey | undefined) ?? "none";
}

export function TenantUsersPanel({
  slug,
  readOnly,
  passwordSignIn,
  onOwnerTempPassword,
}: {
  slug: string;
  readOnly: boolean;
  passwordSignIn: boolean;
  onOwnerTempPassword: () => void;
}) {
  const data = useTenantUsers(slug);
  const setRole = useMutation(api.operatorTenantUsers.setTenantUserRole);
  const setActive = useMutation(api.operatorTenantUsers.setTenantUserActive);
  const setName = useMutation(api.operatorTenantUsers.setTenantUserDisplayName);
  const transfer = useMutation(api.platformConsole.transferOwner);
  const [pending, setPending] = useState<Pending>(null);
  const [roleDraft, setRoleDraft] = useState<RoleKey | "none">("viewer");
  const [working, setWorking] = useState(false);

  if (data === undefined) {
    return <Skeleton className="h-40" />;
  }

  async function run(work: () => Promise<void>) {
    setWorking(true);
    try {
      await work();
      setPending(null);
    } catch (caught) {
      toast.error(readConvexError(caught, "That change failed."));
    } finally {
      setWorking(false);
    }
  }

  const user = pending?.user;
  return (
    <Card>
      <CardHeader>
        <CardTitle>People</CardTitle>
        <CardDescription>
          {data.users.length}
          {data.capped ? "+" : ""} {data.users.length === 1 ? "person" : "people"}. Role and access changes take effect at once and are
          audited.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {data.users.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">No people yet.</p>
        ) : (
          <ul className="divide-y" data-testid="tenant-users">
            {data.users.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{row.displayName}</span>
                    {row.isOwner ? <Badge>Owner</Badge> : null}
                    {!row.accountEnabled ? <Badge variant="destructive">Deactivated</Badge> : null}
                    {row.mustChangePassword ? <Badge variant="outline">Temp password</Badge> : null}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{row.email ?? "No email"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.signInMethods.length === 0
                      ? "No sign-in method"
                      : row.signInMethods.map((method) => (method === "microsoft" ? "Microsoft" : "Password")).join(" · ")}
                    {" · "}
                    {row.lastSignInAt
                      ? `Signed in ${formatWhen(row.lastSignInAt)}`
                      : row.neverSignedIn
                        ? "Never signed in"
                        : row.signInMethods.includes("microsoft") && row.lastSyncAt
                          ? `Last directory sync ${formatWhen(row.lastSyncAt)}`
                          : "Last sign-in not recorded"}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <div className="flex flex-wrap gap-1">
                    {row.roles.length === 0 ? (
                      <Badge variant="outline">No role</Badge>
                    ) : (
                      row.roles.map((role) => (
                        <Badge key={`${role.key}-${role.source}`} variant="secondary" title={role.source === "entra_group" ? "From a directory group" : undefined}>
                          {ROLE_LABELS[role.key as RoleKey] ?? role.key}
                          {role.source === "entra_group" ? " · group" : ""}
                        </Badge>
                      ))
                    )}
                  </div>
                  {readOnly ? null : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${row.displayName}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>{row.displayName}</DropdownMenuLabel>
                        <DropdownMenuItem
                          onSelect={() => {
                            setRoleDraft(managedRole(row));
                            setPending({ kind: "role", user: row });
                          }}
                        >
                          Change role
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setPending({ kind: "name", user: row })}>Edit name</DropdownMenuItem>
                        {!row.isOwner && row.accountEnabled && row.roles.some((role) => role.key === "admin") ? (
                          <DropdownMenuItem onSelect={() => setPending({ kind: "owner", user: row })}>Make owner</DropdownMenuItem>
                        ) : null}
                        {row.isOwner && passwordSignIn ? (
                          <DropdownMenuItem onSelect={onOwnerTempPassword}>Issue temp password</DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        {row.accountEnabled ? (
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={row.isOwner}
                            onSelect={() => setPending({ kind: "deactivate", user: row })}
                          >
                            {row.isOwner ? "Owner can't be deactivated" : "Deactivate"}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => setPending({ kind: "reactivate", user: row })}>Reactivate</DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ConfirmDialog
        open={pending?.kind === "role"}
        title={`Change role for ${user?.displayName ?? ""}`}
        description={
          user?.roles.some((role) => role.source === "entra_group")
            ? "This replaces the direct role. Roles from directory groups stay until the group changes in Entra. This writes an audit event."
            : "This replaces the person's role. The owner must stay an Admin, and the last active Admin can't be removed. This writes an audit event."
        }
        confirmLabel="Save role"
        pending={working}
        onOpenChange={(open) => (open ? undefined : setPending(null))}
        onConfirm={() =>
          void run(async () => {
            if (!user) return;
            await setRole({ slug, userId: user.id as Id<"users">, roleKey: roleDraft });
            toast.success("Role updated.");
          })
        }
      >
        <Field>
          <FieldLabel htmlFor="tenant-user-role">Role</FieldLabel>
          <OptionSelect
            id="tenant-user-role"
            value={roleDraft}
            onValueChange={(next) => setRoleDraft(next as RoleKey | "none")}
            options={[...ROLE_KEYS.map((key) => ({ value: key, label: ROLE_LABELS[key] })), { value: "none", label: "No role" }]}
          />
        </Field>
      </ConfirmDialog>
      <EditNameDialog
        open={pending?.kind === "name"}
        onOpenChange={(open) => (open ? undefined : setPending(null))}
        title={`Edit name for ${user?.displayName ?? ""}`}
        description="The new name shows everywhere in this company, including the top bar for that person. This writes an audit event."
        currentName={user?.displayName ?? ""}
        directoryName={user?.signInMethods.includes("microsoft") ? user.directoryDisplayName : null}
        customName={user?.customName ?? false}
        onSave={async (name) => {
          if (!user) return;
          await setName({ slug, userId: user.id as Id<"users">, displayName: name });
          toast.success("Name updated.");
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "deactivate"}
        title={`Deactivate ${user?.displayName ?? ""}?`}
        description="They are signed out everywhere and can't sign in until reactivated. Their records stay. This writes an audit event."
        confirmLabel="Deactivate"
        destructive
        pending={working}
        onOpenChange={(open) => (open ? undefined : setPending(null))}
        onConfirm={() =>
          void run(async () => {
            if (!user) return;
            await setActive({ slug, userId: user.id as Id<"users">, active: false });
            toast.success("Person deactivated.");
          })
        }
      />
      <ConfirmDialog
        open={pending?.kind === "reactivate"}
        title={`Reactivate ${user?.displayName ?? ""}?`}
        description="They can sign in again with their existing roles. This writes an audit event."
        confirmLabel="Reactivate"
        pending={working}
        onOpenChange={(open) => (open ? undefined : setPending(null))}
        onConfirm={() =>
          void run(async () => {
            if (!user) return;
            await setActive({ slug, userId: user.id as Id<"users">, active: true });
            toast.success("Person reactivated.");
          })
        }
      />
      <ConfirmDialog
        open={pending?.kind === "owner"}
        title={`Make ${user?.displayName ?? ""} the owner?`}
        description="Ownership moves to this Admin. The current owner keeps their roles and can then be changed. Recovery credentials are cleared. This writes an audit event."
        confirmLabel="Transfer owner"
        pending={working}
        onOpenChange={(open) => (open ? undefined : setPending(null))}
        onConfirm={() =>
          void run(async () => {
            if (!user) return;
            await transfer({ slug, userId: user.id as Id<"users"> });
            toast.success("Ownership transferred.");
          })
        }
      />
    </Card>
  );
}
