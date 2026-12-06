import { escapeLabelText, labelQrSvg } from "@itam/shared";
import { RNHostView } from "@expo/ui";
import * as Print from "expo-print";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { Stack } from "expo-router";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { HeaderTextButton } from "~/components/sheet";
import { ActionRow, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { useRun } from "~/lib/data";

/** A printable QR label: the code (asset tag, `SKU:…`, `LOC:…`), the name and a detail line. */
export default function LabelSheet() {
  const { code, title, subtitle } = useLocalSearchParams<{ code: string; title?: string; subtitle?: string }>();
  const router = useRouter();
  const { run } = useRun();
  const svg = labelQrSvg(code);

  const html = () => `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 3.5in 1.125in; margin: 0; }
    body { margin: 0; font-family: -apple-system, Roboto, sans-serif; }
    .label { display: flex; align-items: center; gap: 0.12in; height: 1.125in; padding: 0 0.1in; }
    .qr svg { width: 0.95in; height: 0.95in; }
    .code { font: 700 14pt ui-monospace, Menlo, monospace; }
    .line { font-size: 9pt; color: #333; }
  </style></head><body><div class="label"><div class="qr">${svg ?? ""}</div><div>
    <div class="code">${escapeLabelText(code)}</div>
    ${title ? `<div class="line">${escapeLabelText(title)}</div>` : ""}
    ${subtitle ? `<div class="line">${escapeLabelText(subtitle)}</div>` : ""}
  </div></div></body></html>`;

  return (
    <>
      <Stack.Screen options={{ title: "Label", headerRight: () => <HeaderTextButton label="Done" bold onPress={() => router.back()} /> }} />
      <FormScreen>
        <Section>
          <RNHostView matchContents>
            <View style={{ alignItems: "center", padding: 16, backgroundColor: "#fff", borderRadius: 12 }}>
              {svg ? <SvgXml xml={svg} width={200} height={200} /> : null}
            </View>
          </RNHostView>
          <SectionFooter>
            <Note>{svg ? `Scans as ${code}` : "This code has characters a label can't hold."}</Note>
          </SectionFooter>
        </Section>
        {svg ? (
          <Section>
            <ActionRow icon="print" label="Print" onPress={() => void run(() => Print.printAsync({ html: html() }), "Couldn't print")} />
            <ActionRow
              icon="share"
              label="Share as PDF"
              onPress={() =>
                void run(async () => {
                  const file = await Print.printToFileAsync({ html: html(), width: 252, height: 81 });
                  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", dialogTitle: code });
                }, "Couldn't share")
              }
            />
          </Section>
        ) : null}
      </FormScreen>
    </>
  );
}
