import type { GalleryProgress } from '@saga/shared/types/domain'

/** Only render a position when canonical tracking has an actual row. */
export function formatGalleryProgress(progress: GalleryProgress | undefined): string | null {
  if (!progress) return null
  if (progress.category === 'anime') {
    return progress.totalEpisodes == null || progress.totalEpisodes <= 0 ? `Ep ${progress.currentEpisode}` : `Ep ${progress.currentEpisode}/${progress.totalEpisodes}`
  }
  if (progress.category === 'series') return `S${progress.currentSeason} · E${progress.currentEpisode}`
  if (progress.currentPage != null && (progress.currentPage > 0 || progress.currentChapter == null || progress.currentChapter === 0)) {
    return progress.totalPages == null || progress.totalPages <= 0 ? `p. ${progress.currentPage}` : `p. ${progress.currentPage}/${progress.totalPages}`
  }
  if (progress.currentChapter != null) {
    return progress.totalChapters == null || progress.totalChapters <= 0 ? `Ch. ${progress.currentChapter}` : `Ch. ${progress.currentChapter}/${progress.totalChapters}`
  }
  return null
}