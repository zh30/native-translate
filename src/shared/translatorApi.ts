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
  availability?: () => Promise<string>
  create?: (options?: {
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
    return translator.translate(text)
  }

  let usage = 0
  try {
    usage = await translator.measureInputUsage(text)
  } catch {
    return translator.translate(text)
  }
  if (usage <= quota) return translator.translate(text)

  const chunks = splitTextByLength(text, Math.max(1, Math.floor(text.length * (quota / usage))))
  const parts: string[] = []
  for (const chunk of chunks) {
    parts.push(await translator.translate(chunk))
  }
  return parts.join('')
}

function splitTextByLength(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text]
  const chunks: string[] = []
  let remaining = text
  while (remaining.length > maxChars) {
    let cut = remaining.lastIndexOf('\n', maxChars)
    if (cut < maxChars * 0.5) cut = remaining.lastIndexOf(' ', maxChars)
    if (cut < maxChars * 0.5) cut = maxChars
    chunks.push(remaining.slice(0, cut))
    remaining = remaining.slice(cut)
  }
  if (remaining) chunks.push(remaining)
  return chunks
}
