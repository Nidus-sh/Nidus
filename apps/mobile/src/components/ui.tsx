import {
  Button,
  Column,
  FieldGroup,
  Host,
  Icon,
  List,
  ListItem,
  Row,
  Spacer,
  Text,
  TextInput,
  type TextInputProps,
} from "@expo/ui";
import type { ReactNode } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { useTheme } from "~/lib/theme";
import { type IconKey, icons } from "./icons";
import { scrollDismissesKeyboard as composeScrollDismissesKeyboard } from "@expo/ui/jetpack-compose/modifiers";
import { listRowBackground, scrollDismissesKeyboard } from "@expo/ui/swift-ui/modifiers";

/**
 * Screen building blocks on Expo UI's universal components: SwiftUI on iOS
 * (Form, List, Button) and Jetpack Compose (Material 3) on Android. One
 * `Host` per screen; everything inside it is native.
 */

const ios = Platform.OS === "ios";

/** A full-screen native host themed with the brand tint. */
export function Screen({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <Host
      style={{ flex: 1, backgroundColor: theme.groupedBackground }}
      seedColor={theme.tint}
      colorScheme={theme.dark ? "dark" : "light"}
      useViewportSizeMeasurement
    >
      {children}
    </Host>
  );
}

/** Dragging a form down puts the keyboard away, like Settings and Mail. */
const dismissKeyboardOnScroll = [ios ? scrollDismissesKeyboard("interactively") : composeScrollDismissesKeyboard()];

/** A grouped settings-style screen: SwiftUI `Form` / Material grouped list. */
export function FormScreen({ children }: { children: ReactNode }) {
  return (
    <Screen>
      <FieldGroup modifiers={dismissKeyboardOnScroll}>{children}</FieldGroup>
    </Screen>
  );
}

/** A virtualized list screen with pull to refresh. */
export function ListScreen({ children, onRefresh }: { children: ReactNode; onRefresh?: () => Promise<void> }) {
  return (
    <Screen>
      <List onRefresh={onRefresh}>{children}</List>
    </Screen>
  );
}

export const Section = FieldGroup.Section;
export const SectionHeader = FieldGroup.SectionHeader;
export const SectionFooter = FieldGroup.SectionFooter;

export function Glyph({ name, color, size = 20 }: { name: IconKey; color?: string; size?: number }) {
  const theme = useTheme();
  return <Icon name={icons[name]} size={size} color={color ?? theme.tint} />;
}

/** The brand-tinted background of a list row whose record is shown beside the list. */
export function selectedRowModifiers(selected: boolean | undefined, tint: string) {
  if (!selected || !ios) return undefined;
  return [listRowBackground(`${tint}38`)];
}

/** A tappable row that opens something. */
export function NavRow({
  icon,
  iconColor,
  title,
  subtitle,
  value,
  onPress,
  destructive,
  selected,
}: {
  icon?: IconKey;
  iconColor?: string;
  title: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  destructive?: boolean;
  /** Highlighted: its record is shown beside the list (wide layout). */
  selected?: boolean;
}) {
  const theme = useTheme();
  const trailing =
    value || (onPress && ios) ? (
      <Row spacing={6} alignment="center">
        {value ? (
          <Text textStyle={{ color: theme.secondaryText }} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {onPress && ios ? <Icon name={icons.chevronRight} size={13} color={theme.tertiaryText} /> : null}
      </Row>
    ) : undefined;
  return (
    <ListItem
      onPress={onPress}
      modifiers={selectedRowModifiers(selected, theme.tint)}
      leading={icon ? <Icon name={icons[icon]} size={20} color={iconColor ?? theme.tint} style={{ width: 28 }} /> : undefined}
      trailing={trailing}
      supportingText={subtitle}
    >
      <Text textStyle={{ color: destructive ? theme.danger : theme.text }} numberOfLines={2}>
        {title}
      </Text>
    </ListItem>
  );
}

/** A label with its value, like SwiftUI's `LabeledContent`. */
export function InfoRow({ label, value, onPress }: { label: string; value?: string | null; onPress?: () => void }) {
  const theme = useTheme();
  return (
    <ListItem
      onPress={onPress}
      trailing={
        <Text textStyle={{ color: onPress ? theme.tint : theme.secondaryText, textAlign: "right" }} numberOfLines={2}>
          {value?.trim() ? value : "—"}
        </Text>
      }
    >
      <Text textStyle={{ color: theme.text }}>{label}</Text>
    </ListItem>
  );
}

/** A text field row. Uncontrolled: pass `defaultValue` and read `onChangeText`. */
export function Field(props: TextInputProps & { label?: string }) {
  const theme = useTheme();
  const { label, ...input } = props;
  const field = (
    <TextInput
      placeholderTextColor={theme.tertiaryText}
      textStyle={{ color: theme.text, fontSize: 17 }}
      style={ios ? undefined : { paddingVertical: 14, paddingHorizontal: 16 }}
      {...input}
      placeholder={input.placeholder ?? label}
      accessibilityLabel={input.accessibilityLabel ?? label}
    />
  );
  if (!label || !ios) return field;
  return (
    <Row spacing={12} alignment="center">
      <Text textStyle={{ color: theme.text }}>{label}</Text>
      <Spacer />
      {field}
    </Row>
  );
}

export function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Button label={label} onPress={onPress} disabled={disabled} variant="filled" style={{ width: "100%" }} />;
}

export function ActionRow({
  label,
  onPress,
  destructive,
  disabled,
  icon,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  icon?: IconKey;
}) {
  const theme = useTheme();
  return (
    <ListItem
      onPress={disabled ? undefined : onPress}
      leading={icon ? <Icon name={icons[icon]} size={20} color={destructive ? theme.danger : theme.tint} style={{ width: 28 }} /> : undefined}
    >
      <Text textStyle={{ color: disabled ? theme.tertiaryText : destructive ? theme.danger : theme.tint }}>{label}</Text>
    </ListItem>
  );
}

/** Small explanatory text under a form section. */
export function Note({ children, tone }: { children: string; tone?: "danger" | "secondary" }) {
  const theme = useTheme();
  return (
    <Text textStyle={{ color: tone === "danger" ? theme.danger : theme.secondaryText, fontSize: 13 }}>{children}</Text>
  );
}

/** Loading spinner for a screen whose first query has not answered yet. */
export function Loading() {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.groupedBackground }}>
      <ActivityIndicator color={theme.tint} />
    </View>
  );
}

/** Empty, error or "not allowed" state, centered on the screen. */
export function Message({
  icon = "info",
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon?: IconKey;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const theme = useTheme();
  return (
    <Screen>
      <Column alignment="center" spacing={12} style={{ padding: 32 }}>
        <Spacer />
        <Icon name={icons[icon]} size={44} color={theme.secondaryText} />
        <Text textStyle={{ fontSize: 20, fontWeight: "600", color: theme.text, textAlign: "center" }}>{title}</Text>
        {message ? (
          <Text textStyle={{ color: theme.secondaryText, textAlign: "center" }}>{message}</Text>
        ) : null}
        {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} variant="outlined" /> : null}
        <Spacer />
      </Column>
    </Screen>
  );
}

/** An empty list's message, drawn inside its section so it never covers the controls above it. */
export function EmptyState({ icon = "info", title, message }: { icon?: IconKey; title: string; message?: string }) {
  const theme = useTheme();
  return (
    <Column alignment="center" spacing={8} style={{ paddingVertical: 24, paddingHorizontal: 16 }}>
      <Icon name={icons[icon]} size={36} color={theme.secondaryText} />
      <Text textStyle={{ fontSize: 17, fontWeight: "600", color: theme.text, textAlign: "center" }}>{title}</Text>
      {message ? <Text textStyle={{ color: theme.secondaryText, textAlign: "center" }}>{message}</Text> : null}
    </Column>
  );
}

/** A colored capsule label (asset status, receipt state…). */
export function Pill({ label, color }: { label: string; color: string }) {
  return (
    <Text
      textStyle={{ color, fontSize: 12, fontWeight: "600" }}
      style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: `${color}26` }}
    >
      {label}
    </Text>
  );
}

/** Route-level error boundary: export it from a route file (`export { RouteError as ErrorBoundary }`). */
export function RouteError({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const { errorMessage } = require("~/lib/data") as typeof import("~/lib/data");
  return (
    <Message
      icon="warning"
      title="Couldn't load"
      message={errorMessage(error)}
      actionLabel="Try again"
      onAction={() => void retry()}
    />
  );
}

/** Loads the next page when it scrolls into view (put it after a paginated list's rows). */
export function LoadMore({ status, onLoad }: { status: string; onLoad: () => void }) {
  const theme = useTheme();
  if (status === "Exhausted") return null;
  return (
    <Row onAppear={status === "CanLoadMore" ? onLoad : undefined} style={{ paddingVertical: 8 }}>
      <Spacer />
      <Text textStyle={{ color: theme.secondaryText, fontSize: 13 }}>
        {status === "CanLoadMore" ? "Load more" : "Loading…"}
      </Text>
      <Spacer />
    </Row>
  );
}

/** A failed save, shown as red text at the bottom of a form. */
export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <Section>
      <SectionFooter>
        <Note tone="danger">{message}</Note>
      </SectionFooter>
    </Section>
  );
}
