/**
 * Paseo's own control geometry, rebuilt on the public plugin theme: 36px pane toolbars, 26px icon
 * buttons, 28px pill buttons and 28px rows where a pointer drives the UI, 44px where touch does.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import {
  ActivityIndicator, Platform, Pressable, Text, View,
  type PressableStateCallbackType, type TextStyle, type ViewStyle,
} from "react-native";
import { Icon, Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import { hasTouchPrimaryPointer, useWebEscape, useWebTitle } from "./web";

export type Theme = PluginHostProps["theme"];
export type Layout = PluginHostProps["layout"];
type PressState = PressableStateCallbackType & { hovered?: boolean };

const MONO = Platform.select({
  ios: "Menlo", android: "monospace",
  default: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
});

/** A translucent step of a theme color. Falls back to `fallback` for colors that are not plain hex. */
export function tint(color: string, alpha: number, fallback: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return fallback;
  const full = hex.length === 3 ? [...hex].map(digit => digit + digit).join("") : hex;
  return `#${full}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
}

/** What the user picked for the plugin's texts. "auto" follows Paseo. */
export type Language = "auto" | "en" | "de";

function createUi(theme: Theme, layout: Layout, language: Language) {
  const touch = layout.compact || hasTouchPrimaryPointer;
  const { colors } = theme;
  const sm = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const code = theme.fontSize?.code ?? 12;
  return {
    theme, layout, language, colors, touch,
    size: { toolbar: touch ? 48 : 36, icon: touch ? 44 : 26, glyph: touch ? 20 : 16, button: touch ? 36 : 28, row: touch ? 44 : 28 },
    font: { sm, base, code },
    highlight: tint(colors.foreground, 0.07, colors.surface2),
    edge: tint(colors.foreground, 0.16, colors.border),
    text: { color: colors.foreground, fontSize: base } as TextStyle,
    small: { color: colors.foreground, fontSize: sm } as TextStyle,
    muted: { color: colors.foregroundMuted, fontSize: sm } as TextStyle,
    mono: { color: colors.foregroundMuted, fontSize: sm, fontFamily: MONO } as TextStyle,
    code: { color: colors.foreground, fontSize: code, lineHeight: Math.round(code * 1.6), fontFamily: MONO } as TextStyle,
  };
}
export type Ui = ReturnType<typeof createUi>;

const UiContext = createContext<Ui | null>(null);
export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error("UiProvider is missing");
  return ui;
}
/** The chosen language, also outside of a provider. */
export function useLanguage(): Language { return useContext(UiContext)?.language ?? "auto"; }

export function UiProvider({ theme, layout, language = "auto", children }: { theme: Theme; layout: Layout; language?: Language; children: ReactNode }) {
  const ui = useMemo(() => createUi(theme, layout, language), [theme, layout.compact, layout.platform, language]);
  return <UiContext.Provider value={ui}>{children}</UiContext.Provider>;
}

function Glyph({ icon, busy, size, color }: { icon: string; busy?: boolean; size: number; color: string }) {
  return <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
    {busy ? <ActivityIndicator size={Platform.OS === "web" ? size - 2 : "small"} color={color} /> : <Icon name={icon} size={size} color={color} />}
  </View>;
}

export function IconButton({ label, icon, onPress, disabled, active, busy, tone, anchorRef }: {
  label: string; icon: string; onPress(): void; disabled?: boolean; active?: boolean; busy?: boolean;
  tone?: "danger"; anchorRef?: RefObject<View | null>;
}) {
  const ui = useUi();
  const own = useRef<View>(null);
  const ref = anchorRef ?? own;
  useWebTitle(ref, label);
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled: !!(disabled || busy), selected: !!active, busy: !!busy }} disabled={disabled || busy} onPress={onPress}
    style={({ pressed, hovered }: PressState) => ({
      width: ui.size.icon, height: ui.size.icon, borderRadius: 6, flexShrink: 0, alignItems: "center", justifyContent: "center",
      backgroundColor: pressed || hovered || active ? ui.highlight : "transparent", opacity: disabled ? 0.4 : 1,
    })}>
    {({ hovered }: PressState) => <Glyph icon={icon} busy={busy} size={ui.size.glyph}
      color={tone === "danger" && hovered ? ui.colors.statusDanger : hovered || active ? ui.colors.foreground : ui.colors.foregroundMuted} />}
  </Pressable>;
}

export type ButtonVariant = "primary" | "outline" | "ghost" | "danger";
export function Button({ label, icon, onPress, disabled, busy, variant = "outline", selected }: {
  label: string; icon?: string; onPress(): void; disabled?: boolean; busy?: boolean; variant?: ButtonVariant; selected?: boolean;
}) {
  const ui = useUi();
  const fill = variant === "primary" ? ui.colors.accent : variant === "danger" ? ui.colors.statusDanger : null;
  const color = variant === "primary" ? ui.colors.accentForeground : variant === "danger" ? ui.colors.surface0
    : variant === "ghost" ? ui.colors.foregroundMuted : ui.colors.foreground;
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy, ...(selected === undefined ? {} : { selected }) }}
    disabled={disabled || busy} onPress={onPress}
    style={({ pressed, hovered }: PressState) => ({
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: ui.size.button,
      paddingHorizontal: 12, borderRadius: 9999, borderWidth: 1, borderColor: fill ?? (variant === "ghost" ? "transparent" : ui.edge),
      backgroundColor: fill ?? (selected ? ui.colors.surface2 : pressed || hovered ? ui.highlight : "transparent"),
      opacity: disabled || busy ? 0.5 : pressed ? 0.85 : 1,
    })}>
    {(icon || busy) && <Glyph icon={icon ?? "Loader"} busy={busy} size={14} color={color} />}
    <Text numberOfLines={1} style={{ color, fontSize: ui.font.sm, fontWeight: "500", flexShrink: 1 }}>{label}</Text>
  </Pressable>;
}

export type SegmentOption<Value extends string> = { value: Value; label: string; count?: number; disabled?: boolean };
export function Segmented<Value extends string>({ label, value, options, onChange, disabled, fill }: {
  label: string; value: Value; options: readonly SegmentOption<Value>[]; onChange(value: Value): void; disabled?: boolean; fill?: boolean;
}) {
  const ui = useUi();
  return <View accessibilityRole="tablist" accessibilityLabel={label} style={{
    flexDirection: "row", alignItems: "center", alignSelf: fill ? "stretch" : "flex-start", flexShrink: 1, padding: 2, gap: 2,
    minHeight: ui.size.button, borderRadius: 9999, backgroundColor: ui.colors.surface2, opacity: disabled ? 0.5 : 1,
  }}>
    {options.map(option => {
      const selected = option.value === value;
      const color = selected ? ui.colors.foreground : ui.colors.foregroundMuted;
      return <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={option.label}
        accessibilityState={{ selected, disabled: !!(disabled || option.disabled) }} disabled={disabled || option.disabled}
        onPress={() => onChange(option.value)}
        style={({ hovered, pressed }: PressState) => ({
          flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, minHeight: ui.size.button - 4,
          paddingHorizontal: fill ? 6 : 10, borderRadius: 9999, borderWidth: 1, minWidth: 0,
          ...(fill ? { flexGrow: 1, flexBasis: 0, flexShrink: 1 } : { flexShrink: 1 }),
          borderColor: selected ? ui.edge : "transparent",
          backgroundColor: selected ? ui.colors.surface0 : hovered || pressed ? ui.highlight : "transparent",
          opacity: option.disabled ? 0.4 : 1,
        })}>
        <Text numberOfLines={1} style={{ color, fontSize: ui.font.sm, flexShrink: 1 }}>{option.label}</Text>
        {!!option.count && <Text style={{ color: ui.colors.foregroundMuted, fontSize: ui.font.sm, fontVariant: ["tabular-nums"] }}>{option.count}</Text>}
      </Pressable>;
    })}
  </View>;
}

export function Toolbar({ children, border = true }: { children: ReactNode; border?: boolean }) {
  const ui = useUi();
  return <View style={{
    flexDirection: "row", alignItems: "center", gap: 1, height: ui.size.toolbar, paddingLeft: 8, paddingRight: ui.touch ? 0 : 4, flexShrink: 0,
    borderBottomWidth: border ? 1 : 0, borderBottomColor: ui.colors.border,
  }}>{children}</View>;
}

/** A quiet label with a chevron, like Paseo's branch pickers. */
export function LabelSelect({ label, icon, hint, onPress, disabled, anchorRef }: {
  label: string; icon?: string; hint?: string; onPress(): void; disabled?: boolean; anchorRef: RefObject<View | null>;
}) {
  const ui = useUi();
  useWebTitle(anchorRef, hint ?? label);
  return <Pressable ref={anchorRef} accessibilityRole="button" accessibilityLabel={hint ? `${hint}: ${label}` : label} disabled={disabled} onPress={onPress}
    style={({ pressed, hovered }: PressState) => ({
      flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0, flexShrink: 1, height: ui.size.icon, paddingHorizontal: 4, borderRadius: 6,
      backgroundColor: pressed || hovered ? ui.highlight : "transparent", opacity: disabled ? 0.5 : 1,
    })}>
    {icon && <Icon name={icon} size={14} color={ui.colors.foregroundMuted} />}
    <Text numberOfLines={1} style={{ ...ui.small, flexShrink: 1, minWidth: 0 }}>{label}</Text>
    <Icon name="ChevronDown" size={12} color={ui.colors.foregroundMuted} />
  </Pressable>;
}

/** Hover lives on the outer view and presses on the inner one, so trailing actions never flicker. */
export function ListRow({ children, trailing, onPress, onLongPress, selected, expanded, disabled, label, rowRef, inset = 8, minHeight }: {
  children: ReactNode; trailing?: ReactNode | ((revealed: boolean) => ReactNode); onPress?(): void; onLongPress?(): void;
  selected?: boolean; expanded?: boolean; disabled?: boolean; label?: string; rowRef?: RefObject<View | null>; inset?: number; minHeight?: number;
}) {
  const ui = useUi();
  const [hovered, setHovered] = useState(false);
  return <View onPointerEnter={ui.touch ? undefined : () => setHovered(true)} onPointerLeave={ui.touch ? undefined : () => setHovered(false)}
    style={{ flexDirection: "row", alignItems: "center", paddingRight: trailing ? (ui.touch ? 0 : 4) : 0, borderRadius: inset === 0 ? 6 : 0,
      backgroundColor: selected || hovered ? ui.highlight : "transparent" }}>
    <Pressable ref={rowRef} accessibilityRole="button" accessibilityLabel={label} disabled={disabled || !onPress} onPress={onPress} onLongPress={onLongPress}
      accessibilityState={{ selected: !!selected, disabled: !!disabled, ...(expanded === undefined ? {} : { expanded }) }}
      style={({ pressed }) => ({
        flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, minHeight: minHeight ?? ui.size.row,
        paddingLeft: inset, paddingRight: 8, opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}>{children}</Pressable>
    {typeof trailing === "function" ? trailing(hovered || ui.touch) : trailing}
  </View>;
}

export function SectionHeader({ title, count, children }: { title: string; count?: number; children?: ReactNode }) {
  const ui = useUi();
  return <View style={{ flexDirection: "row", alignItems: "center", minHeight: ui.touch ? 44 : 32, paddingLeft: 12, paddingRight: ui.touch ? 0 : 4, gap: 1 }}>
    <Text numberOfLines={1} style={{ ...ui.muted, flexShrink: 1 }}>{title}</Text>
    {count !== undefined && <Text style={{ ...ui.muted, marginLeft: 6, fontVariant: ["tabular-nums"] }}>{count}</Text>}
    <View style={{ flex: 1 }} />
    {children}
  </View>;
}

/**
 * The native editor owns text and selection while typing. Feeding each edit back through a controlled
 * value can move the caret, so `initialValue` counts only on mount. Give it a new key to replace the text.
 */
export function Field({ label, initialValue, onChangeText, placeholder, multiline, disabled, numeric, mono, minHeight, maxLength, autoFocus, onFocusChange }: {
  label: string; initialValue: string; onChangeText(value: string): void; placeholder?: string; multiline?: boolean;
  disabled?: boolean; numeric?: boolean; mono?: boolean; minHeight?: number; maxLength?: number; autoFocus?: boolean; onFocusChange?(focused: boolean): void;
}) {
  const ui = useUi();
  const [focused, setFocused] = useState(false);
  const focus = (next: boolean) => { setFocused(next); onFocusChange?.(next); };
  // Native inputs also apply a changed defaultValue, so it must stay the same.
  const [defaultValue] = useState(initialValue);
  return <TextInput defaultValue={defaultValue} maxLength={maxLength} onChangeText={onChangeText} accessibilityLabel={label}
    placeholder={placeholder ?? label} placeholderTextColor={ui.colors.foregroundMuted} multiline={multiline} editable={!disabled}
    autoFocus={autoFocus} autoCapitalize={multiline ? "sentences" : "none"} autoCorrect={!!multiline} spellCheck={!!multiline}
    {...(mono ? { autoComplete: "off", importantForAutofill: "no", textContentType: "none", smartInsertDelete: false } as const : {})}
    keyboardType={numeric ? "number-pad" : "default"} onFocus={() => focus(true)} onBlur={() => focus(false)}
    style={{
      color: ui.colors.foreground, fontSize: ui.touch ? Math.max(16, ui.font.base) : mono ? ui.font.code : ui.font.base,
      ...(mono ? { fontFamily: MONO } : {}),
      backgroundColor: ui.colors.surface2, borderWidth: 1, borderColor: focused ? tint(ui.colors.foreground, 0.28, ui.colors.accent) : "transparent",
      borderRadius: 8, paddingHorizontal: 10, paddingVertical: multiline ? 8 : 0, minHeight: minHeight ?? (multiline ? 72 : ui.touch ? 44 : 32),
      textAlignVertical: multiline ? "top" : "center",
      ...(Platform.OS === "web" ? { outlineWidth: 0 } : {}),
    } as TextStyle} />;
}

/** Inline message with its actions. Used where a dialog would only interrupt. */
export function Notice({ tone, title, detail, children, onDismiss, dismissLabel }: {
  tone: "danger" | "warning" | "info"; title: string; detail?: string; children?: ReactNode; onDismiss?(): void; dismissLabel?: string;
}) {
  const ui = useUi();
  const color = tone === "danger" ? ui.colors.statusDanger : tone === "warning" ? ui.colors.statusWarning : ui.colors.foregroundMuted;
  return <View accessibilityRole="alert" style={{
    flexDirection: "row", gap: 8, marginHorizontal: 8, marginVertical: 6, paddingLeft: 10, paddingRight: 4, paddingVertical: 6, borderRadius: 8,
    borderWidth: 1, borderColor: tone === "info" ? ui.colors.border : tint(color, 0.35, ui.colors.border), backgroundColor: ui.colors.surface1,
  }}>
    <View style={{ height: 26, justifyContent: "center" }}><Icon name={tone === "info" ? "Info" : "TriangleAlert"} size={14} color={color} /></View>
    <View style={{ flex: 1, minWidth: 0, gap: 6, paddingVertical: 5 }}>
      <Text style={ui.small}>{title}</Text>
      {!!detail && <Text selectable style={ui.muted}>{detail}</Text>}
      {children && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>{children}</View>}
    </View>
    {onDismiss && <IconButton label={dismissLabel ?? ""} icon="X" onPress={onDismiss} />}
  </View>;
}

export function Empty({ icon, title, detail, children }: { icon: string; title: string; detail?: string; children?: ReactNode }) {
  const ui = useUi();
  return <View style={{ alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 48 }}>
    <Icon name={icon} size={20} color={ui.colors.foregroundMuted} />
    <Text style={{ ...ui.text, textAlign: "center" }}>{title}</Text>
    {!!detail && <Text style={{ ...ui.muted, textAlign: "center", maxWidth: 360 }}>{detail}</Text>}
    {children && <View style={{ paddingTop: 4 }}>{children}</View>}
  </View>;
}

export function Spinner({ label }: { label: string }) {
  const ui = useUi();
  return <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 24 }}>
    <ActivityIndicator size="small" color={ui.colors.foregroundMuted} /><Text style={ui.muted}>{label}</Text>
  </View>;
}

// --- Menus -------------------------------------------------------------------------------------

type Rect = { x: number; y: number; width: number; height: number };
type MenuSpec = { title: string; width: number; render(close: () => void): ReactNode; anchor: Rect | null };
type MenuApi = {
  open(input: { title: string; width?: number; anchor: RefObject<View | null> | { x: number; y: number }; render(close: () => void): ReactNode }): void;
};
const MenuContext = createContext<MenuApi | null>(null);
export function useMenu(): MenuApi {
  const menu = useContext(MenuContext);
  if (!menu) throw new Error("PanelRoot is missing");
  return menu;
}

/** Root view of a panel. Menus open anchored inside it on wide layouts and as Paseo's sheet on compact ones. */
export function PanelRoot({ theme, layout, language, children, onWidth }: {
  theme: Theme; layout: Layout; language?: Language; children: ReactNode; onWidth?(width: number): void;
}) {
  return <UiProvider theme={theme} layout={layout} language={language}><PanelSurface onWidth={onWidth}>{children}</PanelSurface></UiProvider>;
}

function PanelSurface({ children, onWidth }: { children: ReactNode; onWidth?(width: number): void }) {
  const ui = useUi();
  const root = useRef<View>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const close = useCallback(() => setMenu(null), []);
  useWebEscape(menu !== null, close);
  const api = useMemo<MenuApi>(() => ({
    open({ title, width = 280, anchor, render }) {
      if (ui.layout.compact) { setMenu({ title, width, render, anchor: null }); return; }
      root.current?.measureInWindow((rootX, rootY) => {
        const place = (x: number, y: number, w: number, h: number) =>
          setMenu({ title, width, render, anchor: { x: x - rootX, y: y - rootY, width: w, height: h } });
        if ("current" in anchor) anchor.current?.measureInWindow(place);
        else place(anchor.x, anchor.y, 0, 0);
      });
    },
  }), [ui.layout.compact]);

  return <MenuContext.Provider value={api}>
    <View ref={root} style={{ flex: 1, minHeight: 0, backgroundColor: ui.colors.surface0 }} onLayout={event => {
      const { width, height } = event.nativeEvent.layout;
      setBounds({ width, height });
      onWidth?.(width);
    }}>
      {children}
      {menu?.anchor && <AnchoredMenu menu={menu} anchor={menu.anchor} bounds={bounds} close={close} />}
      {menu && !menu.anchor && <Modal title={menu.title} open onOpenChange={open => { if (!open) close(); }}>
        <Modal.Content contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 4, gap: 1 }}>
          <UiProvider theme={ui.theme} layout={ui.layout} language={ui.language}>{menu.render(close)}</UiProvider>
        </Modal.Content>
      </Modal>}
    </View>
  </MenuContext.Provider>;
}

function AnchoredMenu({ menu, anchor, bounds, close }: { menu: MenuSpec; anchor: Rect; bounds: { width: number; height: number }; close(): void }) {
  const ui = useUi();
  const gap = 4;
  const width = Math.min(menu.width, bounds.width - gap * 2);
  const left = Math.max(gap, Math.min(anchor.x, bounds.width - width - gap));
  const below = bounds.height - anchor.y - anchor.height - gap * 2;
  const above = anchor.y - gap * 2;
  const up = below < 220 && above > below;
  const position: ViewStyle = up ? { bottom: bounds.height - anchor.y + gap } : { top: anchor.y + anchor.height + gap };
  return <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 50 }}>
    <Pressable accessibilityLabel={menu.title} onPress={close} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, cursor: "auto" } as ViewStyle} />
    <View accessibilityRole="menu" accessibilityLabel={menu.title} style={{
      position: "absolute", left, width, ...position, maxHeight: Math.min(400, up ? above : below), overflow: "hidden",
      backgroundColor: ui.colors.surface1, borderWidth: 1, borderColor: ui.edge, borderRadius: 8,
      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.28)",
    }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingVertical: 4, gap: 1 }}>{menu.render(close)}</ScrollView>
    </View>
  </View>;
}

export function MenuItem({ label, detail, icon, selected, disabled, tone, onPress, trailing }: {
  label: string; detail?: string; icon?: string | ReactElement; selected?: boolean; disabled?: boolean; tone?: "danger"; onPress(): void; trailing?: ReactNode;
}) {
  const ui = useUi();
  const color = tone === "danger" ? ui.colors.statusDanger : ui.colors.foreground;
  return <View style={{ flexDirection: "row", alignItems: "center", marginHorizontal: 4 }}>
    <Pressable accessibilityRole="menuitem" accessibilityLabel={label} accessibilityState={{ selected: !!selected, disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed, hovered }: PressState) => ({
        flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, minHeight: ui.touch ? 44 : 28, paddingHorizontal: 8, paddingVertical: 4,
        borderRadius: 6, backgroundColor: pressed || hovered ? ui.colors.surface2 : "transparent", opacity: disabled ? 0.5 : 1,
      })}>
      {typeof icon === "string" ? <Icon name={icon} size={ui.touch ? 18 : 14} color={tone === "danger" ? color : ui.colors.foregroundMuted} /> : icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ ...ui.text, color }}>{label}</Text>
        {!!detail && <Text numberOfLines={1} ellipsizeMode="middle" style={ui.muted}>{detail}</Text>}
      </View>
      {selected && <Icon name="Check" size={14} color={ui.colors.foreground} />}
    </Pressable>
    {trailing}
  </View>;
}
export function MenuSeparator() {
  const ui = useUi();
  return <View style={{ height: 1, marginVertical: 4, backgroundColor: ui.edge }} />;
}

/** Paseo's switch: a 34×20 track, 44×26 where touch drives the UI. The whole row toggles it. */
export function SwitchRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange(value: boolean): void; disabled?: boolean }) {
  const ui = useUi();
  const [width, height, thumb] = ui.touch ? [44, 26, 22] : [34, 20, 16];
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled: !!disabled }} disabled={disabled}
    onPress={() => onChange(!value)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: ui.touch ? 44 : 30, opacity: disabled ? 0.5 : 1 }}>
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={ui.small}>{label}</Text>{!!hint && <Text style={ui.muted}>{hint}</Text>}</View>
    <View style={{ width, height, borderRadius: height / 2, padding: (height - thumb) / 2, alignItems: value ? "flex-end" : "flex-start", backgroundColor: value ? ui.colors.accent : ui.edge }}>
      <View style={{ width: thumb, height: thumb, borderRadius: thumb / 2, backgroundColor: value ? ui.colors.accentForeground : ui.colors.surface0 }} />
    </View>
  </Pressable>;
}

/** A label with its choices on the right; the choices move below where the row is too narrow. */
export function ChoiceRow<Value extends string>({ label, value, options, onChange, disabled, stacked }: {
  label: string; value: Value; options: readonly SegmentOption<Value>[]; onChange(value: Value): void; disabled?: boolean; stacked?: boolean;
}) {
  const ui = useUi();
  return <View style={{ flexDirection: stacked ? "column" : "row", alignItems: stacked ? "stretch" : "center", gap: stacked ? 5 : 12, minHeight: ui.touch ? 44 : 34 }}>
    <Text numberOfLines={1} style={{ ...ui.small, ...(stacked ? {} : { flex: 1, minWidth: 0 }) }}>{label}</Text>
    <View style={{ flexShrink: 1, minWidth: 0 }}><Segmented label={label} value={value} options={options} onChange={onChange} disabled={disabled} fill={stacked} /></View>
  </View>;
}
