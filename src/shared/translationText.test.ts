import { describe, expect, it } from 'vitest'
import {
  chunkJoinKindForCut,
  joinTranslationChunks,
  normalizeTranslatedText,
  splitTextForTranslatorQuota,
} from '@/shared/translationText'

describe('normalizeTranslatedText', () => {
  it('trims redundant spaces around CJK punctuation', () => {
    expect(normalizeTranslatedText('你好 ， 世界 。')).toBe('你好，世界。')
  })

  it('collapses internal spaces but keeps newlines', () => {
    expect(normalizeTranslatedText('a   b\nc  d')).toBe('a b\nc d')
  })
})

describe('splitTextForTranslatorQuota', () => {
  it('prefers sentence boundaries over hard cuts', () => {
    const text = 'Hello world. Next sentence here. And more text.'
    const { chunks } = splitTextForTranslatorQuota(text, 22)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).toBe(text)
    expect(chunks[0]).toMatch(/\.$/)
  })

  it('falls back to hard limit for very small quotas', () => {
    const text = 'abcdefghij'
    expect(splitTextForTranslatorQuota(text, 4).chunks).toEqual(['abcd', 'efgh', 'ij'])
  })
})

describe('joinTranslationChunks', () => {
  it('inserts spaces between latin word fragments', () => {
    const joined = joinTranslationChunks(['Hel', 'lo'], [chunkJoinKindForCut('Hello', 3)])
    expect(joined).toBe('Hel lo')
  })
})
