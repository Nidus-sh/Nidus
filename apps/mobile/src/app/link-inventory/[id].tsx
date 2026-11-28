import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { LocationPicker } from "~/components/pickers";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

type StockAction = "none" | "add" | "pull";
const ACTION_LABELS: Record<StockAction, string> = {
  none: "Don't change inventory count",
  add: "Add 1 unit to inventory (+1)",
  pull: "Pull 1 unit from inventory (−1)",
};

/** Connect an asset to an "Assets and stock" inventory item, optionally adding or pulling one unit. */
export default function LinkInventorySheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const assetId = id as Id<"assets">;
  const router = useRouter();
  const theme = useTheme();
  const { can } = useSession();
  const asset = useLive(api.assets.get, { assetId });
  const stock = useLive(api.stock.list, {});
  const categories = useLive(api.categories.list, {});
  const link = useMutation(api.assets.linkInventory);
  const createStock = useMutation(api.stock.create);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<StockAction>("none");
  const [locationId, setLocationId] = useState<string | null>(null);
  const [markOwned, setMarkOwned] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newSku, setNewSku] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedDetail = useLive(api.stock.get, selectedId ? { stockItemId: selectedId as Id<"stockItems"> } : "skip");

  const a = asset.data;
  const current = a?.stockItem?.id ?? null;
  const chosen = selectedId ?? current;
  const items = useMemo(() => {
    const allowed = new Set((categories.data?.categories ?? []).filter((c) => (c.kind === "asset" || c.kind === "both") && !c.isArchived).map((c) => c.id));
    const term = search.trim().toLowerCase();
    return (stock.data?.items ?? [])
      .filter((item) => item.id === current || (item.categoryId && allowed.has(item.categoryId)))
      .filter((item) => !term || item.sku.toLowerCase().includes(term) || item.name.toLowerCase().includes(term) || (item.categoryName ?? "").toLowerCase().includes(term))
      .sort((x, y) => x.sku.localeCompare(y.sku, undefined, { numeric: true }));
  }, [stock.data, categories.data, search, current]);

  if (!a) return <Loading />;
  const actions: StockAction[] = can("inventory.write") ? ["none", "add", "pull"] : ["none", "pull"];
  const here = selectedDetail.data && locationId ? Math.round(selectedDetail.data.balances.find((b) => b.locationId === locationId)?.quantity ?? 0) : null;

  async function save(stockItemId: string | null) {
    setBusy(true);
    setError(null);
    try {
      await link({
        assetId,
        stockItemId: stockItemId as Id<"stockItems"> | null,
        stockAction: stockItemId ? action : undefined,
        locationId: (action !== "none" && locationId ? locationId : undefined) as Id<"locations"> | undefined,
        markOwned: markOwned || undefined,
      });
      router.back();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (creating) {
    return (
      <>
        <SheetHeader
          title="New inventory item"
          cancelLabel="Back"
          confirm="Create"
          busy={busy}
          disabled={!newSku.trim()}
          onConfirm={() =>
            void (async () => {
              setBusy(true);
              try {
                const { stockItemId } = await createStock({
                  sku: newSku.trim(),
                  name: newName.trim() || a.name,
                  categoryId: (newCategoryId || undefined) as Id<"categories"> | undefined,
                });
                setSelectedId(stockItemId);
                setCreating(false);
              } catch (caught) {
                setError(errorMessage(caught));
              } finally {
                setBusy(false);
              }
            })()
          }
        />
        <FormScreen>
          <Section title="New inventory item">
            <Field label="SKU" placeholder="MBP-14-M4" autoCapitalize="characters" autoCorrect={false} onChangeText={setNewSku} />
            <Field label="Name" placeholder={a.name} defaultValue={search.trim() || a.name} onChangeText={setNewName} />
            <Picker selectedValue={newCategoryId} onValueChange={(value) => setNewCategoryId(String(value))}>
              <Picker.Item label="Category: none" value="" />
              {(categories.data?.categories ?? [])
                .filter((c) => c.kind === "both" && !c.isArchived)
                .map((c) => (
                  <Picker.Item key={c.id} label={`Category: ${c.name}`} value={c.id} />
                ))}
            </Picker>
            <SectionFooter>
              <Note>Uses an “Assets and stock” category so this SKU stays available for assets.</Note>
            </SectionFooter>
          </Section>
          <ErrorNote message={error} />
        </FormScreen>
      </>
    );
  }

  return (
    <>
      <SheetHeader
        title="Connect to inventory"
        confirm="Save"
        busy={busy}
        disabled={!chosen || (action !== "none" && !locationId)}
        onConfirm={() => void save(chosen)}
      />
      <FormScreen>
        <Section title="Inventory item">
          <Field placeholder="Search SKU, name, or category" autoCorrect={false} onChangeText={setSearch} />
          {stock.status === "loading" ? <NavRow title="Loading inventory…" /> : null}
          {items.map((item) => (
            <NavRow
              key={item.id}
              icon={item.id === chosen ? "checkCircle" : undefined}
              iconColor={theme.tint}
              title={item.name}
              subtitle={item.sku}
              value={`${Math.round(item.onHand ?? 0)} on hand`}
              onPress={() => setSelectedId(item.id)}
            />
          ))}
          {stock.status === "ready" && items.length === 0 ? <NavRow title="No matching Assets and stock items." /> : null}
          {can("inventory.write") ? <ActionRow icon="add" label="New inventory item" onPress={() => setCreating(true)} /> : null}
        </Section>
        <Section title="Inventory count">
          <Picker selectedValue={action} onValueChange={(value) => setAction(value as StockAction)}>
            {actions.map((value) => (
              <Picker.Item key={value} label={ACTION_LABELS[value]} value={value} />
            ))}
          </Picker>
          {action !== "none" ? <LocationPicker value={locationId} onChange={setLocationId} noneLabel="Location: choose…" /> : null}
          <SectionFooter>
            <Note>
              {action === "add" && here != null
                ? `${here} on hand here → becomes ${here + 1}.`
                : action === "pull" && here != null
                  ? here >= 1
                    ? `${here} on hand here → becomes ${here - 1}.`
                    : "0 on hand at this location. Choose a stocked location or link without changing count."
                  : "Choose whether linking should add 1 to stock (e.g. a lease buyout going into stock), pull 1 (if added standalone by mistake), or leave counts unchanged."}
            </Note>
          </SectionFooter>
        </Section>
        {(a.ownership ?? "owned") !== "owned" ? (
          <Section>
            <Switch label="Mark asset as Owned (lease buyout)" value={markOwned} onValueChange={setMarkOwned} />
          </Section>
        ) : null}
        {a.stockItem ? (
          <Section>
            <ActionRow label="Disconnect from inventory" destructive onPress={() => void save(null)} />
            <SectionFooter>
              <Note>Unlinks the asset without changing stock counts.</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
