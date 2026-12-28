/**
 * Lightweight post-processing for on-device Translator output (privacy-safe, no cloud).
 */
export function normalizeTranslatedText(text: string): string {
  if (!text) return text
  let out = text.replace(/\u00A0/g, ' ')
  out = out.replace(/[^\S\n]+/g, ' ')
  out = out.replace(/\s+([，。！？；：、」』】）])/g, '$1')
  out = out.replace(/([，。！？；：、])\s+/g, '$1')
  out = out.replace(/([「『【（])\s+/g, '$1')
  out = out.replace(/([.!?])(\s+)\n/g, '$1\n')
  return out.trimEnd()
}

const SENTENCE_END_RE = /([.!?…]+["')\]]*)(?=\s|$)/g
const CJK_CLAUSE_RE = /([，；])(?=\s*|$)/g

export type ChunkJoinKind = 'none' | 'space'

/**
 * Split long text for Translator inputQuota without cutting mid-word when possible.
 */
export interface TranslatorQuotaSplit {
  chunks: string[]
  joinKinds: ChunkJoinKind[]
}

export function splitTextForTranslatorQuota(text: string, maxChars: number): TranslatorQuotaSplit {
  if (text.length <= maxChars) return { chunks: [text], joinKinds: [] }
  if (maxChars < 8) {
    const chunks = splitTextByHardLimit(text, maxChars)
    return {
      chunks,
      joinKinds: Array.from({ length: Math.max(0, chunks.length - 1) }, () => 'none' as const),
    }
  }

  const chunks: string[] = []
  const joinKinds: ChunkJoinKind[] = []
  let remaining = text

  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars + 1)
    const { cut, joinKind } = findBestCut(window, maxChars)
    chunks.push(remaining.slice(0, cut))
    joinKinds.push(joinKind)
    remaining = remaining.slice(cut)
  }
  if (remaining) chunks.push(remaining)
  return { chunks, joinKinds }
}

export function joinTranslationChunks(chunks: string[], kinds: ChunkJoinKind[]): string {
  if (chunks.length === 0) return ''
  if (chunks.length === 1) return chunks[0]
  let out = chunks[0]
  for (let i = 1; i < chunks.length; i += 1) {
    const kind = kinds[i - 1] ?? 'none'
    if (
      kind === 'space' &&
      out &&
      chunks[i] &&
      !endsWithWhitespace(out) &&
      !startsWithWhitespace(chunks[i])
    ) {
      out += ` ${chunks[i]}`
    } else {
      out += chunks[i]
    }
  }
  return out
}

function findBestCut(window: string, maxChars: number): { cut: number; joinKind: ChunkJoinKind } {
  const minCut = Math.floor(maxChars * 0.45)
  const candidates: Array<{ index: number; priority: number; joinKind: ChunkJoinKind }> = []

  const pushMatches = (re: RegExp, priority: number) => {
    re.lastIndex = 0
    let match = re.exec(window)
    while (match !== null) {
      const end = match.index + match[0].length
      if (end >= minCut && end <= maxChars) {
        candidates.push({ index: end, priority, joinKind: 'none' })
      }
      match = re.exec(window)
    }
  }

  pushMatches(/\n{2,}/g, 5)
  pushMatches(SENTENCE_END_RE, 4)
  pushMatches(CJK_CLAUSE_RE, 3)
  const lineBreak = window.lastIndexOf('\n', maxChars)
  if (lineBreak >= minCut) {
    candidates.push({ index: lineBreak + 1, priority: 2, joinKind: 'none' })
  }
  const spaceBreak = window.lastIndexOf(' ', maxChars)
  if (spaceBreak >= minCut) {
    candidates.push({ index: spaceBreak + 1, priority: 1, joinKind: 'space' })
  }

  if (candidates.length === 0) return { cut: maxChars, joinKind: 'none' }
  candidates.sort((a, b) => b.priority - a.priority || b.index - a.index)
  return { cut: candidates[0].index, joinKind: candidates[0].joinKind }
}

function splitTextByHardLimit(text: string, maxChars: number): string[] {
  const chunks: string[] = []
  let remaining = text
  while (remaining.length > maxChars) {
    chunks.push(remaining.slice(0, maxChars))
    remaining = remaining.slice(maxChars)
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

function endsWithWhitespace(value: string): boolean {
  return /[\s\u00A0]$/.test(value)
}

function startsWithWhitespace(value: string): boolean {
  return /^[\s\u00A0]/.test(value)
}

export function chunkJoinKindForCut(original: string, cutIndex: number): ChunkJoinKind {
  if (cutIndex <= 0 || cutIndex >= original.length) return 'none'
  const left = original[cutIndex - 1]
  const right = original[cutIndex]
  if (left === ' ' || right === ' ') return 'none'
  if (/[a-zA-Z0-9]/.test(left) && /[a-zA-Z0-9]/.test(right)) return 'space'
  return 'none'
}
