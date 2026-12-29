import { useEffect, type RefObject } from "react";
import { Platform } from "react-native";

// React Native Web refs resolve to the underlying host element. Everything here is a no-op on native.
type WebEvent = { preventDefault(): void; stopPropagation(): void; clientX?: number; clientY?: number; key?: string };
type WebElement = {
  title?: string;
  addEventListener?(event: string, callback: (event: WebEvent) => void, capture?: boolean): void;
  removeEventListener?(event: string, callback: (event: WebEvent) => void, capture?: boolean): void;
};

/** Same gate as Paseo: touch sizing follows the primary pointer, not the mere presence of a touch screen. */
export const hasTouchPrimaryPointer = Platform.OS !== "web" || Boolean(
  (globalThis as unknown as { matchMedia?(query: string): { matches: boolean } }).matchMedia?.("(pointer: coarse)").matches,
);

/** Icon-only controls and truncated labels explain themselves on hover. */
export function useWebTitle(ref: RefObject<unknown>, title: string | undefined) {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const element = ref.current as WebElement | null;
    if (element) element.title = title ?? "";
  }, [ref, title]);
}

export function useWebEscape(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (Platform.OS !== "web" || !active) return;
    const target = globalThis as unknown as WebElement;
    const handler = (event: WebEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    };
    target.addEventListener?.("keydown", handler, true);
    return () => target.removeEventListener?.("keydown", handler, true);
  }, [active, onEscape]);
}
