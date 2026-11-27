/**
 * 预加载脚本：只暴露必要的桥接能力，不给渲染层 Node 权限。
 *
 * 必须是 CommonJS（.cjs）：沙箱渲染进程里的 preload 不支持 ESM，
 * 用 .mjs 会静默失败，`window.petBridge` 直接是 undefined。
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('petBridge', {
  /** 开始拖拽：传入按下瞬间的屏幕坐标，主进程据此算出抓取偏移。 */
  beginDrag(screenX, screenY) {
    ipcRenderer.send('pet:drag-begin', screenX, screenY)
  },
  /** 拖拽中：传当前屏幕坐标，主进程用"光标 - 偏移"定位窗口，不会漂移。 */
  dragTo(screenX, screenY) {
    ipcRenderer.send('pet:drag-to', screenX, screenY)
  },
  /** 结束拖拽。 */
  endDrag() {
    ipcRenderer.send('pet:drag-end')
  },
  /** 切换窗口的鼠标穿透状态。 */
  setIgnoreMouse(ignore) {
    ipcRenderer.send('pet:ignore-mouse', ignore)
  },
  /** 记录指针是否在人物上（调试与未来的摸头表现用）。 */
  setHover(over) {
    ipcRenderer.send('pet:hover', over)
  },
  /** 退出桌宠。 */
  quit() {
    ipcRenderer.send('pet:quit')
  },
})
