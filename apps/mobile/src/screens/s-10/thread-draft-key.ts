import type { DraftKey } from "../../repository/repository";

// The repository partitions drafts by account and context, so the key only has to name the thread.
export const chatTextKey = (threadId: string): DraftKey => `chat-text:${threadId}`;
