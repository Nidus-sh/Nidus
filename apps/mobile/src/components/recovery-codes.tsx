import { Share } from "react-native";
import { ActionRow, InfoRow, Note, Section, SectionFooter } from "./ui";

/** One-time recovery codes, shown once, with a way to save them. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <Section title="Recovery codes">
      {codes.map((code) => (
        <InfoRow key={code} label={code} value="" />
      ))}
      <ActionRow icon="share" label="Save codes" onPress={() => void Share.share({ message: codes.join("\n") })} />
      <SectionFooter>
        <Note>Each code works once. They are shown only now.</Note>
      </SectionFooter>
    </Section>
  );
}
