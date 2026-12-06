import { api } from "@itam/convex/api";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { CheckField } from "~/components/check-field";
import { PageSkeleton, TableSkeleton } from "~/components/loading";
import { Page, PageHeader, TableFrame, TableMessage, Toolbar, clickableRow } from "~/components/page-kit";
import { ModuleOff, formatDistance } from "~/components/projects-kit";
import { ToneBadge } from "~/components/status-badges";
import { VehicleForm, emptyVehicle } from "~/components/vehicle-form";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { useCompanyModules, useFeature } from "~/lib/features";

export const Route = createFileRoute("/_app/vehicles")({
  head: () => ({ meta: [{ title: "Vehicles · Nidus" }] }),
  component: VehiclesPage,
});

function VehiclesPage() {
  const on = useFeature("vehicles");
  if (on === undefined) return <PageSkeleton variant="list" label="Loading vehicles…" />;
  if (!on) return <ModuleOff feature="vehicles" />;
  return <VehicleList />;
}

function VehicleList() {
  const navigate = useNavigate();
  const modules = useCompanyModules();
  const [archived, setArchived] = useState(false);
  const listed = useQuery(api.vehicles.list, archived ? { includeArchived: true } : {});
  const [adding, setAdding] = useState(false);

  return (
    <Page>
      <PageHeader
        title="Vehicles"
        description="Company vehicles and staff's own cars used for work. Trips move the odometer forward; a reminder goes out when service is due."
        actions={
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus />
            {listed?.canManage ? "Add vehicle" : "Add my vehicle"}
          </Button>
        }
      />
      <Toolbar>
        <CheckField id="vehicles-archived" label="Archived" checked={archived} onCheckedChange={setArchived} />
      </Toolbar>
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vehicle</TableHead>
              <TableHead className="hidden sm:table-cell">Owned by</TableHead>
              <TableHead className="hidden md:table-cell">Driver</TableHead>
              <TableHead className="text-right">Odometer</TableHead>
              <TableHead>Service</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {listed === undefined ? (
              <TableSkeleton colSpan={6} label="Loading vehicles…" />
            ) : listed.vehicles.length === 0 ? (
              <TableMessage colSpan={6}>No vehicles yet.</TableMessage>
            ) : (
              listed.vehicles.map((vehicle) => (
                <TableRow key={vehicle.id} {...clickableRow(() => void navigate({ to: "/vehicles/$vehicleId", params: { vehicleId: vehicle.id } }))}>
                  <TableCell>
                    <div className="font-medium">{vehicle.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {[vehicle.plate, [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" "), vehicle.isArchived ? "Archived" : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{vehicle.ownership === "company" ? "Company" : "Personal"}</TableCell>
                  <TableCell className="hidden md:table-cell">{vehicle.driverName ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{vehicle.odometer !== null ? formatDistance(vehicle.odometer, vehicle.unit) : "—"}</TableCell>
                  <TableCell>{vehicle.serviceDue ? <ToneBadge tone="warn">Due</ToneBadge> : <span className="text-sm text-muted-foreground">OK</span>}</TableCell>
                  <TableCell>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{listed?.canManage ? "Add vehicle" : "Add my vehicle"}</DialogTitle>
            <DialogDescription>
              {listed?.canManage ? "Company vehicles are managed by approvers." : "Your own car, for picking on your trips."}
            </DialogDescription>
          </DialogHeader>
          {adding ? (
            <VehicleForm
              initial={emptyVehicle(modules?.distanceUnit ?? "mi", listed?.canManage ?? false)}
              canManage={listed?.canManage ?? false}
              onDone={(vehicleId) => {
                setAdding(false);
                void navigate({ to: "/vehicles/$vehicleId", params: { vehicleId } });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
