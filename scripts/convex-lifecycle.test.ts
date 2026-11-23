import { describe, expect, test } from "bun:test";
import { coverStorageIsReferenced, isCurrentCoverJob, isOldBooksCoverCandidate, recoverCoverState } from "../convex/coverLifecycle";

describe("durable Books cover recovery policy", () => {
  test("expires interrupted custom and provider jobs while retaining valid old artwork", () => {
    for (const kind of ["custom", "provider"] as const) {
      const job = { kind, revision: 8, expiresAt: 50, previousState: "ready" as const };
      expect(isCurrentCoverJob(job, 8, 50)).toBe(false);
      expect(isCurrentCoverJob(job, 7, 20)).toBe(false);
      expect(recoverCoverState({ mode: kind === "custom" ? "custom" : "provider", state: "loading", job, hasCustom: kind === "custom", hasLegacy: false, hasProvider: kind === "provider" })).toBe("ready");
    }
  });

  test("late completions are rejected after lease expiry or revision supersession", () => {
    const lease = { kind: "provider" as const, revision: 12, expiresAt: 100 };
    expect(isCurrentCoverJob(lease, 12, 99)).toBe(true);
    expect(isCurrentCoverJob(lease, 12, 100)).toBe(false);
    expect(isCurrentCoverJob(lease, 13, 99)).toBe(false);
  });

  test("an interrupted first provider load recovers to a retryable failure", () => {
    for (const previousState of ["none", "absent", "failed", undefined] as const) {
      const job = { kind: "provider" as const, revision: 3, expiresAt: 100, previousMode: undefined, previousState, coverId: "123" };
      expect(recoverCoverState({ mode: "provider", state: "loading", job, hasCustom: false, hasLegacy: false, hasProvider: false })).toBe("failed");
    }
    expect(recoverCoverState({ mode: "provider", state: "absent", job: { kind: "provider", revision: 3, expiresAt: 100, previousState: "none" }, hasCustom: false, hasLegacy: false, hasProvider: false })).toBe("absent");
    expect(recoverCoverState({ mode: "removed", state: "loading", job: { kind: "provider", revision: 3, expiresAt: 100, coverId: "123" }, hasCustom: false, hasLegacy: false, hasProvider: false })).toBe("none");
    expect(recoverCoverState({ mode: "custom", state: "loading", job: { kind: "provider", revision: 3, expiresAt: 100, coverId: "123" }, hasCustom: true, hasLegacy: false, hasProvider: false })).toBe("ready");
    expect(recoverCoverState({ mode: "provider", state: "loading", job: { kind: "provider", revision: 3, expiresAt: 100, coverId: "123" }, hasCustom: false, hasLegacy: false, hasProvider: true })).toBe("ready");
  });

  test("restore failure recovers the prior custom, legacy, or empty display state", () => {
    const job = { kind: "restore" as const, revision: 4, expiresAt: 100, previousMode: "custom" as const, previousState: "ready" as const };
    expect(recoverCoverState({ mode: "custom", state: "loading", job, hasCustom: true, hasLegacy: false, hasProvider: false })).toBe("ready");
    expect(recoverCoverState({ mode: undefined, state: "loading", job: { ...job, previousMode: undefined }, hasCustom: false, hasLegacy: true, hasProvider: false })).toBe("ready");
    expect(recoverCoverState({ mode: "provider", state: "loading", job: { ...job, previousState: "failed" }, hasCustom: false, hasLegacy: false, hasProvider: false })).toBe("failed");
  });

  test("orphan eligibility is age/type/size bounded and every legacy/custom/provider reference protects storage", () => {
    const now = 10_000_000;
    const age = 3_600_000;
    const oldJpeg = { _creationTime: now - age, contentType: "image/jpeg", size: 20_000 };
    expect(isOldBooksCoverCandidate(oldJpeg, now, age)).toBe(true);
    expect(isOldBooksCoverCandidate({ ...oldJpeg, _creationTime: now - age + 1 }, now, age)).toBe(false);
    expect(isOldBooksCoverCandidate({ ...oldJpeg, contentType: "application/octet-stream" }, now, age)).toBe(false);
    expect(isOldBooksCoverCandidate({ ...oldJpeg, size: 700 * 1024 + 1 }, now, age)).toBe(false);
    const books = [
      { coverStorageId: "legacy" },
      { customCover: { detailId: "custom-detail", galleryId: "custom-gallery" } },
      { providerCover: { detailId: "provider-detail", galleryId: "provider-gallery" } },
      { providerCover: { detailId: "other-book", galleryId: "other-gallery" } },
    ];
    for (const id of ["legacy", "custom-detail", "custom-gallery", "provider-detail", "provider-gallery", "other-book", "other-gallery"]) {
      expect(coverStorageIsReferenced(id, books)).toBe(true);
    }
    expect(coverStorageIsReferenced("orphan", books)).toBe(false);
  });
});
