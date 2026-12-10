/**
 * OpenAI Realtime does not speak again by itself after a tool (MCP) call finishes: the client must
 * send `response.create` once the reply that started the call is done AND every tool call in it has
 * finished. Without this Martha says "one moment" and then stays silent until he speaks again.
 * Feed every server event to `onEvent`; it returns true when a `response.create` should be sent now.
 */
export type RealtimeEvent = { type: string; item_id?: string; item?: { id?: string; type?: string } };

export function toolFollowUp() {
  const pending = new Set<string>();
  let owed = false;
  let active = false;
  return {
    onEvent(e: RealtimeEvent): boolean {
      const isCall = e.item?.type === "mcp_call";
      if (e.type === "response.created") active = true;
      else if (e.type === "response.done") active = false;
      else if (e.type === "response.output_item.added" && isCall && e.item?.id) {
        pending.add(e.item.id);
        owed = true;
      } else if (e.type === "response.mcp_call.completed" || e.type === "response.mcp_call.failed") {
        if (e.item_id) pending.delete(e.item_id);
      } else if ((e.type === "response.output_item.done" || e.type === "conversation.item.done") && isCall && e.item?.id) {
        pending.delete(e.item.id);
      } else if (e.type === "input_audio_buffer.speech_started") {
        // He is talking again: his turn creates the next reply (with the tool result in context).
        owed = false;
        pending.clear();
      }
      if (owed && !active && pending.size === 0) {
        owed = false;
        return true;
      }
      return false;
    },
  };
}
