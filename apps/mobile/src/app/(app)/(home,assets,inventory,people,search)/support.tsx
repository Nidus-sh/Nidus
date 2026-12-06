import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Stack } from "expo-router";
import { Alert } from "react-native";
import { TicketRow } from "~/components/tickets";
import { toolbarIcons } from "~/components/toolbar";
import { FormScreen, InfoRow, Loading, Message, NavRow, Section } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";
import { whole } from "~/lib/format";
import { routes } from "~/lib/routes";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";
import { ScreenOptions, useIsSelected, useListRouter } from "~/lib/wide";

export { RouteError as ErrorBoundary } from "~/components/ui";

/** Freshdesk tickets linked to assets, five-in-90 replacement reviews and recurring issues. */
export default function SupportScreen() {
  const router = useListRouter();
  const isSelected = useIsSelected();
  const theme = useTheme();
  const { can } = useSession();
  const { run } = useRun();
  const overview = useLive(api.support.overview, {});
  const recommend = useMutation(api.support.recommendReplacement);
  const dismiss = useMutation(api.support.dismissReview);
  if (overview.status === "loading") return <Loading />;
  if (overview.status === "error") return <Message icon="warning" title="Couldn't load" message={overview.error} />;
  const o = overview.data;
  const open = o.reviews.filter((review) => review.status === "open");
  return (
    <>
      <ScreenOptions options={{ title: "Support" }} />
      {can("support.write") ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon={toolbarIcons.link()} accessibilityLabel="Link ticket" onPress={() => router.push("/link-ticket")} />
        </Stack.Toolbar>
      ) : null}
      <FormScreen>
        {!o.connector.enabled ? (
          <Section>
            <NavRow icon="info" title="Freshdesk is not connected. An admin can set it up under Admin → Integrations." />
          </Section>
        ) : null}
        {open.length > 0 ? (
          <Section title="Replacement reviews">
            {open.map((review) => (
              <NavRow
                key={review.id}
                icon="warning"
                iconColor={theme.warning}
                title={`${review.assetTag} · ${review.assetName}`}
                subtitle={`${whole(review.liveQualifyingTicketCount)} tickets in 90 days`}
                onPress={() =>
                  Alert.alert(`${review.assetTag} · ${review.assetName}`, `${whole(review.liveQualifyingTicketCount)} tickets in 90 days`, [
                    { text: "Open asset", onPress: () => router.push(routes.asset(review.assetId)) },
                    ...(can("support.write")
                      ? [
                          { text: "Recommend replacement", onPress: () => void run(() => recommend({ reviewId: review.id as Id<"reliabilityReviews"> })) },
                          { text: "Dismiss review", style: "destructive" as const, onPress: () => void run(() => dismiss({ reviewId: review.id as Id<"reliabilityReviews"> })) },
                        ]
                      : []),
                    { text: "Cancel", style: "cancel" as const },
                  ])
                }
              />
            ))}
          </Section>
        ) : null}
        {o.recurringSignals.length > 0 ? (
          <Section title="Recurring issues">
            {o.recurringSignals.map((signal) => (
              <NavRow
                key={signal.assetId}
                title={`${signal.assetTag} · ${signal.assetName}`}
                value={`${whole(signal.recurringIncidentCount)} ${signal.recurringClassification ?? ""}`.trim()}
                onPress={() => router.push(routes.asset(signal.assetId))} selected={isSelected(routes.asset(signal.assetId))}
              />
            ))}
          </Section>
        ) : null}
        <Section title="Tickets">
          {o.tickets.length === 0 ? <InfoRow label="No tickets yet" value="" /> : null}
          {o.tickets.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} />
          ))}
        </Section>
      </FormScreen>
    </>
  );
}
