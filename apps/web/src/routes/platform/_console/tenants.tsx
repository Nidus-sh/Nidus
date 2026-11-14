import { api } from "@itam/convex/api";
import { PLAN_KEYS, PLANS, formatPriceMinor, readConvexError, type BillingInterval, type PlanKey } from "@itam/shared";
import { createFileRoute, Outlet, useMatch, useNavigate } from "@tanstack/react-router";
import { useAction, useQuery } from "convex/react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TableSkeleton } from "~/components/loading";
import { formatWhen, StageBadge } from "~/components/operator/format";
import {
  FilterSelect,
  Page,
  PageHeader,
  SearchInput,
  TableFrame,
  TableMessage,
  Toolbar,
  clickableRow,
} from "~/components/page-kit";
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
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/option-select";
import { CheckField } from "~/components/check-field";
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
  const navigate = useNavigate();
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

  const pageCount = listed ? Math.max(1, Math.ceil(listed.total / listed.pageSize)) : 1;

  return (
    <Page>
      <PageHeader
        title="Tenants"
        description="Search, sort, and open a company. Pending means the company is active and still has no directory user."
        actions={
          <Button type="button" onClick={() => setOpen(true)}>
            <Plus />
            Provision tenant
          </Button>
        }
      />
      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput
            value={search}
            onChange={(next) => {
              setSearch(next);
              setPage(1);
            }}
            placeholder="Name, slug, brand, or contact email"
            label="Search tenants"
            className="sm:max-w-sm"
          />
          <FilterSelect
            ariaLabel="Show"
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
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead label="Company" column="name" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHead label="Slug" column="slug" sort={sort} direction={direction} onSort={toggleSort} className="hidden md:table-cell" />
                <SortHead label="Stage" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <TableHead className="hidden lg:table-cell">Plan</TableHead>
                <TableHead className="hidden sm:table-cell">Users</TableHead>
                <TableHead className="hidden sm:table-cell">Assets</TableHead>
                <SortHead label="Created" column="created" sort={sort} direction={direction} onSort={toggleSort} className="hidden xl:table-cell" />
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed === undefined ? (
                <TableSkeleton colSpan={8} label="Loading companies…" />
              ) : listed.total === 0 ? (
                <TableMessage colSpan={8}>
                  <span className="block font-medium text-foreground">
                    {search.trim()
                      ? "No companies match"
                      : lifecycle === "archived"
                        ? "No archived companies"
                        : "No companies in this scan"}
                  </span>
                  {search.trim()
                    ? "Try another name or slug."
                    : lifecycle === "current" && listed.archivedCount > 0
                      ? `${listed.archivedCount} archived ${listed.archivedCount === 1 ? "company is" : "companies are"} hidden. Choose Archived to see ${listed.archivedCount === 1 ? "it" : "them"}.`
                      : "Provision a tenant to create a subdomain. Public signup uses the same company record."}
                </TableMessage>
              ) : (
                listed.companies.map((company) => (
                  <TableRow
                    key={company.id}
                    {...clickableRow(() => void navigate({ to: "/platform/tenants/$slug", params: { slug: company.slug } }))}
                  >
                    <TableCell className="max-w-[16rem]">
                      <div className="truncate font-medium">{company.name}</div>
                      <div className="truncate text-xs text-muted-foreground">{company.brandName}</div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">
                      {company.originalSlug ?? company.slug}
                      {company.slugReleased ? <div className="font-sans text-muted-foreground">released</div> : null}
                    </TableCell>
                    <TableCell>
                      <StageBadge stage={company.stage} />
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{company.plan ? PLANS[company.plan].label : "Legacy"}</TableCell>
                    <TableCell className="hidden tabular-nums sm:table-cell">{company.userCount}</TableCell>
                    <TableCell className="hidden tabular-nums sm:table-cell">{company.assetCount}</TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">{formatWhen(company.createdAt)}</TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
        {listed && listed.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              {listed.total} {listed.total === 1 ? "company" : "companies"}
              {lifecycle === "current" && listed.archivedCount > 0 ? ` · ${listed.archivedCount} archived hidden` : ""}
              {listed.capped ? " · the scan reached its cap, so older rows may be missing" : ""}
            </p>
            {pageCount > 1 ? (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                  Previous
                </Button>
                <span className="tabular-nums text-muted-foreground">
                  Page {listed.page} of {pageCount}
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
            ) : null}
          </div>
        ) : null}
      </div>
      <ProvisionDialog open={open} onOpenChange={setOpen} />
    </Page>
  );
}

function SortHead({
  label,
  column,
  sort,
  direction,
  onSort,
  className,
}: {
  label: string;
  column: SortKey;
  sort: SortKey;
  direction: "asc" | "desc";
  onSort: (column: SortKey) => void;
  className?: string;
}) {
  const active = sort === column;
  const Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <TableHead aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"} className={className}>
      <button
        type="button"
        className="-ml-1 inline-flex items-center gap-1 rounded px-1 font-medium hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={() => onSort(column)}
      >
        {label}
        <Icon className={active ? "size-3.5" : "size-3.5 opacity-40"} aria-hidden />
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
  const [plan, setPlan] = useState<PlanKey>("starter");
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [trial, setTrial] = useState(true);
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
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="prov-plan">Plan</FieldLabel>
                  <OptionSelect
                    id="prov-plan"
                    value={plan}
                    onValueChange={(next) => setPlan(next as PlanKey)}
                    options={PLAN_KEYS.map((key) => ({
                      value: key,
                      label: `${PLANS[key].label} · ${formatPriceMinor(PLANS[key].monthlyMinor)}${PLANS[key].monthlyMinor ? "/mo" : ""}`,
                    }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="prov-interval">Billing</FieldLabel>
                  <OptionSelect
                    id="prov-interval"
                    value={interval}
                    onValueChange={(next) => setBillingInterval(next as BillingInterval)}
                    options={[
                      { value: "month", label: "Monthly" },
                      { value: "year", label: "Yearly" },
                    ]}
                  />
                </Field>
              </div>
              <CheckField id="prov-trial" label="Start with a 14-day trial" checked={trial} disabled={plan === "free"} onCheckedChange={setTrial} />
              <p className="text-sm text-muted-foreground">Add-ons, grants and nonprofit pricing are on the tenant's Billing tab.</p>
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
                    interval,
                    trialEndsAt: trial && plan !== "free" ? Date.now() + 14 * 24 * 60 * 60 * 1000 : null,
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
