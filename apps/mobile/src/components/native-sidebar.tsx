import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

export type NativeSidebarItem = { id: string; title: string; badge?: string };
export type NativeSidebarGroup = { title?: string; items: NativeSidebarItem[] };

/** Android draws the React Native sidebar in `WideShell`; only iOS has a native one. */
export function NativeSidebar(_props: {
  groups: NativeSidebarGroup[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAccount: () => void;
  onScan: () => void;
  onHide: () => void;
  brandMark: ReactNode;
  footer?: string;
}): ReactNode {
  return null;
}

export const hasNativeSidebar = false;

export function GlassButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={onPress}>
      {children}
    </Pressable>
  );
}

export function GlassGroup({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}
