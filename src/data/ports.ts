/**
 * 数据端口：状态机只认这两个接口，不认 DSH 内部对象。
 *
 * 这样余额可以来自「DSH 账号服务」也可以是「DeepSeek 官方 API Key」，
 * 剩余 token 可以来自 `ctx.tokenMeter`，未来换成别的实现也不用动状态机。
 *
 * @module dsh-amadeus-pet/src/data/ports
 */

import type { BalanceView, TokenView } from '../core/state.ts'

/** 一路可查询的数据源。 */
export interface DataQuery<T> {
  /** 人可读的名字，失败时写进 warnings，方便定位是哪一路挂了。 */
  readonly label: string
  /** 查询；失败必须 throw，由聚合层转成 warning，绝不能返回假数据。 */
  query(options?: { readonly signal?: AbortSignal }): Promise<T>
}

/** 余额查询。 */
export type BalanceQuery = DataQuery<BalanceView>

/** 剩余 token 查询。 */
export type TokenQuery = DataQuery<TokenView>

/** 桌宠需要装配的全部数据源；缺哪一路就传 null。 */
export interface PetDataPorts {
  readonly balance: BalanceQuery | null
  readonly tokens: TokenQuery | null
}
