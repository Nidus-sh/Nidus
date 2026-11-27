import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ProjectPicker } from "~/components/pickers";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, FormScreen, InfoRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

const ROLES = [
  ["deployed", "Deployed"],
  ["replaced", "Replaced"],
  ["loaned", "Loaned"],
  ["other", "Other"],
] as const;

/** Add a record (asset, invoice, ticket…) to a project. Assets also take a role. */
export default function LinkProjectSheet() {
  const params = useLocalSearchParams<{ kind: string; targetId: string; title?: string }>();
  const router = useRouter();
  const link = useMutation(api.projects.link);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [role, setRole] = useState<(typeof ROLES)[number][0]>("deployed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAsset = params.kind === "asset";
  return (
    <>
      <SheetHeader
        title="Add to project"
        confirm="Add"
        busy={busy}
        disabled={!projectId}
        onConfirm={() =>
          void (async () => {
            if (!projectId) return;
            setBusy(true);
            try {
              await link({
                projectId: projectId as Id<"projects">,
                kind: params.kind as never,
                targetId: params.targetId,
                assetRole: isAsset ? role : undefined,
              });
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen>
        {params.title ? (
          <Section>
            <InfoRow label={isAsset ? "Asset" : "Record"} value={params.title} />
          </Section>
        ) : null}
        <Section>
          <ProjectPicker value={projectId} onChange={setProjectId} />
          {isAsset ? (
            <Picker selectedValue={role} onValueChange={(value) => setRole(value as typeof role)}>
              {ROLES.map(([value, label]) => (
                <Picker.Item key={value} label={`Role: ${label}`} value={value} />
              ))}
            </Picker>
          ) : null}
          {isAsset ? (
            <SectionFooter>
              <Note>Replaced assets are left out of the project's cost.</Note>
            </SectionFooter>
          ) : null}
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
