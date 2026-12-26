import { native } from "@plannearby/design-tokens";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useBeaconTheme } from "../theme";
import { Button, type ButtonVariant, type ControlAction } from "./actions";
import { ScreenNoticeContext } from "./screen";
import { Copy, controlMetrics } from "./shared";

/** True keeps every sheet and dialog below it closed: a native modal would show above whatever covers its screen. */
export const OverlaysHeld = createContext(false);

export type OverlayProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** The opening control. Browser Modal restores its own keyboard focus. */
  returnFocusRef?: RefObject<ComponentRef<typeof View> | null>;
};

export type SheetProps = OverlayProps & {
  dock?: ReactNode;
  /** The control to open at, in place of the title: scrolled into view and focused. The title row then stays above the scrolling content. */
  initialRef?: RefObject<ComponentRef<typeof View> | null>;
};

export function Sheet({ dock, ...props }: SheetProps) {
  return <Overlay {...props} kind="sheet" footer={dock} />;
}

export type DialogProps = Omit<OverlayProps, "closeLabel"> & {
  closeLabel?: string;
  cancel: ControlAction;
  confirm: ControlAction & { variant?: Extract<ButtonVariant, "primary" | "live" | "destructive"> };
  actionOrder?: "cancel-first" | "confirm-first";
};

export function Dialog({ cancel, confirm, actionOrder = "cancel-first", ...props }: DialogProps) {
  const { color, field, space } = useBeaconTheme();
  const { variant, ...action } = confirm;
  const confirmFirst = actionOrder === "confirm-first";
  const cancelButton = <Button key="cancel" {...cancel} variant="neutral" />;
  const confirmButton = <Button key="confirm" {...action} variant={variant} />;
  return (
    <Overlay {...props} kind="dialog" footer={(
      <View style={{
        padding: space.contentInset,
        gap: variant === "destructive" ? native.hitTargets.destructiveActionGap : controlMetrics(field).controlGap,
        borderTopWidth: 1,
        borderTopColor: color.separator,
        backgroundColor: color.surface,
      }}>
        {confirmFirst ? confirmButton : cancelButton}
        {confirmFirst ? cancelButton : confirmButton}
      </View>
    )} />
  );
}

function Overlay({ visible: wanted, title, subtitle, closeLabel, onClose, children, returnFocusRef, initialRef, kind, footer }: Omit<SheetProps, "closeLabel" | "dock"> & {
  closeLabel?: string;
  kind: "sheet" | "dialog";
  footer?: ReactNode;
}) {
  const visible = !useContext(OverlaysHeld) && wanted;
  const { scheme, color, field, radius, space, shadow } = useBeaconTheme();
  const { height } = useWindowDimensions();
  // A footer stays pinned so its controls are always in view; it scrolls only when it would take over the display.
  const [footerHeight, setFooterHeight] = useState(0);
  const scrollFooter = height < 520 || footerHeight > height / 2;
  const measuredFooter = footer ? <View onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}>{footer}</View> : null;
  const notice = useContext(ScreenNoticeContext);
  const insets = useSafeAreaInsets();
  const titleId = useId();
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const contentRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const wasVisible = useRef(false);
  const [shows, setShows] = useState(0);
  const focusTrigger = () => {
    if (returnFocusRef?.current) AccessibilityInfo.sendAccessibilityEvent(returnFocusRef.current, "focus");
  };

  useEffect(() => {
    const closing = wasVisible.current && !visible;
    wasVisible.current = visible;
    // iOS has onDismiss; Android does not. The Android modal is not animated.
    if (closing && Platform.OS === "android") {
      const frame = requestAnimationFrame(() => {
        if (returnFocusRef?.current) AccessibilityInfo.sendAccessibilityEvent(returnFocusRef.current, "focus");
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [returnFocusRef, visible]);

  // Before the paint that shows the sheet, so its content never jumps.
  useLayoutEffect(() => {
    const control = initialRef?.current, content = contentRef.current, scroller = scrollRef.current;
    if (!shows || !control || !content || !scroller) return;
    const row = control.getBoundingClientRect(), all = content.getBoundingClientRect();
    const room = scroller.getBoundingClientRect().height;
    // Two rows of context above, fewer when large text leaves no room for them.
    const above = Math.max(0, Math.min(2 * row.height, room - row.height));
    // Clamped, because iOS scrolls past the end when told to.
    scroller.scrollTo({ y: Math.max(0, Math.min(row.top - all.top - above, all.height - room)), animated: false });
  }, [shows, initialRef]);

  // Not in `onShow`: in a browser the sheet below still holds the focus then, and would take it back.
  useEffect(() => {
    if (!shows) return;
    const control = initialRef?.current;
    if (Platform.OS === "web") (control as { focus: (options: { preventScroll: boolean }) => void } | null | undefined)?.focus({ preventScroll: true });
    else {
      const target = control ?? titleRef.current;
      if (target) AccessibilityInfo.sendAccessibilityEvent(target, "focus");
    }
  }, [shows, initialRef]);

  function requestClose() {
    if (Platform.OS !== "web" && Keyboard.isVisible()) {
      Keyboard.dismiss();
      return;
    }
    onClose();
  }

  const sheet = kind === "sheet";
  // Above a list the title does not scroll away, so at the largest text sizes it must leave the list some room.
  const titleScale = initialRef ? 1.8 : undefined;
  const heading = (
    <View style={{ paddingHorizontal: space.contentInset, paddingTop: space.grid[3], paddingBottom: space.grid[4], gap: space.grid[3] }}>
      {sheet && <View style={[styles.handle, { backgroundColor: color.separator, borderRadius: radius.pill }]} />}
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.grid[2] }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title} nativeID={titleId}>
            <Copy variant="sectionTitle" maxFontSizeMultiplier={titleScale}>{title}</Copy>
          </View>
          {!!subtitle && <Copy variant="supporting" maxFontSizeMultiplier={titleScale} style={{ color: color.muted }}>{subtitle}</Copy>}
        </View>
        {!!closeLabel && <Button label={closeLabel} onPress={onClose} variant="neutral" glyph="close" iconOnly />}
      </View>
    </View>
  );
  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      {...(Platform.OS === "web" ? { "aria-labelledby": titleId } : undefined)}
      onRequestClose={requestClose}
      onDismiss={Platform.OS === "ios" ? focusTrigger : undefined}
      onShow={() => setShows((count) => count + 1)}
    >
      <SafeAreaView edges={sheet ? ["top", "left", "right"] : undefined} style={[styles.fill, { backgroundColor: native.scrim[scheme] }]}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={sheet ? -insets.bottom : 0}
          style={[styles.fill, sheet ? styles.sheetPosition : styles.dialogPosition, !sheet && { padding: space.grid[4] }]}
        >
          <View
            accessibilityViewIsModal
            style={[styles.panel, shadow.sheet, {
              backgroundColor: color.raised,
              borderTopStartRadius: radius.sheetTop,
              borderTopEndRadius: radius.sheetTop,
              borderBottomStartRadius: sheet ? 0 : radius.sheetTop,
              borderBottomEndRadius: sheet ? 0 : radius.sheetTop,
              borderColor: color.separator,
              borderWidth: 1,
            }, !sheet && styles.dialog, !!initialRef && styles.picker, !!initialRef && height >= 640 && styles.partial]}
          >
            {initialRef && heading}
            <ScrollView ref={scrollRef} style={styles.body} keyboardShouldPersistTaps="handled">
              {!initialRef && heading}
              <View ref={contentRef} style={{ paddingHorizontal: space.contentInset, paddingBottom: space.contentInset, gap: controlMetrics(field).controlGap }}>
                {children}
              </View>
              {scrollFooter && measuredFooter}
            </ScrollView>
            {sheet && notice}
            {!scrollFooter && measuredFooter}
            {sheet && <SafeAreaView edges={["bottom"]} style={{ backgroundColor: footer ? color.surface : color.raised }} />}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetPosition: { justifyContent: "flex-end", alignItems: "stretch" },
  dialogPosition: { justifyContent: "center", alignItems: "center" },
  panel: { maxHeight: "100%", flexShrink: 1 },
  picker: { width: "100%", maxWidth: 460, alignSelf: "center" },
  // The dimmed screen stays in view above a long list, which otherwise reads as another screen.
  partial: { maxHeight: "85%" },
  dialog: { width: "100%", maxWidth: 480, overflow: "hidden" },
  handle: { height: 4, width: 38, alignSelf: "center" },
  body: { flexGrow: 0, flexShrink: 1 },
});
