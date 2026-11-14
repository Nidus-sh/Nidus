import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { LIFECYCLE_KIND_LABELS, readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageSkeleton } from "~/components/loading";
import { DetailList, Page, PageHeader, Section, StatGrid, StatTile, formatWhen } from "~/components/page-kit";
import { ModuleOff, formatDay } from "~/components/projects-kit";
import { ToneBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { useFeature } from "~/lib/features";

export const Route = createFileRoute("/_app/lifecycle_/$checklistId")({
  head: () => ({ meta: [{ title: "Checklist · Nidus" }] }),
  component: ChecklistPage,
});

function ChecklistPage() {
  const on = useFeature("lifecycle");
  if (on === undefined) return <PageSkeleton variant="detail" label="Loading checklist…" />;
  if (!on) return <ModuleOff feature="lifecycle" />;
  return <ChecklistDetail />;
}

function ChecklistDetail() {
  const { checklistId } = Route.useParams();
  const id = checklistId as Id<"lifecycleChecklists">;
  const data = useQuery(api.lifecycle.get, { checklistId: id });
  const setTaskDone = useMutation(api.lifecycle.setTaskDone);
  const addTask = useMutation(api.lifecycle.addTask);
  const freeSeats = useMutation(api.lifecycle.freeSeats);
  const close = useMutation(api.lifecycle.close);
  const [newTask, setNewTask] = useState("");

  if (data === undefined) return <PageSkeleton variant="detail" label="Loading checklist…" />;
  const { checklist, tasks, progress, canManage } = data;
  const open = checklist.status === "open";
  const editable = canManage && open;

  return (
    <Page>
      <PageHeader
        eyebrow={<Link to="/lifecycle">Onboarding and offboarding</Link>}
        title={`${LIFECYCLE_KIND_LABELS[checklist.kind]}: ${checklist.personName}`}
        description={[checklist.personTitle, checklist.personDepartment, checklist.personEmail].filter(Boolean).join(" · ")}
        actions={
          editable ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  void close({ checklistId: id, outcome: "cancelled" })
                    .then(() => toast.success("Checklist cancelled."))
                    .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not cancel the checklist.")))
                }
              >
                Cancel checklist
              </Button>
              <Button
                type="button"
                disabled={!progress.complete}
                onClick={() =>
                  void close({ checklistId: id, outcome: "done" })
                    .then(() => toast.success("Checklist done."))
                    .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not close the checklist.")))
                }
              >
                <Check />
                Mark done
              </Button>
            </>
          ) : null
        }
      />
      <StatGrid>
        <StatTile label="Progress" value={`${progress.done} / ${progress.total}`} tone={progress.complete ? "good" : undefined} />
        <StatTile label="Status" value={checklist.status === "open" ? "Open" : checklist.status === "done" ? "Done" : "Cancelled"} />
        <StatTile label="Due" value={checklist.dueDay ? formatDay(checklist.dueDay) : "—"} />
        <StatTile label="Started" value={formatWhen(checklist.startedAt)} hint={checklist.trigger === "directory" ? "By directory sync" : undefined} />
      </StatGrid>
      {checklist.personStatus && checklist.personStatus !== "active" ? (
        <p className="text-sm text-muted-foreground">
          {checklist.personName} is {checklist.personStatus === "departed" ? "no longer in the directory" : "disabled in the directory"}.
        </p>
      ) : null}
      <Section title="Tasks">
        <ul className="flex flex-col divide-y rounded-lg border">
          {tasks.map((task) => (
            <li key={task.id} className="flex flex-col gap-2 px-3 py-3">
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`task-${task.id}`}
                  checked={task.done}
                  disabled={!editable}
                  onCheckedChange={(checked) =>
                    void setTaskDone({ taskId: task.id, done: checked === true }).catch((caught: unknown) =>
                      toast.error(readConvexError(caught, "Could not update the task.")),
                    )
                  }
                  aria-label={task.title}
                />
                <div className="min-w-0 flex-1">
                  <label htmlFor={`task-${task.id}`} className={task.done ? "text-muted-foreground line-through" : "font-medium"}>
                    {task.title}
                  </label>
                  {task.description ? <p className="text-sm text-muted-foreground">{task.description}</p> : null}
                  {task.kind !== "manual" ? <ToneBadge tone="muted" className="mt-1">Tracked automatically</ToneBadge> : null}
                </div>
              </div>
              {task.kind === "return_assets" && task.heldAssets.length > 0 ? (
                <div className="ml-7 text-sm">
                  <p className="text-muted-foreground">Still holding:</p>
                  <ul className="mt-1 flex flex-wrap gap-2">
                    {task.heldAssets.map((asset) => (
                      <li key={asset.assetId}>
                        <Link to="/assets/$assetId" params={{ assetId: asset.assetId }} className="font-mono text-primary hover:underline">
                          {asset.assetTag}
                        </Link>{" "}
                        <span className="text-muted-foreground">{asset.name}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-muted-foreground">Return each one from its asset page. This task ticks itself when nothing is left.</p>
                </div>
              ) : null}
              {task.kind === "free_licenses" && task.heldSeats > 0 ? (
                <div className="ml-7 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">
                    Holds {task.heldSeats} license seat{task.heldSeats === 1 ? "" : "s"}.
                  </span>
                  {editable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void freeSeats({ checklistId: id })
                          .then((result) => toast.success(`Freed ${result.freed} seat${result.freed === 1 ? "" : "s"}.`))
                          .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not free the seats.")))
                      }
                    >
                      Free all seats
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {editable ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const title = newTask.trim();
              if (!title) return;
              void addTask({ checklistId: id, title })
                .then(() => setNewTask(""))
                .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not add the task.")));
            }}
          >
            <Input value={newTask} onChange={(event) => setNewTask(event.target.value)} placeholder="Add a task" aria-label="New task" />
            <Button type="submit" variant="outline" disabled={!newTask.trim()}>
              <Plus />
              Add
            </Button>
          </form>
        ) : null}
      </Section>
      <Section title="Details">
        <DetailList
          items={[
            ["Owner", checklist.ownerName ?? "—"],
            ["Closed", checklist.closedAt ? formatWhen(checklist.closedAt) : "—"],
          ]}
        />
      </Section>
    </Page>
  );
}
