import {
  joinTranslationChunks,
  normalizeTranslatedText,
  splitTextForTranslatorQuota,
} from '@/shared/translationText'

export type BuiltInAvailability =
  | 'unavailable'
  | 'downloadable'
  | 'downloading'
  | 'available'
  | 'unknown'

export interface TranslatorDownloadProgressEvent extends Event {
  loaded?: number
}

export interface TranslatorMonitor {
  addEventListener: (
    type: 'downloadprogress',
    listener: (event: TranslatorDownloadProgressEvent) => void,
  ) => void
}

export interface TranslatorCreateOptions {
  sourceLanguage: string
  targetLanguage: string
  monitor?: (monitor: TranslatorMonitor) => void
}

export interface TranslatorInstance {
  ready?: Promise<void>
  translate: (text: string) => Promise<string>
  translateStreaming?: (text: string) => unknown
  destroy?: () => void
  measureInputUsage?: (text: string) => Promise<number>
  inputQuota?: number
}

export interface LanguageDetectorInstance {
  detect: (text: string) => Promise<Array<{ detectedLanguage?: string; confidence?: number }>>
  destroy?: () => void
}

interface TranslatorFactory {
  availability?: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<string>
  create?: (options: TranslatorCreateOptions) => Promise<TranslatorInstance>
  createTranslator?: (options: TranslatorCreateOptions) => Promise<TranslatorInstance>
}

interface LanguageDetectorFactory {
  availability?: (options?: { expectedInputLanguages?: string[] }) => Promise<string>
  create?: (options?: {
    expectedInputLanguages?: string[]
    monitor?: (monitor: TranslatorMonitor) => void
  }) => Promise<LanguageDetectorInstance>
}

interface AiNamespace {
  translator?: TranslatorFactory
  languageDetector?: LanguageDetectorFactory
}

export interface TranslatorAdapter {
  availability?: (options: {
    sourceLanguage: string
    targetLanguage: string
  }) => Promise<BuiltInAvailability>
  create: (options: TranslatorCreateOptions) => Promise<TranslatorInstance>
}

type BuiltInAiScope = typeof globalThis & {
  Translator?: TranslatorFactory
  translation?: TranslatorFactory
  LanguageDetector?: LanguageDetectorFactory
  ai?: AiNamespace
}

export function mapBuiltInAvailability(value: unknown): BuiltInAvailability {
  if (value === 'available' || value === 'readily') return 'available'
  if (value === 'downloadable' || value === 'after-download') return 'downloadable'
  if (value === 'downloading') return 'downloading'
  if (value === 'unavailable' || value === 'no') return 'unavailable'
  return 'unknown'
}

function bindAvailability(
  factory: TranslatorFactory | undefined,
): TranslatorAdapter['availability'] | undefined {
  if (!factory || typeof factory.availability !== 'function') return undefined
  return async (options) => mapBuiltInAvailability(await factory.availability?.(options))
}

export function resolveTranslatorAdapter(
  scope: BuiltInAiScope = globalThis as BuiltInAiScope,
): TranslatorAdapter | null {
  const modern = scope.Translator
  if (modern && typeof modern.create === 'function') {
    return {
      availability: bindAvailability(modern),
      create: modern.create.bind(modern),
    }
  }

  const namespaced = scope.ai?.translator
  if (namespaced && typeof namespaced.create === 'function') {
    return {
      availability: bindAvailability(namespaced),
      create: namespaced.create.bind(namespaced),
    }
  }

  const legacy = scope.translation
  if (legacy && typeof legacy.createTranslator === 'function') {
    return {
      availability: bindAvailability(legacy),
      create: legacy.createTranslator.bind(legacy),
    }
  }
  if (legacy && typeof legacy.create === 'function') {
    return {
      availability: bindAvailability(legacy),
      create: legacy.create.bind(legacy),
    }
  }
  return null
}

export function resolveLanguageDetectorFactory(
  scope: BuiltInAiScope = globalThis as BuiltInAiScope,
): LanguageDetectorFactory | null {
  if (scope.LanguageDetector && typeof scope.LanguageDetector.create === 'function') {
    return scope.LanguageDetector
  }
  if (scope.ai?.languageDetector && typeof scope.ai.languageDetector.create === 'function') {
    return scope.ai.languageDetector
  }
  return null
}

export async function readTranslatorAvailability(
  adapter: {
    availability?: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<string>
  },
  sourceLanguage: string,
  targetLanguage: string,
): Promise<BuiltInAvailability> {
  if (!adapter.availability) return 'unknown'
  try {
    return mapBuiltInAvailability(await adapter.availability({ sourceLanguage, targetLanguage }))
  } catch {
    return 'unknown'
  }
}

export function destroyTranslator(instance: TranslatorInstance | undefined): void {
  try {
    instance?.destroy?.()
  } catch {
    // Destroying an already-released translator must not break the pool.
  }
}

export function evictTranslatorPool(
  pool: Map<string, TranslatorInstance>,
  maxEntries: number,
): void {
  while (pool.size > maxEntries) {
    const oldest = pool.keys().next().value
    if (oldest === undefined) break
    const instance = pool.get(oldest)
    pool.delete(oldest)
    destroyTranslator(instance)
  }
}

export async function translateWithQuota(
  translator: TranslatorInstance,
  text: string,
): Promise<string> {
  const quota = translator.inputQuota
  if (
    typeof quota !== 'number' ||
    !Number.isFinite(quota) ||
    quota <= 0 ||
    typeof translator.measureInputUsage !== 'function'
  ) {
    return normalizeTranslatedText(await translator.translate(text))
  }

  let usage = 0
  try {
    usage = await translator.measureInputUsage(text)
  } catch {
    return normalizeTranslatedText(await translator.translate(text))
  }
  if (usage <= quota) {
    return normalizeTranslatedText(await translator.translate(text))
  }

  let maxChars = Math.max(1, Math.floor(text.length * (quota / usage)))
  if (maxChars >= text.length) {
    maxChars = Math.max(1, Math.floor(text.length / 2))
  }
  const { chunks, joinKinds } = splitTextForTranslatorQuota(text, maxChars)
  const parts: string[] = []
  for (const chunk of chunks) {
    parts.push(normalizeTranslatedText(await translator.translate(chunk)))
  }
  return normalizeTranslatedText(joinTranslationChunks(parts, joinKinds))
}

export { normalizeTranslatedText, splitTextForTranslatorQuota } from '@/shared/translationText'
