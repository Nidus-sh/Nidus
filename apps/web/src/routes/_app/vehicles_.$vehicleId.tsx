import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Archive, ArchiveRestore, Pencil, Wrench } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TripTable } from "~/components/entry-tables";
import { PageSkeleton } from "~/components/loading";
import { DetailList, Page, PageHeader, Section, StatGrid, StatTile } from "~/components/page-kit";
import { ModuleOff, formatDay, formatDistance } from "~/components/projects-kit";
import { ToneBadge } from "~/components/status-badges";
import { VehicleForm, type VehicleDraft } from "~/components/vehicle-form";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { useFeature } from "~/lib/features";

export const Route = createFileRoute("/_app/vehicles_/$vehicleId")({
  head: () => ({ meta: [{ title: "Vehicle · Nidus" }] }),
  component: VehiclePage,
});

function VehiclePage() {
  const on = useFeature("vehicles");
  if (on === undefined) return <PageSkeleton variant="detail" label="Loading vehicle…" />;
  if (!on) return <ModuleOff feature="vehicles" />;
  return <VehicleDetail />;
}

function VehicleDetail() {
  const { vehicleId } = Route.useParams() as { vehicleId: Id<"vehicles"> };
  const detail = useQuery(api.vehicles.get, { vehicleId });
  const config = useQuery(api.mileage.config, {});
  const trips = useQuery(api.mileage.list, config?.canManage ? { vehicleId, who: "all" } : config ? { vehicleId } : "skip");
  const recordService = useMutation(api.vehicles.recordService);
  const setArchived = useMutation(api.vehicles.setArchived);
  const [editing, setEditing] = useState(false);
  if (detail === undefined) return <PageSkeleton variant="detail" label="Loading vehicle…" />;
  const { vehicle } = detail;
  const own = !detail.canManage;

  const draft: VehicleDraft = {
    vehicleId: vehicle.id,
    name: vehicle.name,
    plate: vehicle.plate ?? "",
    make: vehicle.make ?? "",
    model: vehicle.model ?? "",
    year: vehicle.year ? String(vehicle.year) : "",
    ownership: vehicle.ownership,
    driver: vehicle.driverUserId
      ? { key: vehicle.driverUserId, kind: "account", userId: vehicle.driverUserId, personId: null, displayName: vehicle.driverName ?? "Driver" }
      : null,
    odometer: vehicle.odometer !== null ? String(vehicle.odometer) : "",
    unit: vehicle.unit,
    serviceIntervalDistance: vehicle.serviceIntervalDistance ? String(vehicle.serviceIntervalDistance) : "",
    serviceIntervalMonths: vehicle.serviceIntervalMonths ? String(vehicle.serviceIntervalMonths) : "",
    lastServiceOdometer: vehicle.lastServiceOdometer !== null ? String(vehicle.lastServiceOdometer) : "",
    lastServiceDay: vehicle.lastServiceDay ?? "",
    notes: vehicle.notes ?? "",
  };

  return (
    <Page>
      <PageHeader
        eyebrow={
          <Link to="/vehicles" className="hover:underline">
            Vehicles
          </Link>
        }
        title={vehicle.name}
        description={[vehicle.plate, [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" "), vehicle.isArchived ? "Archived" : null]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void recordService({ vehicleId })
                  .then(() => toast.success("Service recorded at today's odometer."))
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not record service.")))
              }
            >
              <Wrench />
              Serviced today
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              <Pencil />
              Edit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={vehicle.isArchived ? "Restore vehicle" : "Archive vehicle"}
              onClick={() =>
                void setArchived({ vehicleId, archived: !vehicle.isArchived })
                  .then(() => toast.success(vehicle.isArchived ? "Vehicle restored." : "Vehicle archived."))
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not change the vehicle.")))
              }
            >
              {vehicle.isArchived ? <ArchiveRestore /> : <Archive />}
            </Button>
          </>
        }
      />
      {detail.serviceDue ? (
        <Alert>
          <AlertTitle>Service is due</AlertTitle>
          <AlertDescription>{detail.serviceReason}. Record it with Serviced today once it is done.</AlertDescription>
        </Alert>
      ) : null}
      <StatGrid>
        <StatTile label="Odometer" value={vehicle.odometer !== null ? formatDistance(vehicle.odometer, vehicle.unit) : "—"} />
        <StatTile label="Trips" value={detail.tripCount} />
        <StatTile label="Distance logged" value={formatDistance(detail.totalDistance, vehicle.unit)} />
        <StatTile label="Service" value={detail.serviceDue ? <ToneBadge tone="warn">Due</ToneBadge> : "OK"} />
      </StatGrid>
      <Section title="Details">
        <DetailList
          items={[
            ["Owned by", vehicle.ownership === "company" ? "Company" : "Personal"],
            ["Driver", vehicle.driverName],
            [
              "Asset",
              vehicle.assetId ? (
                <Link to="/assets/$assetId" params={{ assetId: vehicle.assetId }} className="text-primary hover:underline">
                  {vehicle.assetTag}
                </Link>
              ) : null,
            ],
            [
              "Service every",
              [
                vehicle.serviceIntervalDistance ? formatDistance(vehicle.serviceIntervalDistance, vehicle.unit) : null,
                vehicle.serviceIntervalMonths ? `${vehicle.serviceIntervalMonths} months` : null,
              ]
                .filter(Boolean)
                .join(" or ") || null,
            ],
            [
              "Last service",
              [formatDay(vehicle.lastServiceDay), vehicle.lastServiceOdometer !== null ? formatDistance(vehicle.lastServiceOdometer, vehicle.unit) : null]
                .filter(Boolean)
                .join(" at ") || null,
            ],
            ["Notes", vehicle.notes],
          ]}
        />
      </Section>
      <Section title="Trips" description={own ? "Your trips in this vehicle." : undefined}>
        <TripTable trips={trips?.trips} showDriver={!own} empty="No trips in this vehicle yet." />
      </Section>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit vehicle</DialogTitle>
          </DialogHeader>
          {editing ? <VehicleForm initial={draft} canManage={detail.canManage} onDone={() => setEditing(false)} /> : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
