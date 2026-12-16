import { describe, expect, it } from "vitest";
import {
  countAlertsByMint,
  median,
  summarizeResolvedPosts,
  type ResolvedPost,
} from "../scripts/measure-mentions.js";

const MINT_A = "11111111111111111111111111111112";
const MINT_B = "11111111111111111111111111111113";

function post(overrides: Partial<ResolvedPost> = {}): ResolvedPost {
  return {
    postId: "1",
    mint: MINT_A,
    createdAtMs: Date.parse("2026-12-15T20:00:00Z"),
    createdAt: "2026-12-15T20:00:00Z",
    authorId: "author-1",
    authorHandle: "alice",
    authorFollowers: 100,
    likeCount: 5,
    sourceDir: "dir-a",
    ...overrides,
  };
}

describe("measure-mentions pure helpers (deterministic, offline)", () => {
  it("median: odd, even and empty inputs", () => {
    expect(median([30, 10, 20])).toBe(20);
    expect(median([10, 20])).toBe(15);
    expect(median([])).toBeNull();
    expect(median([7])).toBe(7);
  });

  it("countAlertsByMint joins on exact mint strings only", () => {
    const counts = countAlertsByMint([
      { mints: [MINT_A] },
      { mints: [MINT_A, MINT_B] },
      { mints: [] },
      { mints: [` ${MINT_A}`] },
      { mints: [42, null, ""] },
      {},
    ]);
    expect(counts.get(MINT_A)).toBe(2);
    expect(counts.get(MINT_B)).toBe(1);
    expect(counts.get(` ${MINT_A}`)).toBe(1);
    expect(counts.size).toBe(3);
  });

  it("summarizeResolvedPosts computes per-mint descriptives and dedupes post+mint", () => {
    const t0 = Date.parse("2026-12-15T20:00:00Z");
    const posts: ResolvedPost[] = [
      post({ postId: "1", createdAtMs: t0, likeCount: 10, authorFollowers: 100, authorId: "a" }),
      post({ postId: "2", createdAtMs: t0 + 60_000, likeCount: 20, authorFollowers: 300, authorId: "b" }),
      post({ postId: "3", createdAtMs: t0 + 240_000, likeCount: 60, authorFollowers: null, authorId: "a" }),
      // duplicate occurrence of the same post+mint must collapse
      post({ postId: "1", createdAtMs: t0, likeCount: 999, authorFollowers: 999, authorId: "a" }),
      post({ postId: "9", mint: MINT_B, createdAtMs: null, likeCount: 3, authorFollowers: null, authorId: "c" }),
    ];
    const alertCounts = new Map([
      [MINT_A, 7],
      [MINT_B, 0],
    ]);
    const stats = summarizeResolvedPosts(posts, alertCounts);
    expect(stats.map((s) => s.mint)).toEqual([MINT_A, MINT_B]);

    const a = stats[0]!;
    expect(a.posts).toBe(3);
    expect(a.uniqueAuthors).toBe(2);
    expect(a.postsWithCreatedAt).toBe(3);
    expect(a.firstCreatedAt).toBe(new Date(t0).toISOString());
    expect(a.lastCreatedAt).toBe(new Date(t0 + 240_000).toISOString());
    expect(a.spanSeconds).toBe(240);
    expect(a.totalLikes).toBe(90);
    expect(a.medianLikes).toBe(20);
    expect(a.postsWithFollowers).toBe(2);
    expect(a.medianAuthorFollowers).toBe(200);
    // gaps are 60s and 180s -> median 120s
    expect(a.medianInterPostSeconds).toBe(120);
    expect(a.alertRowsLinked).toBe(7);

    const b = stats[1]!;
    expect(b.posts).toBe(1);
    expect(b.medianInterPostSeconds).toBeNull();
    expect(b.medianAuthorFollowers).toBeNull();
    expect(b.firstCreatedAt).toBeNull();
    expect(b.alertRowsLinked).toBe(0);

    // without an alert map the join field stays null rather than fabricating zero
    expect(summarizeResolvedPosts(posts)[0]!.alertRowsLinked).toBeNull();
  });
});
