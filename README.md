# dsh-tariff-panel

在 DSH 页面内显示 **DeepSeek API 每日峰谷时段、实时价目与成本估算** 的浮动面板。

![面板截图](docs/screenshot.png)

## 功能

- **峰/闲状态**：工作日 09:00–12:00、14:00–18:00（北京时间）为峰时，其余时间为闲时；周末和法定节假日全天闲时（面板里可勾选“今天按法定节假日算”）。
- **24 小时柱状时间轴**：24 根柱子 = 24 小时，柱高表示单价倍数（闲时 1×、峰时 2×），当前小时用细框标出。
- **倒计时**：距离下一次价目切换还有多久，以及切换后会进入峰时还是闲时。
- **价目表**：缓存命中输入、未命中输入、输出三档，闲时/峰时各一列（USD / 1M tokens）。
- **成本估算**：填命中输入、未命中、输出（单位：万 tokens），即时算出闲时/峰时成本（含人民币参考）。
- **自定义颜色**：⚙ 里可改闲时/峰时色。
- **显示项目开关**：状态与倒计时、时间轴、价目表、成本估算、节假日开关、注释文字（浅灰说明行）可单独隐藏。
- **贴边吸附与最小化**：拖动标题栏靠近页面左/右边界（26px 内）时高亮，松手后卡片吸附到该侧并收成细条（显示状态与剩余时长）；点细条从同一侧推回；`–` 按钮固定收成右侧细条。收起/展开走 Web Animations，带定时器兜底。
- 拖动标题栏移动，位置、颜色、勾选项保存在浏览器 `localStorage`。

## 安装

- 通过 DSH 插件市场（Discover）搜索 `dsh-tariff-panel` 安装（收录后可用）。
- 或在本机克隆仓库后按 DSH 插件开发文档装配（见下）。

## 开发

```sh
git clone https://github.com/YangHao1103/dsh-tariff-panel.git
cd dsh-tariff-panel
npm install          # 只安装 jsdom 用于测试
npm test             # 54 + 16 项断言
```

文件结构：

- `lib/index.js`：宿主侧，注册 `/dsh-tariff/panel.js` 路由，并向 index.html 注入脚本（web 用 `tapIndex`，桌面壳用 `webserver/index-inject`）。
- `lib/client.js`：浏览器端入口，兜底把面板脚本拉进页面。
- `assets/panel.js`：面板本体（纯 IIFE + Shadow DOM，无依赖）。
- `cordis.patch.yml`、`package.json`：DSH bundle 清单。

修改 `assets/panel.js` 后只需刷新页面——宿主按 mtime 重新读取，无需重载插件。

## 价目（官方，USD / 1M tokens）

| 项目 | 闲时 | 峰时 |
|---|---|---|
| 输入·缓存命中 | 0.003 | 0.006 |
| 输入·未命中 | 0.15 | 0.30 |
| 输出 | 0.60 | 1.20 |

峰时：工作日 09:00–12:00、14:00–18:00（北京时间）。实际计费以 DeepSeek 官方为准。

## License

MIT
