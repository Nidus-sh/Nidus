import { Button, Row, Spacer, Text } from "@expo/ui";
import { DatePicker } from "@expo/ui/swift-ui";
import { useTheme } from "~/lib/theme";
import type { DateRowProps } from "./date-row.types";

/** iOS: SwiftUI's compact date picker, with Set date / Clear for an optional date. */
export function DateRow({ title, value, onChange, optional = true }: DateRowProps) {
  const theme = useTheme();
  if (!value) {
    return (
      <Row alignment="center">
        <Text textStyle={{ color: theme.text }}>{title}</Text>
        <Spacer />
        <Button label="Set date" variant="text" onPress={() => onChange(new Date())} />
      </Row>
    );
  }
  return (
    <Row alignment="center" spacing={8}>
      <DatePicker title={title} selection={value} displayedComponents={["date"]} onDateChange={onChange} />
      {optional ? <Button label="Clear" variant="text" onPress={() => onChange(null)} /> : null}
    </Row>
  );
}
