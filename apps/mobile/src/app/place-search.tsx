import { api } from "@itam/convex/api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, Field, FormScreen, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { useLive } from "~/lib/data";
import { deliverPick } from "~/lib/pick-bus";
import { resolvePlace } from "~/lib/trips";
import * as Location from "expo-location";

/** A trip place: one of the company's locations, a typed address, or where you are now. */
export default function PlaceSearchSheet() {
  const params = useLocalSearchParams<{ title?: string; current?: string; clearable?: string; clearLabel?: string }>();
  const router = useRouter();
  const places = useLive(api.mileage.places, {});
  const [text, setText] = useState(params.current ?? "");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => deliverPick(null), []);
  const term = text.trim().toLowerCase();
  const matches = (places.data?.places ?? []).filter((place) => !term || place.name.toLowerCase().includes(term) || (place.address ?? "").toLowerCase().includes(term));
  const pick = (value: Parameters<typeof deliverPick>[0]) => {
    deliverPick(value);
    router.back();
  };

  async function here() {
    setLocating(true);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Allow location for Nidus to use where you are.");
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const place = await resolvePlace(fix.coords);
      pick({ id: place.locationId ?? "typed", name: place.name, address: place.address ?? place.name, locationId: place.locationId ?? null });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not find where you are. Type the place instead.");
    } finally {
      setLocating(false);
    }
  }

  return (
    <>
      <SheetHeader title={params.title ?? "Place"} />
      <FormScreen>
        <Section>
          <Field placeholder={places.data?.places.length ? "Location or address" : "Address"} defaultValue={params.current ?? ""} onChangeText={setText} autoFocus />
          {text.trim() ? <ActionRow icon="edit" label={`Use “${text.trim()}”`} onPress={() => pick({ id: "typed", name: text.trim(), address: text.trim(), locationId: null })} /> : null}
          <ActionRow icon="location" label={locating ? "Finding where you are…" : "Use where I am now"} disabled={locating} onPress={() => void here()} />
          {params.clearable === "1" ? <ActionRow icon={params.clearLabel ? "remove" : undefined} label={params.clearLabel || "Clear"} destructive onPress={() => pick({ id: "", name: "", cleared: true })} /> : null}
          {error ? (
            <SectionFooter>
              <Note tone="danger">{error}</Note>
            </SectionFooter>
          ) : null}
        </Section>
        {matches.length ? (
          <Section title="Company locations">
            {matches.map((place) => (
              <NavRow
                key={place.id}
                icon="building"
                title={place.name}
                subtitle={place.address ?? "No address"}
                onPress={() => pick({ id: place.id, name: place.name, address: place.address, locationId: place.id })}
              />
            ))}
          </Section>
        ) : null}
      </FormScreen>
    </>
  );
}
