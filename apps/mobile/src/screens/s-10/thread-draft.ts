import { useCallback } from "react";
import { useLocalDraft } from "../f-04/draft";
import { chatTextKey } from "./thread-draft-key";

const empty = { text: "" };

export function useChatText(threadId: string) {
  const { value, change, remove } = useLocalDraft<{ text: string }>(chatTextKey(threadId), empty);
  // An emptied composer leaves no row behind: a stored "" would count as pending work at sign-out.
  const setText = useCallback((text: string) => {
    change({ text });
    if (!text) void remove().catch(() => {});
  }, [change, remove]);
  return { text: value.text, setText };
}
