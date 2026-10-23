import * as SecureStore from "expo-secure-store";

const KEY = "itam.company";

export async function saveCompanySlug(slug: string) {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    await SecureStore.deleteItemAsync(KEY);
    return;
  }
  await SecureStore.setItemAsync(KEY, normalized);
}

export async function loadCompanySlug() {
  return (await SecureStore.getItemAsync(KEY)) ?? "";
}
