# 前端任务书 · 牧濑红莉栖桌宠

> 这份文件是给前端子代理的完整上下文。功能层已经写完并测过（`src/`），你只做**渲染层**。

## 一、这个人是谁（务必照此理解，不要自由发挥）

**牧濑红莉栖（牧瀬 紅莉栖 / Makise Kurisu）**，出自《命运石之门》(Steins;Gate)。

- **身份**：18 岁的**神经科学天才少女**，11 岁就跳级去美国留学，在维克多·孔多利亚大学脑科学研究所做研究员；后来加入冈部伦太郎的「未来道具研究所」，Labmem No.004。
- **和主角的关系**：冈部伦太郎一见面就叫她「**克里斯蒂娜**（Christina）」，还管她叫「**助手**」，她**极其讨厌这两个称呼**，每次都要吼回去。
- **性格**：**傲娇 + 嘴上不饶人 + 其实很温柔**。标准日式傲娇但**她本人坚决否认自己是傲娇**（「ツンデレじゃない！」）。说话直、爱毒舌、讲逻辑，被戳到就脸红炸毛。
- **外貌特征（画的时候要认得出）**：
  - **红褐色（auburn）长发**，齐刘海，发梢微卷，长度过腰
  - **紫红色 / 琥珀色眼睛**
  - **白色衬衫 + 红色领带 + 深色（黑/藏青）短裙**，常叠穿深色外套或里面套一件；干净的研究者气质
  - 常见表情：皱眉、抱臂、翻白眼、手扶额头、被摸头后脸颊爆红
- **口头禅**：台词池已经写在 `src/core/quotes.ts`，都是她的原话（日文原文 + 中文），**不要自己编新台词**。

## 二、画风要求：二次元 Q 版（chibi）

- **2~2.5 头身**（头大身小），脸占大头，眼睛占脸的一半左右
- **日系赛璐璐平涂**（cel shading）：色块干净、硬边阴影、细描边，**不要厚涂、不要写实、不要欧美卡通**
- 线条简洁，表情夸张（傲娇脸：皱眉 + 侧眼 + 脸颊红晕）
- 需要 **透明背景 PNG**，因为桌宠要贴在桌面上
- 立绘尺寸建议 300×420 左右（2x 图 600×840 供 Retina）

## 三、交互契约（**这是需求的核心，别改语义**）

已经全部实现在状态机里（`src/core/machine.ts`），前端**只负责把指针事件翻译成事件**，不要自己写 if-else 判断相位：

| 用户动作 | 事件 | 效果 |
| --- | --- | --- |
| 鼠标放到**人物**上 | `character/enter` | 气泡出现，显示随机一句台词 |
| 鼠标离开**人物** | `character/leave` | 启动宽限计时（400ms），**不要立刻隐藏** |
| 鼠标进到**气泡**上 | `bubble/enter` | 取消宽限计时 |
| 鼠标离开**气泡** | `bubble/leave` | 重新启动宽限计时 |
| **点气泡**（第一次） | `bubble/click` | 气泡内容换成「余额 + 剩余 token」 |
| **点气泡**（第二次） | `bubble/click` | 气泡消失 |
| **点人物** | `character/click` | **什么都不做** |

⚠️ 两个绝对不能犯的错：

1. **点人物绝不能推进相位**。不要把人物和气泡包进同一个 click handler，也不要用坐标/`elementFromPoint` 去猜点在哪——事件必须挂在各自的元素上。
2. **「指针从人物挪到气泡」不能把气泡弄没**。如果 `character/leave` 里直接隐藏气泡，用户永远点不到气泡，第二步就废了。宽限计时是必须的。

## 四、接入方式

```ts
import { PetController } from '../src/pet-controller.ts'
import { portsFromDshContext } from '../src/host/dsh.ts'
import { formatQuote } from '../src/core/quotes.ts'
import { formatInfoLines } from '../src/core/format.ts'

const pet = new PetController({ ports: portsFromDshContext(ctx) })

pet.subscribe((snap) => {
  switch (snap.phase) {
    case 'hidden': /* 隐藏气泡 */ break
    case 'quote':  /* 显示 formatQuote(snap.quote) */ break
    case 'info':   /* 显示 formatInfoLines(...)，snap.status 为 loading/partial/failed 时给对应表现 */ break
  }
})
```

也可以走 HTTP（`src/host/http-server.ts` 已经实现）：

```
GET /pet/quote → { quote: { id, jp, cn } }
GET /pet/info  → { balance, tokens, warnings }
```

## 五、素材（已经出好了，直接用）

`assets/poses/` 下六张动作，**统一 720×1000 RGBA 透明背景、人物底边对齐**，换图不会跳位：

| 文件 | 语义 | 对应状态 |
| --- | --- | --- |
| `pose-01-idle.png` | 站立待机 | `phase === 'hidden'` |
| `pose-02-talk.png` | 说话（手抬起） | `phase === 'quote'` |
| `pose-05-info.png` | 拿账本讲道理 | `phase === 'info'`，status 为 loading/ready/partial |
| `pose-03-tsundere.png` | 抱臂别过头 | `phase === 'info'` 且 status 为 `failed` |
| `pose-04-pat.png` | 被摸头炸毛 | 预留给「摸头」交互 |
| `pose-06-sleepy.png` | 打瞌睡 | 预留给「长时间无操作 / DSH 离线」 |

映射已经写成纯函数，**不要在渲染层自己写判断**：

```ts
import { poseForSnapshot, poseUrl } from '../src/core/poses.ts'
const img = poseUrl(poseForSnapshot(snapshot)) // → 'assets/poses/pose-02-talk.png'
```

- 原始大图（1024×1535，未裁边）留在 `assets/pose-0*.png`，需要重切时用 `python3 tools/normalize-sprites.py`
- 参考图 `assets/reference-kurisu.jpg` 是用户给的角色设定基准
- **不要**去下载原版动画截图或别人画的同人图，版权和画风都不稳

## 六、验收标准

1. 鼠标移到人物上 → 气泡出现，内容是随机的红莉栖台词
2. 点气泡 → 显示余额 + 剩余 token
3. 再点气泡 → 气泡消失
4. **点人物 → 界面完全没有任何变化**（重点验收）
5. 鼠标从人物滑到气泡上，气泡不会消失，能正常点开
6. 数据拿不到时显示「不可用」或警告文案，**不能显示 0 或者假数字**
7. 人物是透明背景的 Q 版立绘，贴在桌面上不违和

## 七、技术栈建议

- 桌面壳：Electron（透明无边框窗口 + `setIgnoreMouseEvents({ forward: true })` 做点击穿透）
  - 注意本机有个坑：环境变量 `ELECTRON_RUN_AS_NODE=1` 必须去掉，否则 `app` 是 undefined 直接崩
  - 启动脚本里 `unset ELECTRON_RUN_AS_NODE`
- 或者做成纯网页版（`index.html` + 一个本地 http 服务），先在浏览器里验收交互再套壳
