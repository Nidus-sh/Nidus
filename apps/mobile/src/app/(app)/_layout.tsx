import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { NativeTabs } from "expo-router/native-tabs";
import { AppEffects } from "~/components/app-effects";
import { TripAccessory } from "~/components/trip-accessory";
import { useTrips } from "~/lib/trips";
import { RecentsProvider } from "~/lib/recents";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

/**
 * The signed-in app: native tabs (UITabBar with Liquid Glass on iOS,
 * Material 3 navigation bar on Android). Each tab has its own stack; the
 * record screens are shared by all of them (`(home,assets,…)` folder).
 */
export default function AppLayout() {
  const { can } = useSession();
  const theme = useTheme();
  const unread = useQuery(api.notifications.unreadCount, can("notifications.read") ? {} : "skip");
  const trip = useTrips();
  const badge = unread && unread.count > 0 ? String(unread.count > 99 ? "99+" : unread.count) : undefined;

  return (
    <RecentsProvider>
    <AppEffects />
    <NativeTabs tintColor={theme.tint} minimizeBehavior="onScrollDown">
      {trip.active ? (
        <NativeTabs.BottomAccessory>
          <TripAccessory />
        </NativeTabs.BottomAccessory>
      ) : null}
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        {badge ? <NativeTabs.Trigger.Badge>{badge}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(assets)" hidden={!can("assets.read")}>
        <NativeTabs.Trigger.Icon sf="laptopcomputer" md="laptop_mac" />
        <NativeTabs.Trigger.Label>Assets</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(inventory)" hidden={!can("inventory.read")}>
        <NativeTabs.Trigger.Icon sf={{ default: "shippingbox", selected: "shippingbox.fill" }} md="inventory_2" />
        <NativeTabs.Trigger.Label>Inventory</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(people)" hidden={!can("people.read")}>
        <NativeTabs.Trigger.Icon sf={{ default: "person.2", selected: "person.2.fill" }} md="group" />
        <NativeTabs.Trigger.Label>People</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(search)" role="search">
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
    </RecentsProvider>
  );
}
