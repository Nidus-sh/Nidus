import { type EventSubscription, Platform, requireOptionalNativeModule } from "expo-modules-core";

export type StoreProduct = {
  id: string;
  displayName: string;
  displayPrice: string;
};

export type StoreTransaction = {
  transactionId: string;
  productId: string;
  jws: string;
  /** Production, Sandbox, or Xcode (a local StoreKit test that Apple's server never sees). */
  environment: string;
};

export type PurchaseResult =
  | ({ status: "verified" } & StoreTransaction)
  | { status: "pending" }
  | { status: "cancelled" };

type Native = {
  readLegacySession(backendId: string): string | null;
  clearLegacySession(backendId: string): void;
  apnsEnvironment(): "production" | "sandbox";
  allowsWebPaymentLink(): Promise<boolean>;
  loadProducts(ids: string[]): Promise<StoreProduct[]>;
  startTransactionListener(): void;
  unfinishedTransactions(): Promise<StoreTransaction[]>;
  purchase(productId: string, accountToken: string): Promise<PurchaseResult>;
  restore(): Promise<StoreTransaction[]>;
  finishTransaction(transactionId: string): Promise<void>;
  manageSubscriptions(): Promise<void>;
  horizontalSizeClass(): SizeClass;
  refreshSizeClass(): Promise<SizeClass>;
  addListener(event: "onTransaction", listener: (tx: StoreTransaction) => void): EventSubscription;
  addListener(event: "onSizeClassChange", listener: (event: { horizontal: SizeClass }) => void): EventSubscription;
  addListener(event: "onKeyCommand", listener: (event: { id: KeyCommand }) => void): EventSubscription;
};

/** Hardware keyboard shortcuts: ⌘1–⌘5 sections, ⌘F search, ⇧⌘S scan. */
export type KeyCommand = "home" | "assets" | "inventory" | "people" | "inbox" | "search" | "scan";

export function addKeyCommandListener(listener: (command: KeyCommand) => void): EventSubscription | null {
  if (!native) return null;
  return native.addListener("onKeyCommand", (event) => listener(event.id));
}

export type SizeClass = "regular" | "compact" | "unknown";

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("NidusNative") : null;

export const hasNativeStoreKit = native !== null;

export function readLegacySession(backendId: string): string | null {
  return native?.readLegacySession(backendId) ?? null;
}

export function clearLegacySession(backendId: string): void {
  native?.clearLegacySession(backendId);
}

/** The iOS window's horizontal size class; "unknown" off iOS, in older builds, or before the scene connects. */
export function horizontalSizeClass(): SizeClass {
  return native?.horizontalSizeClass?.() ?? "unknown";
}

/** Reads the size class live from the scene on screen (after a fold or resize). */
export async function refreshSizeClass(): Promise<SizeClass> {
  if (!native?.refreshSizeClass) return horizontalSizeClass();
  return await native.refreshSizeClass();
}

export function addSizeClassListener(listener: (sizeClass: SizeClass) => void): EventSubscription | null {
  if (!native?.horizontalSizeClass) return null;
  return native.addListener("onSizeClassChange", (event) => listener(event.horizontal));
}

export function apnsEnvironment(): "production" | "sandbox" {
  return native?.apnsEnvironment() ?? "production";
}

export async function allowsWebPaymentLink(): Promise<boolean> {
  if (Platform.OS === "android") return true;
  if (!native) return false;
  return await native.allowsWebPaymentLink();
}

export async function loadStoreProducts(ids: string[]): Promise<StoreProduct[]> {
  if (!native) return [];
  return await native.loadProducts(ids);
}

export function startTransactionListener(onTransaction: (tx: StoreTransaction) => void): EventSubscription | null {
  if (!native) return null;
  native.startTransactionListener();
  return native.addListener("onTransaction", onTransaction);
}

export async function unfinishedTransactions(): Promise<StoreTransaction[]> {
  if (!native) return [];
  return await native.unfinishedTransactions();
}

export async function purchaseStoreProduct(productId: string, accountToken: string): Promise<PurchaseResult> {
  if (!native) throw new Error("In-app purchase is not available in this build.");
  return await native.purchase(productId, accountToken);
}

export async function restoreStorePurchases(): Promise<StoreTransaction[]> {
  if (!native) return [];
  return await native.restore();
}

export async function finishStoreTransaction(transactionId: string): Promise<void> {
  if (!native) return;
  await native.finishTransaction(transactionId);
}

export async function manageAppleSubscriptions(): Promise<void> {
  if (!native) throw new Error("Could not open subscription settings.");
  await native.manageSubscriptions();
}
