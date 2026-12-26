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
      /** With the section's own start below a page inside it, as when a link opens the app. */
      restart(href: Href) {
        popToFirst();
        router.replace(href, { withAnchor: true });
      },
    };
  }, [root, router]);
}
