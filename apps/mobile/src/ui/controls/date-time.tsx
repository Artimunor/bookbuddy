import { native } from "@plannearby/design-tokens";
import type { LocaleTag } from "@plannearby/i18n/locales";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef, type Ref, type RefObject } from "react";
import { AccessibilityInfo, Keyboard, Platform, StyleSheet, View, type PressableStateCallbackType } from "react-native";
import { useFormat, useLocale, useT } from "../../i18n";
import { useBeaconTheme } from "../theme";
import { Button } from "./actions";
import { addMonths, dayTimes, firstWeekday, monthDays, moveDay, openingTime, timeLabel } from "./calendar";
import { BeaconIcon } from "./icons";
import { Sheet } from "./overlays";
import { Copy, Target, controlMetrics } from "./shared";

type Control = ComponentRef<typeof View>;
type KeyHandler = NonNullable<ComponentProps<typeof View>["onKeyDown"]>;

const web = Platform.OS === "web";

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
function formatDate(date: string, locale: LocaleTag, style: "short" | "full" | "month" | "weekday"): string {
  const key = `${style}:${locale}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = style === "month" ? { month: "long", year: "numeric" }
      : style === "weekday" ? { weekday: "narrow" }
      : { weekday: style === "full" ? "long" : "short", day: "numeric", month: style === "full" ? "long" : "short", year: "numeric" };
    // Plain "en" would put the month before the day, unlike every other English date in the app.
    formatter = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { ...options, timeZone: "UTC" });
    dateFormatters.set(key, formatter);
  }
  const text = formatter.format(Date.parse(date));
  return locale === "en" ? text.replace(",", "") : text;
}

/** Browser only: a pointer resting on a control. */
const isHovered = (state: PressableStateCallbackType) => "hovered" in state && state.hovered === true;

function keyHandler(handle: (key: string) => boolean): KeyHandler | undefined {
  return web ? (event) => {
    const { key, ctrlKey, metaKey, altKey } = event.nativeEvent;
    if (!ctrlKey && !metaKey && !altKey && handle(key)) event.preventDefault();
  } : undefined;
}

/** Arrow keys move the focus after the row they lead to has been rendered. */
function useMovedFocus(target: RefObject<Control | null>) {
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    target.current?.focus();
  });
  return moved;
}

function Trigger({ ref, label, value, placeholder, detail, open, onOpen, readOnly }: {
  ref: Ref<Control>; label: string; value: string | null; placeholder: string; detail?: string;
  open: boolean; onOpen: () => void; readOnly?: boolean;
}) {
  const { color, field, radius, space } = useBeaconTheme();
  const metrics = controlMetrics(field);
  return (
    <View style={{ gap: space.grid[2] }}>
      <Copy variant="label" aria-hidden accessibilityElementsHidden importantForAccessibility="no">{label}</Copy>
      <Target
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${[value ?? placeholder, detail].filter(Boolean).join(", ")}`}
        accessibilityState={{ disabled: !!readOnly }}
        {...(web ? { "aria-haspopup": "dialog", "aria-expanded": open } : undefined)}
        disabled={readOnly}
        onPress={() => { Keyboard.dismiss(); onOpen(); }}
        style={(state) => {
          const active = !readOnly && (open || state.pressed || isHovered(state));
          return [styles.trigger, {
            gap: space.grid[2],
            minHeight: metrics.rowMinHeight,
            paddingHorizontal: space.grid[4],
            paddingVertical: space.grid[3],
            borderRadius: radius.input,
            borderWidth: metrics.controlBorderWidth,
            borderColor: active ? color.brandInk : field ? color.outline : color.separator,
            backgroundColor: readOnly || active ? color.subtle : color.surface,
          }];
        }}
      >
        <View style={[styles.triggerText, { columnGap: space.grid[3] }]}>
          <Copy style={[native.tabularNumbers, styles.shrink, value === null && { color: color.muted }]}>{value ?? placeholder}</Copy>
          {!!detail && <Copy variant="supporting" style={[styles.shrink, { color: color.muted }]}>{detail}</Copy>}
        </View>
        {!readOnly && <BeaconIcon name="chevronDown" color={color.muted} size={18} />}
      </Target>
    </View>
  );
}

export type DateFieldProps = {
  label: string;
  /** `YYYY-MM-DD`, as are the other dates. */
  value: string | null;
  onChange: (date: string) => void;
  min: string;
  today: string;
  readOnly?: boolean;
};

export function DateField({ label, value, onChange, min, today, readOnly }: DateFieldProps) {
  const t = useT();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const trigger = useRef<Control>(null);
  const opening = useRef<Control>(null);
  return <>
    <Trigger ref={trigger} label={label} value={value && formatDate(value, locale, "short")} placeholder={t("mobile.picker.chooseDate")}
      open={open} onOpen={() => setOpen(true)} readOnly={readOnly} />
    <Sheet visible={open} title={label} closeLabel={t("shared.action.close")} onClose={() => setOpen(false)} returnFocusRef={trigger} initialRef={opening}>
      <Calendar label={label} value={value} min={min} today={today} openingRef={opening} onPick={(date) => {
        setOpen(false);
        if (date !== value) onChange(date);
      }} />
    </Sheet>
  </>;
}

function Calendar({ label, value, min, today, openingRef, onPick }: {
  label: string; value: string | null; min: string; today: string; openingRef: RefObject<Control | null>; onPick: (date: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { color, space } = useBeaconTheme();
  const first = firstWeekday(locale);
  // The day the keyboard is on, always in the month shown.
  const [active, setActive] = useState(value !== null && value > min ? value : min);
  const moved = useMovedFocus(openingRef);
  const month = active.slice(0, 7);
  const days = monthDays(active, first);
  const title = formatDate(active, locale, "month");
  const announced = useRef(title);
  useEffect(() => {
    if (announced.current === title) return;
    announced.current = title;
    // The live region speaks on Android and in browsers only.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(title);
  }, [title]);
  const go = (date: string) => setActive(date < min ? min : date);

  return (
    <View style={{ gap: space.grid[2] }}>
      <View style={[styles.row, { gap: space.grid[2] }]}>
        <Button variant="navigation" arrow="back" iconOnly label={t("mobile.picker.previousMonth")} disabled={month <= min.slice(0, 7)} onPress={() => go(addMonths(active, -1))} />
        <Copy variant="label" maxFontSizeMultiplier={1.8} accessibilityLiveRegion="polite" style={styles.monthTitle}>{title}</Copy>
        <Button variant="navigation" arrow="next" iconOnly label={t("mobile.picker.nextMonth")} onPress={() => go(addMonths(active, 1))} />
      </View>
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.week}>
        {days.slice(0, 7).map((date) => (
          <Copy key={date} variant="caption" maxFontSizeMultiplier={1.8} style={[styles.weekday, { color: color.muted }]}>{formatDate(date, locale, "weekday")}</Copy>
        ))}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: dayGap }} onKeyDown={keyHandler((key) => {
        if (key === " ") { onPick(active); return true; }
        const next = moveDay(active, key, first);
        if (next === null) return false;
        moved.current = true;
        go(next);
        return true;
      })}>
        {[0, 7, 14, 21, 28, 35].map((week) => (
          <View key={week} style={styles.week}>
            {days.slice(week, week + 7).map((date) => date.startsWith(month)
              ? <Day key={date} ref={date === active ? openingRef : undefined} date={date} label={formatDate(date, locale, "full")}
                selected={date === value} today={date === today} disabled={date < min} tabStop={date === active} onPick={onPick} />
              : <Blank key={date} />)}
          </View>
        ))}
      </View>
    </View>
  );
}

function Blank() {
  const { field } = useBeaconTheme();
  return <View aria-hidden style={[styles.day, { minHeight: dayHeight(field) }]} />;
}

// Leaves the focus ring of one day clear of the next.
const dayGap = native.focus.ringGap + native.focus.ringWidth + 2;
const dayHeight = (field: boolean) => field ? 56 : 48;

function Day({ ref, date, label, selected, today, disabled, tabStop, onPick }: {
  ref?: Ref<Control>; date: string; label: string; selected: boolean; today: boolean; disabled: boolean; tabStop: boolean; onPick: (date: string) => void;
}) {
  const { color, field, radius } = useBeaconTheme();
  return (
    <Target
      ref={ref}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      {...(web ? { tabIndex: tabStop ? 0 : -1, "aria-current": today ? "date" : undefined } : undefined)}
      disabled={disabled}
      onPress={() => onPick(date)}
      style={(state) => [styles.day, {
        minHeight: dayHeight(field),
        borderRadius: radius.input,
        borderColor: today && !selected ? color.brandInk : "transparent",
        backgroundColor: selected ? (state.pressed ? color.brandPressed : color.brand)
          : disabled ? "transparent" : state.pressed ? color.brandSoft : isHovered(state) ? color.subtle : "transparent",
      }]}
    >
      <Copy variant="label" maxFontSizeMultiplier={1.8} style={[native.tabularNumbers, {
        color: selected ? color.onBrand : disabled ? color.muted : color.ink,
        fontWeight: disabled ? "400" : selected || today ? "800" : "600",
      }]}>{Number(date.slice(8))}</Copy>
    </Target>
  );
}

export type TimeFieldProps = {
  label: string;
  /** Times are instants. One outside `times` is kept, and listed, until another is chosen. */
  value: number | null;
  onChange: (at: number) => void;
  /** What can be chosen now, in order. */
  times: readonly number[];
  date: string;
  zone: string;
  readOnly?: boolean;
};

export function TimeField({ label, value, onChange, times, date, zone, readOnly }: TimeFieldProps) {
  const t = useT();
  const format = useFormat();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const trigger = useRef<Control>(null);
  const opening = useRef<Control>(null);
  // Noon, not the value: hours before a clock change, Intl adds the country to the same zone's name.
  const clock = format.siteTime(Date.parse(`${date}T12:00:00Z`), zone);
  const zoneName = clock.kind === "available" ? format.zoneLabel(zone, clock.site) : zone;
  return <>
    <Trigger ref={trigger} label={label} value={value === null ? null : timeLabel(value, date, zone, locale)} placeholder={t("mobile.picker.chooseTime")}
      detail={zoneName} open={open} onOpen={() => setOpen(true)} readOnly={readOnly} />
    <Sheet visible={open} title={label} subtitle={`${formatDate(date, locale, "short")} · ${zoneName}`} closeLabel={t("shared.action.close")}
      onClose={() => setOpen(false)} returnFocusRef={trigger} initialRef={opening}>
      <TimeList label={label} value={value} times={times} date={date} zone={zone} openingRef={opening} onPick={(at) => {
        setOpen(false);
        if (at !== value) onChange(at);
      }} />
    </Sheet>
  </>;
}

function TimeList({ label, value, times, date, zone, openingRef, onPick }: Pick<TimeFieldProps, "label" | "value" | "times" | "date" | "zone"> & {
  openingRef: RefObject<Control | null>; onPick: (at: number) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { color, space } = useBeaconTheme();
  // Fixed while the sheet is open, so that a time going by never moves the rows under a finger.
  const [rows] = useState(() => (value === null || times.includes(value) ? times : [...times, value].sort((a, b) => a - b))
    .map((at) => ({ at, label: timeLabel(at, date, zone, locale) })));
  const [active, setActive] = useState(() => openingTime(times, value, date, zone));
  const moved = useMovedFocus(openingRef);
  const allowed = useMemo(() => new Set(times), [times]);
  const latest = useRef(onPick);
  useEffect(() => { latest.current = onPick; });
  const pick = useCallback((at: number) => latest.current(at), []);
  if (!rows.length) return <Copy style={{ color: color.muted }}>{t("mobile.picker.noTimes")}</Copy>;
  const open = rows.filter(({ at }) => at === value || allowed.has(at));

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.grid[1] }} onKeyDown={keyHandler((key) => {
      if (key === " ") {
        if (open.some(({ at }) => at === active)) onPick(active!);
        return true;
      }
      const next = key === "ArrowDown" ? open.find(({ at }) => at > active!)
        : key === "ArrowUp" ? open.filter(({ at }) => at < active!).at(-1)
        : key === "Home" ? open[0] : key === "End" ? open.at(-1) : null;
      if (next === null) return false;
      if (next) { moved.current = true; setActive(next.at); }
      return true;
    })}>
      {rows.map((row) => (
        <TimeRow key={row.at} ref={row.at === active ? openingRef : undefined} at={row.at} label={row.label} selected={row.at === value}
          disabled={row.at !== value && !allowed.has(row.at)} tabStop={row.at === active} onPick={pick} />
      ))}
    </View>
  );
}

const TimeRow = memo(function TimeRow({ ref, at, label, selected, disabled, tabStop, onPick }: {
  ref?: Ref<Control>; at: number; label: string; selected: boolean; disabled: boolean; tabStop: boolean; onPick: (at: number) => void;
}) {
  const { color, field, radius, space } = useBeaconTheme();
  return (
    <Target
      ref={ref}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      {...(web ? { tabIndex: tabStop ? 0 : -1 } : undefined)}
      disabled={disabled}
      onPress={() => onPick(at)}
      style={(state) => [styles.time, {
        minHeight: field ? 56 : 48,
        paddingHorizontal: space.grid[4],
        paddingVertical: space.grid[2],
        gap: space.grid[2],
        borderRadius: radius.smallTile,
        borderWidth: 1,
        borderColor: selected ? color.brandInk : "transparent",
        backgroundColor: !disabled && (state.pressed || isHovered(state)) ? color.subtle : selected ? color.brandSoft : "transparent",
      }]}
    >
      <Copy style={[native.tabularNumbers, styles.shrink, {
        color: selected ? color.brandInk : disabled ? color.muted : color.ink, fontWeight: selected ? "700" : disabled ? "400" : "600",
      }]}>{label}</Copy>
      {selected && <BeaconIcon name="check" color={color.brandInk} size={18} strokeWidth={2.4} />}
    </Target>
  );
});

const styles = StyleSheet.create({
  // Text in a browser is otherwise as wide as its longest word.
  shrink: { flexShrink: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  trigger: { flexDirection: "row", alignItems: "center" },
  triggerText: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  week: { flexDirection: "row", alignItems: "center", gap: dayGap },
  monthTitle: { flex: 1, textAlign: "center" },
  weekday: { flex: 1, textAlign: "center" },
  day: { flex: 1, minWidth: 0, borderWidth: 2, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  time: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
