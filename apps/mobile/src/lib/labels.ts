import {
  DEFAULT_LABEL_SIZE_ID,
  buildLabelSheet,
  isLabelSizeId,
  type LabelContent,
  type LabelSizeId,
} from "@itam/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

const SIZE_KEY = "itam.labelSize.v1";

export async function loadLabelSize(): Promise<LabelSizeId> {
  try {
    const raw = await AsyncStorage.getItem(SIZE_KEY);
    return isLabelSizeId(raw) ? raw : DEFAULT_LABEL_SIZE_ID;
  } catch {
    return DEFAULT_LABEL_SIZE_ID;
  }
}

export async function saveLabelSize(sizeId: LabelSizeId) {
  await AsyncStorage.setItem(SIZE_KEY, sizeId);
}

type PrintRequest = {
  labels: LabelContent[];
  sizeId: LabelSizeId;
  brand?: string;
  copies?: number;
};

function sheetFor(request: PrintRequest) {
  const sheet = buildLabelSheet({ ...request, title: "Nidus labels" });
  if (!sheet.ok) {
    throw new Error(sheet.error);
  }
  return sheet;
}

/**
 * Opens the system print dialog (AirPrint on iOS, the print service on
 * Android) with a page exactly the size of the label. expo-print takes
 * width/height in points (inches x 72).
 */
export async function printLabels(request: PrintRequest) {
  const sheet = sheetFor(request);
  await Print.printAsync({
    html: sheet.html,
    width: sheet.widthPt,
    height: sheet.heightPt,
    margins: { left: 0, right: 0, top: 0, bottom: 0 },
  });
}

/**
 * Renders the labels to a PDF at the label size and opens the share sheet,
 * so the PDF can go to Dymo Connect, Files, or email.
 */
export async function shareLabelsPdf(request: PrintRequest) {
  const sheet = sheetFor(request);
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  const file = await Print.printToFileAsync({
    html: sheet.html,
    width: sheet.widthPt,
    height: sheet.heightPt,
    margins: { left: 0, right: 0, top: 0, bottom: 0 },
  });
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: "Share label PDF",
  });
}
