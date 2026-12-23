import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import {
  applyInboxFilter,
  pinnedFirst,
  isAwaitingReply,
  isWindowClosing,
  parseInboxFilter,
} from "./inbox-filters";

const NOW = Date.parse("2026-10-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function conv(id: string, patch: Partial<Conversation> = {}): Conversation {
  return {
    id,
    user_id: "u",
    contact_id: `c-${id}`,
    status: "open",
    unread_count: 0,
    created_at: ago(2000),
    updated_at: ago(1),
    ...patch,
  };
}

describe("parseInboxFilter", () => {
  it("accepts every known filter and falls back to all", () => {
    expect(parseInboxFilter("waiting")).toBe("waiting");
    expect(parseInboxFilter("expiring")).toBe("expiring");
    expect(parseInboxFilter("bogus")).toBe("all");
    expect(parseInboxFilter(null)).toBe("all");
  });
});

describe("isAwaitingReply", () => {
  it("is true when the customer spoke last", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(10) }))).toBe(true);
    expect(isAwaitingReply(conv("b", { last_inbound_at: ago(10), last_reply_at: ago(20) }))).toBe(true);
  });

  it("is false once someone replied, or the chat is closed", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(20), last_reply_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("b", { status: "closed", last_inbound_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("c"))).toBe(false);
  });

  it("does not use unread_count, which resets when anyone opens the chat", () => {
    expect(isAwaitingReply(conv("a", { unread_count: 3 }))).toBe(false);
    expect(isAwaitingReply(conv("b", { unread_count: 0, last_inbound_at: ago(5) }))).toBe(true);
  });
});

describe("isWindowClosing", () => {
  it("flags waiting chats whose 24 h window ends within 2 h", () => {
    expect(isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60) }), NOW)).toBe(true);
    expect(isWindowClosing(conv("b", { last_inbound_at: ago(20 * 60) }), NOW)).toBe(false);
    expect(isWindowClosing(conv("c", { last_inbound_at: ago(25 * 60) }), NOW)).toBe(false);
  });

  it("ignores chats that already got a reply", () => {
    expect(
      isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60), last_reply_at: ago(60) }), NOW),
    ).toBe(false);
  });
});

describe("applyInboxFilter", () => {
  const list = [
    conv("recent", { last_inbound_at: ago(5) }),
    conv("old", { last_inbound_at: ago(90), assigned_agent_id: "agent-1" }),
    conv("answered", { last_inbound_at: ago(60), last_reply_at: ago(30) }),
    conv("pending", { status: "pending", assigned_agent_id: "agent-1" }),
    conv("unread", { unread_count: 2, assigned_agent_id: "agent-1" }),
  ];

  it("lists waiting chats oldest first", () => {
    expect(applyInboxFilter(list, "waiting", NOW).map((c) => c.id)).toEqual(["old", "recent"]);
  });

  it("lists open chats nobody is assigned to", () => {
    expect(applyInboxFilter(list, "unassigned", NOW).map((c) => c.id)).toEqual(["recent", "answered"]);
  });

  it("keeps the existing unread and status filters", () => {
    expect(applyInboxFilter(list, "unread", NOW).map((c) => c.id)).toEqual(["unread"]);
    expect(applyInboxFilter(list, "pending", NOW).map((c) => c.id)).toEqual(["pending"]);
    expect(applyInboxFilter(list, "all", NOW)).toBe(list);
  });

  it("does not reorder the caller's array", () => {
    const before = list.map((c) => c.id);
    applyInboxFilter(list, "waiting", NOW);
    expect(list.map((c) => c.id)).toEqual(before);
  });
});

describe('viewer filters', () => {
  const base = { unread_count: 0, status: 'open' } as const
  const convs = [
    { ...base, id: 'a', assigned_agent_id: 'me' },
    { ...base, id: 'b', assigned_agent_id: 'other' },
    { ...base, id: 'c', assigned_agent_id: 'me', status: 'closed' },
    { ...base, id: 'd', assigned_agent_id: null },
  ] as unknown as Conversation[]

  it('mine shows open chats assigned to me', () => {
    expect(applyInboxFilter(convs, 'mine', 0, { userId: 'me' }).map((c) => c.id)).toEqual(['a'])
    expect(applyInboxFilter(convs, 'mine', 0, {})).toEqual([])
  })

  it('pinned and mentions use the viewer sets', () => {
    expect(applyInboxFilter(convs, 'pinned', 0, { pinnedIds: new Set(['d', 'b']) }).map((c) => c.id)).toEqual(['b', 'd'])
    expect(applyInboxFilter(convs, 'mentions', 0, { mentionedIds: new Set(['c']) }).map((c) => c.id)).toEqual(['c'])
    expect(applyInboxFilter(convs, 'pinned', 0)).toEqual([])
  })

  it('pinnedFirst floats pins and keeps order', () => {
    expect(pinnedFirst(convs, new Set(['c', 'b'])).map((c) => c.id)).toEqual(['b', 'c', 'a', 'd'])
    expect(pinnedFirst(convs, new Set())).toBe(convs)
  })

  it('parses the new filters from the URL', () => {
    expect(parseInboxFilter('mine')).toBe('mine')
    expect(parseInboxFilter('mentions')).toBe('mentions')
  })
})
