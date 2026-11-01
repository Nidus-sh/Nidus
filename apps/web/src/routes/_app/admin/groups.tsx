import { api } from "@itam/convex/api";
import { PERMISSION_LABELS, ROLE_KEYS, type RoleKey } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field";
import { SsoAddonNotice } from "~/components/sso-addon-notice";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/admin/groups")({
  component: GroupMappingsPage,
});

function GroupMappingsPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const ssoAddonEnabled = access?.company?.ssoAddonEnabled;
  const showSsoNotice = access !== undefined && ssoAddonEnabled === false;
  const mappings = useQuery(api.authz.listGroupMappings, allowed && !showSsoNotice ? {} : "skip");
  const catalog = useQuery(api.authz.listRoleCatalog, allowed && !showSsoNotice ? {} : "skip");
  const upsert = useMutation(api.authz.upsertGroupMapping);
  const remove = useMutation(api.authz.removeGroupMapping);
  const [groupId, setGroupId] = useState("");
  const [roleKey, setRoleKey] = useState<RoleKey>("viewer");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (access === undefined) {
    return <p className="text-sm text-muted-foreground">Loading group mappings…</p>;
  }

  if (!allowed) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>
          Group mappings require the Admin role. Your current roles do not include it.
        </AlertDescription>
      </Alert>
    );
  }

  if (showSsoNotice) {
    return <SsoAddonNotice />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Entra group mappings</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Match the security group object ID from Entra, not the group name.
          People with no matching group stay signed in and blocked.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Add a mapping</CardTitle>
          <CardDescription>
            The tenant is the organization saved in Entra sign-in settings. Until an admin
            saves those, it falls back to MICROSOFT_TENANT_ID. This form does not accept a
            tenant id.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setPending(true);
              setError(null);
              void upsert({
                entraGroupObjectId: groupId,
                roleKey,
                displayLabel: label.trim() || undefined,
              })
                .then(() => {
                  setGroupId("");
                  setLabel("");
                  toast.success("Group mapping saved");
                })
                .catch((caught: unknown) => {
                  setError(caught instanceof Error ? caught.message : "The mapping was rejected.");
                })
                .finally(() => setPending(false));
            }}
          >
            <FieldGroup>
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="group-id">Group object ID</FieldLabel>
                <Input
                  id="group-id"
                  value={groupId}
                  onChange={(event) => setGroupId(event.target.value)}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  autoComplete="off"
                  aria-invalid={error ? true : undefined}
                  className="font-mono"
                />
                <FieldDescription>
                  Entra admin center → Groups → the group → Object ID.
                </FieldDescription>
                {error ? <FieldError>{error}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="role">Role</FieldLabel>
                <Select
                  value={roleKey}
                  onValueChange={(value) => setRoleKey(value as RoleKey)}
                >
                  <SelectTrigger id="role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {ROLE_KEYS.map((key) => (
                        <SelectItem key={key} value={key}>
                          {key}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="label">Display label</FieldLabel>
                <Input
                  id="label"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="IT asset admins"
                />
                <FieldDescription>Shown here only. Never used to match a sign-in.</FieldDescription>
              </Field>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save mapping"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Current mappings</CardTitle>
          <CardDescription>
            {mappings?.capped ? "Showing the first 50 mappings." : "Object ID is the match key."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mappings === undefined ? (
            <p className="text-sm text-muted-foreground">Loading mappings…</p>
          ) : mappings.mappings.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No mappings yet. Set ITAM_BOOTSTRAP_ADMIN_GROUP_ID if the first admin cannot reach this screen.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Label</TableHead>
                  <TableHead>Object ID</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {mappings.mappings.map((mapping) => (
                  <TableRow key={mapping.id}>
                    <TableCell>{mapping.displayLabel ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{mapping.entraGroupObjectId}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{mapping.roleName}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void remove({ mappingId: mapping.id })
                            .then(() => toast.success("Mapping removed"))
                            .catch((caught: unknown) => {
                              toast.error(
                                caught instanceof Error ? caught.message : "Remove failed",
                              );
                            });
                        }}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Seeded permissions</CardTitle>
          <CardDescription>
            The first seed writes this matrix. Later edits in the database are kept; this screen does not rewrite them.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {(catalog ?? []).map((role) => (
            <div key={role.key} className="flex flex-col gap-2">
              <div>
                <p className="font-medium">{role.name}</p>
                <p className="text-sm text-muted-foreground">{role.description}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {role.permissions.map((permission) => (
                  <Badge key={permission} variant="outline">
                    {PERMISSION_LABELS[permission as keyof typeof PERMISSION_LABELS] ?? permission}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
