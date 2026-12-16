import { describe, expect, it } from "vitest";
import {
  buildGetXApiBatchDetailUrl,
  buildGetXApiSearchUrl,
  parseGetXApiBatchDetail,
  parseGetXApiPage,
  summarizeGetXApiPage,
} from "../src/adapters/getxapi.js";

describe("getxapi adapter", () => {
  it("builds advanced_search URL with Latest default and optional cursor", () => {
    expect(buildGetXApiSearchUrl("mint123 -is:retweet")).toBe(
      "https://api.getxapi.com/twitter/tweet/advanced_search?q=mint123+-is%3Aretweet&product=Latest",
    );
    expect(buildGetXApiSearchUrl("mint123", { product: "Top", cursor: "cur_1" })).toContain(
      "product=Top&cursor=cur_1",
    );
  });

  it("parses tweets and counts unique authors before cutoff", () => {
    const page = parseGetXApiPage({
      tweet_count: 3,
      has_more: true,
      next_cursor: "abc",
      tweets: [
        {
          id: "1",
          text: "first",
          createdAt: "Thu Nov 12 22:20:00 +0000 2026",
          likeCount: 5,
          author: { id: "u1", userName: "alice", followers: 100 },
        },
        {
          id: "2",
          text: "second by same author",
          createdAt: "Thu Nov 12 22:21:00 +0000 2026",
          author: { id: "u1", userName: "alice", followers: 100 },
        },
        {
          id: "3",
          text: "after alert",
          createdAt: "Thu Nov 12 22:30:00 +0000 2026",
          author: { id: "u2", userName: "bob", followers: 50 },
        },
      ],
    });
    expect(page.tweets).toHaveLength(3);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("abc");

    const cutoff = Date.parse("2026-11-12T22:25:00Z");
    expect(summarizeGetXApiPage(page, cutoff)).toEqual({
      totalReturned: 3,
      beforeCutoff: 2,
      uniqueAuthorsBeforeCutoff: 1,
      hasMore: true,
    });
  });

  it("builds a batch detail URL and rejects non-numeric or oversized id sets", () => {
    expect(buildGetXApiBatchDetailUrl(["2132869082420592973", "2132869082420592973", "2132861404055212316"])).toBe(
      "https://api.getxapi.com/twitter/tweet/batch_detail?tweet_ids=2132869082420592973%2C2132861404055212316",
    );
    expect(() => buildGetXApiBatchDetailUrl([])).toThrow(/count/);
    expect(() => buildGetXApiBatchDetailUrl(Array.from({ length: 101 }, (_, i) => String(i + 1)))).toThrow(/count/);
    expect(() => buildGetXApiBatchDetailUrl(["abc"])).toThrow(/id/);
  });

  it("parses batch detail posts and reports missing ids separately", () => {
    const parsed = parseGetXApiBatchDetail({
      status: "success",
      data: {
        tweets: [
          {
            id: "2019264360682778716",
            text: "hello $MEME",
            createdAt: "Thu Feb 05 04:18:34 +0000 2026",
            likeCount: 12,
            replyCount: 1,
            retweetCount: 2,
            quoteCount: 0,
            conversationId: "2019199325365227607",
            inReplyToId: "2019199325365227607",
            author: { id: "44196397", userName: "alice" },
            quoted_tweet: null,
          },
          { id: "not-numeric", text: "dropped" },
        ],
        not_found: ["1999999999999999999", 42],
      },
    });
    expect(parsed.notFound).toEqual(["1999999999999999999"]);
    expect(parsed.posts).toHaveLength(1);
    expect(parsed.posts[0]).toMatchObject({
      id: "2019264360682778716",
      authorId: "44196397",
      authorHandle: "alice",
      conversationId: "2019199325365227607",
      inReplyToId: "2019199325365227607",
      quotedId: null,
      likeCount: 12,
      text: "hello $MEME",
    });
    expect(parsed.posts[0]!.createdAtMs).toBe(Date.parse("2026-02-05T04:18:34Z"));
  });
});
