// 吸附动画单测：用假 WAAPI 验证 collapse/expand 的状态、时序与兜底（jsdom 无 animate）
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const panel = readFileSync(join(here, '..', 'assets', 'panel.js'), 'utf8')
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://127.0.0.1:51999/anim.html',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
})
const { window } = dom
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms))

const calls = []
let mode = 'normal'
window.HTMLElement.prototype.animate = function (frames, opts) {
  const rec = { frames, opts, el: this.id, cancelled: false }
  calls.push(rec)
  let finish
  const p = new Promise((res) => { finish = res })
  const dur = opts && opts.duration ? opts.duration : 0
  if (mode === 'normal') setTimeout(finish, dur)
  return { finished: p, cancel() { rec.cancelled = true } }
}

window.eval(panel)
await tick(100)

const host = window.document.querySelector('[data-dsh-tariff-panel]')
const sh = host.shadowRoot
const $ = (id) => sh.getElementById(id)
const card = $('tp-card')
const rail = $('tp-rail')

let pass = 0
const fails = []
const check = (n, c, x) => { if (c) pass++; else fails.push(n + (x ? ' → ' + x : '')) }

// 1. 点最小化：动画启动，动画期间卡片仍在
$('tp-min').click()
check('最小化触发一个动画', calls.length === 1, 'calls=' + calls.length)
check('动画时长 230ms', calls[0] && calls[0].opts.duration === 230, JSON.stringify(calls[0] && calls[0].opts))
check('动画期间卡片未立即隐藏', card.hidden === false)
check('动画期间细条未立即出现', !rail.classList.contains('on'))

await tick(320)
check('动画结束后卡片隐藏', card.hidden === true)
check('动画结束后细条出现', rail.classList.contains('on'))
check('细条从右缘滑入（无 left 类）', !rail.classList.contains('left'))
check('动画被清理', calls[0] && calls[0].cancelled === true)

// 2. 点细条展开：从贴边处推入
rail.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('展开时启动第二个动画', calls.length === 2, 'calls=' + calls.length)
check('展开动画 260ms', calls[1] && calls[1].opts.duration === 260)
check('展开时卡片可见', card.hidden === false)
check('展开时细条收起', !rail.classList.contains('on'))
await tick(340)
check('展开后位置贴右缘', /^\d+(\.\d+)?px$/.test(card.style.left), card.style.left)

// 3. 动画时间轴不走（窗口被遮挡）时，定时器兜底必须仍然切换
mode = 'never'
$('tp-min').click()
const before = calls.length
await tick(420)
check('兜底：动画 promise 不 resolve 也能收起', card.hidden === true && rail.classList.contains('on'), 'calls=' + before)

// 4. 动画途中点最小化：不重复启动第二个动画（防串台）
mode = 'normal'
rail.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
const n0 = calls.length
$('tp-min').click()
check('动画中重复点击不会叠加动画', calls.length === n0, n0 + '→' + calls.length)
await tick(400)
check('重复点击后最终为展开态（第二次点击被忽略，不打架）', card.hidden === false && !rail.classList.contains('on'))

console.log(JSON.stringify({ pass, fails }, null, 1))
window.close()
process.exit(fails.length ? 1 : 0)
