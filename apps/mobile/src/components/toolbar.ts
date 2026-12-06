import type { ImageSourcePropType } from "react-native";
import { Platform } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

/**
 * Icons for `Stack.Toolbar` buttons and menu actions: an SF Symbol on iOS,
 * a Material Symbol vector drawable on Android.
 */
const ios = Platform.OS === "ios";
const pick = (sf: SFSymbol, android: () => ImageSourcePropType) => (ios ? sf : android());

export const toolbarIcons = {
  scan: () => pick("barcode.viewfinder", () => require("@expo/material-symbols/barcode_scanner.xml")),
  add: () => pick("plus", () => require("@expo/material-symbols/add.xml")),
  more: () => pick("ellipsis", () => require("@expo/material-symbols/more_vert.xml")),
  edit: () => pick("pencil", () => require("@expo/material-symbols/edit.xml")),
  qr: () => pick("qrcode", () => require("@expo/material-symbols/qr_code.xml")),
  share: () => pick("square.and.arrow.up", () => require("@expo/material-symbols/share.xml")),
  copy: () => pick("doc.on.doc", () => require("@expo/material-symbols/content_copy.xml")),
  inventory: () => pick("shippingbox", () => require("@expo/material-symbols/inventory_2.xml")),
  folder: () => pick("folder.badge.plus", () => require("@expo/material-symbols/create_new_folder.xml")),
  archive: () => pick("archivebox", () => require("@expo/material-symbols/archive.xml")),
  restore: () => pick("arrow.uturn.backward", () => require("@expo/material-symbols/undo.xml")),
  trash: () => pick("trash", () => require("@expo/material-symbols/delete.xml")),
  filter: () => pick("line.3.horizontal.decrease", () => require("@expo/material-symbols/filter_list.xml")),
  check: () => pick("checkmark", () => require("@expo/material-symbols/check.xml")),
  close: () => pick("xmark", () => require("@expo/material-symbols/close.xml")),
  link: () => pick("link", () => require("@expo/material-symbols/link.xml")),
  print: () => pick("printer", () => require("@expo/material-symbols/print.xml")),
  person: () => pick("person.badge.plus", () => require("@expo/material-symbols/person_add.xml")),
  camera: () => pick("camera", () => require("@expo/material-symbols/photo_camera.xml")),
  markRead: () => pick("envelope.open", () => require("@expo/material-symbols/drafts.xml")),
  settings: () => pick("gearshape", () => require("@expo/material-symbols/settings.xml")),
};
