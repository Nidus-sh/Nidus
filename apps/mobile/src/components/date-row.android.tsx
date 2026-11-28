import { Button, Row, Spacer, Text } from "@expo/ui";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useTheme } from "~/lib/theme";
import type { DateRowProps } from "./date-row.types";

/** Android: a row that opens the Material date dialog. */
export function DateRow({ title, value, onChange, optional = true }: DateRowProps) {
  const theme = useTheme();
  const open = () =>
    DateTimePickerAndroid.open({
      value: value ?? new Date(),
      mode: "date",
      onChange: (event, date) => {
        if (event.type === "set" && date) onChange(date);
      },
    });
  return (
    <Row alignment="center" spacing={8} onPress={open}>
      <Text textStyle={{ color: theme.text }}>{title}</Text>
      <Spacer />
      <Text textStyle={{ color: value ? theme.text : theme.tint }}>{value ? value.toLocaleDateString() : "Set date"}</Text>
      {value && optional ? <Button label="Clear" variant="text" onPress={() => onChange(null)} /> : null}
    </Row>
  );
}
