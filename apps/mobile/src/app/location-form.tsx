import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { cleanExtras, type ExtraRow, ExtraFieldsEditor } from "~/components/extra-fields";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

const KINDS = ["office", "room", "shelf", "bin", "other"] as const;
type Kind = (typeof KINDS)[number];

/** New location (optionally inside `?parentId=`) or Edit (`?id=`). */
export default function LocationFormSheet() {
  const params = useLocalSearchParams<{ id?: string; parentId?: string }>();
  const all = useLive(api.locations.list, {});
  if (!all.data) return <Loading />;
  const existing = params.id ? (all.data.locations.find((row) => row.id === params.id) ?? null) : null;
  return <LocationForm existing={existing} parentId={params.parentId ?? null} locations={all.data.locations} />;
}

type Location = NonNullable<ReturnType<typeof useLive<typeof api.locations.list>>["data"]>["locations"][number];

function LocationForm({ existing, parentId, locations }: { existing: Location | null; parentId: string | null; locations: Location[] }) {
  const router = useRouter();
  const create = useMutation(api.locations.create);
  const update = useMutation(api.locations.update);
  const [formKey, setFormKey] = useState(0);
  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<Kind>((existing?.kind as Kind) ?? "room");
  const [kindLabel, setKindLabel] = useState(existing?.kindLabel ?? "");
  const [code, setCode] = useState(existing?.code ?? "");
  const [parent, setParent] = useState<string>(existing?.parentId ?? parentId ?? "");
  const [address, setAddress] = useState(existing?.address ?? "");
  const [extras, setExtras] = useState<ExtraRow[]>(existing?.extraFields.map((f) => ({ label: f.label, value: f.value })) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parents = locations.filter((row) => row.id !== existing?.id && !(existing && row.path.startsWith(`${existing.path}/`)));

  async function save() {
    setBusy(true);
    setError(null);
    const fields = {
      name: name.trim(),
      kind,
      kindLabel: kind === "other" ? kindLabel.trim() || undefined : undefined,
      parentId: (parent || undefined) as Id<"locations"> | undefined,
      code: code.trim() || undefined,
      extraFields: cleanExtras(extras),
      address: address.trim() || undefined,
    };
    try {
      if (existing) await update({ locationId: existing.id, ...fields });
      else await create(fields);
      router.back();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetHeader title={existing ? "Edit location" : "New location"} confirm="Save" busy={busy} disabled={!name.trim()} onConfirm={() => void save()} />
      <FormScreen key={formKey}>
        <Section>
          <Field placeholder="Name" defaultValue={name} onChangeText={setName} />
          <Picker selectedValue={kind} onValueChange={(value) => setKind(value as Kind)}>
            {KINDS.map((value) => (
              <Picker.Item key={value} label={`Kind: ${value.charAt(0).toUpperCase()}${value.slice(1)}`} value={value} />
            ))}
          </Picker>
          {kind === "other" ? <Field placeholder="Kind name (e.g. Cabinet)" defaultValue={kindLabel} onChangeText={setKindLabel} /> : null}
          <Field placeholder="Code (for LOC: labels)" defaultValue={code} autoCapitalize="characters" autoCorrect={false} onChangeText={setCode} />
          <Picker selectedValue={parent} onValueChange={(value) => setParent(String(value))}>
            <Picker.Item label="Inside: top level" value="" />
            {parents.map((row) => (
              <Picker.Item key={row.id} label={`Inside: ${row.name}`} value={row.id} />
            ))}
          </Picker>
          <SectionFooter>
            <Note>Codes use letters, numbers, - and _. A location label scans as LOC:CODE.</Note>
          </SectionFooter>
        </Section>
        <Section title="Address">
          <Field placeholder="Street address" defaultValue={address} autoComplete="street-address" multiline onChangeText={setAddress} />
          <SectionFooter>
            <Note>Used to work out driving distance for mileage trips.</Note>
          </SectionFooter>
        </Section>
        <ExtraFieldsEditor rows={extras} onChange={setExtras} onRemove={() => setFormKey((key) => key + 1)} />
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
