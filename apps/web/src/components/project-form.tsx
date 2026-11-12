import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { PROJECT_STATUS_LABELS, PROJECT_STATUSES, readConvexError, type ProjectStatus } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ExtraFieldsEditor } from "~/components/extra-fields-editor";
import { MoneyFields, moneyDraft, readMoney } from "~/components/money-fields";
import { OptionSelect } from "~/components/option-select";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

export type ProjectDraft = {
  projectId?: Id<"projects">;
  name: string;
  code: string;
  description: string;
  status: ProjectStatus;
  owner: PickedPerson | null;
  members: PickedPerson[];
  startDay: string;
  dueDay: string;
  costCenter: string;
  locationIds: string[];
  budgetMinor: number | null;
  budgetCurrency: string | null;
  extraFields: Array<{ label: string; value: string }>;
};

export function emptyProject(): ProjectDraft {
  return {
    name: "",
    code: "",
    description: "",
    status: "planned",
    owner: null,
    members: [],
    startDay: "",
    dueDay: "",
    costCenter: "",
    locationIds: [],
    budgetMinor: null,
    budgetCurrency: null,
    extraFields: [],
  };
}

export function ProjectForm({ initial, onDone }: { initial: ProjectDraft; onDone: (projectId: Id<"projects">) => void }) {
  const create = useMutation(api.projects.create);
  const update = useMutation(api.projects.update);
  const modules = useQuery(api.companyModules.mine, {});
  const locations = useQuery(api.locations.list, {});
  const [draft, setDraft] = useState(initial);
  const [budget, setBudget] = useState(() => moneyDraft(initial.budgetMinor, initial.budgetCurrency));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const showBudget = modules?.features.includes("projectCosts") ?? false;
  const locationName = new Map((locations?.locations ?? []).map((row) => [row.id as string, row.path]));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const money = readMoney(budget, "Budget");
        if (!money.ok) {
          toast.error(money.error);
          return;
        }
        if (draft.owner && !draft.owner.userId) {
          toast.error("The owner needs a Nidus account. Add them as a member instead.");
          return;
        }
        const args = {
          name: draft.name,
          ...(draft.code.trim() ? { code: draft.code.trim() } : {}),
          ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
          status: draft.status,
          ...(draft.owner?.userId ? { ownerUserId: draft.owner.userId } : {}),
          members: draft.members.map((member) => (member.userId ? { userId: member.userId } : { personId: member.personId! })),
          ...(draft.startDay ? { startDay: draft.startDay } : {}),
          ...(draft.dueDay ? { dueDay: draft.dueDay } : {}),
          ...(draft.costCenter.trim() ? { costCenter: draft.costCenter.trim() } : {}),
          locationIds: draft.locationIds as Id<"locations">[],
          ...(money.value ? { budgetMinor: money.value.minor, budgetCurrency: money.value.currency } : {}),
          extraFields: draft.extraFields,
        };
        setBusy(true);
        void (draft.projectId ? update({ projectId: draft.projectId, ...args }) : create(args))
          .then((result) => {
            toast.success(draft.projectId ? "Project saved." : "Project created.");
            onDone(result.projectId);
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the project.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <Field>
          <FieldLabel htmlFor="project-name">Name</FieldLabel>
          <Input id="project-name" required maxLength={120} value={draft.name} onChange={(event) => set("name", event.target.value)} placeholder="Laptop refresh 2026" />
        </Field>
        <Field>
          <FieldLabel htmlFor="project-code">Code (optional)</FieldLabel>
          <Input id="project-code" maxLength={32} value={draft.code} onChange={(event) => set("code", event.target.value)} placeholder="REFRESH-26" />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="project-description">Description (optional)</FieldLabel>
        <Textarea id="project-description" maxLength={2000} value={draft.description} onChange={(event) => set("description", event.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="project-status">Status</FieldLabel>
          <OptionSelect
            id="project-status"
            value={draft.status}
            onValueChange={(value) => set("status", value as ProjectStatus)}
            options={PROJECT_STATUSES.map((value) => ({ value, label: PROJECT_STATUS_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="project-owner">Owner</FieldLabel>
          <PersonPicker id="project-owner" value={draft.owner} placeholder="You" onChange={(person) => set("owner", person)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="project-start">Start date</FieldLabel>
          <Input id="project-start" type="date" value={draft.startDay} onChange={(event) => set("startDay", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="project-due">Due date</FieldLabel>
          <Input id="project-due" type="date" value={draft.dueDay} onChange={(event) => set("dueDay", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="project-cost-center">Cost center (optional)</FieldLabel>
          <Input id="project-cost-center" maxLength={64} value={draft.costCenter} onChange={(event) => set("costCenter", event.target.value)} />
        </Field>
        {showBudget ? <MoneyFields id="project-budget" label="Budget (optional)" value={budget} onChange={setBudget} placeholder="25000.00" /> : null}
      </div>

      <Field>
        <FieldLabel htmlFor="project-member">Members</FieldLabel>
        <PersonPicker
          id="project-member"
          value={null}
          placeholder="Add a person"
          onChange={(person) =>
            setDraft((current) =>
              current.members.some((member) => member.key === person.key) ? current : { ...current, members: [...current.members, person] },
            )
          }
        />
        {draft.members.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {draft.members.map((member) => (
              <Badge key={member.key} variant="secondary" className="gap-1 pr-1">
                {member.displayName}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-muted"
                  aria-label={`Remove ${member.displayName}`}
                  onClick={() => set("members", draft.members.filter((row) => row.key !== member.key))}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}
      </Field>

      <Field>
        <FieldLabel htmlFor="project-location">Locations</FieldLabel>
        <OptionSelect
          id="project-location"
          value=""
          placeholder={locations === undefined ? "Loading locations…" : "Add a location"}
          onValueChange={(value) => value && !draft.locationIds.includes(value) && set("locationIds", [...draft.locationIds, value])}
          options={(locations?.locations ?? [])
            .filter((row) => !draft.locationIds.includes(row.id))
            .map((row) => ({ value: row.id, label: row.path }))}
        />
        <FieldDescription>People limited to some locations see a project when one of its locations is theirs.</FieldDescription>
        {draft.locationIds.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {draft.locationIds.map((id) => (
              <Badge key={id} variant="secondary" className="gap-1 pr-1">
                {locationName.get(id) ?? "Location"}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-muted"
                  aria-label="Remove location"
                  onClick={() => set("locationIds", draft.locationIds.filter((row) => row !== id))}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}
      </Field>

      <ExtraFieldsEditor idPrefix="project-extra" value={draft.extraFields} onChange={(value) => set("extraFields", value)} />

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {draft.projectId ? "Save project" : "Create project"}
        </Button>
      </div>
    </form>
  );
}
