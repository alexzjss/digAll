import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logEvent, logOriginalClick, saveRating, session } from "../src/signals";
import type { Item } from "../src/types";

const item: Item = {
  item_id: 42,
  url: "https://example.com/article",
  source: "example",
  kind: "news",
  title: "Notícia",
  summary: null,
  author: null,
  published_at: null,
  image_url: null,
};

function clientWith(query: ReturnType<typeof vi.fn>) {
  return {
    from: vi.fn(() => ({
      delete: vi.fn(() => ({ match: query })),
      upsert: query,
      insert: query,
    })),
  } as unknown as SupabaseClient;
}

describe("learning signals", () => {
  beforeEach(() => {
    session.likes.clear();
    session.dislikes.clear();
  });

  it("stores a rating and updates the current ranking-session feedback", async () => {
    const query = vi.fn().mockResolvedValue({ error: null });
    const client = clientWith(query);

    await expect(saveRating(client, "user", item, 1)).resolves.toBe(true);

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user", item_id: 42, rating: 1 }),
    );
    expect(session.likes.has(42)).toBe(true);
    expect(session.dislikes.has(42)).toBe(false);
  });

  it("deletes a cleared rating and removes it from both session sets", async () => {
    session.likes.add(42);
    session.dislikes.add(42);
    const query = vi.fn().mockResolvedValue({ error: null });
    const client = clientWith(query);

    await saveRating(client, "user", item, null);

    expect(query).toHaveBeenCalledWith({ user_id: "user", item_id: 42 });
    expect(session.likes.has(42)).toBe(false);
    expect(session.dislikes.has(42)).toBe(false);
  });

  it("restores the prior ranking-session feedback when a rating write fails", async () => {
    session.dislikes.add(42);
    const query = vi.fn().mockResolvedValue({ error: { message: "offline" } });
    const client = clientWith(query);

    await expect(saveRating(client, "user", item, 1)).resolves.toBe(false);

    expect(session.likes.has(42)).toBe(false);
    expect(session.dislikes.has(42)).toBe(true);
  });

  it("writes view and original-click events through the shared client", () => {
    const query = vi.fn().mockResolvedValue({ error: null });
    const client = clientWith(query);

    logEvent(client, "user", 42, "view", 3);
    logOriginalClick(client, "user", item);

    expect(query).toHaveBeenNthCalledWith(1, { user_id: "user", item_id: 42, kind: "view", value: 3 });
    expect(query).toHaveBeenNthCalledWith(2, { user_id: "user", item_id: 42, kind: "click", value: 1 });
  });
});
