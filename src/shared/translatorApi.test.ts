import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  evictTranslatorPool,
  mapBuiltInAvailability,
  resolveLanguageDetectorFactory,
  resolveTranslatorAdapter,
  translateWithQuota,
} from '@/shared/translatorApi'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveTranslatorAdapter', () => {
  it('prefers the global Translator.create API', async () => {
    const create = vi.fn(async () => ({ translate: async (text: string) => text }))
    const createTranslator = vi.fn()
    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'available'),
      create,
    })
    vi.stubGlobal('translation', { createTranslator })

    const adapter = resolveTranslatorAdapter()
    expect(adapter).not.toBeNull()
    await adapter?.create({ sourceLanguage: 'en', targetLanguage: 'fr' })
    expect(create).toHaveBeenCalled()
    expect(createTranslator).not.toHaveBeenCalled()
    expect(await adapter?.availability?.({ sourceLanguage: 'en', targetLanguage: 'fr' })).toBe(
      'available',
    )
  })

  it('falls back to window.ai.translator and translation.createTranslator', async () => {
    vi.stubGlobal('Translator', undefined)
    const namespacedCreate = vi.fn(async () => ({ translate: async (text: string) => text }))
    vi.stubGlobal('ai', { translator: { create: namespacedCreate } })
    expect(resolveTranslatorAdapter()).not.toBeNull()
    await resolveTranslatorAdapter()?.create({ sourceLanguage: 'en', targetLanguage: 'de' })
    expect(namespacedCreate).toHaveBeenCalled()

    vi.stubGlobal('ai', undefined)
    const createTranslator = vi.fn(async () => ({ translate: async (text: string) => text }))
    vi.stubGlobal('translation', { createTranslator })
    await resolveTranslatorAdapter()?.create({ sourceLanguage: 'es', targetLanguage: 'en' })
    expect(createTranslator).toHaveBeenCalled()
  })
})

describe('resolveLanguageDetectorFactory', () => {
  it('falls back to window.ai.languageDetector', () => {
    vi.stubGlobal('LanguageDetector', undefined)
    const create = vi.fn()
    vi.stubGlobal('ai', { languageDetector: { create } })
    expect(resolveLanguageDetectorFactory()?.create).toBe(create)
  })
})

describe('availability mapping and pool eviction', () => {
  it('maps legacy availability tokens', () => {
    expect(mapBuiltInAvailability('readily')).toBe('available')
    expect(mapBuiltInAvailability('after-download')).toBe('downloadable')
    expect(mapBuiltInAvailability('no')).toBe('unavailable')
  })

  it('destroys translators when the pool exceeds its limit', () => {
    const destroy = vi.fn()
    const pool = new Map([
      ['en->fr', { translate: async (text: string) => text, destroy }],
      ['en->de', { translate: async (text: string) => text }],
    ])
    evictTranslatorPool(pool, 1)
    expect(pool.size).toBe(1)
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(pool.has('en->de')).toBe(true)
  })
})

describe('translateWithQuota', () => {
  it('chunks text that exceeds inputQuota', async () => {
    const translate = vi.fn(async (text: string) => `T:${text}`)
    const result = await translateWithQuota(
      {
        translate,
        inputQuota: 4,
        measureInputUsage: async (text) => text.length,
      },
      'abcdefgh',
    )
    expect(translate.mock.calls.length).toBeGreaterThan(1)
    expect(result.startsWith('T:')).toBe(true)
    expect(result.split('T:').join('')).toBe('abcdefgh')
  })
})
