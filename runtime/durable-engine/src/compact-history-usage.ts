import type { Context } from "@earendil-works/chord/context";
import type { Conversation, ContextView, EntryId } from "@earendil-works/pi-durable";
import { calculateContextTokens, estimateContextTokens, estimateMessageTokens } from "@earendil-works/pi-ai/utils/estimate";

type Message = ContextView["messages"][number];
const compactHistory = Symbol.for("piclaw.durable.compact-history.v1");
type HistoryReader = Pick<Conversation, "context"> & {
  [compactHistory]?(context: Context, at: EntryId): AsyncIterable<Message> | undefined;
};

/** A bounded read for the passive compose tracker. Ordinary SDK backends keep their public context path. */
export async function estimateCommittedContext(conversation: HistoryReader, context: Context, at: EntryId): Promise<number> {
  const messages = conversation[compactHistory]?.(context, at);
  if (!messages) return estimateContextTokens((await conversation.context(context, { at })).messages).tokens;
  // Match pi-ai's latest applicable usage and sum of estimates strictly after it.
  let latestPrefix = Number.NEGATIVE_INFINITY, usage = 0, trailing = 0;
  for await (const message of messages) {
    const measured = message.role === "assistant" && message.timestamp >= latestPrefix &&
      message.stopReason !== "aborted" && message.stopReason !== "error" ? calculateContextTokens(message.usage) : 0;
    if (measured > 0) {
      usage = measured;
      trailing = 0;
    } else trailing += estimateMessageTokens(message);
    latestPrefix = Math.max(latestPrefix, message.timestamp);
  }
  return usage + trailing;
}
