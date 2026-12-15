/**
 * dsh-tariff-panel — 宿主侧
 *
 * 只做两件事：
 *  1) 把 assets/panel.js 通过本机路由 /dsh-tariff/panel.js 发出去（no-store）；
 *  2) 两种页面注入通道都挂上（与 dsh-whale-widget 同款）：
 *     - web 形态：webServer.tapIndex 改写 index.html；
 *     - 桌面壳：webserver/index-inject 推结构化内联 script 行（行内自建 <script src> 并吞掉 onerror，
 *       路由不在时静默失败，不会拖垮 app 启动）。
 * 前端逻辑全部在 assets/panel.js 里，页面侧靠 window.__DSH_TARIFF_PANEL__ 去重。
 */
import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ASSET_PATH = join(HERE, '..', 'assets', 'panel.js')
const ROUTE = '/dsh-tariff/panel.js'

const INLINE_LOADER =
  '(function(){try{var d=document.body||document.head||document.documentElement;if(!d)return;' +
  'if(window.__DSH_TARIFF_PANEL__)return;' +
  'var s=document.createElement("script");s.src="' + ROUTE + '";' +
  's.onerror=function(){};s.async=true;d.appendChild(s)}catch(e){}})()'

export default {
  name: 'dsh-tariff-panel',
  apply(root) {
    // 每次请求比对 mtime：改完 assets/panel.js 后刷新页面即生效，无需重载插件
    let cached = ''
    let cachedMtime = 0
    const script = () => {
      try {
        const mtime = statSync(ASSET_PATH).mtimeMs
        if (mtime !== cachedMtime || !cached) {
          cached = readFileSync(ASSET_PATH, 'utf8')
          cachedMtime = mtime
        }
      } catch (err) { cached = '' }
      return cached
    }

    // ① 桌面壳唯一通道：结构化注入行（宿主启动时收集一次）
    const rowDisposers = []
    root.effect(() => () => {
      for (const dispose of rowDisposers) {
        try { dispose() } catch (err) {}
      }
    })
    rowDisposers.push(root.on('webserver/index-inject', (table) => {
      try {
        if (!Array.isArray(table)) return
        for (const row of table) {
          if (!row) continue
          if (row.kind === 'script' && typeof row.text === 'string' && row.text.indexOf(ROUTE) >= 0) return
          if (row.kind === 'script-src' && row.src === ROUTE) return
        }
        table.push({ kind: 'script', placement: 'body', text: INLINE_LOADER })
      } catch (err) {}
    }))

    // ② web / 桌面共用的静态路由 + web 形态的 tapIndex
    const disposers = []
    root.inject(['webServer'], (ctx) => {
      try {
        disposers.push(ctx.webServer.register({
          kind: 'exact',
          path: ROUTE,
          handler: (req, res) => {
            const body = script()
            try {
              res.writeHead(200, {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-store, no-cache, must-revalidate',
                'Content-Length': Buffer.byteLength(body),
              })
              res.end(body)
            } catch (err) {
              try { res.statusCode = 500; res.end('') } catch (err2) {}
            }
          },
        }))
      } catch (err) {}

      try {
        disposers.push(ctx.webServer.tapIndex((html) => {
          if (typeof html !== 'string' || html.indexOf(ROUTE) !== -1) return html
          const tag = '<script defer src="' + ROUTE + '"></script>'
          if (html.indexOf('</body>') !== -1) return html.replace('</body>', tag + '</body>')
          return html + tag
        }))
      } catch (err) {}

      ctx.effect(() => () => {
        for (const dispose of disposers) {
          try { dispose() } catch (err) {}
        }
      })
    })
  },
}
