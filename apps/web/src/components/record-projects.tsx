import { api } from "@itam/convex/api";
import { PROJECT_ASSET_ROLE_LABELS, type ProjectLinkKind } from "@itam/shared";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Section } from "~/components/page-kit";
import { ProjectStatusBadge } from "~/components/projects-kit";
import { useFeature } from "~/lib/features";

/** Projects an asset, invoice or ticket is linked to (#88). Renders nothing while Projects is off or there are none. */
export function RecordProjects({ kind, targetId }: { kind: ProjectLinkKind; targetId: string }) {
  const on = useFeature("projects");
  const linked = useQuery(api.projects.forTarget, on ? { kind, targetId } : "skip");
  if (!on || !linked || linked.projects.length === 0) return null;
  return (
    <Section title="Projects">
      <ul className="flex flex-col divide-y rounded-lg border">
        {linked.projects.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <Link to="/projects/$projectId" params={{ projectId: project.id }} className="font-medium text-primary hover:underline">
              {project.name}
              {project.code ? <span className="ml-1 text-muted-foreground">({project.code})</span> : null}
            </Link>
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              {project.role ? PROJECT_ASSET_ROLE_LABELS[project.role] : null}
              <ProjectStatusBadge status={project.status} />
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
