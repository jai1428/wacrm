import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeTables } from "./fake-db.test-helper";

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
}));

vi.mock("./admin-client", async () => {
  const { createFakeDb } = await import("./fake-db.test-helper");
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables) };
});

vi.mock("./meta-send", () => ({
  engineSendText: vi.fn(async () => ({ whatsapp_message_id: "wamid.text" })),
  engineSendMedia: vi.fn(async () => ({ whatsapp_message_id: "wamid.media" })),
  engineSendInteractiveButtons: vi.fn(async () => ({ whatsapp_message_id: "wamid.buttons" })),
  engineSendInteractiveList: vi.fn(async () => ({ whatsapp_message_id: "wamid.list" })),
}));

import { dispatchInboundToFlows, replyTitle } from "./engine";
import type { ParsedInbound } from "./types";

const FLOW = {
  id: "flow-1",
  account_id: "acct-1",
  user_id: "u-1",
  status: "active",
  trigger_type: "manual",
  trigger_config: {},
  entry_node_id: "ask",
  fallback_policy: { on_timeout_hours: 24 },
  created_at: "2026-01-01T00:00:00Z",
};

const FIELDS = [
  { id: "f-course", account_id: "acct-1", entity: "contact", field_name: "Course", field_type: "select", field_options: { choices: ["Python", "Design"] } },
  { id: "f-city", account_id: "acct-1", entity: "contact", field_name: "City", field_type: "text" },
  { id: "f-other", account_id: "acct-2", entity: "contact", field_name: "Other workspace", field_type: "text" },
];

function setup(node: Record<string, unknown>) {
  h.tables = {
    flows: [FLOW],
    flow_nodes: [
      { flow_id: "flow-1", node_key: "ask", ...node },
      { flow_id: "flow-1", node_key: "done", node_type: "end", config: {} },
    ],
    flow_runs: [
      {
        id: "run-1",
        flow_id: "flow-1",
        account_id: "acct-1",
        user_id: "u-1",
        contact_id: "ct-1",
        conversation_id: "cv-1",
        status: "active",
        current_node_key: "ask",
        transition_seq: 0,
        vars: {},
        reprompt_count: 0,
        started_at: new Date().toISOString(),
        last_advanced_at: new Date().toISOString(),
      },
    ],
    flow_run_events: [],
    messages: [],
    custom_fields: structuredClone(FIELDS),
    contact_custom_values: [],
  };
}

function dispatch(message: ParsedInbound) {
  return dispatchInboundToFlows({
    accountId: "acct-1",
    userId: "u-1",
    contactId: "ct-1",
    conversationId: "cv-1",
    message,
    isFirstInboundMessage: false,
  });
}

const buttons = (saveTo?: string) => ({
  node_type: "send_buttons",
  config: {
    text: "Which course?",
    buttons: [
      { reply_id: "py", title: "Python", next_node_key: "done" },
      { reply_id: "ux", title: "UX", next_node_key: "done" },
    ],
    ...(saveTo ? { save_to_field: saveTo } : {}),
  },
});

const tap = (id: string, title: string): ParsedInbound => ({ kind: "interactive_reply", reply_id: id, reply_title: title, meta_message_id: `m-${id}` });

beforeEach(() => {
  h.tables = {};
});

describe("saving flow answers into lead fields", () => {
  it("stores the tapped button's title", async () => {
    setup(buttons("f-course"));
    await dispatch(tap("py", "Python"));
    expect(h.tables.contact_custom_values).toEqual([
      expect.objectContaining({ contact_id: "ct-1", custom_field_id: "f-course", value: "Python" }),
    ]);
  });

  it("skips an answer that isn't one of the field's options, and the flow carries on", async () => {
    setup(buttons("f-course"));
    const result = await dispatch(tap("ux", "UX"));
    expect(h.tables.contact_custom_values).toEqual([]);
    expect(result).toMatchObject({ consumed: true });
    expect(h.tables.flow_run_events.some((e) => (e.payload as Record<string, unknown>)?.reason === "value_does_not_fit")).toBe(true);
  });

  it("stores a typed answer from an Ask a question step", async () => {
    setup({ node_type: "collect_input", config: { prompt_text: "Your city?", var_key: "city", next_node_key: "done", save_to_field: "f-city" } });
    await dispatch({ kind: "text", text: "  Pune ", meta_message_id: "m-1" });
    expect(h.tables.contact_custom_values).toEqual([
      expect.objectContaining({ custom_field_id: "f-city", value: "Pune" }),
    ]);
  });

  it("never writes a field from another workspace", async () => {
    setup(buttons("f-other"));
    await dispatch(tap("py", "Python"));
    expect(h.tables.contact_custom_values).toEqual([]);
  });

  it("does nothing when the step has no field set", async () => {
    setup(buttons());
    await dispatch(tap("py", "Python"));
    expect(h.tables.contact_custom_values).toEqual([]);
  });

  it("reads the visible title of a button", () => {
    expect(replyTitle(buttons(), "ux")).toBe("UX");
    expect(replyTitle(buttons(), "missing")).toBeNull();
  });
});
