import type { Id } from "@itam/convex/dataModel";
import { useConvex } from "convex/react";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, InfoRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage } from "~/lib/data";
import { preparePhoto } from "~/lib/files";
import { INVOICE_MAX_BYTES, type PickedFile, uploadInvoice } from "~/lib/invoices";

/** Upload an invoice (PDF, image or a photo of the paper), linked to an asset or stock item when opened from one. */
export default function InvoiceUploadSheet() {
  const params = useLocalSearchParams<{ assetId?: string; stockItemId?: string }>();
  const router = useRouter();
  const convex = useConvex();
  const [number, setNumber] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function chooseFile() {
    const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
    if (result.canceled) return;
    const picked = result.assets[0];
    if ((picked.size ?? 0) > INVOICE_MAX_BYTES) return setError("The invoice file is over 25 MB.");
    setFile({ uri: picked.uri, name: picked.name, type: picked.mimeType ?? "application/pdf", size: picked.size });
  }

  async function choosePhoto(camera: boolean) {
    const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError(camera ? "Turn on Camera for Nidus in Settings." : "Turn on Photos for Nidus in Settings.");
    const result = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (result.canceled) return;
    const image = result.assets[0];
    const uri = await preparePhoto(image.uri, image.width, image.height);
    setFile({ uri, name: `invoice-${Date.now()}.jpg`, type: "image/jpeg" });
  }

  return (
    <>
      <SheetHeader
        title="Upload invoice"
        confirm="Upload"
        busy={busy}
        disabled={!file}
        onConfirm={() =>
          void (async () => {
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              const outcome = await uploadInvoice(convex, file, {
                invoiceNumber: number.trim() || undefined,
                assetId: (params.assetId || undefined) as Id<"assets"> | undefined,
                stockItemId: (params.stockItemId || undefined) as Id<"stockItems"> | undefined,
              });
              Alert.alert("Invoice uploaded", outcome);
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen>
        <Section>
          <Field placeholder="Invoice number (optional)" onChangeText={setNumber} autoCorrect={false} />
          {file ? <InfoRow label="File" value={file.name} /> : null}
          <ActionRow icon="document" label="Choose PDF or file" onPress={() => void chooseFile()} />
          <ActionRow icon="photo" label="Choose photo" onPress={() => void choosePhoto(false)} />
          <ActionRow icon="camera" label="Take photo" onPress={() => void choosePhoto(true)} />
          <SectionFooter>
            <Note>PDF, JPEG, PNG or WebP, up to 25 MB. The same file or number is stored once.</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
