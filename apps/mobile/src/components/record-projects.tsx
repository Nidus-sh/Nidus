import { api } from "@itam/convex/api";
import { useRouter } from "expo-router";
import { useLive } from "~/lib/data";
import { routes } from "~/lib/routes";
import { useSession } from "~/lib/session";
import { NavRow, Section } from "./ui";

/** The projects a record is linked to (asset, invoice or ticket). */
export function RecordProjects({ kind, targetId }: { kind: "asset" | "invoice" | "ticket"; targetId: string }) {
  const { has, can } = useSession();
  const router = useRouter();
  const linked = useLive(api.projects.forTarget, has("projects") && can("projects.read") ? { kind, targetId } : "skip");
  const projects = linked.data?.projects ?? [];
  if (projects.length === 0) return null;
  return (
    <Section title="Projects">
      {projects.map((project) => (
        <NavRow
          key={project.id}
          icon="folder"
          title={project.name + (project.code ? ` (${project.code})` : "")}
          subtitle={project.role ? project.role.charAt(0).toUpperCase() + project.role.slice(1) : undefined}
          value={project.status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}
          onPress={() => router.push(routes.project(project.id))}
        />
      ))}
    </Section>
  );
}
