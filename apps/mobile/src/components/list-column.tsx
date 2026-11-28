import type { ComponentType } from "react";
import { StyleSheet, View } from "react-native";
import AdminScreen from "~/app/(app)/(home,assets,inventory,people,search)/admin/index";
import AssetsScreen from "~/app/(app)/(home,assets,inventory,people,search)/assets";
import CategoriesScreen from "~/app/(app)/(home,assets,inventory,people,search)/categories";
import DiscoveryScreen from "~/app/(app)/(home,assets,inventory,people,search)/discovery";
import InboxScreen from "~/app/(app)/(home,assets,inventory,people,search)/inbox";
import InventoryScreen from "~/app/(app)/(home,assets,inventory,people,search)/inventory";
import InventoryActivityScreen from "~/app/(app)/(home,assets,inventory,people,search)/inventory-activity";
import InvoicesScreen from "~/app/(app)/(home,assets,inventory,people,search)/invoices";
import LocationsScreen from "~/app/(app)/(home,assets,inventory,people,search)/locations";
import MileageScreen from "~/app/(app)/(home,assets,inventory,people,search)/mileage";
import PeopleScreen from "~/app/(app)/(home,assets,inventory,people,search)/people";
import ProjectsScreen from "~/app/(app)/(home,assets,inventory,people,search)/projects";
import ReceiptsScreen from "~/app/(app)/(home,assets,inventory,people,search)/receipts";
import SearchScreen from "~/app/(app)/(home,assets,inventory,people,search)/search";
import SupportScreen from "~/app/(app)/(home,assets,inventory,people,search)/support";
import { useTheme } from "~/lib/theme";
import { ListColumnProvider, type WideSection } from "~/lib/wide";

/** The list screen for each sidebar section that shows its list beside the record. */
const LISTS: Record<string, ComponentType> = {
  search: SearchScreen,
  inbox: InboxScreen,
  assets: AssetsScreen,
  inventory: InventoryScreen,
  people: PeopleScreen,
  receipts: ReceiptsScreen,
  discovery: DiscoveryScreen,
  support: SupportScreen,
  projects: ProjectsScreen,
  mileage: MileageScreen,
  locations: LocationsScreen,
  categories: CategoriesScreen,
  invoices: InvoicesScreen,
  "inventory-activity": InventoryActivityScreen,
  "admin/index": AdminScreen,
};

export const LIST_COLUMN_WIDTH = 360;

/** The wide layout's middle column: a section's list, opening records in the column beside it. */
export function ListColumn({ section }: { section: WideSection }) {
  const theme = useTheme();
  const List = section.listRoute ? LISTS[section.listRoute] : undefined;
  if (!List) return null;
  return (
    <View style={[styles.column, { borderRightColor: theme.separator, backgroundColor: theme.groupedBackground }]}>
      <ListColumnProvider value={section}>
        <List key={section.id} />
      </ListColumnProvider>
    </View>
  );
}

export function hasListColumn(section: WideSection | null) {
  return Boolean(section?.listRoute && LISTS[section.listRoute]);
}

const styles = StyleSheet.create({
  column: { width: LIST_COLUMN_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
});
