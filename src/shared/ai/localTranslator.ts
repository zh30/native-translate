import type { TranslateFn } from '@/shared/ai/types'
import type { LanguageCode } from '@/shared/languages'
import {
  evictTranslatorPool,
  readTranslatorAvailability,
  resolveTranslatorAdapter,
  type TranslatorInstance,
  translateWithQuota,
} from '@/shared/translatorApi'

const MAX_TRANSLATOR_CACHE_ENTRIES = 8
const cache = new Map<string, TranslatorInstance>()
const pending = new Map<string, Promise<TranslatorInstance | null>>()

async function createTranslator(
  sourceLanguage: string,
  targetLanguage: string,
): Promise<TranslatorInstance | null> {
  const key = `${sourceLanguage}->${targetLanguage}`
  const existing = cache.get(key)
  if (existing) {
    cache.delete(key)
    cache.set(key, existing)
    return existing
  }
  const inFlight = pending.get(key)
  if (inFlight) return inFlight

  const creation = (async () => {
    const adapter = resolveTranslatorAdapter()
    if (!adapter) return null
    const availability = await readTranslatorAvailability(adapter, sourceLanguage, targetLanguage)
    if (availability === 'unavailable') return null
    const instance = await adapter.create({ sourceLanguage, targetLanguage })
    if (instance.ready) {
      try {
        await instance.ready
      } catch {
        // translate() will surface the real error
      }
    }
    cache.set(key, instance)
    evictTranslatorPool(cache, MAX_TRANSLATOR_CACHE_ENTRIES)
    return instance
  })()

  pending.set(key, creation)
  try {
    return await creation
  } finally {
    if (pending.get(key) === creation) pending.delete(key)
  }
}

export const translateWithLocalTranslator: TranslateFn = async (
  text,
  sourceLanguage,
  targetLanguage,
) => {
  if (!text.trim()) return text
  if (sourceLanguage === targetLanguage) return text
  const translator = await createTranslator(sourceLanguage, targetLanguage as LanguageCode)
  if (!translator) return text
  return translateWithQuota(translator, text)
}
