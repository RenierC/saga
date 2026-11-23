export type CoverMode = "provider" | "custom" | "removed" | undefined;
export type CoverState = "none" | "loading" | "failed" | "absent" | "ready" | "custom_loading" | "custom_failed" | undefined;
export type CoverJob = {
  kind: "custom" | "provider" | "restore";
  revision: number;
  expiresAt: number;
  previousMode?: CoverMode;
  previousState?: CoverState;
  coverId?: string;
};
export type CoverReferences = {
  coverStorageId?: string;
  customCover?: { detailId: string; galleryId: string };
  providerCover?: { detailId: string; galleryId: string };
};
export type StorageCandidate = { _creationTime: number; contentType?: string; size?: number };

export function isCurrentCoverJob(job: CoverJob | undefined, revision: number, now: number) {
  return Boolean(job && job.revision === revision && job.expiresAt > now);
}

export function recoverCoverState(input: {
  mode: CoverMode;
  state: CoverState;
  job?: CoverJob;
  hasCustom: boolean;
  hasLegacy: boolean;
  hasProvider: boolean;
}): CoverState {
  if (input.mode === "removed") return "none";
  if (input.hasCustom || input.hasLegacy || input.hasProvider) return "ready";
  // A selected provider asset was actually being fetched. Its interrupted lease
  // must become retryable even when the pre-fetch state was `none` or absent.
  if ((input.job?.kind === "provider" || input.job?.kind === "restore") && input.job.coverId) return "failed";
  if (input.state === "absent") return "absent";
  const previous = input.job?.previousState ?? input.state;
  if (previous === "loading" || previous === "custom_loading") return "failed";
  return previous ?? "none";
}

export function coverStorageIsReferenced(storageId: string, books: CoverReferences[]) {
  return books.some(book => book.coverStorageId === storageId || book.customCover?.detailId === storageId ||
    book.customCover?.galleryId === storageId || book.providerCover?.detailId === storageId || book.providerCover?.galleryId === storageId);
}

export function isOldBooksCoverCandidate(file: StorageCandidate, now: number, minAgeMs: number) {
  return file.contentType === "image/jpeg" && typeof file.size === "number" && file.size > 0 && file.size <= 700 * 1024 &&
    file._creationTime <= now - minAgeMs;
}
