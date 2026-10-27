import { describe, expect, test } from 'bun:test'
import { CreateItemSchema, ExternalIdInputSchema } from './index'

const identity = (source: string, externalId: string, canonicalUrl: string) => CreateItemSchema.safeParse({
  category: 'games', title: 'Selected game', providerIdentity: { source, externalId, canonicalUrl },
})

describe('Steam shared identity contract', () => {
  test('accepts selected Steam game identity and rejects malformed or mismatched IDs', () => {
    expect(identity('steam', '1145360', 'https://store.steampowered.com/app/1145360').success).toBe(true)
    expect(identity('steam', '001', 'https://store.steampowered.com/app/001').success).toBe(false)
    expect(identity('steam', '1145360', 'https://store.steampowered.com/app/1145350').success).toBe(false)
    expect(identity('steam', '1145360', 'https://wrong.invalid/app/1145360').success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Not a game', providerIdentity: { source: 'steam', externalId: '1145360' } }).success).toBe(false)
  })

  test('validates Steam external-ID attachments without affecting existing sources', () => {
    expect(ExternalIdInputSchema.safeParse({ source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' }).success).toBe(true)
    expect(ExternalIdInputSchema.safeParse({ source: 'steam', externalId: '001', canonicalUrl: 'https://store.steampowered.com/app/001' }).success).toBe(false)
    expect(ExternalIdInputSchema.safeParse({ source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145350' }).success).toBe(false)
    expect(ExternalIdInputSchema.safeParse({ source: 'rawg', externalId: '77', canonicalUrl: 'https://selected/77' }).success).toBe(true)
  })

  test('continues accepting existing RAWG game identity', () => {
    expect(identity('rawg', '3498', 'https://rawg.io/games/3498').success).toBe(true)
  })
})
