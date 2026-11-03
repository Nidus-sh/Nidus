import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { formatWhen, StageBadge } from "~/components/operator/format";
import { TempPasswordResult, type TempPasswordOutcome } from "~/components/operator/temp-password-result";
import { Button } from "~/components/ui/button";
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
import { OptionSelect } from "~/components/option-select";
import { Skeleton } from "~/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

type SortKey = "name" | "slug" | "created" | "status";

export const Route = createFileRoute("/platform/_console/tenants")({
  component: TenantsPage,
});

function TenantsPage() {
  const detail = useMatch({ from: "/platform/_console/tenants/$slug", shouldThrow: false });
  if (detail) {
    return <Outlet />;
  }
  return <TenantsList />;
}

function TenantsList() {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("created");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [lifecycle, setLifecycle] = useState<"current" | "archived" | "all">("current");
  const listed = useQuery(api.platformConsole.listTenants, { search, sort, direction, page, pageSize: 20, lifecycle });

  function toggleSort(next: SortKey) {
    setPage(1);
    if (sort === next) {
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSort(next);
    setDirection(next === "name" || next === "slug" ? "asc" : "desc");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tenants</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Search, sort, and open a company. Pending means the company is active and still has no directory user.
          </p>
        </div>
        <Button type="button" onClick={() => setOpen(true)}>
          Provision tenant
        </Button>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="sm:max-w-sm">
          <FieldLabel htmlFor="tenant-search">Search</FieldLabel>
          <Input
            id="tenant-search"
            value={search}
            placeholder="Name, slug, brand, or contact email"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </Field>
        <Field className="sm:w-56">
          <FieldLabel htmlFor="tenant-lifecycle">Show</FieldLabel>
          <OptionSelect
            id="tenant-lifecycle"
            value={lifecycle}
            onValueChange={(next) => {
              setLifecycle(next === "archived" || next === "all" ? next : "current");
              setPage(1);
            }}
            options={[
              { value: "current", label: "Current companies" },
              { value: "archived", label: `Archived${listed ? ` (${listed.archivedCount})` : ""}` },
              { value: "all", label: "All companies" },
            ]}
          />
        </Field>
      </div>
      {listed === undefined ? (
        <Skeleton className="h-64" />
      ) : listed.total === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              {search.trim() ? "No companies match" : lifecycle === "archived" ? "No archived companies" : "No companies in this scan"}
            </EmptyTitle>
            <EmptyDescription>
              {search.trim()
                ? "Try another name or slug."
                : lifecycle === "current" && listed.archivedCount > 0
                  ? `${listed.archivedCount} archived ${listed.archivedCount === 1 ? "company is" : "companies are"} hidden. Choose Archived under Show to see ${listed.archivedCount === 1 ? "it" : "them"}.`
                  : "Provision a tenant to create a subdomain. Public signup uses the same company record."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead label="Company" column="name" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHead label="Slug" column="slug" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHead label="Stage" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <TableHead>Plan</TableHead>
                <TableHead>Users</TableHead>
                <TableHead>Assets</TableHead>
                <SortHead label="Created" column="created" sort={sort} direction={direction} onSort={toggleSort} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.companies.map((company) => (
                <TableRow key={company.id}>
                  <TableCell>
                    <Link
                      to="/platform/tenants/$slug"
                      params={{ slug: company.slug }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {company.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">{company.brandName}</div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {company.originalSlug ?? company.slug}
                    {company.slugReleased ? <div className="font-sans text-muted-foreground">released</div> : null}
                  </TableCell>
                  <TableCell>
                    <StageBadge stage={company.stage} />
                  </TableCell>
                  <TableCell className="capitalize">{company.plan}</TableCell>
                  <TableCell className="tabular-nums">{company.userCount}</TableCell>
                  <TableCell className="tabular-nums">{company.assetCount}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatWhen(company.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              {listed.total} {listed.total === 1 ? "company" : "companies"}
              {lifecycle === "current" && listed.archivedCount > 0 ? ` · ${listed.archivedCount} archived hidden` : ""}
              {listed.capped ? " · the scan reached its cap, so older rows may be missing" : ""}
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                Previous
              </Button>
              <span className="tabular-nums">
                Page {listed.page} of {Math.max(1, Math.ceil(listed.total / listed.pageSize))}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page * listed.pageSize >= listed.total}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      <ProvisionDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function SortHead({
  label,
  column,
  sort,
  direction,
  onSort,
}: {
  label: string;
  column: SortKey;
  sort: SortKey;
  direction: "asc" | "desc";
  onSort: (column: SortKey) => void;
}) {
  const active = sort === column;
  return (
    <TableHead aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={() => onSort(column)}>
        {label}
        {active ? (direction === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </TableHead>
  );
}

function ProvisionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const provision = useAction(api.platformConsole.provisionTenant);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [plan, setPlan] = useState<"standard" | "internal">("standard");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<(TempPasswordOutcome & { slug: string; url: string | null }) | null>(null);

  function close() {
    if (pending) {
      return;
    }
    // Drop the one-time password from memory as soon as the dialog closes.
    setResult(null);
    setName("");
    setSlug("");
    setOwnerName("");
    setOwnerEmail("");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Provisioned {result.slug}</DialogTitle>
              <DialogDescription>
                The owner signs in with email and this temporary password, then sets their own. Single sign-on is a
                separate paid add-on: use Set up SSO on the tenant page.
              </DialogDescription>
            </DialogHeader>
            <TempPasswordResult outcome={result} signInUrl={result.url ?? undefined} />
            <DialogFooter>
              <Button type="button" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Provision a tenant</DialogTitle>
              <DialogDescription>
                This creates the company and its owner even when public signup is closed. The owner gets a temporary
                password that must be changed after the first sign-in. The action is written to the audit log; the
                password is not.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <Field>
                <FieldLabel htmlFor="prov-name">Company name</FieldLabel>
                <Input id="prov-name" value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-slug">Subdomain</FieldLabel>
                <Input id="prov-slug" value={slug} placeholder="northwind" onChange={(event) => setSlug(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-owner-name">Owner name</FieldLabel>
                <Input id="prov-owner-name" value={ownerName} onChange={(event) => setOwnerName(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-owner-email">Owner email</FieldLabel>
                <Input
                  id="prov-owner-email"
                  type="email"
                  value={ownerEmail}
                  onChange={(event) => setOwnerEmail(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-plan">Plan label</FieldLabel>
                <OptionSelect
                  id="prov-plan"
                  value={plan}
                  onValueChange={(next) => setPlan(next === "internal" ? "internal" : "standard")}
                  options={[
                    { value: "standard", label: "Standard" },
                    { value: "internal", label: "Internal" },
                  ]}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={close}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={pending || !name.trim() || !slug.trim() || ownerName.trim().length < 2 || !ownerEmail.trim()}
                onClick={() => {
                  setPending(true);
                  void provision({
                    name: name.trim(),
                    slug: slug.trim().toLowerCase(),
                    ownerName: ownerName.trim(),
                    ownerEmail: ownerEmail.trim(),
                    plan,
                  })
                    .then((created) => {
                      toast.success(`Provisioned ${created.slug}.`);
                      setResult(created);
                    })
                    .catch((caught: unknown) => {
                      toast.error(readConvexError(caught, "Provision failed."));
                    })
                    .finally(() => setPending(false));
                }}
              >
                {pending ? "Provisioning…" : "Provision company"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
