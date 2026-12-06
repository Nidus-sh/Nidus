import { api } from "@itam/convex/api";
import { formatMinor } from "@itam/shared";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { BadgeCheck } from "lucide-react";
import { Section } from "~/components/page-kit";
import { formatDay, todayDay } from "~/components/projects-kit";
import { Button } from "~/components/ui/button";
import { useCompanyModules } from "~/lib/features";

/**
 * Dashboard cards for the project modules (#89, #91, #94): my open tasks,
 * entries waiting for approval, and open projects over budget. Each shows
 * only while its module is on and it has something to show.
 */
export function ProjectWorkCards() {
  const modules = useCompanyModules();
  const features = modules?.features ?? [];
  const tasksOn = features.includes("projects") && features.includes("projectTasks");
  const myTasks = useQuery(api.projects.myTasks, tasksOn ? {} : "skip");
  const waiting = useQuery(api.approvals.waiting, features.includes("approvals") ? {} : "skip");
  const over = useQuery(api.projects.overBudget, features.includes("projectCosts") ? {} : "skip");
  const today = todayDay();
  const tasks = myTasks?.tasks ?? [];
  const overBudget = over?.projects ?? [];
  const waitingCount = waiting?.count ?? 0;
  if (tasks.length === 0 && overBudget.length === 0 && waitingCount === 0) return null;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {waitingCount > 0 ? (
        <Section title="Waiting for your approval">
          <div className="flex items-center justify-between gap-3 rounded-lg border p-4">
            <span className="text-sm">
              {waitingCount}
              {waitingCount >= 100 ? "+" : ""} trip or time entr{waitingCount === 1 ? "y" : "ies"} submitted.
            </span>
            <Button asChild size="sm">
              <Link to="/approvals">
                <BadgeCheck />
                Review
              </Link>
            </Button>
          </div>
        </Section>
      ) : null}
      {tasks.length > 0 ? (
        <Section title="My tasks">
          <ul className="flex flex-col divide-y rounded-lg border">
            {tasks.slice(0, 8).map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{task.title}</div>
                  <Link to="/projects/$projectId" params={{ projectId: task.projectId }} className="text-xs text-primary hover:underline">
                    {task.projectName}
                  </Link>
                </div>
                {task.dueDay ? (
                  <span className={task.dueDay < today ? "text-destructive" : "text-muted-foreground"}>{formatDay(task.dueDay)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {overBudget.length > 0 ? (
        <Section title="Projects over budget">
          <ul className="flex flex-col divide-y rounded-lg border">
            {overBudget.slice(0, 8).map((project) => (
              <li key={project.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                <Link to="/projects/$projectId" params={{ projectId: project.id }} className="font-medium text-primary hover:underline">
                  {project.name}
                </Link>
                <span className="tabular-nums text-destructive">
                  {formatMinor(project.spentMinor, project.currency)} of {formatMinor(project.budgetMinor, project.currency)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
