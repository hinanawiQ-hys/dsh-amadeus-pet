/**
 * Token 服务：从 DSH 的 `ctx.tokenMeter` 读出当前会话的上下文占用，
 * 供桌宠通过本地 HTTP 拉取。
 *
 * 为什么要在插件里转一道：桌宠是独立 Electron 进程，拿不到 `ctx.tokenMeter`；
 * 而插件跑在 DSH 进程内，能直接读。转成 HTTP 之后，桌宠只需要一个 URL。
 *
 * 数据口径（重要）：
 *   - `remaining` = 上下文容量 − 已占用，这才是「剩余 token」
 *   - `measure().totalTokens` 是当前请求/响应的上下文压力，**不是累计计费用量**，
 *     所以这里不拿它冒充「本会话已用」
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { tokenViewFromPressure } from '../src/data/tokens.ts'
import { accountBalanceFromSnapshot, createOfficialApiBalanceQuery } from '../src/data/balance.ts'

/**
 * 安全取服务。
 *
 * cordis 的 ctx 是个 Proxy：访问没在 `inject` 里声明的服务会直接抛
 * `cannot get property "x" without inject`。而 `ctx.reflect.get(name, false)`
 * 是宽松模式，服务不存在时返回 undefined，不会抛——插件因此不需要把
 * 这些服务声明成"必需"，缺了也不影响加载。
 */
export function service(ctx, name) {
  try {
    const viaReflect = ctx?.reflect?.get?.(name, false)
    if (viaReflect !== undefined && viaReflect !== null) return viaReflect
  } catch {
    /* 回退到直接访问 */
  }
  try {
    return ctx?.[name] ?? null
  } catch {
    return null
  }
}

/** 把上下文包装成 token/余额读取需要的服务集合。 */
export function servicesOf(ctx) {
  return {
    tokenMeter: service(ctx, 'tokenMeter'),
    sessions: service(ctx, 'sessions'),
    agents: service(ctx, 'agents'),
    llm: service(ctx, 'llm'),
    deepseekAccount: service(ctx, 'deepseekAccount'),
  }
}

/**
 * 挑出"当前会话"。
 *
 * DSH 里可能有多个实时会话（主会话 + 子代理）。这里按最近活动排序：
 * 优先取带最新事件的会话，取不到就退回列表最后一个。
 */
export function pickSession(services) {
  const fromAgents = []
  try {
    for (const agent of services.agents?.list?.() ?? []) {
      if (agent?.session !== undefined && agent.session !== null) fromAgents.push(agent.session)
    }
  } catch {
    /* 某些版本没有 agents */
  }

  // agent 持有的会话才是真正在跑对话的那个；会话列表里可能有 fork 出来的和空闲的
  if (fromAgents.length > 0) return mostActive(fromAgents)

  const fromSessions = []
  try {
    for (const session of services.sessions?.list?.() ?? []) {
      if (session !== undefined && session !== null) fromSessions.push(session)
    }
  } catch {
    /* 忽略 */
  }

  return fromSessions.length === 0 ? null : mostActive(fromSessions)
}

/** 取活动量最大的那个。 */
function mostActive(sessions) {
  let best = sessions[0]
  let bestScore = -1
  for (const session of sessions) {
    const score = activityScore(session)
    if (score >= bestScore) {
      best = session
      bestScore = score
    }
  }
  return best
}

/** 用事件序号/时间戳粗略判断新近程度。 */
function activityScore(session) {
  try {
    const events = session.events
    if (events !== undefined && events !== null && typeof events.length === 'number' && events.length > 0) {
      return events.length
    }
    if (typeof session.lastEventSeq === 'number') return session.lastEventSeq
    if (typeof session.updatedAt === 'number') return session.updatedAt
  } catch {
    /* 忽略 */
  }
  return 0
}

/**
 * 读取当前 token 视图。
 *
 * @returns null 表示这台 DSH 没装 token-meter，或还没有任何会话
 */
export function readTokenView(services) {
  const meter = services?.tokenMeter
  if (meter === undefined || meter === null) return null

  const session = pickSession(services)
  if (session === null) return null

  let pressure = null
  try {
    pressure = meter.contextPressure(session) ?? null
  } catch {
    pressure = null
  }

  const view = tokenViewFromPressure(pressure, {
    fallbackContextWindow: readCapacity(services),
    // 刻意不传 measure().totalTokens：它不是累计用量（见文件头注释）
    sessionTotalTokens: null,
  })

  return { ...view, sessionId: String(session.id ?? '') }
}

/**
 * 容量兜底。
 *
 * ⚠️ 这里**故意不调用** `ctx.llm.resolveModelInfo()`：
 * 它的签名是 `resolveModelInfo(provider, model, signal)`，必须显式给出路由；
 * 早期本鱼没传参数，它去查 `provider "undefined"`，抛出的 LlmError 会被
 * DSH 判定为 fatal load failure，直接把整个 DSH 进程带崩（已复现）。
 * 上下文容量本来就由 `contextPressure().contextWindow` 提供，缺了就显示不可用。
 */
function readCapacity() {
  return null
}


/**
 * 客户端身份：`getBalance(client)` 要求传，缺了会在内部去读 `client.version` 直接抛错。
 *
 * 形状与官方客户端一致：`{ version, locale, timezoneOffsetSeconds }`。
 * 版本号依次尝试：环境变量 → 桌面 App 的 Info.plist → 兜底值。
 */
export function clientIdentity(env = process.env, execPath = process.execPath) {
  return {
    version: resolveClientVersion(env, execPath),
    locale: resolveLocale(env),
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  }
}

/**
 * 解析客户端版本号。
 *
 * 依次尝试：环境变量 → 可执行文件所在 .app → DSH_INSTALL_DIR 路径上的 .app。
 * 第三条很关键：宿主可能不是 App 内的二进制（execPath 指向普通 node），
 * 但 DSH_INSTALL_DIR 一定在 .app 包里面。
 */
function resolveClientVersion(env, execPath) {
  const fromEnv = env.DSH_CLIENT_VERSION
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv

  for (const start of [execPath, env.DSH_INSTALL_DIR]) {
    const version = versionFromBundle(start)
    if (version !== null) return version
  }

  return '0.0.0'
}

/** 从某个路径往上找 `.app`，读它的 Info.plist 版本。 */
function versionFromBundle(start) {
  if (typeof start !== 'string' || start === '') return null
  try {
    let dir = dirname(start)
    for (let depth = 0; depth < 8; depth += 1) {
      if (dir.endsWith('.app')) {
        const plist = readFileSync(join(dir, 'Contents', 'Info.plist'), 'utf8')
        const matched = plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)
        return matched === null ? null : matched[1]
      }
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  } catch {
    /* 换下一个来源 */
  }
  return null
}

function resolveLocale(env) {
  const raw = env.LC_ALL ?? env.LC_MESSAGES ?? env.LANG ?? ''
  return /^zh/i.test(raw) ? 'zh-CN' : 'en-US'
}

/**
 * 读取余额。
 *
 * 优先级：
 *   1. DSH 账号服务 `ctx.deepseekAccount.getBalance()`（用户登录了平台账号就有）
 *   2. 环境变量 `DEEPSEEK_API_KEY` 直连官方 `/user/balance`
 *
 * 都没有就返回 null，由上层显示「未配置」，绝不编数字。
 */
export async function readBalanceView(services, options = {}) {
  const { env = process.env, fetchImpl } = options

  let accountError = null

  if (services.deepseekAccount !== null && services.deepseekAccount !== undefined) {
    try {
      // 必须传 client：服务内部要读 client.version / locale / timezoneOffsetSeconds
      const snapshot = await services.deepseekAccount.getBalance(clientIdentity(env))
      return { ...accountBalanceFromSnapshot(snapshot), via: 'account' }
    } catch (error) {
      // 没登录 / 查询失败：继续尝试 API Key 那条路
      accountError = error instanceof Error ? error.message : String(error)
    }
  }

  const apiKey = env.DEEPSEEK_API_KEY
  if (typeof apiKey === 'string' && apiKey.trim() !== '') {
    try {
      const query = createOfficialApiBalanceQuery({
        apiKey,
        ...(fetchImpl === undefined ? {} : { fetchImpl }),
      })
      const view = await query.query()
      return { ...view, via: 'official-api' }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(accountError === null ? message : `${accountError}；${message}`)
    }
  }

  throw new Error(accountError ?? '未登录 DSH 账号，也未配置 DEEPSEEK_API_KEY')
}


/** 从 cordis 上下文读取 token 视图（内部先安全解析服务）。 */
export function readTokenViewFromCtx(ctx) {
  // 兜底：任何异常都不许冒到 DSH 里，否则可能被判成 fatal 直接退出
  try {
    return readTokenView(servicesOf(ctx))
  } catch {
    return null
  }
}

/** 从 cordis 上下文读取余额（内部先安全解析服务）。 */
export async function readBalanceFromCtx(ctx, options = {}) {
  try {
    return await readBalanceView(servicesOf(ctx), options)
  } catch (error) {
    // 这里把错误转成普通 Error，保证是"被 catch 的失败"而不是漏网的致命异常
    throw error instanceof Error ? error : new Error(String(error))
  }
}
