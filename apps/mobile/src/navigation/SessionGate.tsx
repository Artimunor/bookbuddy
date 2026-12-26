import { useGlobalSearchParams, useIsFocused, useRouter, useSegments } from "expo-router";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { useApiAccess } from "../api/provider";
import { useT } from "../i18n";
import { useSession } from "../session";
import { Button, OverlaysHeld, Screen } from "../ui/controls";
import { useBeaconTheme } from "../ui/theme";
import { gateFor, type Gate, type Landing } from "./access";
import { FailedScreen } from "./ReadFailure";
import { keepTarget } from "./return-target";
import { useRootBack, useRootStack } from "./root-stack";

/** Groups of steps in another page's task. Once closed, such a group would come back at its first step, not at the one left. */
const steps: readonly string[] = ["(sheets)", "(modals)"];

/**
 * Stands around every page of the root stack and mounts it only for a session that may see it. The page and its cover
 * keep their places in the tree, so that unlocking or checking the session again never remounts a page.
 */
export function SessionGate({ root, routeKey, children }: { root: string; routeKey: string; children: ReactNode }) {
  const { status, session, bootstrap } = useSession();
  const gate = gateFor(root, { status, session, contexts: bootstrap?.contexts });
  const open = gate.state === "open";
  const covered = gate.state === "covered";
  const mounted = open || covered;
  const opened = useRef(false);
  const { leave } = useRootStack();
  useEffect(() => {
    if (mounted) opened.current = true;
    else if (opened.current && steps.includes(root) && gate.state !== "signed_out") leave(routeKey);
  }, [mounted, root, routeKey, gate.state, leave]);
  useEffect(() => { if (covered) Keyboard.dismiss(); }, [covered]);
  return <>
    {mounted ? <OverlaysHeld value={covered}>
      {/* Not displayed rather than painted over: a hardware keyboard would still reach what is only out of sight. */}
      <View style={covered ? styles.hidden : styles.fill}>{children}</View>
    </OverlaysHeld> : null}
    {open ? null : <View style={StyleSheet.absoluteFill}><Closed root={root} gate={gate} opened={opened} /></View>}
  </>;
}

function Closed({ root, gate, opened }: { root: string; gate: Exclude<Gate, { state: "open" }>; opened: RefObject<boolean> }) {
  const t = useT();
  const { retry } = useSession();
  const { offline } = useApiAccess();
  const onBack = useRootBack();
  switch (gate.state) {
    case "signed_out": return <SignedOut root={root} opened={opened} />;
    case "redirect": return <Elsewhere root={root} to={gate.to} />;
    case "covered":
    case "loading": return <Screen title={t("shared.app.name")} loading>{null}</Screen>;
    case "locked": return <FailedScreen label={t("mobile.session.locked")} onBack={onBack} onRetry={retry} />;
    case "sign_out_failed": return <FailedScreen label={t("mobile.session.signOutFailed")} onRetry={retry} />;
    case "storage_error": return <Unreadable root={root} onBack={onBack} onRetry={retry} />;
    case "unconfirmed": return <FailedScreen state={offline ? "offline" : "not-sent"} retryDisabled={offline} onBack={onBack} onRetry={retry}
      label={offline ? t("mobile.auth.common.offline") : t("mobile.auth.common.unavailable")} />;
  }
}

function usePlace(root: string) {
  const segments = useSegments();
  const params = useGlobalSearchParams();
  return { root, segments, params };
}

function SignedOut({ root, opened }: { root: string; opened: RefObject<boolean> }) {
  const { ended } = useSession();
  const place = usePlace(root);
  const focused = useIsFocused();
  const { toWelcome } = useRootStack();
  useEffect(() => {
    if (!focused) return;
    // Someone who signs out leaves the page they were on; a page opened after that is wanted.
    keepTarget(place, { accountId: ended?.accountId ?? null, linksOnly: opened.current && ended?.left });
    toWelcome();
    // Once per visit: closing the page resets the place of whatever was nested in it.
  }, [focused, toWelcome]);
  return <Blank />;
}

function Elsewhere({ root, to }: { root: string; to: Landing }) {
  const { session } = useSession();
  const place = usePlace(root);
  const focused = useIsFocused();
  const router = useRouter();
  useEffect(() => {
    if (!focused) return;
    if (to === "/setup") keepTarget(place, { accountId: session?.accountId ?? null });
    router.replace(to);
  }, [focused, to, router]);
  return <Blank />;
}

function Unreadable({ root, onBack, onRetry }: { root: string; onBack?: () => void; onRetry: () => void }) {
  const { ended } = useSession();
  const place = usePlace(root);
  const router = useRouter();
  const t = useT();
  return <FailedScreen label={t("mobile.session.unreadable")} onBack={onBack} onRetry={onRetry}>
    {/* On top of this page, so that Back still offers Retry. */}
    <Button variant="quiet" label={t("mobile.auth.email.title")} onPress={() => {
      keepTarget(place, { accountId: ended?.accountId ?? null, linksOnly: !ended });
      router.push("/welcome");
    }} />
  </FailedScreen>;
}

function Blank() {
  const { color } = useBeaconTheme();
  return <View style={[styles.fill, { backgroundColor: color.canvas }]} />;
}

const styles = StyleSheet.create({ fill: { flex: 1 }, hidden: { display: "none" } });
