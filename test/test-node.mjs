// dsh-tariff-panel v2 自测（jsdom） —— 不依赖浏览器侧栏
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const here = dirname(fileURLToPath(import.meta.url))
const panel = readFileSync(join(here, '..', 'assets', 'panel.js'), 'utf8')

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://127.0.0.1:51999/test.html',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
})
const { window } = dom
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

window.eval(panel)
await tick(80)

const api = window.__DSH_TARIFF_API__
const host = window.document.querySelector('[data-dsh-tariff-panel]')
const sh = host && host.shadowRoot
const $ = (id) => sh && sh.getElementById(id)
const tpRoot = () => sh && sh.querySelector('.tp')

let pass = 0
const fails = []
function check(name, cond, extra) {
  if (cond) pass++
  else fails.push(name + (extra ? ' → ' + extra : ''))
}
function group(t) { fails.push('§ ' + t) }

group('挂载')
check('面板已挂载', !!host)
check('Shadow DOM 已创建', !!sh)
check('标题存在', !!$('tp-card') && /峰谷价目/.test($('tp-card').textContent))
check('卡片已定位', !!$('tp-card').style.left && !!$('tp-card').style.top, $('tp-card').style.left + ',' + $('tp-card').style.top)

group('状态与倒计时')
check('状态药丸有文字', /闲时|峰时/.test($('tp-pill').textContent), $('tp-pill').textContent)
check('倒计时已填值', $('tp-count').textContent.length > 2, $('tp-count').textContent)
check('方案文案非空', $('tp-scheme').textContent.length > 2, $('tp-scheme').textContent)

group('时间轴（逐小时柱）')
const bars = $('tp-bars').querySelectorAll('.bar')
check('24 根小时柱', bars.length === 24, bars.length + ' 根')
const nowWd = new Date(Date.now() + 8 * 3600000).getUTCDay()
const expPeaks = nowWd === 0 || nowWd === 6 ? 0 : 7
check('峰时柱数量正确', $('tp-bars').querySelectorAll('.bar.p').length === expPeaks, $('tp-bars').querySelectorAll('.bar.p').length + ' 根 / 期望 ' + expPeaks)
check('当前小时有细框标记', $('tp-bars').querySelectorAll('.bar.now').length === 1)
check('柱高说明有文案', /1 小时/.test($('tp-bnote').textContent), $('tp-bnote').textContent)

group('价目 / 估算')
check('价目 3 行', $('tp-pane-prices').querySelectorAll('tbody tr').length === 3)
check('估算 3 输入框', ['tp-hit', 'tp-miss', 'tp-out'].every((id) => !!$(id)))
check('估算已填值', $('tp-hit').value === '30' && $('tp-miss').value === '5' && $('tp-out').value === '3')
check('估算输出非空', /闲时/.test($('tp-cost-off').textContent) && /峰时/.test($('tp-cost-peak').textContent))

group('设置面板 / 显示项目')
check('设置默认收起', $('tp-settings').hidden === true)
$('tp-set').click(); await tick()
check('点齿轮展开设置', $('tp-settings').hidden === false)
const toggles = [...sh.querySelectorAll('[data-show]')]
check('显示项目 6 个开关', toggles.length === 6, toggles.length + ' 个')
const tl = toggles.find((t) => t.getAttribute('data-show') === 'timeline')
tl.click(); await tick()
check('关闭时间轴后隐藏', $('tp-pane-timeline').hidden === true)
check('设置已持久化', !!window.localStorage.getItem('dsh-tariff-panel:v2'))
tl.click(); await tick()
check('重新开启时间轴', $('tp-pane-timeline').hidden === false)
const pr = toggles.find((t) => t.getAttribute('data-show') === 'prices')
pr.click(); await tick()
check('关闭价目表后隐藏', $('tp-pane-prices').hidden === true)
pr.click(); await tick()
const nt = toggles.find((t) => t.getAttribute('data-show') === 'notes')
nt.click(); await tick()
check('关闭注释后隐藏说明文字', $('tp-hint').hidden === true && $('tp-bnote').hidden === true && $('tp-advice').hidden === true)
nt.click(); await tick()
check('重新开启注释', $('tp-hint').hidden === false && $('tp-bnote').hidden === false)

group('自定义颜色')
const po = $('tp-col-peak')
po.value = '#123456'
po.dispatchEvent(new window.Event('input', { bubbles: true })); await tick()
check('峰时色写入 CSS 变量', tpRoot().style.getPropertyValue('--tp-peak') === '#123456', tpRoot().style.getPropertyValue('--tp-peak'))
const off = $('tp-col-off')
off.value = '#00aa88'
off.dispatchEvent(new window.Event('input', { bubbles: true })); await tick()
check('闲时色写入 CSS 变量', tpRoot().style.getPropertyValue('--tp-off') === '#00aa88')
check('颜色持久化', JSON.parse(window.localStorage.getItem('dsh-tariff-panel:v2')).peakColor === '#123456')
$('tp-reset').click(); await tick()
check('重置恢复默认峰色', tpRoot().style.getPropertyValue('--tp-peak') === '#c25050', tpRoot().style.getPropertyValue('--tp-peak'))
check('重置恢复默认闲色', tpRoot().style.getPropertyValue('--tp-off') === '#2a9d6b')

group('最小化到侧栏')
$('tp-min').click(); await tick()
check('卡片隐藏', $('tp-card').hidden === true)
check('侧栏细条出现', $('tp-rail').classList.contains('on'))
check('细条有剩余时长', $('tp-rail-time').textContent.length > 1, $('tp-rail-time').textContent)
$('tp-rail').click(); await tick()
check('点细条还原', $('tp-card').hidden === false && !$('tp-rail').classList.contains('on'))

group('峰谷判定（北京时间）')
const bj = (iso) => new Date(new Date(iso + '+08:00').getTime() + 8 * 3600000)
check('周一 09:30 峰时', api.isPeak(bj('2026-12-07T09:30:00')))
check('周一 11:59 峰时', api.isPeak(bj('2026-12-07T11:59:00')))
check('周一 12:00 闲时', !api.isPeak(bj('2026-12-07T12:00:00')))
check('周一 13:59 闲时', !api.isPeak(bj('2026-12-07T13:59:00')))
check('周一 14:00 峰时', api.isPeak(bj('2026-12-07T14:00:00')))
check('周一 17:59 峰时', api.isPeak(bj('2026-12-07T17:59:00')))
check('周一 18:00 闲时', !api.isPeak(bj('2026-12-07T18:00:00')))
check('周六 10:00 闲时', !api.isPeak(bj('2026-12-12T10:00:00')))
check('周日 15:00 闲时', !api.isPeak(bj('2026-12-13T15:00:00')))
const sgMon = api.segmentsFor(bj('2026-12-07T09:30:00'))
check('工作日分 5 段', sgMon.length === 5, sgMon.map((s) => s.start + '-' + s.end + (s.peak ? 'P' : 'o')).join(' '))
const sgSun = api.segmentsFor(bj('2026-12-13T09:30:00'))
check('周末 1 段全闲', sgSun.length === 1 && !sgSun[0].peak)
const ns = api.nextSwitch(bj('2026-12-07T13:00:00'))
check('周一 13:00 下次切换在 60 分内', ns && ns.ms === 60 * 60000 && ns.tariff === 'peak', ns ? ns.ms / 60000 + ' 分 → ' + ns.tariff : 'null')

group('节假日开关')
const hb = $('tp-holiday')
hb.checked = true
hb.dispatchEvent(new window.Event('change', { bubbles: true })); await tick()
check('勾选后当天全闲', /节假日/.test($('tp-scheme').textContent), $('tp-scheme').textContent)
check('勾选后全是闲时柱', $('tp-bars').querySelectorAll('.bar.p').length === 0)
check('节假日状态持久化', JSON.parse(window.localStorage.getItem('dsh-tariff-panel:v2')).holidayKey !== null)
hb.checked = false
hb.dispatchEvent(new window.Event('change', { bubbles: true })); await tick()

group('格式')
check('usd(0.003)', api.usd(0.003) === '$0.003')
check('usd(0.6)', api.usd(0.6) === '$0.60')
check('cny(0.6) 含 ¥', api.cny(0.6).indexOf('¥') === 0)
check('fmtDur(36h4m)', api.fmtDur(36 * 3600000 + 4 * 60000) === '36 小时 4 分', api.fmtDur(36 * 3600000 + 4 * 60000))
check('costOf 闲 30/5/3 = 0.026', Math.abs(api.costOf(30, 5, 3, 'off') - 0.0264) < 1e-9, api.costOf(30, 5, 3, 'off'))
check('costOf 峰 30/5/3 = 0.0528', Math.abs(api.costOf(30, 5, 3, 'peak') - 0.0528) < 1e-9, api.costOf(30, 5, 3, 'peak'))

const failures = fails.filter((f) => !f.startsWith('§ '))
console.log(fails.join('\n'))
console.log('\n结果：' + pass + ' 通过 / ' + failures.length + ' 失败')
console.log(failures.length ? 'FAILED: ' + JSON.stringify(failures) : 'ALL GREEN')
process.exit(failures.length ? 1 : 0)
