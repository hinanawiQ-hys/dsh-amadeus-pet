/**
 * 牧濑红莉栖（牧瀬紅莉栖 / Makise Kurisu）在《命运石之门》里的口头禅池。
 *
 * 只收录能确认是她本人口头禅的几句，宁可少也不要写错——台词池是数据，
 * 想加随时往 KURISU_QUOTES 里追加即可，不必改逻辑。
 *
 * @module dsh-amadeus-pet/src/core/quotes
 */

import type { Quote } from './state.ts'

/** 默认台词池。 */
export const KURISU_QUOTES: readonly Quote[] = Object.freeze([
  { id: 'not-christina', jp: 'クリスティーナって呼ぶな！', cn: '不要叫我克里斯蒂娜！' },
  { id: 'not-assistant', jp: '助手じゃない！', cn: '我不是助手！' },
  { id: 'not-tsundere', jp: 'ツンデレじゃない！', cn: '我才不是傲娇！' },
  { id: 'are-you-stupid', jp: 'バカなの？', cn: '你是笨蛋吗？' },
  { id: 'el-psy-kongroo', jp: 'エル・プサイ・コングルゥ', cn: 'El Psy Kongroo.' },
  { id: 'shut-up', jp: 'うるさい', cn: '烦不烦啊。' },
  { id: 'dont-get-me-wrong', jp: '勘違いしないでよね', cn: '你、别误会了！' },
  { id: 'oh-you', jp: 'あんたねぇ…', cn: '你啊……真是的。' },
  { id: 'not-crying', jp: '泣いてない！', cn: '我才没哭！' },
  { id: 'stop-it', jp: 'ちょっと、やめてよ', cn: '喂，别闹了。' },
])

/** 抽台词时使用的随机源，返回 [0, 1)。测试可注入固定序列。 */
export type Random = () => number

/**
 * 创建一个台词抽取器：连续两次不会抽到同一条。
 *
 * 台词池只有 1 条时退化为恒定返回，不会死循环。
 */
export function createQuotePicker(
  quotes: readonly Quote[] = KURISU_QUOTES,
  random: Random = Math.random,
): () => Quote {
  if (quotes.length === 0) throw new Error('dsh-amadeus-pet: 台词池为空')

  let lastId: string | null = null

  return () => {
    if (quotes.length === 1) return quotes[0]!

    // 在"排除上一条"之后的池子里取，保证不会连着两次同一句。
    const pool = lastId === null ? quotes : quotes.filter((q) => q.id !== lastId)
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length))
    const picked = pool[index]!
    lastId = picked.id
    return picked
  }
}

/** 气泡里显示的一行文字：中文为主，原文作副标题。 */
export function formatQuote(quote: Quote, mode: 'cn' | 'jp' | 'both' = 'both'): string {
  if (mode === 'cn') return quote.cn
  if (mode === 'jp') return quote.jp
  return `${quote.cn}\n${quote.jp}`
}
