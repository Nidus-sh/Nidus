import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Linking } from "react-native";
import { type LinkTarget, routes } from "./routes";

/** Opens a server link (a notification's or task's web path) in the app, or the browser for external URLs. */
export function useOpenLink() {
  const router = useRouter();
  return useCallback(
    (target: LinkTarget) => {
      switch (target.kind) {
        case "external":
          void Linking.openURL(target.url);
          return;
        case "tab":
          router.navigate(target.tab === "home" ? "/(app)/(home)" : `/(app)/(${target.tab})/${target.tab}`);
          return;
        case "route":
          router.push(target.href);
      }
    },
    [router],
  );
}

export { routes };
