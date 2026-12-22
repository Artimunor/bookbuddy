import { useCallback, useEffect, useRef, useState } from "react";
import { useDraft } from "../../repository/hooks";
import { blankPost, isBlankStoredPost, postDraftKey, restoredPost, storedPost, type PostFields, type StoredPost } from "./draft";

export function usePostDraft({ team, signInEmail }: { team: boolean; signInEmail?: string }) {
  const storage = useDraft<StoredPost>(postDraftKey);
  const [fields, setFields] = useState<PostFields>(blankPost);
  const hydrated = useRef(false);
  // Saves and the final removal share one chain so a slow earlier write can never resurrect a removed draft.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const { loaded, draft, save, remove } = storage;

  useEffect(() => {
    if (!loaded || hydrated.current) return;
    hydrated.current = true;
    if (draft) setFields(restoredPost(draft.value, { team }));
  }, [loaded, draft, team]);

  // A failed local write must not stop a post, so the chain swallows it.
  const enqueue = useCallback((write: () => Promise<void>) => {
    const next = queue.current.then(write).catch(() => undefined);
    queue.current = next;
    return next;
  }, []);
  const change = useCallback((next: PostFields) => {
    setFields(next);
    const stored = storedPost(next, signInEmail);
    return enqueue(() => isBlankStoredPost(stored) ? remove() : save(stored));
  }, [enqueue, remove, save, signInEmail]);
  const clear = useCallback(() => enqueue(remove), [enqueue, remove]);

  return { fields: { ...fields, replyEmail: fields.replyEmail ?? signInEmail ?? "" }, ready: loaded, change, clear };
}
