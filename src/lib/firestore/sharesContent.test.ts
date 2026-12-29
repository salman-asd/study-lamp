import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contentMatches, type ShareContent } from "./shares";
import type { ShareRecord } from "@/types";

function reorderKeys<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).reverse()) as T;
}

const share: ShareRecord = {
  id: "token-abc",
  ownerUid: "owner-1",
  ownerName: "Owner",
  entityType: "playlist",
  entityId: "playlist-1",
  playlistId: "playlist-1",
  linkEnabled: false,
  linkExpiresAt: null,
  peopleCount: 0,
  title: "Physics",
  description: "Term 1",
  thumbnailUrl: null,
  categoryName: "Science",
  videoUrl: null,
  platform: null,
  videos: [
    {
      id: "video-1",
      title: "Lesson 1",
      videoUrl: "https://example.com/1",
      thumbnailUrl: "https://example.com/1.jpg",
      durationSeconds: 120,
      platform: "youtube",
      categoryName: "Science",
    },
  ],
  createdAt: null,
  updatedAt: null,
};

const content: ShareContent = {
  title: "Physics",
  description: "Term 1",
  thumbnailUrl: null,
  categoryName: "Science",
  videoUrl: null,
  platform: null,
  videos: [
    {
      id: "video-1",
      title: "Lesson 1",
      videoUrl: "https://example.com/1",
      thumbnailUrl: "https://example.com/1.jpg",
      durationSeconds: 120,
      platform: "youtube",
      categoryName: "Science",
    },
  ],
};

describe("contentMatches", () => {
  it("ignores object key order at the top level and inside video snapshots", () => {
    const reorderedShare = {
      ...share,
      videos: [reorderKeys(share.videos![0])],
    };
    const reorderedContent: ShareContent = {
      ...reorderKeys(content),
      videos: [reorderKeys(content.videos![0])],
    };

    assert.equal(contentMatches(reorderedShare, reorderedContent), true);
  });

  it("still detects changed content", () => {
    assert.equal(
      contentMatches(share, { ...content, title: "Chemistry" }),
      false,
    );
    assert.equal(
      contentMatches(share, {
        ...content,
        videos: [{ ...content.videos![0], durationSeconds: 121 }],
      }),
      false,
    );
  });

  it("treats missing optional fields as null", () => {
    const withUndefined: ShareContent = { ...content, description: undefined };
    assert.equal(contentMatches(share, withUndefined), false);
    assert.equal(
      contentMatches({ ...share, description: null }, { ...content, description: null }),
      true,
    );
  });
});
