/**
 * dsh-tariff-panel — 浏览器端入口
 *
 * 客户端插件在页面里运行，这里只负责把真正的面板脚本（宿主路由 /dsh-tariff/panel.js）拉进来。
 * 面板本体与宿主注入通道共用同一份 assets/panel.js，靠 window.__DSH_TARIFF_PANEL__ 去重。
 */
window.__ModuleLoader__.load({
	id: "dsh-tariff-panel",
	factory: () => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const inject = [];

		const ROUTE = "/dsh-tariff/panel.js";

		function loadPanel() {
			try {
				if (window.__DSH_TARIFF_PANEL__) return;
				if (document.querySelector('script[data-dsh-tariff-panel]')) return;
				const s = document.createElement("script");
				s.src = ROUTE;
				s.async = true;
				s.setAttribute("data-dsh-tariff-panel", "");
				s.onerror = () => {};
				(document.head || document.documentElement).appendChild(s);
			} catch (err) {}
		}

		function apply(ctx) {
			loadPanel();
			try {
				// 页面热更新 / 重挂时兜底：若脚本没跑起来（例如宿主路由暂未就绪），下次可见时再试一次。
				const timer = window.setInterval(() => {
					if (window.__DSH_TARIFF_PANEL__) {
						window.clearInterval(timer);
						return;
					}
					loadPanel();
				}, 3000);
				const stop = window.setTimeout(() => window.clearInterval(timer), 60000);
				if (ctx && typeof ctx.effect === "function") {
					ctx.effect(() => () => {
						window.clearTimeout(stop);
						window.clearInterval(timer);
					});
				}
			} catch (err) {}
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
