/**
 * Client half of 职场工作台 (v2 visual).
 * Registers the main panel key "dsh-workbench" + its sidebar entry.
 * Four widgets: 下班倒计时 / 便签墙 / 番茄钟 / 每日复盘.
 */
window.__ModuleLoader__.load({
  id: 'dsh-andy-workbench',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const API = (() => {
      try { return new URL('api/workbench', document.baseURI).pathname.replace(/\/$/, ''); }
      catch (e) { return '/api/workbench'; }
    })();

    const pad2 = (n) => String(n).padStart(2, '0');
    const dateStr = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    const todayStr = () => dateStr(new Date());
    const uid = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const clampInt = (v, lo, hi, fb) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fb;
      return Math.min(hi, Math.max(lo, Math.round(n)));
    };
    const CN_WEEK = ['日', '一', '二', '三', '四', '五', '六'];
    const cnDate = (d) => d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + CN_WEEK[d.getDay()];

    const CATEGORIES = ['待办', '工作', '灵感', '生活'];
    const COLOR_KEYS = ['yellow', 'purple', 'green', 'blue', 'pink', 'orange'];
    const NOTE_COLORS = {
      yellow: '#fff0b3',
      purple: '#ebe0ff',
      green: '#d9f2e2',
      blue: '#dcebff',
      pink: '#ffe1e6',
      orange: '#ffe7cc',
    };

    function normalizeState(raw) {
      const src = raw && typeof raw === 'object' ? raw : {};
      return {
        version: 1,
        offTime: typeof src.offTime === 'string' && /^\d{2}:\d{2}$/.test(src.offTime) ? src.offTime : '18:00',
        notes: Array.isArray(src.notes) ? src.notes.filter((n) => n && typeof n.text === 'string' && n.text.trim()) : [],
        reviews: src.reviews && typeof src.reviews === 'object' && !Array.isArray(src.reviews) ? src.reviews : {},
        pomodoro: {
          focusMin: clampInt(src.pomodoro && src.pomodoro.focusMin, 1, 180, 25),
          breakMin: clampInt(src.pomodoro && src.pomodoro.breakMin, 1, 60, 5),
        },
      };
    }

    // ------------------------------------------------------------------
    // 番茄钟 store：模块级，切页/切到聊天时计时不丢、到点照常提醒
    // ------------------------------------------------------------------
    const pomo = {
      phase: 'focus',
      running: false,
      remainingSec: 25 * 60,
      endsAt: 0,
      focusMin: 25,
      breakMin: 5,
      message: '',
    };
    const pomoSubs = new Set();
    let pomoTimer = null;
    let pomoAudio = null;

    function pomoEmit() { pomoSubs.forEach((fn) => { try { fn(); } catch (e) { /* noop */ } }); }

    function pomoEnsureAudio() {
      try {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        if (!pomoAudio) pomoAudio = new C();
        if (pomoAudio.state === 'suspended') pomoAudio.resume();
        return pomoAudio;
      } catch (e) { return null; }
    }

    function pomoBeep() {
      const ac = pomoEnsureAudio();
      if (!ac) return;
      try {
        [0, 0.28, 0.56].forEach((t) => {
          const o = ac.createOscillator();
          const g = ac.createGain();
          o.type = 'sine';
          o.frequency.value = 880;
          g.gain.setValueAtTime(0.0001, ac.currentTime + t);
          g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.2);
          o.connect(g); g.connect(ac.destination);
          o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.22);
        });
      } catch (e) { /* noop */ }
    }

    function pomoNotify(msg) {
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification('番茄钟 · 职场工作台', { body: msg });
        }
      } catch (e) { /* noop */ }
    }

    function pomoEnsureTimer() {
      if (pomoTimer) return;
      pomoTimer = setInterval(() => {
        if (!pomo.running) return;
        const left = Math.max(0, Math.ceil((pomo.endsAt - Date.now()) / 1000));
        if (left <= 0) { pomoFinish(); return; }
        if (left !== pomo.remainingSec) { pomo.remainingSec = left; pomoEmit(); }
      }, 250);
    }

    function pomoFinish() {
      pomo.running = false;
      pomo.endsAt = 0;
      if (pomo.phase === 'focus') {
        pomo.phase = 'break';
        pomo.remainingSec = pomo.breakMin * 60;
        pomo.message = '专注结束，休息 ' + pomo.breakMin + ' 分钟吧';
      } else {
        pomo.phase = 'focus';
        pomo.remainingSec = pomo.focusMin * 60;
        pomo.message = '休息结束，开始下一个专注';
      }
      pomoBeep();
      pomoNotify(pomo.message);
      pomoEmit();
    }

    function pomoStart() {
      if (pomo.running) return;
      if (pomo.remainingSec <= 0) pomo.remainingSec = (pomo.phase === 'focus' ? pomo.focusMin : pomo.breakMin) * 60;
      pomo.running = true;
      pomo.endsAt = Date.now() + pomo.remainingSec * 1000;
      pomo.message = '';
      pomoEnsureAudio();
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* noop */ }
      pomoEnsureTimer();
      pomoEmit();
    }

    function pomoPause() {
      if (!pomo.running) return;
      pomo.remainingSec = Math.max(0, Math.ceil((pomo.endsAt - Date.now()) / 1000));
      pomo.running = false;
      pomo.endsAt = 0;
      pomoEmit();
    }

    function pomoReset() {
      pomo.running = false;
      pomo.endsAt = 0;
      pomo.remainingSec = (pomo.phase === 'focus' ? pomo.focusMin : pomo.breakMin) * 60;
      pomo.message = '';
      pomoEmit();
    }

    function pomoSkip() {
      pomo.running = false;
      pomo.endsAt = 0;
      pomo.phase = pomo.phase === 'focus' ? 'break' : 'focus';
      pomo.remainingSec = (pomo.phase === 'focus' ? pomo.focusMin : pomo.breakMin) * 60;
      pomo.message = '';
      pomoEmit();
    }

    function pomoSetSettings(focusMin, breakMin) {
      pomo.focusMin = focusMin;
      pomo.breakMin = breakMin;
      if (!pomo.running) {
        pomo.remainingSec = (pomo.phase === 'focus' ? focusMin : breakMin) * 60;
        pomoEmit();
      }
    }

    // ------------------------------------------------------------------
    // CSS — 暖色工作台皮肤（参考稿：奶油底 + 番茄红重点色 + 落日插画）
    // ------------------------------------------------------------------
    const CSS = `
.wb-page{display:flex;min-height:100%;background:#faf6ef;color:#2c221b;font-family:inherit;-webkit-font-smoothing:antialiased}
.wb-page *{box-sizing:border-box}
.wb-side{width:152px;flex:0 0 152px;padding:14px 10px 30px;border-right:1px solid #f0e6d9;background:#fdfaf4}
.wb-brand{display:flex;align-items:center;gap:8px;padding:4px 8px 14px;font-weight:750;font-size:13.5px;letter-spacing:.2px;color:#34251a}
.wb-brand-mark{width:26px;height:26px;border-radius:8px;background:#e5533f;color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 2px 5px rgba(229,83,63,.35);flex:none}
.wb-nav-item{display:flex;align-items:center;gap:8px;width:100%;border:none;background:transparent;color:#5a4a3f;font-size:13px;padding:8px 10px;border-radius:9px;cursor:pointer;text-align:left;font-family:inherit;line-height:1.2}
.wb-nav-item:hover{background:#f7efe5}
.wb-nav-item.active{background:#fbe4dc;color:#d3492f;font-weight:650}
.wb-nav-item .ico{font-size:13px;width:16px;text-align:center;flex:none}
.wb-nav-cap{font-size:10.5px;color:#a2907c;padding:15px 10px 5px;letter-spacing:.5px}
.wb-nav-badge{margin-left:auto;font-size:10px;color:#a2907c;font-weight:500}
.wb-main{flex:1;min-width:0;padding:16px 22px 56px 22px}
.wb-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
.wb-h1{font-size:25px;font-weight:760;letter-spacing:.4px;margin:0;color:#2b1d15}
.wb-top-right{display:flex;align-items:center;gap:8px;color:#8a7a6b;font-size:12px;white-space:nowrap}
.wb-refresh{border:none;background:transparent;color:#8a7a6b;cursor:pointer;font-size:16px;line-height:1;padding:3px 5px;border-radius:7px}
.wb-refresh:hover{background:#f1e9de;color:#2b1d15}
.wb-saved{font-size:11px;color:#9b8b7c;margin-left:2px}
.wb-saved.bad{color:#c0392b}
.wb-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(270px,1fr);gap:14px;align-items:start}
.wb-col{display:flex;flex-direction:column;gap:14px;min-width:0}
.wb-single{max-width:820px}
.wb-card{background:#fffdf9;border:1px solid #efe4d5;border-radius:18px;box-shadow:0 3px 12px rgba(124,86,44,.055);position:relative}
.wb-card-pad{padding:15px 16px}
.wb-card-title{display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:720;color:#3f2c20;letter-spacing:.2px}
.wb-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}

/* ---------- 下班倒计时 ---------- */
.wb-cd{overflow:hidden;min-height:225px;display:flex;flex-direction:column}
.wb-cd-sky{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.wb-cd-inner{position:relative;z-index:1;padding:15px 17px 14px;display:flex;flex-direction:column;flex:1}
.wb-cd-top{display:flex;align-items:center;justify-content:space-between}
.wb-cd-editbtn{border:none;background:rgba(255,255,255,.72);color:#5c3d2a;border-radius:999px;padding:5px 11px;font-size:11.5px;cursor:pointer;font-family:inherit;backdrop-filter:blur(2px)}
.wb-cd-editbtn:hover{background:#fff}
.wb-cd-row{display:flex;align-items:flex-start;gap:1px;margin-top:4px}
.wb-cd-cell{display:flex;flex-direction:column;align-items:flex-start}
.wb-cd-num{font-size:50px;font-weight:800;line-height:1.02;letter-spacing:1px;font-variant-numeric:tabular-nums;color:#30201a}
.wb-cd-lbl{font-size:10.5px;margin-top:3px;color:#7a5a45}
.wb-cd-colon{font-size:40px;font-weight:700;line-height:1;padding:2px 5px 0;color:#30201a;opacity:.8}
.wb-cd-done{display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.78);border-radius:999px;padding:4px 11px;font-size:12px;font-weight:650;color:#1f7a4e;align-self:flex-start;margin-top:6px}
.wb-cd-working{display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.7);border-radius:999px;padding:4px 11px;font-size:11.5px;color:#6b4d38;align-self:flex-start;margin-top:6px}
.wb-cd-editor{display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap}
.wb-cd-editor .wb-time{background:#fff;border:1px solid #e7d9c7;border-radius:8px;padding:4px 7px;font-size:13px;color:#3a2a1f;font-family:inherit}
.wb-mini-btn{border:1px solid #e2d3c0;background:#fff;color:#5a4636;border-radius:7px;padding:4px 10px;font-size:11.5px;cursor:pointer;font-family:inherit}
.wb-mini-btn:hover{border-color:#d8c3ab}
.wb-mini-btn.primary{background:#e5533f;border-color:#e5533f;color:#fff}

/* ---------- 便签墙 ---------- */
.wb-addbtn{border:none;background:#e5533f;color:#fff;border-radius:999px;padding:6px 12px;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap;box-shadow:0 2px 5px rgba(229,83,63,.28)}
.wb-addbtn:hover{background:#d64935}
.wb-note-tabs{display:flex;gap:3px;flex-wrap:wrap;margin-top:10px}
.wb-note-tab{border:none;background:transparent;color:#8b7b6b;font-size:11.5px;border-radius:999px;padding:4px 10px;cursor:pointer;font-family:inherit}
.wb-note-tab:hover{background:#f5eee4;color:#4a3528}
.wb-note-tab.on{background:#fbe4dc;color:#d3492f;font-weight:650}
.wb-addform{margin-top:10px;border:1px solid #efe2d1;border-radius:12px;padding:10px;background:#fbf8f3}
.wb-addform textarea{width:100%;border:none;outline:none;background:transparent;resize:vertical;font-family:inherit;font-size:13px;line-height:1.55;color:#2c221b;min-height:54px}
.wb-addform textarea::placeholder{color:#aa9988}
.wb-addrow{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:6px}
.wb-mini-cap{font-size:10.5px;color:#a2907c;margin-right:2px}
.wb-chip{border:1px solid #e8dccb;background:transparent;color:#7a6a5a;border-radius:999px;padding:3px 9px;font-size:11px;cursor:pointer;font-family:inherit}
.wb-chip.on{color:#d3492f;border-color:#d3492f;font-weight:650}
.wb-dot{width:18px;height:18px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0;box-shadow:inset 0 0 0 1px rgba(0,0,0,.06)}
.wb-dot.on{border-color:#d3492f}
.wb-note-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
.wb-single .wb-note-grid{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
.wb-note{border-radius:13px;padding:10px 11px 8px;display:flex;flex-direction:column;min-height:102px;box-shadow:0 1px 2px rgba(80,50,20,.06)}
.wb-note-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.wb-note-cat{font-size:10.5px;color:#6b5d4d;opacity:.85;font-weight:600}
.wb-note-star{font-size:11px;color:#8a6a2f;opacity:.7}
.wb-note-body{display:flex;gap:5px;align-items:flex-start;margin-top:3px;flex:1}
.wb-note-check{width:14px;height:14px;min-width:14px;border:1.5px solid rgba(60,40,20,.35);border-radius:3.5px;background:transparent;cursor:pointer;padding:0;margin-top:2px;font-size:10px;line-height:1;color:#2f6b45}
.wb-note-check.on{background:#2f6b45;border-color:#2f6b45;color:#fff}
.wb-note-text{font-size:12.5px;line-height:1.55;color:#33281d;white-space:pre-wrap;word-break:break-word;flex:1}
.wb-note-text.done{text-decoration:line-through;opacity:.45}
.wb-note-bottom{display:flex;align-items:center;justify-content:space-between;margin-top:6px;font-size:10px;color:#7d6a55;opacity:.8}
.wb-note-del{border:none;background:transparent;color:#8b7660;cursor:pointer;font-size:14px;line-height:1;padding:0 2px;font-family:inherit}
.wb-note-del:hover{color:#c0392b}
.wb-empty{padding:22px 8px 10px;text-align:center;color:#a08d77;font-size:12px}
.wb-empty .big{font-size:28px;display:block;margin-bottom:5px;opacity:.7}

/* ---------- 番茄钟 ---------- */
.wb-ring-wrap{position:relative;display:flex;justify-content:center;margin-top:8px}
.wb-ring{width:196px;height:196px;max-width:100%;display:block}
.wb-ring-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.wb-ring-time{font-size:30px;font-weight:800;letter-spacing:.3px;font-variant-numeric:tabular-nums;color:#33271d;line-height:1}
.wb-ring-sub{font-size:10.5px;color:#9a8875;margin-top:5px}
.wb-pomo-actions{display:flex;align-items:center;justify-content:center;gap:9px;margin-top:8px}
.wb-primary-btn{border:none;background:#e5533f;color:#fff;border-radius:999px;padding:8px 20px;font-size:12.5px;font-weight:650;cursor:pointer;font-family:inherit;box-shadow:0 2px 7px rgba(229,83,63,.3)}
.wb-primary-btn:hover{background:#d64935}
.wb-primary-btn.brk{background:#2f8f66;box-shadow:0 2px 7px rgba(47,143,102,.3)}
.wb-icon-btn{border:none;background:transparent;color:#8a7a6a;cursor:pointer;font-size:17px;line-height:1;padding:5px 6px;border-radius:8px}
.wb-icon-btn:hover{background:#f3ece2;color:#3c2b1e}
.wb-pomo-msg{margin:9px auto 0;max-width:340px;padding:7px 12px;border-radius:10px;background:#eaf7ee;color:#1f7a4e;font-size:12px;font-weight:600;text-align:center}
.wb-pomo-set{display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:11.5px;color:#8a7a6a}
.wb-pomo-set input{width:52px;border:1px solid #e7d9c7;border-radius:7px;padding:3px 5px;text-align:center;font-size:12px;color:#3a2a1f;font-family:inherit;background:#fff}

/* ---------- 每日复盘 ---------- */
.wb-review-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 2px}
.wb-review-date{border:1px solid #e7d9c7;border-radius:8px;padding:3px 7px;font-size:11.5px;color:#4a3528;font-family:inherit;background:#fff}
.wb-histbtn{border:none;background:transparent;color:#8a7a6a;font-size:11px;cursor:pointer;font-family:inherit;padding:3px 5px;border-radius:6px}
.wb-histbtn:hover{background:#f4ede3}
.wb-histlist{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0 2px}
.wb-histitem{border:1px solid #eadcc9;background:#fff;color:#5a4636;border-radius:8px;padding:4px 8px;font-size:11px;cursor:pointer;font-family:inherit}
.wb-histitem.on{border-color:#d3492f;color:#d3492f;font-weight:650}
.wb-field{margin-top:10px}
.wb-field-lbl{display:flex;align-items:center;gap:5px;font-size:12px;font-weight:650;color:#5b4532;margin-bottom:4px}
.wb-field-input{width:100%;border:none;border-radius:9px;background:#f7f3ed;padding:7px 10px;font-size:12.5px;line-height:1.5;color:#33271d;font-family:inherit;resize:vertical;outline:none;min-height:38px}
.wb-field-input:focus{background:#f4efe7;box-shadow:0 0 0 1.5px #ecd4c5}
.wb-field-input::placeholder{color:#aa9988}
.wb-savebtn{display:block;width:100%;margin-top:12px;border:none;border-radius:9px;background:#e5533f;color:#fff;font-size:13px;font-weight:650;padding:8px;cursor:pointer;font-family:inherit;box-shadow:0 2px 7px rgba(229,83,63,.25)}
.wb-savebtn:hover{background:#d64935}
.wb-note-inline{font-size:10.5px;color:#a2907c;margin-top:5px;text-align:center}

/* ---------- responsive ---------- */
@media (max-width:1180px){
  .wb-grid{grid-template-columns:1fr}
  .wb-side{width:132px;flex-basis:132px}
}
@media (max-width:900px){
  .wb-side{display:none}
  .wb-main{padding:14px}
  .wb-note-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;

    // ------------------------------------------------------------------
    // 落日插画（下班倒计时背景）
    // ------------------------------------------------------------------
    function countdownSky() {
      const b = (x, y, w, ht, fill, op) => h('rect', { key: 'b' + x + '_' + y, x, y, width: w, height: ht, fill, opacity: op });
      return h('svg', { className: 'wb-cd-sky', viewBox: '0 0 600 260', preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': true },
        h('defs', null,
          h('linearGradient', { id: 'wbSkyGrad', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0%', stopColor: '#fde7cf' }),
            h('stop', { offset: '100%', stopColor: '#f8c7a2' })
          )
        ),
        h('rect', { x: 0, y: 0, width: 600, height: 260, fill: 'url(#wbSkyGrad)' }),
        h('circle', { cx: 402, cy: 142, r: 60, fill: '#ffe1a3' }),
        h('path', { d: 'M310 72 q7 -7 14 0 q7 -7 14 0', fill: 'none', stroke: '#b58a6c', strokeWidth: 2, strokeLinecap: 'round' }),
        h('path', { d: 'M352 98 q6 -6 12 0 q6 -6 12 0', fill: 'none', stroke: '#b58a6c', strokeWidth: 2, strokeLinecap: 'round' }),
        h('path', { d: 'M262 94 q6 -6 12 0 q6 -6 12 0', fill: 'none', stroke: '#c29b7d', strokeWidth: 1.6, strokeLinecap: 'round' }),
        // far skyline
        h('g', { fill: '#ecc09f', opacity: 0.85 },
          b(0, 178, 44, 82), b(48, 190, 38, 70), b(90, 162, 34, 98), b(128, 185, 40, 75),
          b(172, 170, 30, 90), b(206, 196, 36, 64), b(246, 176, 44, 84), b(294, 188, 28, 72),
          b(326, 170, 40, 90), b(370, 186, 34, 74), b(408, 160, 30, 100), b(442, 190, 42, 70),
          b(488, 176, 30, 84), b(522, 184, 40, 76), b(566, 168, 34, 92)
        ),
        // near skyline
        h('g', { fill: '#c98566', opacity: 0.9 },
          b(0, 212, 34, 48), b(40, 200, 30, 60), b(76, 216, 36, 44), b(118, 202, 26, 58),
          b(150, 222, 34, 38), b(190, 208, 28, 52), b(224, 218, 30, 42), b(260, 204, 26, 56),
          b(300, 220, 30, 40), b(336, 210, 30, 50), b(372, 220, 26, 40), b(404, 208, 26, 52),
          b(436, 224, 30, 36), b(474, 212, 26, 48), b(508, 220, 30, 40), b(544, 210, 30, 50), b(580, 218, 20, 42)
        ),
        h('path', { d: 'M0 248 H600 V260 H0 Z', fill: '#9d5b43' }),
        h('path', { d: 'M392 248 L402 214 L414 214 L424 248 Z', fill: '#b06a4c', opacity: 0.55 }),
        // cat silhouette
        h('g', { fill: '#7d4a35', transform: 'translate(444 146)' },
          h('path', { d: 'M20 102 C14 78 22 58 38 50 L36 26 L52 42 C60 38 70 38 78 42 L94 26 L92 50 C108 58 116 78 110 102 Z' }),
          h('path', { d: 'M104 78 q24 4 16 26 q-5 12 -17 6', fill: 'none', stroke: '#7d4a35', strokeWidth: 8, strokeLinecap: 'round' })
        ),
        // power pole + wires
        h('line', { x1: 562, y1: 126, x2: 562, y2: 246, stroke: '#9b6a52', strokeWidth: 3 }),
        h('line', { x1: 544, y1: 140, x2: 580, y2: 140, stroke: '#9b6a52', strokeWidth: 2 }),
        h('path', { d: 'M562 140 Q470 170 330 128', fill: 'none', stroke: '#b78868', strokeWidth: 1.3, opacity: 0.7 }),
        h('path', { d: 'M562 140 Q520 176 420 148', fill: 'none', stroke: '#b78868', strokeWidth: 1.3, opacity: 0.7 })
      );
    }

    // ------------------------------------------------------------------
    // 1) 下班倒计时
    // ------------------------------------------------------------------
    function CountdownClock({ offTime }) {
      const [now, setNow] = useState(() => Date.now());
      useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
      }, []);
      const ot = /^\d{2}:\d{2}$/.test(offTime || '') ? offTime : '18:00';
      const m = /^(\d{1,2}):(\d{2})$/.exec(ot);
      const target = new Date(now);
      target.setHours(m ? Number(m[1]) : 18, m ? Number(m[2]) : 0, 0, 0);
      const diff = target.getTime() - now;
      const clock = new Date(now);
      const nowText = pad2(clock.getHours()) + ':' + pad2(clock.getMinutes()) + ':' + pad2(clock.getSeconds());
      const cell = (num, lbl) => h('div', { className: 'wb-cd-cell' },
        h('div', { className: 'wb-cd-num' }, pad2(num)),
        h('div', { className: 'wb-cd-lbl' }, lbl)
      );
      if (diff <= 0) {
        return h('div', null,
          h('div', { className: 'wb-cd-row' }, cell(0, '小时'), h('div', { className: 'wb-cd-colon' }, ':'), cell(0, '分钟'), h('div', { className: 'wb-cd-colon' }, ':'), cell(0, '秒')),
          h('div', { className: 'wb-cd-done' }, '✓ 已下班，今天辛苦了')
        );
      }
      const total = Math.floor(diff / 1000);
      return h('div', null,
        h('div', { className: 'wb-cd-row' },
          cell(Math.floor(total / 3600), '小时'),
          h('div', { className: 'wb-cd-colon' }, ':'),
          cell(Math.floor((total % 3600) / 60), '分钟'),
          h('div', { className: 'wb-cd-colon' }, ':'),
          cell(total % 60, '秒')
        ),
        h('div', { className: 'wb-cd-working' }, '⏳ 距离下班，现在 ' + nowText)
      );
    }

    // 时间输入放外层：每秒刷新只发生在 CountdownClock 内部，输入框不会被打断。
    function CountdownCard({ state, mutate }) {
      const [editing, setEditing] = useState(false);
      const [draft, setDraft] = useState(state.offTime);
      useEffect(() => { if (!editing) setDraft(state.offTime); }, [state.offTime, editing]);
      const save = () => {
        const v = /^\d{2}:\d{2}$/.test(draft) ? draft : '18:00';
        mutate((prev) => ({ ...prev, offTime: v }));
        setEditing(false);
      };
      return h('section', { className: 'wb-card wb-cd' },
        countdownSky(),
        h('div', { className: 'wb-cd-inner' },
          h('div', { className: 'wb-cd-top' },
            h('div', { className: 'wb-card-title' }, '🕒 下班倒计时'),
            h('button', {
              type: 'button', className: 'wb-cd-editbtn', title: '改下班时间',
              onClick: () => setEditing((v) => !v),
            }, state.offTime + ' 下班 ✎')
          ),
          h(CountdownClock, { offTime: state.offTime }),
          editing ? h('div', { className: 'wb-cd-editor' },
            h('input', {
              type: 'time', className: 'wb-time', value: draft, 'aria-label': '下班时间',
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') save(); },
            }),
            h('button', { type: 'button', className: 'wb-mini-btn primary', onClick: save }, '保存'),
            h('button', { type: 'button', className: 'wb-mini-btn', onClick: () => { setDraft(state.offTime); setEditing(false); } }, '取消')
          ) : null
        )
      );
    }

    // ------------------------------------------------------------------
    // 2) 便签墙
    // ------------------------------------------------------------------
    function NoteCard({ note, onToggle, onDelete }) {
      const bg = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
      const d = new Date(Number(note.createdAt) || Date.now());
      const t = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      return h('div', { className: 'wb-note', style: { background: bg } },
        h('div', { className: 'wb-note-top' },
          h('span', { className: 'wb-note-cat' }, note.category || '待办'),
          h('span', { className: 'wb-note-star', title: note.category === '工作' ? '工作' : '' }, note.category === '工作' ? '★' : '☆')
        ),
        h('div', { className: 'wb-note-body' },
          h('button', {
            type: 'button', className: 'wb-note-check' + (note.done ? ' on' : ''),
            role: 'checkbox', 'aria-checked': !!note.done, 'aria-label': '标记完成',
            onClick: () => onToggle(note.id),
          }, note.done ? '✓' : ''),
          h('span', { className: 'wb-note-text' + (note.done ? ' done' : '') }, note.text)
        ),
        h('div', { className: 'wb-note-bottom' },
          h('span', null, t),
          h('button', { type: 'button', className: 'wb-note-del', title: '删除这张便签', 'aria-label': '删除便签', onClick: () => onDelete(note.id) }, '⋯')
        )
      );
    }

    function NotesCard({ state, mutate, full }) {
      const [text, setText] = useState('');
      const [category, setCategory] = useState('待办');
      const [color, setColor] = useState('yellow');
      const [filter, setFilter] = useState('全部');
      const [adding, setAdding] = useState(false);
      const notes = state.notes || [];
      const countOf = (c) => notes.filter((n) => n.category === c).length;

      const add = () => {
        const t = text.trim();
        if (!t) return;
        mutate((prev) => ({
          ...prev,
          notes: [
            { id: uid(), text: t.slice(0, 4000), category, color, done: false, createdAt: Date.now() },
            ...(prev.notes || []),
          ],
        }));
        setText('');
      };
      const toggle = (id) => mutate((prev) => ({ ...prev, notes: (prev.notes || []).map((n) => n.id === id ? { ...n, done: !n.done } : n) }));
      const del = (id) => mutate((prev) => ({ ...prev, notes: (prev.notes || []).filter((n) => n.id !== id) }));

      const visible = (filter === '全部' ? notes : notes.filter((n) => n.category === filter))
        .slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      return h('section', { className: 'wb-card wb-card-pad' },
        h('div', { className: 'wb-card-head' },
          h('div', { className: 'wb-card-title' }, '🗒️ 便签墙'),
          h('button', { type: 'button', className: 'wb-addbtn', onClick: () => setAdding((v) => !v) }, '＋ 新建便签')
        ),
        h('div', { className: 'wb-note-tabs' },
          ['全部'].concat(CATEGORIES).map((c) => h('button', {
            key: c, type: 'button', className: 'wb-note-tab' + (filter === c ? ' on' : ''),
            onClick: () => setFilter(c),
          }, c === '全部' ? '全部' : c + ' ' + countOf(c)))
        ),
        adding ? h('div', { className: 'wb-addform' },
          h('textarea', {
            value: text, placeholder: '写点灵感或待办，按回车直接贴到墙上…', rows: 2,
            onChange: (e) => setText(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } },
          }),
          h('div', { className: 'wb-addrow' },
            h('span', { className: 'wb-mini-cap' }, '分类'),
            CATEGORIES.map((c) => h('button', { key: c, type: 'button', className: 'wb-chip' + (category === c ? ' on' : ''), onClick: () => setCategory(c) }, c)),
            h('span', { className: 'wb-mini-cap', style: { marginLeft: 6 } }, '颜色'),
            COLOR_KEYS.map((k) => h('button', { key: k, type: 'button', title: k, 'aria-label': '颜色 ' + k, className: 'wb-dot' + (color === k ? ' on' : ''), style: { background: NOTE_COLORS[k] }, onClick: () => setColor(k) })),
            h('span', { style: { flex: 1 } }),
            h('button', { type: 'button', className: 'wb-mini-btn primary', disabled: !text.trim(), onClick: add }, '贴上墙')
          )
        ) : null,
        visible.length === 0
          ? h('div', { className: 'wb-empty' }, h('span', { className: 'big' }, '📝'), '墙上还没有便签 —— 点「新建便签」写一句就贴上来了')
          : h('div', { className: 'wb-note-grid' + (full ? ' full' : '') },
              visible.map((n) => h(NoteCard, { key: n.id, note: n, onToggle: toggle, onDelete: del }))
            )
      );
    }

    // ------------------------------------------------------------------
    // 3) 番茄钟
    // ------------------------------------------------------------------
    function PomodoroCard({ state, mutate }) {
      const [, setTick] = useState(0);
      useEffect(() => {
        const fn = () => setTick((x) => x + 1);
        pomoSubs.add(fn);
        return () => { pomoSubs.delete(fn); };
      }, []);
      useEffect(() => {
        pomoSetSettings(state.pomodoro.focusMin, state.pomodoro.breakMin);
      }, [state.pomodoro.focusMin, state.pomodoro.breakMin]);
      const [showSet, setShowSet] = useState(false);

      const isFocus = pomo.phase === 'focus';
      const total = (isFocus ? pomo.focusMin : pomo.breakMin) * 60;
      const frac = total > 0 ? Math.min(1, Math.max(0, pomo.remainingSec / total)) : 0;
      const R = 76;
      const CIRC = 2 * Math.PI * R;
      const mm = Math.floor(pomo.remainingSec / 60);
      const ss = pomo.remainingSec % 60;

      const setFocus = (v) => { const n = clampInt(v, 1, 180, state.pomodoro.focusMin); mutate((prev) => ({ ...prev, pomodoro: { ...prev.pomodoro, focusMin: n } })); };
      const setBreak = (v) => { const n = clampInt(v, 1, 60, state.pomodoro.breakMin); mutate((prev) => ({ ...prev, pomodoro: { ...prev.pomodoro, breakMin: n } })); };

      return h('section', { className: 'wb-card wb-card-pad' },
        h('div', { className: 'wb-card-head' },
          h('div', { className: 'wb-card-title' }, '🍅 番茄钟'),
          h('button', { type: 'button', className: 'wb-icon-btn', title: '计时设置', 'aria-label': '计时设置', onClick: () => setShowSet((v) => !v) }, '⚙')
        ),
        h('div', { className: 'wb-ring-wrap' },
          h('svg', { className: 'wb-ring', viewBox: '0 0 200 200', 'aria-hidden': true },
            h('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#f3e2dc', strokeWidth: 9 }),
            h('circle', {
              cx: 100, cy: 100, r: R, fill: 'none',
              stroke: isFocus ? '#e5533f' : '#2f8f66', strokeWidth: 9, strokeLinecap: 'round',
              strokeDasharray: CIRC.toFixed(2), strokeDashoffset: (CIRC * (1 - frac)).toFixed(2),
              transform: 'rotate(-90 100 100)', style: { transition: 'stroke-dashoffset .35s linear' },
            })
          ),
          h('div', { className: 'wb-ring-center' },
            h('div', { className: 'wb-ring-time' }, pad2(mm) + ':' + pad2(ss)),
            h('div', { className: 'wb-ring-sub' }, isFocus ? '专注时间' : '休息时间')
          )
        ),
        h('div', { className: 'wb-pomo-actions' },
          h('button', {
            type: 'button', className: 'wb-primary-btn' + (isFocus ? '' : ' brk'), onClick: pomo.running ? pomoPause : pomoStart,
          }, pomo.running ? '⏸ 暂停' : (isFocus ? '▶ 开始专注' : '▶ 开始休息')),
          h('button', { type: 'button', className: 'wb-icon-btn', title: '重置', 'aria-label': '重置番茄钟', onClick: pomoReset }, '↺'),
          h('button', { type: 'button', className: 'wb-icon-btn', title: isFocus ? '跳到休息' : '跳到专注', 'aria-label': '跳转', onClick: pomoSkip }, '⏭')
        ),
        pomo.message ? h('div', { className: 'wb-pomo-msg' }, '⏰ ' + pomo.message) : null,
        showSet ? h('div', { className: 'wb-pomo-set' },
          h('span', null, '专注'),
          h('input', { type: 'number', min: 1, max: 180, value: state.pomodoro.focusMin, onChange: (e) => setFocus(e.target.value), 'aria-label': '专注分钟' }),
          h('span', null, '分钟 · 休息'),
          h('input', { type: 'number', min: 1, max: 60, value: state.pomodoro.breakMin, onChange: (e) => setBreak(e.target.value), 'aria-label': '休息分钟' }),
          h('span', null, '分钟')
        ) : null,
        h('div', { className: 'wb-note-inline' }, '到点有三声提示音 + 系统通知（首次开始请允许通知）')
      );
    }

    // ------------------------------------------------------------------
    // 4) 每日复盘
    // ------------------------------------------------------------------
    function ReviewCard({ state, mutate, flush }) {
      const [date, setDate] = useState(() => todayStr());
      const [showHist, setShowHist] = useState(false);
      const rec = state.reviews[date] || { done: '', gain: '', tomorrow: '' };
      const setField = (key, val) => mutate((prev) => ({
        ...prev,
        reviews: {
          ...(prev.reviews || {}),
          [date]: { done: '', gain: '', tomorrow: '', ...((prev.reviews && prev.reviews[date]) || {}), [key]: val, updatedAt: Date.now() },
        },
      }));
      const allDates = Object.keys(state.reviews || {})
        .filter((d) => { const r = state.reviews[d]; return r && (r.done || r.gain || r.tomorrow); })
        .sort().reverse();

      return h('section', { className: 'wb-card wb-card-pad' },
        h('div', { className: 'wb-card-head' },
          h('div', { className: 'wb-card-title' }, '📖 每日复盘'),
          h('button', { type: 'button', className: 'wb-histbtn', onClick: () => setShowHist((v) => !v) }, '↺ 历史记录')
        ),
        h('div', { className: 'wb-review-top' },
          h('input', { type: 'date', className: 'wb-review-date', value: date, 'aria-label': '复盘日期', onChange: (e) => setDate(e.target.value || todayStr()) }),
          h('button', { type: 'button', className: 'wb-histbtn', onClick: () => setDate(todayStr()) }, '回到今天')
        ),
        showHist ? (allDates.length === 0
          ? h('div', { className: 'wb-note-inline', style: { textAlign: 'left' } }, '还没有历史复盘')
          : h('div', { className: 'wb-histlist' }, allDates.map((d) => h('button', {
              key: d, type: 'button', className: 'wb-histitem' + (d === date ? ' on' : ''),
              onClick: () => { setDate(d); setShowHist(false); },
            }, d)))
        ) : null,
        h('div', { className: 'wb-field' },
          h('div', { className: 'wb-field-lbl' }, '✅ 今天完成了什么'),
          h('textarea', { className: 'wb-field-input', placeholder: '记录今天完成的事…', value: rec.done || '', onChange: (e) => setField('done', e.target.value) })
        ),
        h('div', { className: 'wb-field' },
          h('div', { className: 'wb-field-lbl' }, '💡 今天最大的收获'),
          h('textarea', { className: 'wb-field-input', placeholder: '写下今天的新发现或感悟…', value: rec.gain || '', onChange: (e) => setField('gain', e.target.value) })
        ),
        h('div', { className: 'wb-field' },
          h('div', { className: 'wb-field-lbl' }, '🚩 明天第一件事'),
          h('textarea', { className: 'wb-field-input', placeholder: '为明天设定一个小目标…', value: rec.tomorrow || '', onChange: (e) => setField('tomorrow', e.target.value) })
        ),
        h('button', { type: 'button', className: 'wb-savebtn', onClick: () => { if (flush) flush(); } }, '💾 保存复盘')
      );
    }

    // ------------------------------------------------------------------
    // 根组件：数据加载 + 自动保存 + 内页导航
    // ------------------------------------------------------------------
    let LAST_VIEW = 'home';
    const NAVS = [
      { id: 'countdown', label: '下班倒计时', icon: '🕒' },
      { id: 'notes', label: '便签墙', icon: '🗒️' },
      { id: 'pomodoro', label: '番茄钟', icon: '🍅' },
      { id: 'review', label: '每日复盘', icon: '📖' },
    ];

    function Workbench() {
      const [state, setState] = useState(null);
      const [error, setError] = useState('');
      const [view, setViewState] = useState(LAST_VIEW);
      const [save, setSave] = useState('');
      const pending = useRef(null);
      const timer = useRef(null);
      const first = useRef(true);

      const setView = useCallback((id) => { LAST_VIEW = id; setViewState(id); }, []);

      const load = useCallback(() => {
        return fetch(API + '/state', { cache: 'no-store' })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then((j) => { setState(normalizeState(j && j.data)); setError(''); })
          .catch((e) => setError(String((e && e.message) || e)));
      }, []);

      useEffect(() => { load(); }, [load]);

      const flush = useCallback(() => {
        if (timer.current) { clearTimeout(timer.current); timer.current = null; }
        const body = pending.current;
        if (!body) return;
        pending.current = null;
        setSave('saving');
        fetch(API + '/state', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then((j) => { if (j && j.ok) setSave('saved'); else throw new Error((j && j.error) || '保存失败'); })
          .catch((e) => setSave('error:' + ((e && e.message) || e)));
      }, []);

      useEffect(() => {
        if (!state) return;
        if (first.current) { first.current = false; return; }
        pending.current = state;
        if (!timer.current) timer.current = setTimeout(flush, 350);
      }, [state, flush]);

      useEffect(() => () => {
        if (timer.current) { clearTimeout(timer.current); timer.current = null; flush(); }
      }, [flush]);

      const mutate = useCallback((fn) => { setState((prev) => (prev ? fn(prev) : prev)); }, []);
      const saveNow = useCallback(() => { if (state) pending.current = state; flush(); }, [state, flush]);

      if (error) {
        return h('div', { className: 'wb-page' }, h('style', null, CSS),
          h('div', { className: 'wb-main' }, h('div', { className: 'wb-empty' }, '工作台加载失败：' + error + '（请刷新或确认插件已启用）')));
      }
      if (!state) {
        return h('div', { className: 'wb-page' }, h('style', null, CSS),
          h('div', { className: 'wb-main' }, h('div', { className: 'wb-empty' }, '加载中…')));
      }

      const notesCount = (state.notes || []).length;
      const navBtn = (id, label, icon, badge) => h('button', {
        key: id, type: 'button', className: 'wb-nav-item' + (view === id ? ' active' : ''),
        onClick: () => setView(id),
      }, h('span', { className: 'ico' }, icon), label, badge ? h('span', { className: 'wb-nav-badge' }, badge) : null);

      const side = h('aside', { className: 'wb-side' },
        h('div', { className: 'wb-brand' },
          h('span', { className: 'wb-brand-mark' }, '◷'),
          h('span', null, 'DSH 工作台')
        ),
        navBtn('home', '工作台', '▦'),
        h('div', { className: 'wb-nav-cap' }, '小 组 件'),
        NAVS.map((n) => navBtn(n.id, n.label, n.icon, n.id === 'notes' && notesCount ? String(notesCount) : null))
      );

      const cards = {
        countdown: h(CountdownCard, { state, mutate }),
        notes: h(NotesCard, { state, mutate }),
        pomodoro: h(PomodoroCard, { state, mutate }),
        review: h(ReviewCard, { state, mutate, flush: saveNow }),
      };

      const body = view === 'home'
        ? h('div', { className: 'wb-grid' },
            h('div', { className: 'wb-col' }, cards.countdown, cards.notes),
            h('div', { className: 'wb-col' }, cards.pomodoro, cards.review)
          )
        : h('div', { className: 'wb-single' }, cards[view] || cards.countdown);

      return h('div', { className: 'wb-page' },
        h('style', null, CSS),
        side,
        h('div', { className: 'wb-main' },
          h('div', { className: 'wb-top' },
            h('h1', { className: 'wb-h1' }, '工作台'),
            h('div', { className: 'wb-top-right' },
              h('span', null, '📅 ' + cnDate(new Date())),
              h('span', { className: 'wb-saved' + (save.indexOf('error') === 0 ? ' bad' : '') },
                save === 'saving' ? '保存中…' : save === 'saved' ? '已保存' : save.indexOf('error') === 0 ? '保存失败' : ''),
              h('button', { type: 'button', className: 'wb-refresh', title: '刷新', 'aria-label': '刷新数据', onClick: load }, '↻')
            )
          ),
          body
        )
      );
    }

    function WorkbenchIcon({ size }) {
      const s = size || 16;
      return h('svg', { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M4.5 8.5h15a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-8a1.5 1.5 0 0 1 1.5-1.5Z', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M9 8.5V6.8A1.8 1.8 0 0 1 10.8 5h2.4A1.8 1.8 0 0 1 15 6.8v1.7', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('path', { d: 'M3 13h18', stroke: 'currentColor', strokeWidth: 1.4, opacity: 0.6 }),
        h('circle', { cx: 12, cy: 15, r: 2, fill: 'currentColor', opacity: 0.85 })
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => {
          const offPanel = ctx.slots.register({ name: 'main', key: 'dsh-workbench' }, () => h(Workbench));
          const offRow = ctx.slots.register(
            { name: 'sidebar.panellist', id: 'dsh-workbench', order: 30, label: '职场工作台' },
            (owner = {}) => h(WorkbenchIcon, { size: owner && owner.size ? owner.size : 16 })
          );
          return () => {
            try { if (typeof offRow === 'function') offRow(); } catch (e) { /* noop */ }
            try { if (typeof offPanel === 'function') offPanel(); } catch (e) { /* noop */ }
          };
        });
        if (ctx.effect) {
          ctx.effect(() => {
            pomoEnsureTimer();
            return () => {
              if (pomoTimer) { clearInterval(pomoTimer); pomoTimer = null; }
              pomoSubs.clear();
            };
          }, 'dsh-workbench: pomodoro timer');
        }
      },
    };
  },
});
