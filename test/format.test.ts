/**
 * 展示格式化测试：数字排版、货币符号，以及"拿不到就说拿不到"。
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  formatBalance,
  formatCompact,
  formatCount,
  formatInfoLines,
  formatMoney,
  formatTokens,
} from '../src/core/format.ts'
import type { BalanceView, TokenView } from '../src/core/state.ts'

test('formatCount 千分位', () => {
  assert.equal(formatCount(0), '0')
  assert.equal(formatCount(999), '999')
  assert.equal(formatCount(1234), '1,234')
  assert.equal(formatCount(1234567), '1,234,567')
  assert.equal(formatCount(-1234), '-1,234')
})

test('formatCompact 万/亿', () => {
  assert.equal(formatCompact(9999), '9,999')
  assert.equal(formatCompact(10_000), '1万')
  assert.equal(formatCompact(123_456), '12.3万')
  assert.equal(formatCompact(100_000_000), '1亿')
})

test('formatMoney 已知币种用符号，未知币种保留代码', () => {
  assert.equal(formatMoney('12.34', 'CNY'), '¥12.34')
  assert.equal(formatMoney('1.00', 'USD'), '$1.00')
  assert.equal(formatMoney('5.00', 'XYZ'), 'XYZ 5.00')
})

test('余额统一保留两位小数', () => {
  assert.equal(formatMoney('12.3', 'CNY'), '¥12.30')
  assert.equal(formatMoney('5', 'CNY'), '¥5.00')
  assert.equal(formatMoney('12.345678', 'CNY'), '¥12.35')
})

test('两位小数用十进制精确四舍五入（不走浮点误差）', () => {
  // 1.005 在 IEEE754 里是 1.00499…，用 Number.toFixed 会得到 1.00
  assert.equal(formatMoney('1.005', 'CNY'), '¥1.01')
  assert.equal(formatMoney('0.005', 'CNY'), '¥0.01')
  assert.equal(formatMoney('0.004', 'CNY'), '¥0.00')
  assert.equal(formatMoney('999.999', 'CNY'), '¥1,000.00')
})

test('大额加千分位', () => {
  assert.equal(formatMoney('1234567.891', 'CNY'), '¥1,234,567.89')
})

test('负数把符号放在货币符号前', () => {
  assert.equal(formatMoney('-3.14159', 'CNY'), '-¥3.14')
  assert.equal(formatMoney('-0.001', 'CNY'), '¥0.00', '四舍五入到 0 就不该带负号')
})

test('科学计数法与省略写法也能正确取两位', () => {
  assert.equal(formatMoney('0E-16', 'CNY'), '¥0.00')
  assert.equal(formatMoney('1e3', 'CNY'), '¥1,000.00')
  assert.equal(formatMoney('.5', 'CNY'), '¥0.50')
})

test('非法值原样输出，绝不改成 0', () => {
  assert.equal(formatMoney('abc', 'CNY'), '¥abc')
  assert.equal(formatMoney('', 'CNY'), '¥—')
})

test('formatBalance 多币种逐条显示，不合并、不换算', () => {
  const balance: BalanceView = {
    source: 'official-api',
    wallets: [
      { currency: 'CNY', total: '12.34' },
      { currency: 'USD', total: '1.00' },
    ],
  }
  assert.equal(formatBalance(balance), '¥12.34 · $1.00')
})

test('formatBalance 为 null 时明说不可用', () => {
  assert.equal(formatBalance(null), '余额不可用')
})

test('formatTokens 只显示剩余量（不带总量和比例）', () => {
  const tokens: TokenView = {
    contextWindow: 128_000,
    used: 30_000,
    remaining: 98_000,
    remainingPercent: 76.5625,
    sessionTotalTokens: 41_000,
    accuracy: 'provider',
  }
  assert.equal(formatTokens(tokens), '9.8万')
})

test('formatTokens 不再出现斜杠、百分比与本会话用量', () => {
  const tokens: TokenView = {
    contextWindow: 1_048_576,
    used: 421_461,
    remaining: 627_115,
    remainingPercent: 59.8,
    sessionTotalTokens: 999_999,
    accuracy: 'provider',
  }
  const text = formatTokens(tokens)
  assert.equal(text, '62.7万')
  assert.equal(text.includes('/'), false, '不该再显示总量')
  assert.equal(text.includes('%'), false, '不该再显示比例')
  assert.equal(text.includes('本会话'), false)
})

test('formatTokens 拿不到剩余量时写不可用，绝不显示 0', () => {
  const tokens: TokenView = {
    contextWindow: 8_000,
    used: null,
    remaining: null,
    remainingPercent: null,
    sessionTotalTokens: 5_000,
    accuracy: 'unknown',
  }
  assert.equal(formatTokens(tokens), '不可用')
})

test('formatTokens 为 null', () => {
  assert.equal(formatTokens(null), '不可用')
})

test('formatInfoLines 给出气泡两行', () => {
  const lines = formatInfoLines(
    { source: 'account', wallets: [{ currency: 'CNY', total: '8.88' }] },
    {
      contextWindow: 64_000,
      used: 4_000,
      remaining: 60_000,
      remainingPercent: 93.75,
      sessionTotalTokens: 4_000,
      accuracy: 'provider',
    },
  )
  assert.equal(lines.balance, '¥8.88')
  assert.equal(lines.tokens, '6万')
})
