export interface MentionCandidate {
  user_id: string;
  full_name: string;
}

/** The "@partial" being typed at the end of `text`, or null. */
export function activeMentionQuery(text: string): string | null {
  const m = /(?:^|\s)@([\p{L}\p{N}._-]{0,30})$/u.exec(text);
  return m ? m[1] : null;
}

/** Teammates whose name starts with (or contains) `query`, best first. */
export function matchMembers<T extends MentionCandidate>(members: T[], query: string, selfId?: string | null): T[] {
  const q = query.toLowerCase();
  return members
    .filter((m) => m.user_id !== selfId && m.full_name.trim())
    .map((m) => ({ m, name: m.full_name.toLowerCase() }))
    .filter(({ name }) => !q || name.includes(q))
    .sort((a, b) => Number(!a.name.startsWith(q)) - Number(!b.name.startsWith(q)) || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map(({ m }) => m);
}

/** Replace the "@partial" at the end of `text` with "@Full Name ". */
export function insertMention(text: string, name: string): string {
  return text.replace(/@([\p{L}\p{N}._-]{0,30})$/u, `@${name} `);
}

/** User ids of teammates mentioned as "@Full Name" in `text`. */
export function mentionedUserIds(text: string, members: MentionCandidate[], selfId?: string | null): string[] {
  let rest = text.toLowerCase();
  const ids = new Set<string>();
  // Longest names first so "@Raj Kumar" wins over "@Raj"; a matched
  // mention is blanked out so a shorter name can't match inside it.
  for (const m of [...members].sort((a, b) => b.full_name.length - a.full_name.length)) {
    const name = m.full_name.trim().toLowerCase();
    if (!name) continue;
    const needle = `@${name}`;
    let at = rest.indexOf(needle);
    while (at !== -1) {
      const after = rest.charAt(at + needle.length);
      if (!after || !/[\p{L}\p{N}]/u.test(after)) {
        if (m.user_id !== selfId) ids.add(m.user_id);
        rest = rest.slice(0, at) + ' '.repeat(needle.length) + rest.slice(at + needle.length);
        break;
      }
      at = rest.indexOf(needle, at + 1);
    }
  }
  return [...ids];
}
