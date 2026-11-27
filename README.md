# dsh-amadeus-pet · 牧濑红莉栖桌宠

**渲染在 DSH 页面里**的桌宠：悬停出气泡、点气泡看余额与剩余 token，点人物不推进。交互遵循需求原文：

1. **鼠标放在人物上** → 气泡出现，内容是随机一条命运石之门台词
2. **点一下气泡** → 气泡内容换成「余额 + 剩余 token」
3. **再点一下气泡** → 气泡消失
4. **点人物不算** —— `character/click` 在状态机里是显式空操作

> 第 4 点单独强调，是因为把「人物」和「气泡」当成同一个点击目标是这类桌宠最常见的 bug：
> 手指一抖点在立绘上就把余额翻出来了。这里两个事件彻底分开，坐标和层级都不参与判断。

![桌宠气泡](assets/preview/07-compact.png)

## 两种形态

| 形态 | 说明 |
| --- | --- |
| **页面内**（默认） | 由 `plugin/client.js` 渲染在 DSH 界面右下角。**DSH 全屏时天然可见**，不涉及 macOS 的 Space |
| 独立桌面窗口（可选） | 设 `DSH_AMADEUS_PET_DESKTOP=1` 才会拉起 Electron 窗口；它在 macOS 原生全屏时会不可见（系统把别的 App 的全屏 Space 屏蔽了），已不是默认路径 |

> 早期版本是可独立浮在桌面上的 Electron 窗口。实测在 macOS 原生全屏下，
> 把窗层提到 `screen-saver`、`visibleOnAllWorkspaces`、`dock.hide()`、反复 `moveTop()`
> 全都无效；唯一能挤进全屏 Space 的做法是周期性 `app.focus({steal:true})`，
> 那会不停抢焦点、打断打字，所以改成页面内渲染。

## 安装（让桌宠跟着 DSH 启停）

```bash
npm install && npm run build          # 装依赖 + 打包渲染层与客户端插件
ln -sfn "$(pwd)/plugin" ~/.dsh/profiles/<你的profile>/node_modules/dsh-amadeus-pet
```

> `plugin/package.json` 里的 `dsh.client` 清单让 DSH 把 `client.js` 一起装进页面；
> 宿主半则提供 `/pet/info`、`/pet/token`、`/pet/balance`、`/pet/pose/*` 这些本地接口。

**生效范围**：宿主半（数据接口、`cordis.patch.yml`、profile 登记）改动要重启 DSH；
客户端半（`plugin/client.js`）实测**不用重启**，页面侧会重新拉取模块。

再在 `~/.dsh/profiles/<你的profile>/cordis.patch.yml` 末尾追加：

```yaml
- insert:
    - id: dsh-amadeus-pet
      name: dsh-amadeus-pet
```

重启 DSH：桌宠自动出现，DSH 关闭时自动退出（含崩溃兜底）。

只看界面效果、不装插件：

```bash
npm run preview                # 真实模式（未连 DSH 时显示不可用）
PET_DEMO=1 npm run preview     # 演示数据，气泡里会标注
```

> 插件根目录按自身位置推导，clone 到任何路径都能跑；需要指向别处时设 `DSH_AMADEUS_PET_ROOT`。

## 目录

```
src/
  core/
    state.ts        气泡相位、快照、事件、副作用的数据形状
    machine.ts      纯 reducer：三个相位的全部转移规则
    quotes.ts       台词池 + 不连续重复的抽取器
    format.ts       数字/金额排版
  data/
    ports.ts        余额 / 剩余 token 的抽象端口
    balance.ts      余额：DSH 账号服务 或 DeepSeek 官方 API Key
    tokens.ts       剩余 token：ctx.tokenMeter
    aggregate.ts    两路并行、超时、失败降级
  pet-controller.ts 把状态机 + 端口 + 计时器粘起来
  core/poses.ts     状态 → 动作图 的纯映射
  host/
    dsh.ts          从 DSH 上下文装配端口
    http-server.ts  只读 HTTP 宿主（方便 curl 验证）
  pet-controller.ts 把状态机 + 端口 + 计时器粘起来
frontend/
  index.html styles.css app.ts   渲染层（指针事件 → 状态机 → DOM）
  server.mjs                     本地预览服务 + /pet/info、/pet/quote
  smoke.mjs                      Playwright 交互冒烟测试
desktop/
  main.mjs      Electron 主进程：透明/无边框/置顶 + 像素级点击穿透
  preload.mjs   contextBridge 只暴露 dragBy / setIgnoreMouse / quit
  launch.mjs    启动器（会清掉 ELECTRON_RUN_AS_NODE）
assets/poses/   六张 720×1000 RGBA 动作图（尺寸统一，换图不跳位）
tools/          精灵图规范化、esbuild 构建
demo/terminal-demo.ts   终端演示（无前端也能看效果）
test/                   79 个用例
```

## 状态机

```
              character/enter
   hidden ──────────────────────► quote ──────────────► info
      ▲                            │  ▲                 │
      │        hide-timeout        │  │ bubble/enter    │ bubble/click
      └────────────────────────────┘  │ (取消隐藏计时)   │
      ▲                               │                 │
      │                               │ bubble/click    │
      │                               └─────────────────┘
      └───────────── bubble/click ◄──────────────────────┘
```

三条容易踩的规则，都是有意设计的：

| 场景 | 行为 | 为什么 |
| --- | --- | --- |
| 指针从人物挪到气泡 | `character/leave` 只**排程**隐藏（默认 400ms 宽限），`bubble/enter` 取消它 | 否则气泡在指针够到之前就没了，第二步永远点不到 |
| 宽限到点时正在看余额 | **不隐藏** | 余额页要用户自己点掉，不能"看着看着自己没了" |
| 加载中用户已点收起 | 迟到的响应**丢弃** | 否则气泡会在用户已经收起后自己弹回来 |

## 数据来源

**余额**（二选一，可回退）

- `ctx.deepseekAccount.getBalance()` —— 用户登录了 DSH 平台账号时可用；响应里的 `normal_wallets` / `bonus_wallets` 按币种逐条搬出，赠送不计入充值
- `GET https://api.deepseek.com/user/balance` + `Authorization: Bearer $DEEPSEEK_API_KEY` —— 读 `balance_infos[]`

**剩余 token**

- `ctx.tokenMeter.contextPressure(session)` → `contextWindow` / `projectedTokens` / `pressureTokens`
- `ctx.tokenMeter.measure(session).totalTokens` → 本会话累计用量（量取失败不影响上下文剩余）
- 剩余 = `contextWindow − used`，`used` 优先取 `projectedTokens`（前瞻值），退回 `pressureTokens`（提供方实测）

铁律：**失败就抛错、缺数据就显示「不可用」**。0 余额只能来自接口真的说 0，不会因为请求失败被凑出来一个 0。

## 跑起来

> 项目已移出 `~/Documents`：macOS 的 TCC 会让 esbuild / Electron 这类独立二进制读不到
> 受保护目录里的文件（实测 esbuild 在 `~/Documents` 下打包会直接挂死）。
> 现在实际位置是 `~/dsh-amadeus-pet`，工作区里留了一个同名软链。

```bash
npm install                      # 依赖（esbuild / electron / playwright）

node --test test/*.test.ts       # 79 个单元测试
npm run build                    # 打包渲染层 → frontend/dist/
npm run preview                  # 浏览器预览（真实模式，未连接 DSH 时显示不可用）
PET_DEMO=1 npm run preview       # 演示模式（气泡里会标注"演示数据"）
npm run test:browser             # Playwright 交互冒烟测试（7 项契约）
npm run desktop                  # 启动 Electron 桌宠（透明置顶 + 点击穿透）
```

浏览器预览与桌面版共用同一份渲染层，差别只在外壳：

| | 浏览器 | Electron |
| --- | --- | --- |
| 透明背景 | 铺棋盘格预览 | 真透明窗口 |
| 点击穿透 | 不适用 | 按立绘 alpha 像素级判断 |
| 拖拽 | 无 | `petBridge.dragBy` 移动窗口 |

## 界面

三张真实截图（`assets/preview/`）：待机、悬停出台词、点开余额。

```
assets/preview/01-idle.png   待机
assets/preview/02-quote.png  悬停 → 随机台词
assets/preview/03-info.png   点气泡 → 余额 + 剩余 token
```

## 剩余 token 是怎么接通的

桌宠是独立 Electron 进程，读不到 DSH 的 `ctx.tokenMeter`。所以链路分两段：

```
DSH 进程内                                 桌宠进程
┌──────────────────────────┐              ┌───────────────────┐
│ 插件 dsh-amadeus-pet      │              │ frontend/server.mjs│
│  ctx.sessions / agents   │  HTTP        │  /pet/info         │
│  ctx.tokenMeter          │ ──────────►  │   ↑ 探测 38571..   │
│  → 127.0.0.1:38571       │  /pet/token  │  以太泡渲染        │
└──────────────────────────┘              └───────────────────┘
```

- **选哪个会话**：优先 `ctx.agents.list()` 里 agent 持有的会话（那才是正在跑对话的），
  没有再退回 `ctx.sessions.list()`，多个时取活动量最大的
- **剩余怎么算**：`contextWindow − (projectedTokens ?? pressureTokens)`，与 `src/data/tokens.ts` 同一套算法
- **气泡只显示剩余量**：形如 `token 62.7万`。不显示总量、不显示百分比——需求要窄气泡，
  那一长串「9.8万 / 12.8万（剩 76.6%）」已去掉；拿不到就写「不可用」
- **刻意不算的**：`measure().totalTokens` 是当前上下文压力，**不是累计计费用量**，
  所以不会显示成「本会话已用」
- **拿不到就明说**：插件没跑 → `未连接到 DSH（桌宠插件未运行）`；没装 token-meter → 返回 `token: null`

### 余额从哪来

插件里按顺序尝试，两个都失败才报「不可用」：

1. **DSH 账号服务** `ctx.deepseekAccount.getBalance()` —— 登录了 DSH 平台账号就有，金额字符串原样透传
2. **`DEEPSEEK_API_KEY`** —— 直连 `https://api.deepseek.com/user/balance`

两者都没有时，气泡会明确写「未登录 DSH 账号，也未配置 DEEPSEEK_API_KEY」，不会显示 0。

⚠️ `getBalance(client)` **必须传客户端身份**：`{ version, locale, timezoneOffsetSeconds }`。
不传的话服务内部会去读 `client.version`，直接抛「Cannot read properties of undefined (reading 'version')」。
版本号依次从 `DSH_CLIENT_VERSION` → 可执行文件所在 `.app` → `DSH_INSTALL_DIR` 路径上的 `.app` 解析。

### 插件取服务的正确姿势

cordis 的 `ctx` 是 Proxy：访问没在 `inject` 里声明的服务会**直接抛错**
（`cannot get property "tokenMeter" without inject`）。用宽松模式可以安全探测：

```js
ctx.reflect.get('tokenMeter', false)   // 不存在时返回 undefined，不抛
```

插件因此不需要把服务声明成"必需"，任何服务缺失都只影响对应那一行数据。

端口默认 `38571`，被占用会顺序往后试 10 个；两端都用同一个环境变量 `DSH_AMADEUS_PET_PORT`。

## 点击穿透是怎么做的

透明窗口默认整块吃鼠标，会挡住桌面。这里：

1. 主进程 `setIgnoreMouseEvents(true, { forward: true })` —— 默认穿透，但仍转发 `mousemove`
2. 渲染层用当前立绘的 alpha 通道判断指针是否真的压在人物上（不是图片矩形，是像素）
3. 命中人物或气泡时通过 IPC 关掉穿透，其余位置保持穿透

这样桌宠周边的空白处点一下就是点桌面，不会点不到底下的窗口。

## 踩过的坑

| 现象 | 原因 |
| --- | --- |
| 页面里看不到桌宠 | `__ModuleLoader__.load({id})` 的 id 必须是**包名**；写成别的名字，加载器按 id 永远匹配不上 |
| 同上 | 客户端半只靠 patch 里一条手工 insert 不够：包还得进 `dsh.profile.bundles` 并自带 `dsh.bundle.patch` |
| 全屏后桌宠消失 | 独立 Electron 窗口进不了 macOS 全屏 Space；唯一有效手段是反复抢焦点，已放弃桌面窗口路线 |
| 点开余额后没反应 | `withTimeout` 只 abort 不 reject，遇到不理会 signal 的查询会永远挂着 |
| DSH 直接退出 | 插件里 `ctx.llm.resolveModelInfo()` 是 async，裸调用产生的未处理拒绝会被 DSH 判为 fatal |
| 余额显示不可用 | `getBalance(client)` 必须传 `{version, locale, timezoneOffsetSeconds}`，否则内部读 `client.version` 就抛错 |
| 拖动不跟手 | 用窗口内坐标算位移，窗口自己在动导致增量被抵消；改用屏幕坐标 + 抓取偏移 |

## 已知未做

- **剩余 token 需要 DSH 会话**：浏览器/桌面壳里没有 `ctx.tokenMeter`，所以真机上这一路会显示
  「不可用」，要接上得做一层 DSH cordis 插件把会话数据转发出来（功能层已就绪，只需薄封装）
- 台词池只有 10 句，且只收能确认是红莉栖本人说的；加台词直接改 `src/core/quotes.ts`
- `pose-04-pat`（摸头）与 `pose-06-sleepy`（打瞌睡）两张图已就位，但还没有对应的状态机分支

## 开发文档

- [`docs/FRONTEND-BRIEF.md`](docs/FRONTEND-BRIEF.md) —— 前端任务书：牧濑红莉栖是谁、画风要求、
  三个相位的交互契约、素材规格。后来由本仓渲染层直接实现，留作设计依据。
- 端到端验收脚本：`tools/check-desktop.mjs`（真 Electron 窗口）、`tools/check-lifecycle.mjs`
  （插件启停 + 看门狗）、`frontend/smoke.mjs`（浏览器交互契约）。
