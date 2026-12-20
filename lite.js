/* Gemini Lite — 页面主逻辑。面板按实例等待，正文由 CSS 自动分块。 */
(function () {
  'use strict';
  if (window.__GMLITE__) return;
  window.__GMLITE__ = true;

  /* ============================================================
   * 1. 配置
   * ============================================================ */
  const DEFAULTS = {
    hud: false,
    float: false,   // 默认就用 Gemini 自己的右侧栏，浮层由按钮手动切
    fold: false,
    timing: true,   // 每轮回答右下角显示时间戳与耗时
    keep: 8,
    rafFps: 0,
    fontPx: 14,      // 整体上移一档后的"标准"
    fontV: 2,        // 档位表版本：旧配置读进来时迁移一次
  };
  /* 配置只有一个来源：扩展弹窗 → chrome.storage → bridge.js → postMessage。
     localStorage 时代的残留不再读，避免两处状态打架。 */
  const CFG = Object.assign({}, DEFAULTS);
  CFG.hud = false;    // 诊断只能从扩展弹窗打开，避免沿用旧版本留下的 true
  CFG.rafFps = 0;     // 同上：默认不接管 rAF

  /* ============================================================
   * 2. CSS —— 立刻注入，不等 manifest 的 css 字段
   *    （content_scripts 配 world:"MAIN" 时 css 字段会被静默忽略）
   * ============================================================ */
  const CSS_TEXT = `
/* 只做三件事：延迟放出面板、浮层定位、正文字号。
   任何 max-width / min-width / box-sizing / width 都不碰 —— 那会把
   Gemini 的 flex、grid 和表格排布打乱，出现错位和黑块。 */
:root { --gml-font: 12px; }

/* 只控制最外层面板。即使在同一页面连续打开报告，新面板首帧也不参与布局。 */
:is(immersive-panel,deep-research-immersive-panel):not(.gml-live):not(:is(immersive-panel,deep-research-immersive-panel) *) {
  display: none !important;
}

/* 放出后：不改 display（交回 Gemini 自己的），只给一个有界高度 + 自己的滚动条。
   Gemini 的原生面板是 position:absolute; height:fit-content，
   没有高度上限就没有滚动容器 —— 5.6 万节点会一路铺到底，
   既滚不动，也要为整棵树付绘制成本（这就是"打开很慢"）。 */
deep-research-immersive-panel.gml-live,
immersive-panel.gml-live {
  height: 100% !important;
  max-height: 100% !important;
  overflow: auto !important;
}

/* 报告正文的大块：离屏的不参与布局/绘制。
   实测这份报告 72 个块、24k 节点，整树强制布局 1054.6ms → 197.5ms（5.3 倍）。
   contain-intrinsic-size 先给一个均值兜底，块被渲染过一次后浏览器自己记住真实高度。 */
:is(immersive-panel,deep-research-immersive-panel).gml-live .markdown-main-panel > * {
  contain-intrinsic-size: auto 240px !important;
  content-visibility: auto !important;
}

/* 面板开合会改对话区高度，浏览器的 scroll anchoring 会挑一个锚点元素保持可见，
   表现就是"自己滚到别处"。这里把这几个滚动容器上的锚定关掉。 */
.chat-history,
.chat-history-scroll-container {
  overflow-anchor: none !important;
}

/* Gemini 用 chat-window 的 immersives-mode 决定 grid 列（527px + 剩余）。
   面板被我们藏起来（.gml-off）或改成浮层（.gml-float）时，那一列必须收掉，
   否则对话永远只有半屏宽。用 :has 在样式层解决，不改 Gemini 的类名 ——
   改类名会让它的状态机把面板整个销毁，之后就没法再"显示报告"了。 */
chat-window.immersives-mode:has(immersive-panel.gml-off),
chat-window.immersives-mode:has(deep-research-immersive-panel.gml-off),
chat-window.immersives-mode:has(immersive-panel.gml-float),
chat-window.immersives-mode:has(deep-research-immersive-panel.gml-float) {
  grid-template-columns: 1fr !important;
}

/* 打印 / 导出 PDF 时必须全部渲染，否则只有首屏 */
@media print {
  :is(immersive-panel,deep-research-immersive-panel).gml-live .markdown-main-panel > *, .gml-folded { content-visibility: visible !important; }
}

deep-research-immersive-panel.gml-live.gml-float,
immersive-panel.gml-live.gml-float {
  position: fixed !important;
  left: 12px !important;
  right: 12px !important;
  display: block !important;   /* 只有浮层自己接管 display */
  height: auto !important;
  overflow: auto !important;
  top: 12px !important;
  bottom: 12px !important;
  width: auto !important;
  max-width: none !important;
  z-index: 2147482000 !important;
  background: Canvas !important;
  border-radius: 12px !important;
  box-shadow: 0 8px 32px rgba(0,0,0,0.35) !important;
}

/* 字号只施加在正文类元素上，图标、按钮、输入框一律不动 */
deep-research-immersive-panel.gml-live p,
deep-research-immersive-panel.gml-live li,
deep-research-immersive-panel.gml-live td,
deep-research-immersive-panel.gml-live th,
deep-research-immersive-panel.gml-live h1,
deep-research-immersive-panel.gml-live h2,
deep-research-immersive-panel.gml-live h3,
deep-research-immersive-panel.gml-live h4,
deep-research-immersive-panel.gml-live h5,
deep-research-immersive-panel.gml-live h6,
deep-research-immersive-panel.gml-live blockquote,
deep-research-immersive-panel.gml-live pre,
deep-research-immersive-panel.gml-live code,
immersive-panel.gml-live p,
immersive-panel.gml-live li,
immersive-panel.gml-live td,
immersive-panel.gml-live th,
immersive-panel.gml-live h1,
immersive-panel.gml-live h2,
immersive-panel.gml-live h3,
immersive-panel.gml-live h4,
immersive-panel.gml-live h5,
immersive-panel.gml-live h6,
immersive-panel.gml-live blockquote,
immersive-panel.gml-live pre,
immersive-panel.gml-live code {
  font-size: var(--gml-font) !important;
  line-height: 1.45 !important;
}

/* KaTeX 默认给 .katex 设了 1.21em，比正文大一号；
   这里是让它和正文同高，上下标仍由 KaTeX 内部的 scriptlevel 缩小。 */
deep-research-immersive-panel.gml-live .katex,
immersive-panel.gml-live .katex {
  font-size: 1em !important;
}

deep-research-immersive-panel.gml-live math,
deep-research-immersive-panel.gml-live math *,
immersive-panel.gml-live math,
immersive-panel.gml-live math * {
  font-size: inherit !important;
}

/* 长代码不撑破面板，只在 pre 上开横向滚动，不动宽度 */
deep-research-immersive-panel.gml-live pre,
immersive-panel.gml-live pre {
  overflow-x: auto !important;
}

/* 每轮对话时间戳与生成耗时（右下角徽标） */
.gml-time-bar {
  display: flex !important;
  justify-content: flex-end !important;
  align-items: center !important;
  width: 100% !important;
  box-sizing: border-box !important;
  padding: 4px 8px 6px 0 !important;
  margin: 4px 0 0 auto !important;
  pointer-events: none !important;
}
.gml-time-badge {
  display: inline-flex !important;
  align-items: center !important;
  gap: 5px !important;
  font-size: 11.5px !important;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
  line-height: 1.4 !important;
  color: rgba(145, 155, 170, 0.85) !important;
  background: rgba(125, 140, 165, 0.08) !important;
  border: 1px solid rgba(125, 140, 165, 0.16) !important;
  border-radius: 6px !important;
  padding: 2px 8px !important;
  font-variant-numeric: tabular-nums !important;
  letter-spacing: 0.2px !important;
  pointer-events: auto !important;
  user-select: none !important;
  transition: background .15s ease, color .15s ease, border-color .15s ease !important;
}
.gml-time-badge:hover {
  background: rgba(125, 140, 165, 0.18) !important;
  border-color: rgba(125, 140, 165, 0.3) !important;
  color: rgba(210, 220, 235, 0.95) !important;
}
.gml-time-badge.gml-time-live {
  border-color: rgba(66, 133, 244, 0.45) !important;
  color: rgba(66, 133, 244, 0.95) !important;
  background: rgba(66, 133, 244, 0.08) !important;
}
html.gml-no-timing .gml-time-bar {
  display: none !important;
}

/* 折叠（默认关闭）：命中的是对话轮次，不是报告面板 */
.gml-folded {
  content-visibility: auto !important;
  contain-intrinsic-size: auto 500px !important;
}

/* 打印/导出成 PDF 时让浮层回到文档流，否则整块 fixed 会被漏掉 */
@media print {
  deep-research-immersive-panel.gml-live.gml-float,
  immersive-panel.gml-live.gml-float {
    position: static !important;
    box-shadow: none !important;
    border-radius: 0 !important;
    overflow: visible !important;
  }
}

::-webkit-scrollbar {
  width: 14px !important;
  height: 14px !important;
}
::-webkit-scrollbar-thumb {
  background: rgba(120,140,180,0.75) !important;
  border-radius: 7px !important;
  border: 2px solid transparent !important;
  background-clip: padding-box !important;
}
::-webkit-scrollbar-track {
  background: rgba(120,120,120,0.15) !important;
}
::-webkit-scrollbar-corner {
  background: rgba(120,120,120,0.15) !important;
}
`;

  (function injectCSS() {
    const put = (root) => {
      if (document.getElementById('gmlite-style')) return;
      const s = document.createElement('style');
      s.id = 'gmlite-style';
      s.textContent = CSS_TEXT;
      (root || document.head || document.documentElement).appendChild(s);
    };
    if (document.head) put(document.head);
    else if (document.documentElement) put(document.documentElement);
    else {
      const mo = new MutationObserver(() => {
        if (document.documentElement) { mo.disconnect(); put(document.documentElement); }
      });
      mo.observe(document, { childList: true, subtree: true });
    }
  })();

  /* 五档：11/12/14/16/18（比上一版整体放大一档）。
     工具条下拉与 popup 必须共用这张表，否则"标准"会落错像素。 */
  const FONT_STEPS = [11, 12, 14, 16, 18];
  const FONT_OPTIONS = [[11, '字号：超小'], [12, '字号：小'], [14, '字号：标准'], [16, '字号：大'], [18, '字号：超大']];
  function nearestFont(v) {
    const n = Number(v) || 14;
    let best = FONT_STEPS[0], d = Infinity;
    for (const step of FONT_STEPS) {
      const dd = Math.abs(step - n);
      if (dd < d) { d = dd; best = step; }
    }
    return best;
  }

  function applyFont() {
    try {
      document.documentElement.style.setProperty('--gml-font', (CFG.fontPx || 14) + 'px');
    } catch (e) {}
  }
  applyFont();

  /* ============================================================
   * 3. 面板：延迟放进布局树 + 浮层切换
   * ============================================================ */
  const PANEL_SEL = 'deep-research-immersive-panel, immersive-panel';
  const PANEL_LIVE = 'deep-research-immersive-panel.gml-live, immersive-panel.gml-live';

  let floatOn = CFG.float === true;
  const panels = new Map();
  const postSetting = patch => window.postMessage({ __gmlite_set: patch }, '*');

  function setFloat(on) {
    floatOn = CFG.float = !!on;
    if (!panels.size) return floatOn;
    const keep = captureScroll();
    for (const el of panels.keys()) {
      el.classList.toggle('gml-float', floatOn && el.classList.contains('gml-live'));
    }
    /* 浮层 = 对话该占满整行；默认位置 = 两列。改完列宽会把对话挤动，所以还原滚动位置。 */
    requestAnimationFrame(() => requestAnimationFrame(() => {
      /* 不再派发 window 的 resize：Gemini 对它会 autoscroll 到最底部，
         把用户正在看的位置冲掉。列宽变化由 CSS 自己完成，这里只还原滚动。 */
      restoreScroll(keep);
    }));
    return floatOn;
  }

  /* 对话区的滚动位置：面板张开会改高度，Gemini 会把对话滚到底部。
     这里在张开的瞬间记下位置，布局稳定后再放回去，并在稍后补两次，
     给 Gemini 自己的 autoscroll 留出时间窗；用户一旦自己滚了就立刻停手。 */
  const KEEP_SEL = '.chat-history, .chat-history-scroll-container, .chat-window';
  let scrollEpoch = 0;
  for (const t of ['wheel', 'touchstart', 'keydown', 'mousedown']) {
    window.addEventListener(t, () => { scrollEpoch++; }, { capture: true, passive: true });
  }
  function captureScroll() {
    const keep = [];
    keep.epoch = ++scrollEpoch;
    try {
      for (const el of document.querySelectorAll(KEEP_SEL)) {
        if (el.scrollHeight > el.clientHeight + 4) keep.push([el, el.scrollTop]);
      }
    } catch (e) {}
    return keep;
  }
  function restoreScroll(keep) {
    if (!keep || !keep.length) return;
    const put = () => {
      if (keep.epoch !== scrollEpoch) return;
      for (const [el, top] of keep) {
        if (!el.isConnected) continue;
        if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
      }
    };
    put();
    setTimeout(put, 200);
    setTimeout(put, 600);
    setTimeout(put, 1200);
  }

  const BODY_SEL = '.markdown-main-panel';
  function clearWait(s) {
    clearTimeout(s.idle);
    clearTimeout(s.deadline);
    clearTimeout(s.hint);
    s.notice?.remove();
    s.notice = null;
  }

  function showOne(s, on) {
    clearWait(s);
    s.mode = on ? 'live' : 'hidden';
    const el = s.el;
    const keep = captureScroll();
    el.classList.toggle('gml-off', !on);
    el.classList.toggle('gml-float', on && floatOn);
    el.classList.toggle('gml-live', on);
    if (on) ensureToolbar(s);
    requestAnimationFrame(() => requestAnimationFrame(() => restoreScroll(keep)));
    sync();
  }

  function showPanel(on) {
    for (const s of panels.values()) showOne(s, on);
  }

  function showWaitHint(s) {
    if (s.mode !== 'waiting' || !s.el.isConnected || s.notice) return;
    const notice = s.notice = document.createElement('div');
    notice.dataset.gmlWaiting = '1';
    notice.style.cssText = 'position:fixed;right:18px;bottom:72px;z-index:2147483500;' +
      'padding:10px 14px;background:#232832;color:#fff;border-radius:10px;font:13px system-ui';
    notice.append('报告内容仍在加载 ');
    const open = document.createElement('button');
    open.style.cssText = btnCss();
    open.textContent = '立即显示';
    open.onclick = () => showOne(s,true);
    notice.append(open);
    const md = document.createElement('button');
    md.style.cssText = btnCss();
    md.textContent = '下载当前内容 (.md)';
    md.onclick = async () => {
      md.disabled = true;
      try {
        if (!s.body?.childElementCount) throw Error('空报告');
        await window.__gmExport.saveMarkdown({panel:s.el});
        md.textContent = '已发起下载';
      } catch { md.textContent = '内容未就绪，重试'; }
      finally { md.disabled = false; }
    };
    notice.append(md);
    document.body.append(notice);
  }

  // 变更期间只重置安静窗口，在暂停后才数一次元素。45 秒期限独立于安静窗口。
  function settle(s) {
    clearTimeout(s.idle);
    s.idle = setTimeout(() => {
      if (!s.el.isConnected || s.mode !== 'waiting') return;
      const root = s.body || s.el;
      const size = root.getElementsByTagName('*').length;
      if (!size && !root.textContent.trim()) return;
      const delay = !s.body ? 6000 : size < 2000 ? 900 : size < 10000 ? 2000 : size < 30000 ? 4000 : 6000;
      s.idle = setTimeout(() => {
        if (s.el.isConnected && s.mode === 'waiting') showOne(s,true);
      }, delay - 800);
    }, 800);
  }

  function waitForPanel(s) {
    clearWait(s);
    s.mode = 'waiting';
    s.el.classList.remove('gml-live','gml-float','gml-off');
    s.deadline = setTimeout(() => {
      if (s.el.isConnected && s.mode === 'waiting') showOne(s,true);
    }, 45000);
    s.hint = setTimeout(() => showWaitHint(s), 1400);
    settle(s);
  }

  function trackPanel(el) {
    if (panels.has(el) || !el.isConnected || el.parentElement?.closest(PANEL_SEL)) return;
    const s = { el, body: el.querySelector(BODY_SEL), mode: 'waiting' };
    panels.set(el, s);
    s.observer = new MutationObserver(records => {
      if (!el.isConnected) return;
      // Gemini 可能复用外壳。正文节点更换时重新计时，流式追加则不重新隐藏。
      const previous = s.body;
      if (!previous || !el.contains(previous)) s.body = el.querySelector(BODY_SEL);
      const changedRoot = previous !== s.body;
      const replacedContents = !changedRoot && s.body && records.some(r =>
        r.target === s.body && r.removedNodes.length > 0 &&
        !r.previousSibling && !r.nextSibling && r.removedNodes[0].nodeType === 1);
      if (changedRoot || replacedContents) {
        s.job?.abort();
        // 在等待中更换 DOM 只重置安静窗口，避免流式重绘无限延长总期限。
        if (s.mode !== 'waiting' && (previous || s.mode !== 'hidden')) waitForPanel(s);
        else if (s.mode === 'waiting') settle(s);
      } else if (s.mode === 'waiting' && records.some(r => !s.body || s.body.contains(r.target))) {
        settle(s);
      }
      if (s.mode === 'live' && !s.toolbar?.isConnected) ensureToolbar(s);
    });
    s.observer.observe(el, {subtree:true, childList:true, characterData:true});
    waitForPanel(s);
  }

  function releasePanels() {
    for (const [el,s] of panels) {
      if (el.isConnected && !el.parentElement?.closest(PANEL_SEL)) continue;
      clearWait(s);
      s.observer.disconnect();
      s.job?.abort();
      clearTimeout(s.exportTimer);
      s.toolbar?.remove();
      el.classList.remove('gml-live','gml-off','gml-float');
      panels.delete(el);
    }
  }

  /* ============================================================
   * 4. 面板顶部的两个按钮（默认位置 / 收起）
   * ============================================================ */
  function btnCss() {
    return 'padding:6px 13px;border-radius:8px;cursor:pointer;' +
      'border:1px solid rgba(255,255,255,.28);background:rgba(40,44,52,.96);' +
      'color:#e8eaed;font:600 12px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.45);pointer-events:auto;-webkit-user-select:none;';
  }

  function closeMenus(ev) {
    if (ev.type === 'keydown' && ev.key !== 'Escape') return;
    for (const s of panels.values()) {
      if (s.menu && !s.menu.parentNode.contains(ev.target)) s.menu.style.display = 'none';
      if (s.menu && ev.key === 'Escape') s.menu.style.display = 'none';
    }
  }
  document.addEventListener('pointerdown', closeMenus, true);
  document.addEventListener('keydown', closeMenus, true);

  function ensureToolbar(s) {
    if (s.toolbar?.isConnected) return;
    const pnl = s.el;
    let toolbar, btnFloat, btnHide, fontSel, exportWrap, btnExport, exportMenu;
    function flashExport(msg) {
      exportMenu.style.display = 'none';
      btnExport.textContent = msg;
      clearTimeout(s.exportTimer);
      s.exportTimer = setTimeout(() => {btnExport.textContent = '⤓ 导出';}, 1800);
    }

    toolbar = document.createElement('div');
    toolbar.setAttribute('data-gmlbar', '1');
    toolbar.style.cssText =
      'position:absolute;top:10px;left:0;right:0;pointer-events:none;' +
      'z-index:2147483500;display:flex;justify-content:center;gap:8px;';

    btnFloat = document.createElement('button');
    btnFloat.type = 'button';
    btnFloat.style.cssText = btnCss();
    btnFloat.title = '在浮层和 Gemini 默认位置之间切换';
    btnFloat.textContent = floatOn ? '⤢ 默认位置' : '⛶ 浮层';
    btnFloat.onclick = (ev) => {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      setFloat(!floatOn);
      postSetting({float:floatOn});
      sync();
    };
    btnFloat.addEventListener('mousedown', (ev) => ev.stopPropagation(), true);

    btnHide = document.createElement('button');
    btnHide.type = 'button';
    btnHide.style.cssText = btnCss();
    btnHide.title = '收起报告面板（可从扩展图标重新打开）';
    btnHide.textContent = '✕ 收起';
    btnHide.onclick = (ev) => {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      showOne(s,false);
      sync();
    };
    btnHide.addEventListener('mousedown', (ev) => ev.stopPropagation(), true);

    /* 面板上的字号档位：写回 storage，由 bridge 推给页面，重开页面后仍然是这一档 */
    fontSel = document.createElement('select');
    fontSel.setAttribute('data-gmlfont', '1');
    fontSel.title = '报告字号';
    fontSel.style.cssText = btnCss() + ';cursor:pointer;padding:5px 6px;';
    /* 档位表只此一份：FONT_STEPS 与 LABELS 必须同序，否则"标准"会落到 12px 而不是 14px */
    for (const [v, t] of FONT_OPTIONS) {
      const o = document.createElement('option');
      o.value = String(v);
      o.textContent = t;
      fontSel.appendChild(o);
    }
    fontSel.value = String(nearestFont(CFG.fontPx || 14));
    fontSel.onchange = (ev) => {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      const px = Number(fontSel.value) || 12;
      CFG.fontPx = px;
      applyFont();
      try { window.postMessage({ __gmlite_set: { fontPx: px } }, '*'); } catch (e) {}
      sync();
    };
    fontSel.addEventListener('mousedown', (ev) => ev.stopPropagation(), true);

    /* 导出：全部在页面本地完成。Gemini 自带的「导出到 Google 文档」会把整棵
       报告 DOM 交给 Docs API，几百个公式逐个转码，主线程必死 —— 这里直接
       序列化成文本下载，不联网、不转码。 */
    exportWrap = document.createElement('span');
    exportWrap.style.cssText = 'position:relative;display:inline-block;';

    btnExport = document.createElement('button');
    btnExport.type = 'button';
    btnExport.style.cssText = btnCss();
    btnExport.title = '导出这份报告（本地生成，不走 Google 文档）';
    btnExport.textContent = '⤓ 导出';
    btnExport.addEventListener('mousedown', (ev) => ev.stopPropagation(), true);

    exportMenu = document.createElement('div');
    exportMenu.setAttribute('data-gmlexport', '1');
    exportMenu.style.cssText =
      'position:absolute;top:calc(100% + 6px);right:0;width:200px;display:none;' +
      'flex-direction:column;gap:2px;padding:6px;border-radius:10px;z-index:2147483600;' +
      'background:rgba(32,35,42,.98);border:1px solid rgba(255,255,255,.18);' +
      'box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:auto;';
    exportMenu.addEventListener('mousedown', (ev) => ev.stopPropagation(), true);

    const EXPORTS = [
      ['Markdown (.md)', 'saveMarkdown'],
      ['Word (.docx)', 'saveDocx'],
      ['网页 (.html)', 'saveHtml'],
      ['复制 Markdown', 'copyMarkdown']
    ];
    for (const [label, method] of EXPORTS) {
      const it = document.createElement('button');
      it.type = 'button';
      it.textContent = label;
      it.style.cssText = 'display:block;width:100%;text-align:left;cursor:pointer;' +
        'padding:7px 10px;border-radius:7px;border:0;background:transparent;' +
        'color:#e8eaed;font:500 12px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;';
      it.onmouseenter = () => { it.style.background = 'rgba(255,255,255,.10)'; };
      it.onmouseleave = () => { it.style.background = 'transparent'; };
      it.onclick = async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (s.job) return;
        exportMenu.style.display = 'none';
        clearTimeout(s.exportTimer);
        const controller = s.job = new AbortController();
        const copying = method === 'copyMarkdown';
        btnExport.textContent = '准备中 · 取消';
        try {
          await window.__gmExport[method]({
            panel:pnl, signal:controller.signal,
            progress:percent => {btnExport.textContent = percent + '% · 取消';}
          });
          flashExport(copying ? '✓ 已复制' : '✓ 已发起下载');
        } catch (e) {
          flashExport(e.name === 'AbortError' ? '已取消' : copying ? '复制失败' : '导出失败');
        } finally { s.job = null; }
      };
      exportMenu.appendChild(it);
    }

    btnExport.onclick = (ev) => {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      if (s.job) { s.job.abort(); return; }
      exportMenu.style.display = exportMenu.style.display === 'flex' ? 'none' : 'flex';
    };

    exportWrap.append(btnExport, exportMenu);
    toolbar.append(btnFloat, fontSel, exportWrap, btnHide);

    Object.assign(s, {toolbar, btnFloat, fontSel, menu:exportMenu});
    pnl.insertBefore(toolbar, pnl.firstChild);
  }

  /* ============================================================
   * 5. HUD —— 默认关闭，只从扩展弹窗打开
   * ============================================================ */
  let hud = null, line1 = null, line2 = null, line3 = null, btnRaf = null, btnFold = null, btnPanel = null;
  const stat = { rawFrames: 0, callbacks: 0, costMs: 0, reflowMs: -1, longTasks: 0, folded: 0, rounds: 0 };
  let lo = null, lt = null;

  function buildHUD() {
    if (hud || !document.body) return;
    hud = document.createElement('div');
    hud.style.cssText =
      'position:fixed;right:14px;bottom:14px;z-index:2147483000;' +
      'font:11.5px/1.55 ui-monospace,Consolas,monospace;' +
      'background:rgba(18,20,26,.94);color:#dfe3e8;border:1px solid rgba(255,255,255,.15);' +
      'border-radius:10px;padding:9px 11px;box-shadow:0 8px 28px rgba(0,0,0,.5);min-width:196px;';
    const mk = () => { const d = document.createElement('div'); d.style.cssText = 'white-space:pre'; return d; };
    line1 = mk(); line2 = mk(); line3 = mk();
    hud.append(line1, line2, line3);

    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:6px;margin-top:8px';
    const bs = 'flex:1;font:inherit;color:#dfe3e8;cursor:pointer;background:rgba(255,255,255,.09);' +
      'border:1px solid rgba(255,255,255,.15);border-radius:6px;padding:3px 6px;';

    btnRaf = document.createElement('button');
    btnRaf.style.cssText = bs;
    btnRaf.onclick = () => {
      const seq = [0, 60, 120, 240];
      CFG.rafFps = seq[(seq.indexOf(CFG.rafFps) + 1) % seq.length];
      syncRaf();
      sync();
    };

    btnFold = document.createElement('button');
    btnFold.style.cssText = bs;
    btnFold.onclick = () => {
      CFG.fold = !CFG.fold;
      postSetting({fold:CFG.fold});
      syncFold();
      sync();
    };

    btnPanel = document.createElement('button');
    btnPanel.style.cssText = bs;
    btnPanel.onclick = () => {
      const live = !!document.querySelector(PANEL_LIVE);
      showPanel(!live);
      sync();
    };

    const x = document.createElement('button');
    x.textContent = '×';
    x.style.cssText = bs + 'width:24px;flex:0 0 auto';
    x.onclick = () => setHud(false);

    bar.append(btnRaf, btnFold, btnPanel, x);
    hud.appendChild(bar);
    document.body.appendChild(hud);
    sync();
  }

  function destroyHUD() {
    if (hud) { try { hud.remove(); } catch (e) {} }
    hud = line1 = line2 = line3 = btnRaf = btnFold = btnPanel = null;
  }

  function setHud(on, persist = true) {
    CFG.hud = !!on;
    if (CFG.hud) buildHUD();
    else destroyHUD();
    syncObservers();
    syncHudTimer();
    if (!persist) return;
    /* 页面里点 × 也能让弹窗里的勾选跟着变：把真实值回写给 bridge */
    try { window.postMessage({ __gmlite_state: { hud: CFG.hud } }, '*'); } catch (e) {}
  }


  function sync() {
    for (const {fontSel,btnFloat} of panels.values()) {
      if (fontSel) fontSel.value = String(nearestFont(CFG.fontPx));
      if (btnFloat) btnFloat.textContent = floatOn ? '⤢ 默认位置' : '⛶ 浮层';
    }
    if (btnRaf) btnRaf.textContent = CFG.rafFps ? ('限帧 ' + CFG.rafFps) : '限帧 关';
    if (btnFold) btnFold.textContent = CFG.fold ? '折叠 开' : '折叠 关';
    if (btnPanel) btnPanel.textContent = document.querySelector(PANEL_LIVE) ? '报告 显示' : '报告 隐藏';
  }

  /* ============================================================
   * 6. rAF 限帧 —— 默认不接管
   * ============================================================ */
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCancel = window.cancelAnimationFrame.bind(window);
  const q = new Map();
  let nid = 1, sched = false, lastRun = 0, rafOn = false;

  function pump() {
    sched = false;
    const now = performance.now();
    if (CFG.rafFps > 0 && now - lastRun < (1000 / CFG.rafFps) - 0.4) { schedule(); return; }
    lastRun = now;
    const batch = [];
    for (const cb of q.values()) batch.push(cb);
    q.clear();
    if (!batch.length) return;
    const t0 = performance.now();
    for (const cb of batch) { try { cb(now); } catch (e) {} }
    stat.costMs += performance.now() - t0;
    stat.callbacks += batch.length;
  }
  function schedule() {
    if (sched || q.size === 0) return;
    sched = true;
    nativeRAF(pump);
  }
  const rafWrap = function (cb) {
    if (typeof cb !== 'function') return 0;
    const id = nid++;
    q.set(id, cb);
    schedule();
    return id;
  };
  const cancelWrap = function (id) {
    if (q.delete(id)) return;
    nativeCancel(id);
  };

  function syncRaf() {
    if (CFG.rafFps > 0 && !rafOn) {
      rafOn = true;
      window.requestAnimationFrame = rafWrap;
      window.cancelAnimationFrame = cancelWrap;
    } else if (CFG.rafFps <= 0 && rafOn) {
      rafOn = false;
      q.clear();
      window.requestAnimationFrame = nativeRAF;
      window.cancelAnimationFrame = nativeCancel;
    }
  }

  /* ============================================================
   * 7. 轮次折叠 —— 默认关闭，关着就不装观察器
   * ============================================================ */
  const ROUND_SEL = 'in-place-response-shell.conversation-container, pending-request.conversation-container';
  let foldT = null;

  function applyFold() {
    if (!CFG.fold) return;
    let list = Array.from(document.querySelectorAll(ROUND_SEL));
    if (list.length < 2) list = Array.from(document.querySelectorAll('.conversation-container'));
    stat.rounds = list.length;
    const hotFrom = Math.max(0, list.length - CFG.keep);
    let folded = 0;
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (i < hotFrom) {
        if (!el.classList.contains('gml-folded')) el.classList.add('gml-folded');
        folded++;
      } else if (el.classList.contains('gml-folded')) {
        el.classList.remove('gml-folded');
      }
    }
    stat.folded = folded;
  }

  function scheduleFold(d) {
    if (!CFG.fold) return;
    if (foldT) clearTimeout(foldT);
    foldT = setTimeout(() => { foldT = null; applyFold(); }, d || 800);
  }

  function syncFold() {
    clearTimeout(foldT);
    if (CFG.fold) scheduleFold(100);
    else {
      for (const el of document.querySelectorAll('.gml-folded')) el.classList.remove('gml-folded');
      stat.folded = 0;
    }
  }

  /* ============================================================
   * 7.5 每轮对话时间戳与生成耗时（右下角徽标）
   * ============================================================ */
  const TIME_KEY = 'gml_times_v2';
  const MESSAGE_SEL = '[data-message-id],[data-response-id],model-response[id]';
  let activeReq = null, timingTick = null, historyTask = null;
  const timeLabel = date => date.toTimeString().slice(0,8);

  function loadTimes() {
    try {
      const data = JSON.parse(localStorage.getItem(TIME_KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch { return []; }
  }

  function messageId(el) {
    const node = el.matches(MESSAGE_SEL) ? el : el.querySelector(MESSAGE_SEL);
    return node?.getAttribute('data-message-id') || node?.getAttribute('data-response-id') || node?.id;
  }

  function clearTimes() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('gml_times_')) localStorage.removeItem(key);
      }
    } catch {}
    for (const bar of document.querySelectorAll('[data-gml-time]')) bar.remove();
  }

  function responseHost(el) {
    return el.querySelector('model-response, .model-response, .response-container') || el;
  }

  function stamp(host, rec, live = false) {
    let bar = host.querySelector('.gml-time-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'gml-time-bar';
      bar.dataset.gmlTime = 'true';
      host.appendChild(bar);
    }
    let badge = bar.firstElementChild;
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'gml-time-badge';
      bar.append(badge);
    }
    badge.classList.toggle('gml-time-live', live);
    badge.title = live ? '生成中…' : new Date(rec.start).toLocaleString();
    const label = timeLabel(new Date(rec.start)) + ' · 耗时 ' + (rec.ms / 1000).toFixed(1) + 's' + (live ? '…' : '');
    if (badge.textContent !== label) badge.textContent = label;
  }

  function restoreTimes() {
    if (!CFG.timing || document.hidden) return;
    const byId = new Map(loadTimes().filter(r => r?.id).map(r => [r.id,r]));
    if (!byId.size) return;
    for (const round of document.querySelectorAll('.conversation-container')) {
      const host = responseHost(round);
      const rec = byId.get(messageId(host) || messageId(round));
      if (rec && !host.querySelector('.gml-time-bar')) stamp(host,rec);
    }
  }

  function checkTiming() {
    clearTimeout(timingTick);
    if (!CFG.timing || document.hidden) return;
    const pending = document.querySelector('pending-request');
    if (!activeReq && pending) { startRequest(); clearTimeout(timingTick); }
    if (!activeReq) return;
    const req = activeReq;
    const ms = performance.now() - req.tick;
    const stop = !pending && document.querySelector(
      'button[aria-label*="Stop generating" i],button[aria-label*="停止生成"],button[aria-label*="停止回答"],mat-icon[data-mat-icon-name="stop"]'
    );
    const generating = pending || (stop && stop.getClientRects().length);
    if (generating) req.seen = true;
    if (generating || (!req.seen && ms < 4000)) {
      if (generating) {
        const node = pending || latestRound();
        if (node) stamp(responseHost(node),{start:req.start,ms},true);
      }
      timingTick = setTimeout(checkTiming,500);
      return;
    }
    activeReq = null;
    if (!req.seen) return;
    const round = latestRound();
    if (!round || (req.chat && req.chat !== chatId())) return;
    const host = responseHost(round);
    const id = messageId(host) || messageId(round);
    const rec = {id, start:req.start, ms:Math.round(ms)};
    stamp(host,rec);
    if (id) {
      try {
        const list = loadTimes().filter(item => item?.id && item.id !== id);
        localStorage.setItem(TIME_KEY, JSON.stringify([...list.slice(-99),rec]));
      } catch {}
    }
  }

  function chatId() { return location.pathname.match(/\/app\/([\w-]+)/)?.[1]; }
  function latestRound() {
    const rounds = document.getElementsByClassName('conversation-container');
    return rounds[rounds.length - 1];
  }
  function startRequest() {
    if (!CFG.timing || activeReq) return;
    activeReq = {tick:performance.now(),start:Date.now(),chat:chatId(),seen:false};
    if (!document.hidden) timingTick = setTimeout(checkTiming,100);
  }
  function syncTiming() {
    document.documentElement?.classList.toggle('gml-no-timing',!CFG.timing);
    clearTimeout(timingTick);
    if (!CFG.timing) { activeReq = null; return; }
    restoreTimes();
    checkTiming();
  }
  window.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || ev.isComposing || ev.shiftKey || ev.ctrlKey || ev.altKey) return;
    if (document.activeElement?.matches('textarea,[contenteditable=true]')) startRequest();
  },true);
  window.addEventListener('click',ev => {
    if (ev.target.closest?.('button.send-button,button[aria-label*="send" i],button[aria-label*="发送"]')) startRequest();
  },true);

  // 页面只负责发现新增面板和对话。正文追加、计时徽标更新不会触发全局重扫。
  const DISCOVER = PANEL_SEL + ', pending-request, .conversation-container, model-response';
  function discover(el) {
    if (el.matches(PANEL_SEL)) trackPanel(el);
    else {
      if (el.matches('pending-request')) {
        startRequest();
        if (activeReq) activeReq.seen = true;
      }
      if (CFG.fold) scheduleFold(300);
      if (CFG.timing && !historyTask) {
        historyTask = setTimeout(() => {historyTask = null; restoreTimes();},150);
      }
    }
  }
  const pageObserver = new MutationObserver(records => {
    if (panels.size && records.some(r => r.removedNodes.length)) releasePanels();
    for (const r of records) {
      if (!r.addedNodes.length || r.target.closest?.(PANEL_SEL + ',.gml-time-bar,[data-gml-waiting],model-response')) continue;
      for (const el of r.addedNodes) {
        if (el.nodeType !== 1 || !el.isConnected) continue;
        if (el.matches(DISCOVER)) discover(el);
        if (el.childElementCount && !el.matches(PANEL_SEL)) el.querySelectorAll(DISCOVER).forEach(discover);
      }
    }
  });

  /* ============================================================
   * 8. 观察器：只在 HUD 打开时才装
   * ============================================================ */
  function syncObservers() {
    if (CFG.hud && !lo) {
      try {
        lo = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            const s = (e.scripts || []).slice().sort((a, b) => b.duration - a.duration)[0];
            if (!s) continue;
            window.__gmlLoAF = (window.__gmlLoAF || []);
            window.__gmlLoAF.push(Math.round(e.duration) + '|' + String(s.sourceFunctionName || 'anon').slice(0, 26));
            while (window.__gmlLoAF.length > 40) window.__gmlLoAF.shift();
          }
        });
        lo.observe({ type: 'long-animation-frame', buffered: true });
      } catch (e) { lo = null; }
      try {
        lt = new PerformanceObserver((l) => { stat.longTasks += l.getEntries().length; });
        lt.observe({ entryTypes: ['longtask'] });
      } catch (e) { lt = null; }
    } else if (!CFG.hud) {
      if (lo) { try { lo.disconnect(); } catch (e) {} lo = null; }
      if (lt) { try { lt.disconnect(); } catch (e) {} lt = null; }
    }
  }

  /* ============================================================
   * 9. 每秒采样 —— 只有 HUD 打开才跑
   * ============================================================ */
  let hudTimer;
  function syncHudTimer() {
    clearInterval(hudTimer);
    if (CFG.hud && !document.hidden) hudTimer = setInterval(sampleHud,1000);
  }
  function sampleHud() {
    if (!CFG.hud || !hud) return;

    let reflow = -1;
    try {
      const t = performance.now();
      void document.body.offsetHeight;
      reflow = Math.round((performance.now() - t) * 10) / 10;
    } catch (e) {}
    stat.reflowMs = reflow;

    sync();
    if (line1) {
      line1.textContent = '回调 ' + stat.callbacks + '/s   耗时 ' + Math.round(stat.costMs) + 'ms/s\n' +
        '强制reflow ' + reflow + 'ms';
      line2.textContent = '轮次 ' + stat.rounds + '  折叠 ' + stat.folded + '\n长任务 ' + stat.longTasks;
      line3.textContent = 'JS堆 ' + (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : '?') + 'MB';
    }
    stat.rawFrames = 0; stat.callbacks = 0; stat.costMs = 0;
  }

  /* ============================================================
   * 10. 外部配置 / 命令（来自扩展弹窗，经 bridge.js 转发）
   * ============================================================ */
  function applyCfg(c) {
    if (!c || typeof c !== 'object') return;
    if (typeof c.hud === 'boolean' && CFG.hud !== c.hud) setHud(c.hud,false);
    if (typeof c.float === 'boolean' && floatOn !== c.float) setFloat(c.float);
    if (typeof c.fold === 'boolean' && CFG.fold !== c.fold) { CFG.fold = c.fold; syncFold(); }
    if (typeof c.timing === 'boolean' && CFG.timing !== c.timing) { CFG.timing = c.timing; syncTiming(); }
    if (FONT_STEPS.includes(c.fontPx)) { CFG.fontPx = c.fontPx; applyFont(); }
    sync();
  }

  window.addEventListener('message', ev => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const d = ev.data;
    if (d?.__gmlite_cfg) applyCfg(d.__gmlite_cfg);
    if (d?.__gmlite_cmd === 'show') showPanel(true);
    if (d?.__gmlite_cmd === 'hide') showPanel(false);
    if (d?.__gmlite_cmd === 'clearTimes') clearTimes();
  });

  /* ============================================================
   * 11. Console 接口
   * ============================================================ */
  window.__gmlite = {
    panel: on => showPanel(!!on),
    float: (on) => { setFloat(!!on); sync(); return floatOn; },
    hud: (on) => { setHud(!!on); return CFG.hud; },
    fps: (n) => { CFG.rafFps = n | 0; syncRaf(); sync(); },
    fold: (on, keep) => { CFG.fold = !!on; if (keep != null) CFG.keep = keep | 0; syncFold(); sync(); },
    timing: (on) => { CFG.timing = !!on; syncTiming(); return CFG.timing; },
    cfg: () => Object.assign({}, CFG),
    stats: () => Object.assign({}, stat),
    reflow: () => { const t = performance.now(); void document.body.offsetHeight; return performance.now() - t; },
  };

  /* ============================================================
   * 12. 启动
   * ============================================================ */
  function boot() {
    applyFont();
    document.querySelectorAll(PANEL_SEL).forEach(trackPanel);
    pageObserver.observe(document.documentElement, {subtree:true, childList:true});
    if (CFG.hud) buildHUD();
    syncTiming();
    syncFold();
  }
  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded',boot,{once:true});
  document.addEventListener('visibilitychange', () => {
    syncHudTimer();
    syncTiming();
  });

  try { window.postMessage({ __gmlite_want_cfg: true }, '*'); } catch (e) {}
})();
