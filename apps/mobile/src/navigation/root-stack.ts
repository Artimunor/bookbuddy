import { useNavigation, useRootNavigationState, useRouter, type Href } from "expo-router";
import { useMemo } from "react";

/** Undefined when no page lies below this one; pages nested in it do not count, for they are closed with it. */
export function useRootBack(): (() => void) | undefined {
  const root = useNavigation("/");
  // The router keeps the root stack in a slot of its own.
  const below = useRootNavigationState().routes[0]?.state?.index;
  return below ? () => root.goBack() : undefined;
}

/** Moves that leave nothing behind for Back to return to. */
export function useRootStack() {
  const router = useRouter();
  const root = useNavigation("/");
  return useMemo(() => {
    /** The name of the first page, now the only one. */
    function popToFirst() {
      const state = root.getState();
      // Aimed at the root stack: router.dismissAll() would empty the innermost one and leave the pages below it.
      if (state?.index) root.dispatch({ type: "POP_TO_TOP", target: state.key });
      return state?.routes[0]?.name;
    }
    return {
      toWelcome() {
        // A code being typed there survives a link that is opened meanwhile.
        if (popToFirst() !== "(signed-out)") router.replace("/welcome");
      },
      /** Takes one page out, wherever it stands; the start of the app follows when it was the only one. */
      leave(source: string) {
        const state = root.getState();
        if (!state) return;
        const first = state.routes[0]?.key === source;
        root.dispatch(first ? { type: "REPLACE", payload: { name: "index" }, source, target: state.key }
          : { type: "POP", payload: { count: 1 }, source, target: state.key });
      },
      /** With the section's own start below a page inside it, as when a link opens the app. */
      restart(href: Href) {
        popToFirst();
        router.replace(href, { withAnchor: true });
      },
    };
  }, [root, router]);
}
