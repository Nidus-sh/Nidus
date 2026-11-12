import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { formatMinutes, parseDuration, readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { ProjectSelect, todayDay } from "~/components/projects-kit";
import { SwitchField } from "~/components/switch-field";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

export type TimeDraft = {
  entryId?: Id<"timeEntries">;
  day: string;
  person: PickedPerson | null;
  projectId: string;
  taskId: string;
  duration: string;
  billable: boolean;
  notes: string;
};

export function newTimeDraft(projectId?: string, day?: string): TimeDraft {
  return { day: day ?? todayDay(), person: null, projectId: projectId ?? "", taskId: "", duration: "", billable: false, notes: "" };
}

export function draftFromEntry(entry: {
  id: Id<"timeEntries">;
  day: string;
  userId: Id<"users"> | null;
  personId: Id<"directoryPeople"> | null;
  personName: string;
  projectId: Id<"projects"> | null;
  taskId: Id<"projectTasks"> | null;
  minutes: number;
  billable: boolean;
  notes: string | null;
}): TimeDraft {
  return {
    entryId: entry.id,
    day: entry.day,
    person: {
      key: entry.userId ?? entry.personId ?? "",
      kind: entry.userId ? "account" : "directory",
      userId: entry.userId,
      personId: entry.personId,
      displayName: entry.personName,
    },
    projectId: entry.projectId ?? "",
    taskId: entry.taskId ?? "",
    duration: formatMinutes(entry.minutes),
    billable: entry.billable,
    notes: entry.notes ?? "",
  };
}

export function TimeEntryForm({ initial, onDone }: { initial: TimeDraft; onDone: () => void }) {
  const config = useQuery(api.timeEntries.config, {});
  const create = useMutation(api.timeEntries.create);
  const update = useMutation(api.timeEntries.update);
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const tasks = useQuery(
    api.projects.tasks,
    config?.tasks && draft.projectId ? { projectId: draft.projectId as Id<"projects"> } : "skip",
  );
  const set = <K extends keyof TimeDraft>(key: K, value: TimeDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  if (config === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const minutes = parseDuration(draft.duration);

  async function save(submit: boolean) {
    if (minutes === null) {
      toast.error("Enter the time as 1:30, 1.5, or 90m.");
      return;
    }
    const args = {
      day: draft.day,
      ...(draft.person?.userId ? { userId: draft.person.userId } : {}),
      ...(draft.person?.personId && !draft.person.userId ? { personId: draft.person.personId } : {}),
      ...(draft.projectId ? { projectId: draft.projectId as Id<"projects"> } : {}),
      ...(draft.taskId && draft.projectId ? { taskId: draft.taskId as Id<"projectTasks"> } : {}),
      minutes,
      billable: draft.billable,
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      submit,
    };
    setBusy(true);
    try {
      if (draft.entryId) await update({ entryId: draft.entryId, ...args });
      else await create(args);
      toast.success(draft.entryId ? "Time saved." : "Time logged.");
      onDone();
    } catch (error) {
      toast.error(readConvexError(error, "Could not save the time."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="time-day">Date</FieldLabel>
          <Input id="time-day" type="date" required value={draft.day} onChange={(event) => set("day", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="time-duration">Time</FieldLabel>
          <Input id="time-duration" required value={draft.duration} onChange={(event) => set("duration", event.target.value)} placeholder="1:30" />
          <FieldDescription>{minutes !== null ? `${formatMinutes(minutes)} hours` : "1:30, 1.5, or 90m"}</FieldDescription>
        </Field>
        {config.canManage ? (
          <Field>
            <FieldLabel htmlFor="time-person">Person</FieldLabel>
            <PersonPicker id="time-person" value={draft.person} placeholder={config.me.name} onChange={(person) => set("person", person)} />
          </Field>
        ) : null}
        {config.projects ? (
          <Field>
            <FieldLabel htmlFor="time-project">Project{config.entriesNeedProject ? "" : " (optional)"}</FieldLabel>
            <ProjectSelect
              id="time-project"
              value={draft.projectId}
              onValueChange={(value) => setDraft((current) => ({ ...current, projectId: value, taskId: "" }))}
              required={config.entriesNeedProject}
              includeProjectId={(initial.projectId || null) as Id<"projects"> | null}
            />
          </Field>
        ) : null}
        {config.tasks && draft.projectId ? (
          <Field>
            <FieldLabel htmlFor="time-task">Task (optional)</FieldLabel>
            <OptionSelect
              id="time-task"
              value={draft.taskId}
              onValueChange={(value) => set("taskId", value)}
              options={[{ value: "", label: "No task" }, ...(tasks?.tasks ?? []).map((task) => ({ value: task.id, label: task.title }))]}
            />
          </Field>
        ) : null}
      </div>
      <SwitchField id="time-billable" label="Billable" checked={draft.billable} onCheckedChange={(value) => set("billable", value)} />
      <Field>
        <FieldLabel htmlFor="time-notes">Notes (optional)</FieldLabel>
        <Textarea id="time-notes" maxLength={1000} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {config.approvals ? (
          <>
            <Button type="submit" variant="outline" disabled={busy}>
              Save draft
            </Button>
            <Button type="button" disabled={busy} onClick={() => void save(true)}>
              Save and submit
            </Button>
          </>
        ) : (
          <Button type="submit" disabled={busy}>
            Save
          </Button>
        )}
      </div>
    </form>
  );
}
