type GameMetadata = Record<string, unknown> | null

export function GameSummary({ details }: { details: GameMetadata }) {
  const description = typeof details?.description === 'string' ? details.description.trim() : ''
  const descriptionChecked = details?.descriptionChecked === true

  if (description) {
    return (
      <section className="space-y-2" aria-label="Game summary">
        <h2 className="cmd-detail-section-label">Summary</h2>
        <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-foreground">{description}</p>
      </section>
    )
  }

  if (descriptionChecked) {
    return (
      <section className="space-y-2" aria-label="Game summary">
        <h2 className="cmd-detail-section-label">Summary</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">Summary not available</p>
      </section>
    )
  }

  return null
}
