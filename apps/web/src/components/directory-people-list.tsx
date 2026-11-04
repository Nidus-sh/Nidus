import { api } from "@itam/convex/api";
import type { FunctionReturnType } from "convex/server";
import { Link } from "@tanstack/react-router";
import { useConvex, usePaginatedQuery, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { csvCell, hiddenNotice } from "~/lib/people-visibility";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

type Facets = FunctionReturnType<typeof api.directory.facets>;
type Status = "active" | "disabled" | "departed";
type UserType = "Member" | "Guest";

const STATUS_LABELS: Record<Status, string> = { active: "Active", disabled: "Disabled", departed: "Departed" };

function useDebounced<T>(value: T, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function NativeSelect(props: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {props.label}
      <select
        aria-label={props.label}
        className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        <option value="">All</option>
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function StatusBadge({ status, assets }: { status: Status; assets: number }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={status === "active" ? "outline" : "secondary"}>{STATUS_LABELS[status]}</Badge>
      {assets > 0 ? <Badge variant="destructive">{assets} asset{assets === 1 ? "" : "s"} still held</Badge> : null}
    </span>
  );
}

export function DirectoryPeopleList({ facets }: { facets: Facets }) {
  const access = useQuery(api.authz.getMyAccess, {});
  const isAdmin = access?.permissions.includes("admin.access") ?? false;
  const convex = useConvex();
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [costCenter, setCostCenter] = useState("");
  const [status, setStatus] = useState("");
  const [userType, setUserType] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const debounced = useDebounced(search);
  const searching = Boolean(debounced.trim());
  const hidesUnlicensed = facets.settings.hideUnlicensed && facets.unlicensedHidden > 0;
  const notice = hiddenNotice({ unlicensedHidden: facets.unlicensedHidden, showHidden, searching });
  const filters = {
    ...(debounced.trim() ? { search: debounced.trim() } : {}),
    ...(department ? { department } : {}),
    ...(costCenter ? { costCenter } : {}),
    ...(status ? { status: status as Status } : {}),
    ...(userType ? { userType: userType as UserType } : {}),
    ...(showHidden ? { showHidden: true } : {}),
  };
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(api.directory.listPeople, filters, { initialNumItems: 50 });
  const showCostCenter = facets.settings.syncCostCenter;

  const onExport = async () => {
    try {
      const data = await convex.query(api.directory.exportPeople, filters);
      const header = ["Name", "Email", "UPN", "Job title", "Department", ...(data.costCenter ? ["Cost center"] : []), "Office", "Manager", "Employee ID", "Type", "Licensed", "Status", "Edited in Nidus"];
      const lines = [header.map(csvCell).join(",")];
      for (const r of data.rows) {
        lines.push(
          [r.displayName, r.mail, r.userPrincipalName, r.jobTitle, r.department, ...(data.costCenter ? [r.costCenter] : []), r.officeLocation, r.manager, r.employeeId, r.userType, r.unlicensed ? "no" : "yes", r.status, r.edited ? "yes" : ""]
            .map(csvCell)
            .join(","),
        );
      }
      const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `people-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      if (data.capped) toast.message("Export stopped at 5,000 people. Narrow the filters for the rest.");
    } catch {
      toast.error("Export failed.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">People</h1>
          <p className="text-sm text-muted-foreground">
            {facets.visible} people synced from your Entra directory
            {facets.excludedGuests > 0 ? ` · ${facets.excludedGuests} guests hidden by company setting` : ""}.
          </p>
          {hidesUnlicensed && notice ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="unlicensed-notice">
              <span>{notice}</span>
              {!searching ? (
                <button type="button" className="underline" onClick={() => setShowHidden((value) => !value)}>
                  {showHidden ? "hide" : "show"}
                </button>
              ) : null}
            </p>
          ) : null}
        </div>
        {isAdmin ? (
          <Button variant="outline" onClick={() => void onExport()}>
            Export CSV
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(12rem,1fr)_repeat(5,minmax(8rem,auto))]">
        <label className="col-span-2 flex flex-col gap-1 text-xs text-muted-foreground md:col-span-1">
          Search
          <Input type="search" placeholder="Search by name or email" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <NativeSelect label="Department" value={department} onChange={setDepartment} options={facets.departments.map((d) => [d, d])} />
        {showCostCenter ? (
          <NativeSelect label="Cost center" value={costCenter} onChange={setCostCenter} options={facets.costCenters.map((c) => [c, c])} />
        ) : null}
        <NativeSelect label="Status" value={status} onChange={setStatus} options={Object.entries(STATUS_LABELS)} />
        {facets.settings.includeGuests ? (
          <NativeSelect label="Type" value={userType} onChange={setUserType} options={[["Member", "Member"], ["Guest", "Guest"]]} />
        ) : null}
        {hidesUnlicensed ? (
          <label className="col-span-2 flex items-center gap-2 self-end pb-2 text-sm md:col-span-1">
            <Switch aria-label="Show hidden" checked={showHidden} onCheckedChange={setShowHidden} />
            Show hidden
          </label>
        ) : null}
      </div>

      {pageStatus === "LoadingFirstPage" ? (
        <p className="text-sm text-muted-foreground">Loading people…</p>
      ) : results.length === 0 ? (
        <p className="text-sm text-muted-foreground">No people match these filters.</p>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Job title</TableHead>
                  <TableHead>Department</TableHead>
                  {showCostCenter ? <TableHead>Cost center</TableHead> : null}
                  <TableHead>Manager</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((person) => (
                  <TableRow key={person.id}>
                    <TableCell>
                      <Link to="/people/directory/$personId" params={{ personId: person.id }} className="font-medium underline">
                        {person.displayName}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {person.mail ?? person.userPrincipalName}
                        {person.userType === "Guest" ? " · Guest" : ""}
                        {person.edited ? " · Edited" : ""}
                      </div>
                      {person.unlicensed ? <Badge variant="outline" className="mt-1">Unlicensed</Badge> : null}
                    </TableCell>
                    <TableCell>{person.jobTitle ?? "—"}</TableCell>
                    <TableCell>{person.department ?? "—"}</TableCell>
                    {showCostCenter ? <TableCell>{person.costCenter ?? "—"}</TableCell> : null}
                    <TableCell>{person.manager?.displayName ?? "—"}</TableCell>
                    <TableCell>
                      <StatusBadge status={person.status} assets={person.departedWithAssets} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col gap-2 md:hidden">
            {results.map((person) => (
              <li key={person.id} className="rounded-md border p-3">
                <Link to="/people/directory/$personId" params={{ personId: person.id }} className="font-medium underline">
                  {person.displayName}
                </Link>
                <p className="text-sm">{[person.jobTitle, person.department].filter(Boolean).join(" · ") || "—"}</p>
                <p className="text-xs text-muted-foreground break-all">{person.mail ?? person.userPrincipalName}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  <StatusBadge status={person.status} assets={person.departedWithAssets} />
                  {person.userType === "Guest" ? <Badge variant="outline">Guest</Badge> : null}
                  {person.unlicensed ? <Badge variant="outline">Unlicensed</Badge> : null}
                  {showCostCenter && person.costCenter ? <span>{person.costCenter}</span> : null}
                </div>
              </li>
            ))}
          </ul>
          {pageStatus === "CanLoadMore" ? (
            <Button variant="outline" onClick={() => loadMore(50)}>
              Load more
            </Button>
          ) : pageStatus === "LoadingMore" ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : null}
        </>
      )}
    </div>
  );
}
