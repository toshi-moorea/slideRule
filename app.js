(() => {
  'use strict';

  // ===== 幾何・スケール定数（本物と同じ1周期: 1〜10） =====
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ORIGIN_X = 200;        // 固定尺「1」のX座標
  const DECADE_WIDTH = 720;    // 固定尺・滑尺ともに1周期 (1〜10) が同じ幅 720px
  const FIXED_MIN_LOG = 0;     // 固定尺最小: 1
  const FIXED_MAX_LOG = 1;     // 固定尺最大: 10
  const SLIDE_MIN_LOG = -1;    // 滑尺左端の最小位置（右端が固定尺1に合う）
  const SLIDE_MAX_LOG = 1;     // 滑尺左端の最大位置（左端が固定尺10に合う）

  // メイン尺の縦レイアウト
  const SLIDE_TOP = 38;
  const SLIDE_MID = 100;
  const SLIDE_BOTTOM = 162;
  const FIXED_TOP = 162;
  const FIXED_BOTTOM = 256;

  // ズームビュー幾何定数
  const ZOOM_W = 1080;
  const ZOOM_CX = 540;
  const ZOOM_SLIDE_TOP = 14;
  const ZOOM_SLIDE_MID = 78;
  const ZOOM_BOUNDARY_Y = 142;
  const ZOOM_FIXED_BOTTOM = 218;
  const ZOOM_MAGS = [4, 8, 15];

  // ===== 状態管理 =====
  const state = {
    mode: 'mul',               // 'mul' (CI尺) | 'div' (C尺)
    step: 1,                   // 1 | 2 | 3
    cursorLog: Math.log10(2),  // 固定尺上のカーソル対数位置 (0〜1)
    slideLog: 0,               // 滑尺左端(C=1, CI=10)の対数位置 (-1〜1)
    targetALog: Math.log10(2), // Step 1で合わせた a の対数
    targetBLog: Math.log10(3), // Step 2で合わせた b の対数
    snap: true,
    showLogBars: true,
    showZoom: true,
    zoomMag: 8,
    dragging: null,            // 'cursor' | 'slide' | 'zoom-slide' | 'zoom-fixed' | null
    dragStartSvgX: 0,
    dragStartLog: 0,
    animating: false,
    animId: null,
  };

  // ===== DOM要素 =====
  const svg = document.getElementById('ruler-svg');
  const slideGroup = document.getElementById('slide-group');
  const fixedGroup = document.getElementById('fixed-group');
  const cursorGroup = document.getElementById('cursor-group');
  const logBarsGroup = document.getElementById('log-bars-group');
  const zoomRangeFrame = document.getElementById('zoom-range-frame');

  const zoomPanel = document.getElementById('zoom-panel');
  const zoomStage = document.getElementById('zoom-stage');
  const zoomSvg = document.getElementById('zoom-svg');
  const zoomSlideZone = document.getElementById('zoom-slide-zone');
  const zoomFixedZone = document.getElementById('zoom-fixed-zone');
  const zoomSlideTicks = document.getElementById('zoom-slide-ticks');
  const zoomFixedTicks = document.getElementById('zoom-fixed-ticks');
  const zoomTargetMarker = document.getElementById('zoom-target-marker');
  const zoomReadCI = document.getElementById('zoom-read-ci');
  const zoomReadC = document.getElementById('zoom-read-c');
  const zoomReadD = document.getElementById('zoom-read-d');
  const magButtons = document.querySelectorAll('.mag-btn');
  const toggleZoom = document.getElementById('toggle-zoom');

  const modeButtons = document.querySelectorAll('.mode-btn');
  const opSymbol = document.getElementById('op-symbol');
  const customOp = document.getElementById('custom-op');

  const labelA = document.getElementById('label-a');
  const labelB = document.getElementById('label-b');
  const labelResult = document.getElementById('label-result');
  const valA = document.getElementById('val-a');
  const valB = document.getElementById('val-b');
  const valResult = document.getElementById('val-result');
  const valResultNote = document.getElementById('val-result-note');
  const cardA = document.getElementById('card-a');
  const cardB = document.getElementById('card-b');
  const cardResult = document.getElementById('card-result');

  const stepEls = [
    document.getElementById('step-1'),
    document.getElementById('step-2'),
    document.getElementById('step-3'),
  ];
  const stepTexts = [
    document.getElementById('step-1-text'),
    document.getElementById('step-2-text'),
    document.getElementById('step-3-text'),
  ];

  const statusHint = document.getElementById('status-hint');
  const btnAlignAction = document.getElementById('btn-align-action');
  const btnReset = document.getElementById('btn-reset');
  const toggleSnap = document.getElementById('toggle-snap');
  const toggleLogBars = document.getElementById('toggle-log-bars');
  const demoButtonsWrap = document.getElementById('demo-buttons');

  const customForm = document.getElementById('custom-demo-form');
  const inputA = document.getElementById('input-a');
  const inputB = document.getElementById('input-b');

  // ===== ユーティリティ =====
  function createSvgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (text !== null) {
      el.textContent = text;
    }
    return el;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function logToX(logVal) {
    return ORIGIN_X + logVal * DECADE_WIDTH;
  }

  function formatNumber(n) {
    if (!Number.isFinite(n)) return '—';
    const nearestInt = Math.round(n);
    if (Math.abs(n - nearestInt) < 0.00045) return String(nearestInt);
    const nearestTenth = Math.round(n * 10) / 10;
    if (Math.abs(n - nearestTenth) < 0.00045) return nearestTenth.toFixed(1);
    const nearestHundredth = Math.round(n * 100) / 100;
    if (Math.abs(n - nearestHundredth) < 0.00045) return nearestHundredth.toFixed(2);
    if (n >= 10) return n.toFixed(2);
    return n.toFixed(3);
  }

  function formatPrecise(n) {
    if (!Number.isFinite(n)) return '—';
    return n >= 10 ? n.toFixed(2) : n.toFixed(3);
  }

  // 本物の10インチ計算尺と同じ1周期スナップ候補 (1〜2: 0.02, 2〜4: 0.05, 4〜10: 0.1)
  const DECADE_SNAP_VALUES = (() => {
    const vals = [];
    for (let i = 100; i <= 200; i += 2) vals.push(i / 100);
    for (let i = 205; i <= 400; i += 5) vals.push(i / 100);
    for (let i = 41; i <= 100; i += 1) vals.push(i / 10);
    return vals;
  })();

  function snapRelLogToScale(relLog, thresholdPx = 6) {
    if (!state.snap) return relLog;
    const clamped = clamp(relLog, 0, 1);
    const targetX = clamped * DECADE_WIDTH;
    let bestLog = clamped;
    let bestDist = thresholdPx;
    for (const v of DECADE_SNAP_VALUES) {
      const cand = Math.log10(v);
      const dist = Math.abs(cand * DECADE_WIDTH - targetX);
      if (dist < bestDist) {
        bestDist = dist;
        bestLog = cand;
      }
    }
    return bestLog;
  }

  // ===== メイン尺の目盛り生成（1〜10の1周期・本格刻み） =====
  function generateStandardTicks() {
    const ticks = [];
    // 1.00 〜 2.00: 0.02刻み (0.1ごとにサブ数字 1.1〜1.9)
    for (let i = 0; i <= 50; i++) {
      const v = 1 + i * 0.02;
      const isMajor = i === 0 || i === 50;
      const isTenth = !isMajor && i % 5 === 0;
      const level = isMajor ? 'major' : isTenth ? 'medium' : 'minor';
      let label = null;
      if (isMajor) label = String(Math.round(v));
      else if (isTenth) label = v.toFixed(1);
      ticks.push({ value: v, level, label, isSubLabel: !isMajor && label !== null });
    }
    // 2.05 〜 4.00: 0.05刻み
    for (let i = 41; i <= 80; i++) {
      const v = i * 0.05;
      const isMajor = i % 20 === 0;
      const isHalf = !isMajor && i % 10 === 0;
      const isTenth = !isMajor && !isHalf && i % 2 === 0;
      const level = isMajor ? 'major' : isHalf ? 'medium' : isTenth ? 'submed' : 'minor';
      const label = isMajor ? String(Math.round(v)) : null;
      ticks.push({ value: v, level, label, isSubLabel: false });
    }
    // 4.1 〜 10.0: 0.1刻み
    for (let i = 41; i <= 100; i++) {
      const v = i / 10;
      const isMajor = i % 10 === 0;
      const isHalf = !isMajor && i % 5 === 0;
      const level = isMajor ? 'major' : isHalf ? 'medium' : 'minor';
      const label = isMajor ? String(Math.round(v)) : null;
      ticks.push({ value: v, level, label, isSubLabel: false });
    }
    return ticks;
  }

  function buildFixedScale() {
    fixedGroup.innerHTML = '';

    // 固定尺の本体
    fixedGroup.appendChild(createSvgEl('rect', {
      x: 24,
      y: FIXED_TOP,
      width: 1072,
      height: FIXED_BOTTOM - FIXED_TOP,
      rx: 3,
      fill: 'url(#body-grad)',
      stroke: '#c4ba9f',
      'stroke-width': 1,
    }));

    // 固定尺ラベル
    fixedGroup.appendChild(createSvgEl('text', {
      x: 44,
      y: FIXED_TOP + 42,
      fill: '#1e3a8a',
      'font-size': 13,
      'font-weight': 800,
    }, '固定尺'));
    fixedGroup.appendChild(createSvgEl('text', {
      x: 44,
      y: FIXED_TOP + 58,
      fill: '#3b82f6',
      'font-size': 11,
      'font-weight': 700,
    }, 'D尺 (1 → 10)'));

    const ticks = generateStandardTicks();
    for (const t of ticks) {
      const x = logToX(Math.log10(t.value));
      const isIndex = t.value === 1 || t.value === 10;
      const tickLen = t.level === 'major' ? 28 : t.level === 'medium' ? 20 : t.level === 'submed' ? 14 : 10;
      const stroke = isIndex ? '#1d4ed8' : t.level === 'major' ? '#1e293b' : '#475569';
      const strokeWidth = isIndex ? 2.4 : t.level === 'major' ? 1.5 : t.level === 'medium' ? 1.1 : 0.8;

      fixedGroup.appendChild(createSvgEl('line', {
        x1: x,
        y1: FIXED_TOP,
        x2: x,
        y2: FIXED_TOP + tickLen,
        stroke,
        'stroke-width': strokeWidth,
      }));

      if (t.label) {
        fixedGroup.appendChild(createSvgEl('text', {
          x,
          y: t.isSubLabel ? FIXED_TOP + 34 : FIXED_TOP + 47,
          'text-anchor': 'middle',
          fill: isIndex ? '#1d4ed8' : t.isSubLabel ? '#64748b' : '#1e293b',
          'font-size': isIndex ? 16 : t.isSubLabel ? 10 : 14,
          'font-weight': isIndex ? 800 : t.isSubLabel ? 600 : 700,
          'font-family': 'Consolas, ui-monospace, monospace',
        }, t.label));
      }
    }

    // 目標位置マーカー（Step 3で合わせる端を示す）
    const marker = createSvgEl('g', { id: 'target-marker', opacity: 0 });
    marker.appendChild(createSvgEl('polygon', {
      points: '-6,0 6,0 0,9',
      fill: '#2563eb',
    }));
    fixedGroup.appendChild(marker);
  }

  function buildSlideScale() {
    slideGroup.innerHTML = '';

    const padLeft = 104;
    const padRight = 56;
    const bodyX = ORIGIN_X - padLeft;
    const bodyW = DECADE_WIDTH + padLeft + padRight;

    // 滑尺の本体
    slideGroup.appendChild(createSvgEl('rect', {
      x: bodyX,
      y: SLIDE_TOP,
      width: bodyW,
      height: SLIDE_BOTTOM - SLIDE_TOP,
      rx: 4,
      fill: 'url(#slide-grad)',
      stroke: '#94a3b8',
      'stroke-width': 1.2,
    }));

    // CI尺とC尺の中央区切り線
    slideGroup.appendChild(createSvgEl('line', {
      x1: bodyX + 6,
      y1: SLIDE_MID,
      x2: bodyX + bodyW - 6,
      y2: SLIDE_MID,
      stroke: '#e2e8f0',
      'stroke-width': 1,
      'stroke-dasharray': '4 3',
    }));

    // 左右のグリップ模様
    for (let i = 0; i < 3; i++) {
      const gxL = bodyX + 12 + i * 5;
      slideGroup.appendChild(createSvgEl('line', {
        x1: gxL, y1: SLIDE_TOP + 34, x2: gxL, y2: SLIDE_BOTTOM - 34,
        stroke: '#cbd5e1', 'stroke-width': 1.5, 'stroke-linecap': 'round',
      }));
      const gxR = bodyX + bodyW - 22 + i * 5;
      slideGroup.appendChild(createSvgEl('line', {
        x1: gxR, y1: SLIDE_TOP + 34, x2: gxR, y2: SLIDE_BOTTOM - 34,
        stroke: '#cbd5e1', 'stroke-width': 1.5, 'stroke-linecap': 'round',
      }));
    }

    // 滑尺の左側ラベル（CI尺・C尺）
    slideGroup.appendChild(createSvgEl('text', {
      x: bodyX + 34,
      y: SLIDE_TOP + 24,
      fill: '#be123c',
      'font-size': 12,
      'font-weight': 800,
    }, 'CI尺'));
    slideGroup.appendChild(createSvgEl('text', {
      x: bodyX + 34,
      y: SLIDE_TOP + 38,
      fill: '#e11d48',
      'font-size': 9.5,
      'font-weight': 700,
    }, '10 ← 1'));

    slideGroup.appendChild(createSvgEl('text', {
      x: bodyX + 34,
      y: SLIDE_BOTTOM - 26,
      fill: '#0f766e',
      'font-size': 12,
      'font-weight': 800,
    }, 'C尺'));
    slideGroup.appendChild(createSvgEl('text', {
      x: bodyX + 34,
      y: SLIDE_BOTTOM - 12,
      fill: '#0d9488',
      'font-size': 9.5,
      'font-weight': 700,
    }, '1 → 10'));

    const ticks = generateStandardTicks();

    // 上辺：CI尺（赤・逆向き 10 ← 1）
    const ciGroup = createSvgEl('g', { id: 'main-ci-ticks' });
    for (const t of ticks) {
      const relLog = 1 - Math.log10(t.value); // 右端が1、左端が10
      const x = logToX(relLog);
      const isIndex = t.value === 1 || t.value === 10;
      const tickLen = t.level === 'major' ? 23 : t.level === 'medium' ? 16 : t.level === 'submed' ? 12 : 9;
      const stroke = isIndex ? '#be123c' : t.level === 'major' ? '#be123c' : '#e11d48';
      const strokeWidth = isIndex ? 2.4 : t.level === 'major' ? 1.5 : t.level === 'medium' ? 1.1 : 0.75;

      ciGroup.appendChild(createSvgEl('line', {
        x1: x,
        y1: SLIDE_TOP,
        x2: x,
        y2: SLIDE_TOP + tickLen,
        stroke,
        'stroke-width': strokeWidth,
      }));

      if (t.label) {
        ciGroup.appendChild(createSvgEl('text', {
          x,
          y: t.isSubLabel ? SLIDE_TOP + 31 : SLIDE_TOP + 41,
          'text-anchor': 'middle',
          fill: isIndex ? '#9f1239' : t.isSubLabel ? '#e11d48' : '#be123c',
          'font-size': isIndex ? 15 : t.isSubLabel ? 9.5 : 13.5,
          'font-weight': isIndex ? 800 : t.isSubLabel ? 600 : 700,
          'font-family': 'Consolas, ui-monospace, monospace',
        }, t.label));
      }
    }
    slideGroup.appendChild(ciGroup);

    // 下辺：C尺（緑・正向き 1 → 10）
    const cGroup = createSvgEl('g', { id: 'main-c-ticks' });
    for (const t of ticks) {
      const relLog = Math.log10(t.value);
      const x = logToX(relLog);
      const isIndex = t.value === 1 || t.value === 10;
      const tickLen = t.level === 'major' ? 23 : t.level === 'medium' ? 16 : t.level === 'submed' ? 12 : 9;
      const stroke = isIndex ? '#0f766e' : t.level === 'major' ? '#0f766e' : '#334155';
      const strokeWidth = isIndex ? 2.4 : t.level === 'major' ? 1.5 : t.level === 'medium' ? 1.1 : 0.75;

      cGroup.appendChild(createSvgEl('line', {
        x1: x,
        y1: SLIDE_BOTTOM,
        x2: x,
        y2: SLIDE_BOTTOM - tickLen,
        stroke,
        'stroke-width': strokeWidth,
      }));

      if (t.label) {
        cGroup.appendChild(createSvgEl('text', {
          x,
          y: t.isSubLabel ? SLIDE_BOTTOM - 22 : SLIDE_BOTTOM - 31,
          'text-anchor': 'middle',
          fill: isIndex ? '#0f766e' : t.isSubLabel ? '#475569' : '#0f172a',
          'font-size': isIndex ? 15 : t.isSubLabel ? 9.5 : 13.5,
          'font-weight': isIndex ? 800 : t.isSubLabel ? 600 : 700,
          'font-family': 'Consolas, ui-monospace, monospace',
        }, t.label));
      }
    }
    slideGroup.appendChild(cGroup);

    // 左端・右端を縦に貫く基線ガイド（1と10の対応が一目で分かる）
    for (const rel of [0, 1]) {
      const x = logToX(rel);
      slideGroup.appendChild(createSvgEl('line', {
        x1: x,
        y1: SLIDE_TOP,
        x2: x,
        y2: SLIDE_BOTTOM,
        stroke: '#64748b',
        'stroke-width': 1,
        'stroke-dasharray': '3 3',
        opacity: 0.45,
      }));
    }
  }

  function buildCursor() {
    cursorGroup.innerHTML = '';
    const w = 68;
    const half = w / 2;

    cursorGroup.appendChild(createSvgEl('rect', {
      x: -half,
      y: 22,
      width: w,
      height: 12,
      rx: 4,
      fill: '#334155',
      filter: 'url(#cursor-shadow)',
    }));
    cursorGroup.appendChild(createSvgEl('rect', {
      x: -half,
      y: 258,
      width: w,
      height: 14,
      rx: 4,
      fill: '#334155',
      filter: 'url(#cursor-shadow)',
    }));

    for (const dx of [-8, 0, 8]) {
      cursorGroup.appendChild(createSvgEl('line', {
        x1: dx, y1: 25, x2: dx, y2: 31,
        stroke: '#94a3b8', 'stroke-width': 1.4, 'stroke-linecap': 'round',
      }));
      cursorGroup.appendChild(createSvgEl('line', {
        x1: dx, y1: 262, x2: dx, y2: 268,
        stroke: '#94a3b8', 'stroke-width': 1.4, 'stroke-linecap': 'round',
      }));
    }

    cursorGroup.appendChild(createSvgEl('rect', {
      x: -half,
      y: 34,
      width: w,
      height: 224,
      fill: 'url(#cursor-glass)',
      stroke: 'rgba(51, 65, 85, 0.45)',
      'stroke-width': 1.2,
    }));

    // 赤いヘアライン
    cursorGroup.appendChild(createSvgEl('line', {
      x1: 0,
      y1: 32,
      x2: 0,
      y2: 260,
      stroke: '#dc2626',
      'stroke-width': 1.9,
    }));

    // カーソル上部の数値バッジ
    const topBadge = createSvgEl('g', { id: 'cursor-top-badge' });
    topBadge.appendChild(createSvgEl('rect', {
      x: -28,
      y: 2,
      width: 56,
      height: 18,
      rx: 9,
      fill: '#dc2626',
    }));
    topBadge.appendChild(createSvgEl('text', {
      id: 'cursor-badge-text',
      x: 0,
      y: 15,
      'text-anchor': 'middle',
      fill: '#ffffff',
      'font-size': 11,
      'font-weight': 700,
      'font-family': 'Consolas, ui-monospace, monospace',
    }, '2'));
    cursorGroup.appendChild(topBadge);
  }

  // ===== 計算・状態判定 =====
  function computeInfo() {
    const dAtCursor = Math.pow(10, state.cursorLog);
    const relAtCursor = state.cursorLog - state.slideLog; // 0〜1 なら滑尺の範囲内
    const inSlide = relAtCursor >= -0.002 && relAtCursor <= 1.002;
    const cAtCursor = inSlide ? Math.pow(10, clamp(relAtCursor, 0, 1)) : null;
    const ciAtCursor = inSlide ? Math.pow(10, 1 - clamp(relAtCursor, 0, 1)) : null;

    if (state.step === 1) {
      return {
        aVal: dAtCursor,
        bVal: null,
        resVal: null,
        resNote: '',
        bValid: false,
        answerReady: false,
        targetEndLog: null,
        targetEndLabel: '',
        scaleFactor: 1,
        badgeVal: dAtCursor,
        cAtCursor,
        ciAtCursor,
        dAtCursor,
      };
    }

    if (state.step === 2) {
      const aVal = dAtCursor;
      const bVal = state.mode === 'mul' ? ciAtCursor : cAtCursor;
      const bValid = bVal !== null;
      return {
        aVal,
        bVal,
        resVal: null,
        resNote: '',
        bValid,
        answerReady: false,
        targetEndLog: null,
        targetEndLabel: '',
        scaleFactor: 1,
        badgeVal: bValid ? bVal : dAtCursor,
        cAtCursor,
        ciAtCursor,
        dAtCursor,
      };
    }

    // Step 3: 固定尺 [0, 1] の内側にある滑尺の端（右端=slideLog+1 または 左端=slideLog）へカーソルを合わせる
    const aVal = Math.pow(10, state.targetALog);
    const bVal = Math.pow(10, state.targetBLog);

    let targetEndLog;
    let targetEndLabel;
    let scaleFactor;

    if (state.mode === 'mul') {
      // 掛け算: 右端(C=10, CI=1)が固定尺内にあればそのまま、10を超えたら左端(C=1, CI=10)を読んで10倍
      if (state.slideLog <= 0.0005) {
        targetEndLog = state.slideLog + 1;
        targetEndLabel = '右端（Cの10 ／ CIの1）';
        scaleFactor = 1;
      } else {
        targetEndLog = state.slideLog;
        targetEndLabel = '左端（Cの1 ／ CIの10）';
        scaleFactor = 10;
      }
    } else {
      // 割り算: 左端(C=1.0)が固定尺内にあればそのまま、左にはみ出したら右端(C=10)を読んで1/10
      if (state.slideLog >= -0.0005) {
        targetEndLog = state.slideLog;
        targetEndLabel = '左端（Cの1.0）';
        scaleFactor = 1;
      } else {
        targetEndLog = state.slideLog + 1;
        targetEndLabel = '右端（Cの10）';
        scaleFactor = 0.1;
      }
    }

    const distPx = Math.abs(logToX(state.cursorLog) - logToX(targetEndLog));
    const answerReady = distPx < 4.5;
    const resVal = dAtCursor * scaleFactor;
    let resNote = '';
    if (answerReady) {
      if (scaleFactor === 10) resNote = `目盛り ${formatNumber(dAtCursor)} × 10`;
      else if (scaleFactor === 0.1) resNote = `目盛り ${formatNumber(dAtCursor)} ÷ 10`;
      else resNote = `固定尺の目盛りそのまま`;
    }

    return {
      aVal,
      bVal,
      resVal,
      resNote,
      bValid: true,
      answerReady,
      targetEndLog,
      targetEndLabel,
      scaleFactor,
      badgeVal: dAtCursor,
      cAtCursor,
      ciAtCursor,
      dAtCursor,
    };
  }

  // ===== 対数の長さバー描画 =====
  function renderLogBars(info) {
    logBarsGroup.innerHTML = '';
    if (!state.showLogBars) {
      svg.setAttribute('viewBox', '0 0 1120 280');
      return;
    }
    svg.setAttribute('viewBox', '0 0 1120 370');

    logBarsGroup.appendChild(createSvgEl('rect', {
      x: 24,
      y: 280,
      width: 1072,
      height: 80,
      rx: 8,
      fill: '#ffffff',
      stroke: '#e2dccb',
      'stroke-width': 1,
    }));

    // 1 と 10 の基準点線
    for (const refLog of [0, 1]) {
      logBarsGroup.appendChild(createSvgEl('line', {
        x1: logToX(refLog),
        y1: FIXED_BOTTOM,
        x2: logToX(refLog),
        y2: 356,
        stroke: '#cbd5e1',
        'stroke-width': 1.2,
        'stroke-dasharray': '4 3',
      }));
    }

    function drawBar(x1, x2, y, color, label, reverse = false) {
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const width = right - left;
      if (width < 2) return;

      logBarsGroup.appendChild(createSvgEl('rect', {
        x: left,
        y: y - 9,
        width,
        height: 18,
        rx: 5,
        fill: color,
        'fill-opacity': 0.16,
        stroke: color,
        'stroke-width': 1.5,
      }));
      logBarsGroup.appendChild(createSvgEl('circle', { cx: x1, cy: y, r: 3, fill: color }));
      logBarsGroup.appendChild(createSvgEl('circle', { cx: x2, cy: y, r: 3, fill: color }));

      if (width > 12) {
        const tipX = reverse ? left + 2 : right - 2;
        const dir = reverse ? 1 : -1;
        logBarsGroup.appendChild(createSvgEl('polygon', {
          points: `${tipX},${y} ${tipX + dir * 7},${y - 4} ${tipX + dir * 7},${y + 4}`,
          fill: color,
        }));
      }

      const labelX = width > 92 ? (left + right) / 2 : right + 8;
      const anchor = width > 92 ? 'middle' : 'start';
      logBarsGroup.appendChild(createSvgEl('text', {
        x: labelX,
        y: y + 4,
        'text-anchor': anchor,
        fill: color,
        'font-size': 11,
        'font-weight': 700,
        'font-family': 'Consolas, "Yu Gothic UI", sans-serif',
      }, label));
    }

    const aLog = state.step <= 2 ? state.cursorLog : state.targetALog;
    const aVal = Math.pow(10, aLog);
    const xStart = logToX(0);
    const xA = logToX(clamp(aLog, 0, 1));

    drawBar(xStart, xA, 302, '#2563eb', `log(${formatNumber(aVal)})`);

    if (state.step === 1) {
      logBarsGroup.appendChild(createSvgEl('text', {
        x: ORIGIN_X + 6,
        y: 341,
        fill: '#64748b',
        'font-size': 11.5,
      }, state.mode === 'mul'
        ? '1からaまでの長さ log(a) を用意しました。次に CI尺（赤）の b をここへ合わせます。'
        : '1からaまでの長さ log(a) を用意しました。次に C尺（緑）の b をここへ合わせます。'));
      return;
    }

    if (!info.bValid) return;

    const bLog = Math.log10(info.bVal);
    if (state.mode === 'mul') {
      const sumLog = aLog + bLog;
      if (sumLog <= 1.0005) {
        const xEnd = logToX(clamp(sumLog, 0, 1));
        drawBar(xA, xEnd, 302, '#be123c', `+ log(${formatNumber(info.bVal)})`);
        drawBar(xStart, xEnd, 336, '#d97706', `log(${formatNumber(aVal)}) + log(${formatNumber(info.bVal)}) = log(${formatNumber(aVal * info.bVal)})`);
      } else {
        // 10を超えた場合：左端（CIの10）は 1 - log(b) だけ左に戻る位置
        const wrappedLog = sumLog - 1;
        const xWrap = logToX(clamp(wrappedLog, 0, 1));
        drawBar(xA, xWrap, 302, '#be123c', `− (1 − log(${formatNumber(info.bVal)}))`, true);
        drawBar(xStart, xWrap, 336, '#d97706', `10を超えて折り返し：目盛り ${formatNumber(aVal * info.bVal / 10)} × 10 = ${formatNumber(aVal * info.bVal)}`);
      }
    } else {
      const diffLog = aLog - bLog;
      if (diffLog >= -0.0005) {
        const xEnd = logToX(clamp(diffLog, 0, 1));
        drawBar(xA, xEnd, 302, '#0d9488', `− log(${formatNumber(info.bVal)})`, true);
        drawBar(xStart, xEnd, 336, '#d97706', `log(${formatNumber(aVal)}) − log(${formatNumber(info.bVal)}) = log(${formatNumber(aVal / info.bVal)})`);
      } else {
        const wrappedLog = diffLog + 1;
        const xWrap = logToX(clamp(wrappedLog, 0, 1));
        drawBar(xA, xWrap, 302, '#0d9488', `+ (1 − log(${formatNumber(info.bVal)}))`);
        drawBar(xStart, xWrap, 336, '#d97706', `1未満で折り返し：目盛り ${formatNumber(aVal / info.bVal * 10)} ÷ 10 = ${formatNumber(aVal / info.bVal)}`);
      }
    }
  }

  // ===== ズームビュー（ルーペ拡大）の描画 =====
  function getZoomBands(mag) {
    // 1周期が 720px あるため、4x=2880px, 8x=5760px, 15x=10800px
    if (mag <= 4) {
      return [
        { start: 1, end: 2, denom: 1000, stepInt: 5, medInt: 10, majInt: 50, labelInt: 50, dec: 2 },
        { start: 2, end: 5, denom: 1000, stepInt: 10, medInt: 50, majInt: 100, labelInt: 100, dec: 1 },
        { start: 5, end: 10, denom: 1000, stepInt: 20, medInt: 100, majInt: 200, labelInt: 200, dec: 1 },
      ];
    }
    if (mag <= 8) {
      return [
        { start: 1, end: 2, denom: 1000, stepInt: 2, medInt: 10, majInt: 20, labelInt: 20, dec: 2 },
        { start: 2, end: 5, denom: 1000, stepInt: 5, medInt: 10, majInt: 50, labelInt: 50, dec: 2 },
        { start: 5, end: 10, denom: 1000, stepInt: 10, medInt: 50, majInt: 100, labelInt: 100, dec: 1 },
      ];
    }
    // 15x
    return [
      { start: 1, end: 2, denom: 1000, stepInt: 1, medInt: 5, majInt: 10, labelInt: 10, dec: 2 },
      { start: 2, end: 5, denom: 1000, stepInt: 2, medInt: 10, majInt: 20, labelInt: 20, dec: 2 },
      { start: 5, end: 10, denom: 1000, stepInt: 5, medInt: 10, majInt: 50, labelInt: 50, dec: 2 },
    ];
  }

  function renderZoomAxis(container, offsetLog, inverted, edgeY, dir, colorTheme, zDecadeW) {
    // dir: +1 = 下向きに目盛りを伸ばす (CI尺, D尺), -1 = 上向きに目盛りを伸ばす (C尺)
    const halfSpanLog = ZOOM_CX / zDecadeW;
    const visMinRel = state.cursorLog - halfSpanLog - offsetLog;
    const visMaxRel = state.cursorLog + halfSpanLog - offsetLog;
    if (visMaxRel < -0.005 || visMinRel > 1.005) return;

    const toZoomX = (relLog) => ZOOM_CX + (offsetLog + relLog - state.cursorLog) * zDecadeW;

    // 可視範囲の値ドメイン [minVisVal, maxVisVal]
    const clampedMinRel = clamp(visMinRel, 0, 1);
    const clampedMaxRel = clamp(visMaxRel, 0, 1);
    const minVisVal = inverted ? Math.pow(10, 1 - clampedMaxRel) : Math.pow(10, clampedMinRel);
    const maxVisVal = inverted ? Math.pow(10, 1 - clampedMinRel) : Math.pow(10, clampedMaxRel);

    const bands = getZoomBands(state.zoomMag);
    for (let bIdx = 0; bIdx < bands.length; bIdx++) {
      const b = bands[bIdx];
      const isLast = bIdx === bands.length - 1;
      if (b.end < minVisVal - 0.001 || b.start > maxVisVal + 0.001) continue;

      const startInt = Math.round(b.start * b.denom);
      const endInt = Math.round(b.end * b.denom);
      const loopStart = Math.max(startInt, Math.floor((minVisVal * b.denom) / b.stepInt) * b.stepInt);
      const loopEnd = Math.min(
        isLast ? endInt : endInt - b.stepInt,
        Math.ceil((maxVisVal * b.denom) / b.stepInt) * b.stepInt
      );

      for (let k = loopStart; k <= loopEnd; k += b.stepInt) {
        if (k < startInt || (!isLast && k >= endInt) || k > endInt) continue;
        const val = k / b.denom;
        const relLog = inverted ? (1 - Math.log10(val)) : Math.log10(val);
        const x = toZoomX(relLog);
        if (x < -20 || x > ZOOM_W + 20) continue;

        const isIndex = k === b.denom || k === 10 * b.denom;
        const isWhole = k % b.denom === 0;
        const isMajor = k % b.majInt === 0;
        const isMedium = !isMajor && k % b.medInt === 0;
        const hasLabel = isWhole || k % b.labelInt === 0;

        const tickLen = isIndex ? 28 : isWhole ? 26 : isMajor ? 20 : isMedium ? 14 : 9;
        const stroke = isIndex
          ? colorTheme.index
          : isWhole
            ? colorTheme.whole
            : isMajor
              ? colorTheme.major
              : colorTheme.minor;
        const strokeWidth = isIndex ? 2.4 : isWhole ? 1.8 : isMajor ? 1.25 : isMedium ? 0.95 : 0.75;

        container.appendChild(createSvgEl('line', {
          x1: x,
          y1: edgeY,
          x2: x,
          y2: edgeY + dir * tickLen,
          stroke,
          'stroke-width': strokeWidth,
        }));

        if (hasLabel) {
          const labelText = isWhole ? String(Math.round(val)) : val.toFixed(b.dec);
          const textY = dir > 0
            ? (isWhole ? edgeY + 44 : edgeY + 38)
            : (isWhole ? edgeY - 34 : edgeY - 29);

          container.appendChild(createSvgEl('text', {
            x,
            y: textY,
            'text-anchor': 'middle',
            fill: isIndex ? colorTheme.index : isWhole ? colorTheme.whole : colorTheme.label,
            'font-size': isIndex ? 15 : isWhole ? 13.5 : 10.5,
            'font-weight': isIndex ? 800 : isWhole ? 700 : 600,
            'font-family': 'Consolas, ui-monospace, monospace',
          }, labelText));
        }
      }
    }
  }

  function renderZoom(info) {
    zoomPanel.classList.toggle('hidden', !state.showZoom);

    const zDecadeW = DECADE_WIDTH * state.zoomMag;
    const halfSpanLog = ZOOM_CX / zDecadeW;

    if (zoomRangeFrame) {
      if (state.showZoom) {
        const fx1 = clamp(logToX(state.cursorLog - halfSpanLog), 24, 1096);
        const fx2 = clamp(logToX(state.cursorLog + halfSpanLog), 24, 1096);
        zoomRangeFrame.setAttribute('x', fx1.toFixed(2));
        zoomRangeFrame.setAttribute('width', Math.max(0, fx2 - fx1).toFixed(2));
        zoomRangeFrame.setAttribute('opacity', '0.72');
      } else {
        zoomRangeFrame.setAttribute('opacity', '0');
      }
    }

    if (!state.showZoom) return;

    zoomReadD.textContent = formatPrecise(info.dAtCursor);
    zoomReadC.textContent = info.cAtCursor !== null ? formatPrecise(info.cAtCursor) : '範囲外';
    zoomReadCI.textContent = info.ciAtCursor !== null ? formatPrecise(info.ciAtCursor) : '範囲外';

    const toZoomX = (worldLog) => ZOOM_CX + (worldLog - state.cursorLog) * zDecadeW;

    // 1. 滑尺（上段：CI尺＋C尺）
    zoomSlideTicks.innerHTML = '';
    const sx1 = Math.max(-10, toZoomX(state.slideLog - 0.08));
    const sx2 = Math.min(ZOOM_W + 10, toZoomX(state.slideLog + 1.08));
    if (sx2 > sx1) {
      zoomSlideTicks.appendChild(createSvgEl('rect', {
        x: sx1,
        y: ZOOM_SLIDE_TOP,
        width: sx2 - sx1,
        height: ZOOM_BOUNDARY_Y - ZOOM_SLIDE_TOP,
        fill: '#ffffff',
        stroke: '#94a3b8',
        'stroke-width': 1,
      }));
      // 上半分をうっすらピンク、下半分をうっすらミントで色分け
      zoomSlideTicks.appendChild(createSvgEl('rect', {
        x: sx1,
        y: ZOOM_SLIDE_TOP,
        width: sx2 - sx1,
        height: ZOOM_SLIDE_MID - ZOOM_SLIDE_TOP,
        fill: '#fff5f7',
      }));
      zoomSlideTicks.appendChild(createSvgEl('rect', {
        x: sx1,
        y: ZOOM_SLIDE_MID,
        width: sx2 - sx1,
        height: ZOOM_BOUNDARY_Y - ZOOM_SLIDE_MID,
        fill: '#f2fbf9',
      }));
      zoomSlideTicks.appendChild(createSvgEl('line', {
        x1: sx1,
        y1: ZOOM_SLIDE_MID,
        x2: sx2,
        y2: ZOOM_SLIDE_MID,
        stroke: '#e2e8f0',
        'stroke-width': 1,
        'stroke-dasharray': '4 3',
      }));
    }

    // CI尺（上辺・赤・逆向き）
    const ciTheme = { index: '#9f1239', whole: '#be123c', major: '#be123c', minor: '#f43f5e', label: '#be123c' };
    const cTheme = { index: '#0f766e', whole: '#0f766e', major: '#1e293b', minor: '#64748b', label: '#334155' };
    const dTheme = { index: '#1d4ed8', whole: '#0f172a', major: '#1e293b', minor: '#64748b', label: '#334155' };

    const ciZoomG = createSvgEl('g', { opacity: state.mode === 'mul' ? 1 : 0.55 });
    renderZoomAxis(ciZoomG, state.slideLog, true, ZOOM_SLIDE_TOP, +1, ciTheme, zDecadeW);
    zoomSlideTicks.appendChild(ciZoomG);

    const cZoomG = createSvgEl('g', { opacity: state.mode === 'div' ? 1 : 0.55 });
    renderZoomAxis(cZoomG, state.slideLog, false, ZOOM_BOUNDARY_Y, -1, cTheme, zDecadeW);
    zoomSlideTicks.appendChild(cZoomG);

    // 滑尺の左端・右端ガイド線
    for (const rel of [0, 1]) {
      const ex = toZoomX(state.slideLog + rel);
      if (ex >= 0 && ex <= ZOOM_W) {
        zoomSlideTicks.appendChild(createSvgEl('line', {
          x1: ex, y1: ZOOM_SLIDE_TOP, x2: ex, y2: ZOOM_BOUNDARY_Y,
          stroke: '#64748b', 'stroke-width': 1, 'stroke-dasharray': '3 3', opacity: 0.5,
        }));
      }
    }

    // 左端ラベル
    zoomSlideTicks.appendChild(createSvgEl('text', {
      x: 12, y: ZOOM_SLIDE_TOP + 16, fill: '#be123c', 'font-size': 10.5, 'font-weight': 800,
    }, 'CI尺 (10←1)'));
    zoomSlideTicks.appendChild(createSvgEl('text', {
      x: 12, y: ZOOM_BOUNDARY_Y - 8, fill: '#0f766e', 'font-size': 10.5, 'font-weight': 800,
    }, 'C尺 (1→10)'));

    // 2. 固定尺（下段：D尺）
    zoomFixedTicks.innerHTML = '';
    const fx1 = Math.max(-10, toZoomX(-0.08));
    const fx2 = Math.min(ZOOM_W + 10, toZoomX(1.08));
    if (fx2 > fx1) {
      zoomFixedTicks.appendChild(createSvgEl('rect', {
        x: fx1,
        y: ZOOM_BOUNDARY_Y,
        width: fx2 - fx1,
        height: ZOOM_FIXED_BOTTOM - ZOOM_BOUNDARY_Y,
        fill: '#fbf8ef',
        stroke: '#c4ba9f',
        'stroke-width': 1,
      }));
    }
    renderZoomAxis(zoomFixedTicks, 0, false, ZOOM_BOUNDARY_Y, +1, dTheme, zDecadeW);
    zoomFixedTicks.appendChild(createSvgEl('text', {
      x: 12, y: ZOOM_FIXED_BOTTOM - 8, fill: '#1e3a8a', 'font-size': 10.5, 'font-weight': 800,
    }, '固定尺 D尺 (1→10)'));

    // Step 3 の目標端マーカー
    if (zoomTargetMarker) {
      if (state.step === 3 && info.targetEndLog !== null) {
        const tx = toZoomX(info.targetEndLog);
        if (tx >= 0 && tx <= ZOOM_W) {
          zoomTargetMarker.setAttribute('opacity', '0.85');
          zoomTargetMarker.setAttribute('transform', `translate(${tx.toFixed(2)}, 0)`);
        } else {
          zoomTargetMarker.setAttribute('opacity', '0');
        }
      } else {
        zoomTargetMarker.setAttribute('opacity', '0');
      }
    }
  }

  // ===== 全体描画 =====
  function render() {
    const slideDx = state.slideLog * DECADE_WIDTH;
    slideGroup.setAttribute('transform', `translate(${slideDx.toFixed(2)}, 0)`);

    const cursorX = logToX(state.cursorLog);
    cursorGroup.setAttribute('transform', `translate(${cursorX.toFixed(2)}, 0)`);

    // モードに応じて使う側の尺をくっきり強調
    const mainCI = document.getElementById('main-ci-ticks');
    const mainC = document.getElementById('main-c-ticks');
    if (mainCI) mainCI.setAttribute('opacity', state.mode === 'mul' ? '1' : '0.45');
    if (mainC) mainC.setAttribute('opacity', state.mode === 'div' ? '1' : '0.45');

    const info = computeInfo();

    const badgeText = document.getElementById('cursor-badge-text');
    if (badgeText) badgeText.textContent = formatNumber(info.badgeVal);

    // メイン尺上の目標マーカー（Step 3で合わせる端）
    const targetMarker = document.getElementById('target-marker');
    if (targetMarker) {
      if (state.step === 3 && info.targetEndLog !== null) {
        targetMarker.setAttribute('opacity', '1');
        targetMarker.setAttribute('transform', `translate(${logToX(info.targetEndLog).toFixed(2)}, ${FIXED_TOP - 9})`);
      } else {
        targetMarker.setAttribute('opacity', '0');
      }
    }

    // 数値カード更新
    valA.textContent = info.aVal !== null ? formatNumber(info.aVal) : '—';
    valB.textContent = info.bVal !== null ? formatNumber(info.bVal) : '—';

    if (state.step === 3 && info.answerReady) {
      valResult.textContent = formatNumber(info.resVal);
      valResultNote.textContent = info.resNote;
    } else if (state.step === 3) {
      valResult.textContent = '?';
      valResultNote.textContent = `${info.targetEndLabel}へ合わせてください`;
    } else {
      valResult.textContent = '—';
      valResultNote.textContent = '';
    }

    cardA.classList.toggle('highlight', state.step === 1);
    cardB.classList.toggle('highlight', state.step === 2);
    cardResult.classList.toggle('highlight', state.step === 3 && info.answerReady);

    stepEls.forEach((el, idx) => {
      const s = idx + 1;
      el.classList.toggle('active', s === state.step);
      el.classList.toggle('done', s < state.step || (s === 3 && info.answerReady));
    });

    // ヒント文とクイックボタン
    const activeScaleName = state.mode === 'mul' ? 'CI尺（赤・逆向き）' : 'C尺（緑・正向き）';
    if (state.step === 1) {
      statusHint.textContent = `ステップ1：カーソル（赤い線）を動かして、固定尺（D尺）の数字 a（現在 ${formatNumber(info.aVal)}）に合わせてください。`;
      btnAlignAction.textContent = `次へ（${activeScaleName}の b を合わせる）`;
    } else if (state.step === 2) {
      if (info.bValid) {
        statusHint.textContent = `ステップ2：滑尺を動かして、${activeScaleName}の数字 b（現在 ${formatNumber(info.bVal)}）を赤い線に合わせてください。`;
        btnAlignAction.textContent = 'カーソルを滑尺の端へ合わせて答えを読む';
      } else {
        statusHint.textContent = `ステップ2：滑尺を動かして、${activeScaleName}の目盛り（1〜10）が赤い線に重なるようにしてください。`;
        btnAlignAction.textContent = '滑尺を中央付近へ戻す';
      }
    } else {
      if (info.answerReady) {
        const opStr = state.mode === 'mul' ? '×' : '÷';
        const extra = info.scaleFactor === 10
          ? '（右端が10を超えたため左端を読み10倍します）'
          : info.scaleFactor === 0.1
            ? '（左端が1未満のため右端を読み1/10にします）'
            : '';
        statusHint.textContent = `完了！ ${formatNumber(info.aVal)} ${opStr} ${formatNumber(info.bVal)} = ${formatNumber(info.resVal)} ${extra}`;
        btnAlignAction.textContent = '新しい計算を始める';
      } else {
        statusHint.textContent = `ステップ3：カーソルを青い印のある ${info.targetEndLabel} に合わせてください。固定尺（D尺）に答えが現れます。`;
        btnAlignAction.textContent = `カーソルを${info.targetEndLabel}にピタッと合わせる`;
      }
    }

    renderLogBars(info);
    renderZoom(info);
  }

  // ===== モード切替と例題 =====
  const DEMO_PRESETS = {
    mul: [
      { a: 2, b: 3, label: '2 × 3 = 6' },
      { a: 3, b: 4, label: '3 × 4 = 12' },
      { a: 3.14, b: 2.5, label: '3.14 × 2.5' },
      { a: 7, b: 8, label: '7 × 8 = 56' },
    ],
    div: [
      { a: 6, b: 2, label: '6 ÷ 2 = 3' },
      { a: 2, b: 4, label: '2 ÷ 4 = 0.5' },
      { a: 7.85, b: 3.14, label: '7.85 ÷ 3.14' },
      { a: 9, b: 3.6, label: '9 ÷ 3.6' },
    ],
  };

  function updateModeUI() {
    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    cardB.classList.toggle('mode-c', state.mode === 'div');

    if (state.mode === 'mul') {
      opSymbol.textContent = '×';
      customOp.textContent = '×';
      labelA.textContent = '固定尺 (D尺) の a';
      labelB.textContent = '滑尺 (CI尺・赤) の b';
      labelResult.textContent = '答え a × b';
      stepTexts[0].textContent = 'カーソルを固定尺 (D尺) の a に合わせる';
      stepTexts[1].textContent = '滑尺の CI尺 (赤・逆) の b をカーソルに合わせる';
      stepTexts[2].textContent = 'カーソルを滑尺の端（10 または 1）に合わせて答えを読む';
      inputA.value = '2';
      inputB.value = '3';
    } else {
      opSymbol.textContent = '÷';
      customOp.textContent = '÷';
      labelA.textContent = '固定尺 (D尺) の a';
      labelB.textContent = '滑尺 (C尺・緑) の b';
      labelResult.textContent = '答え a ÷ b';
      stepTexts[0].textContent = 'カーソルを固定尺 (D尺) の a に合わせる';
      stepTexts[1].textContent = '滑尺の C尺 (緑・正) の b をカーソルに合わせる';
      stepTexts[2].textContent = 'カーソルを滑尺の端（1.0 または 10）に合わせて答えを読む';
      inputA.value = '6';
      inputB.value = '2';
    }

    demoButtonsWrap.innerHTML = '';
    for (const preset of DEMO_PRESETS[state.mode]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'demo-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => playDemo(preset.a, preset.b));
      demoButtonsWrap.appendChild(btn);
    }
  }

  function resetState() {
    cancelAnimation();
    state.step = 1;
    state.cursorLog = state.mode === 'mul' ? Math.log10(2) : Math.log10(6);
    state.slideLog = 0;
    state.targetALog = state.cursorLog;
    state.targetBLog = Math.log10(2);
    render();
  }

  // ===== アニメーション =====
  function cancelAnimation() {
    if (state.animId !== null) {
      cancelAnimationFrame(state.animId);
      state.animId = null;
    }
    state.animating = false;
  }

  function animateProp(prop, toLog, durationMs = 550) {
    return new Promise((resolve) => {
      const fromLog = state[prop];
      const startTime = performance.now();
      state.animating = true;

      function tick(now) {
        const t = clamp((now - startTime) / durationMs, 0, 1);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        state[prop] = fromLog + (toLog - fromLog) * eased;
        render();
        if (t < 1 && state.animating) {
          state.animId = requestAnimationFrame(tick);
        } else {
          state.animId = null;
          resolve(state.animating);
        }
      }
      state.animId = requestAnimationFrame(tick);
    });
  }

  function waitMs(ms) {
    return new Promise((resolve) => {
      const start = performance.now();
      function tick(now) {
        if (!state.animating) {
          resolve(false);
          return;
        }
        if (now - start >= ms) resolve(true);
        else state.animId = requestAnimationFrame(tick);
      }
      state.animId = requestAnimationFrame(tick);
    });
  }

  async function playDemo(a, b) {
    cancelAnimation();
    state.animating = true;

    const aLog = clamp(Math.log10(a), 0, 1);
    const bLog = clamp(Math.log10(b), 0, 1);

    state.step = 1;
    state.slideLog = 0;
    render();

    // Step 1: カーソルを固定尺の a へ
    if (!(await animateProp('cursorLog', aLog, 520))) return;
    state.targetALog = aLog;
    render();
    if (!(await waitMs(420))) return;

    // Step 2: 滑尺の b（掛け算はCI尺、割り算はC尺）をカーソルへ
    state.step = 2;
    render();
    const targetSlide = state.mode === 'mul'
      ? clamp(aLog - (1 - bLog), SLIDE_MIN_LOG, SLIDE_MAX_LOG)
      : clamp(aLog - bLog, SLIDE_MIN_LOG, SLIDE_MAX_LOG);
    if (!(await animateProp('slideLog', targetSlide, 650))) return;
    state.targetBLog = bLog;
    render();
    if (!(await waitMs(450))) return;

    // Step 3: カーソルを固定尺の内側にある滑尺の端へ
    state.step = 3;
    render();
    let targetEndLog;
    if (state.mode === 'mul') {
      targetEndLog = targetSlide <= 0.0005 ? targetSlide + 1 : targetSlide;
    } else {
      targetEndLog = targetSlide >= -0.0005 ? targetSlide : targetSlide + 1;
    }
    if (!(await animateProp('cursorLog', clamp(targetEndLog, 0, 1), 620))) return;
    state.animating = false;
    render();
  }

  // ===== ドラッグ操作 =====
  function clientXToSvgX(targetSvg, clientX) {
    const rect = targetSvg.getBoundingClientRect();
    const viewBox = targetSvg.viewBox.baseVal;
    return ((clientX - rect.left) / rect.width) * viewBox.width;
  }

  function startDrag(type, event) {
    event.preventDefault();
    cancelAnimation();
    state.dragging = type;
    const isZoom = type === 'zoom-slide' || type === 'zoom-fixed';
    const isSlide = type === 'slide' || type === 'zoom-slide';
    const isCursor = type === 'cursor' || type === 'zoom-fixed';

    state.dragStartSvgX = clientXToSvgX(isZoom ? zoomSvg : svg, event.clientX);
    state.dragStartLog = isCursor ? state.cursorLog : state.slideLog;

    if (isSlide) {
      slideGroup.classList.add('dragging');
      if (type === 'zoom-slide') zoomSlideZone.classList.add('dragging');
      if (state.step === 1) {
        state.targetALog = state.cursorLog;
        state.step = 2;
      } else if (state.step === 3) {
        // Step 3 で滑尺を動かし直した場合はカーソルを a に戻して Step 2 をやり直す
        state.cursorLog = state.targetALog;
        state.step = 2;
      }
    } else if (isCursor) {
      if (type === 'zoom-fixed') zoomFixedZone.classList.add('dragging');
      if (state.step === 2) {
        const rel = state.cursorLog - state.slideLog;
        if (rel >= -0.002 && rel <= 1.002) {
          state.targetALog = state.cursorLog;
          state.targetBLog = state.mode === 'mul' ? (1 - clamp(rel, 0, 1)) : clamp(rel, 0, 1);
          state.step = 3;
        }
      }
    }
    render();
  }

  function getStep3TargetEndLog() {
    if (state.mode === 'mul') {
      return state.slideLog <= 0.0005 ? state.slideLog + 1 : state.slideLog;
    }
    return state.slideLog >= -0.0005 ? state.slideLog : state.slideLog + 1;
  }

  function onPointerMove(event) {
    if (!state.dragging) return;
    event.preventDefault();
    const isZoom = state.dragging === 'zoom-slide' || state.dragging === 'zoom-fixed';
    const curSvgX = clientXToSvgX(isZoom ? zoomSvg : svg, event.clientX);
    const scaleWidth = isZoom ? DECADE_WIDTH * state.zoomMag : DECADE_WIDTH;
    const deltaLog = (curSvgX - state.dragStartSvgX) / scaleWidth;

    if (state.dragging === 'cursor') {
      let nextLog = clamp(state.dragStartLog + deltaLog, FIXED_MIN_LOG, FIXED_MAX_LOG);
      if (state.step === 3) {
        const targetEnd = getStep3TargetEndLog();
        if (state.snap && Math.abs(logToX(nextLog) - logToX(targetEnd)) < 14) {
          nextLog = clamp(targetEnd, 0, 1);
        } else {
          nextLog = snapRelLogToScale(nextLog, 5);
        }
      } else {
        nextLog = snapRelLogToScale(nextLog, 6);
        state.targetALog = nextLog;
      }
      state.cursorLog = nextLog;
    } else if (state.dragging === 'zoom-fixed') {
      let nextLog = clamp(state.dragStartLog - deltaLog, FIXED_MIN_LOG, FIXED_MAX_LOG);
      if (state.step === 3 && state.snap) {
        const targetEnd = getStep3TargetEndLog();
        if (Math.abs((nextLog - targetEnd) * scaleWidth) < 5) {
          nextLog = clamp(targetEnd, 0, 1);
        }
      } else if (state.step === 1) {
        state.targetALog = nextLog;
      }
      state.cursorLog = nextLog;
    } else if (state.dragging === 'slide') {
      let nextSlide = clamp(state.dragStartLog + deltaLog, SLIDE_MIN_LOG, SLIDE_MAX_LOG);
      const rel = state.cursorLog - nextSlide;
      if (rel >= 0 && rel <= 1) {
        if (state.mode === 'mul') {
          // CI尺の目盛り b（= 1 - rel）にスナップ
          const snappedBLog = snapRelLogToScale(1 - rel, 6);
          nextSlide = clamp(state.cursorLog - (1 - snappedBLog), SLIDE_MIN_LOG, SLIDE_MAX_LOG);
        } else {
          // C尺の目盛り b（= rel）にスナップ
          const snappedBLog = snapRelLogToScale(rel, 6);
          nextSlide = clamp(state.cursorLog - snappedBLog, SLIDE_MIN_LOG, SLIDE_MAX_LOG);
        }
      }
      state.slideLog = nextSlide;
    } else if (state.dragging === 'zoom-slide') {
      state.slideLog = clamp(state.dragStartLog + deltaLog, SLIDE_MIN_LOG, SLIDE_MAX_LOG);
    }

    render();
  }

  function onPointerUp() {
    if (!state.dragging) return;
    state.dragging = null;
    slideGroup.classList.remove('dragging');
    zoomSlideZone.classList.remove('dragging');
    zoomFixedZone.classList.remove('dragging');
  }

  // ===== イベント登録 =====
  cursorGroup.addEventListener('pointerdown', (e) => startDrag('cursor', e));
  slideGroup.addEventListener('pointerdown', (e) => startDrag('slide', e));
  zoomSlideZone.addEventListener('pointerdown', (e) => startDrag('zoom-slide', e));
  zoomFixedZone.addEventListener('pointerdown', (e) => startDrag('zoom-fixed', e));
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  function setZoomMag(mag) {
    state.zoomMag = mag;
    magButtons.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.mag) === mag);
    });
    render();
  }

  magButtons.forEach((btn) => {
    btn.addEventListener('click', () => setZoomMag(Number(btn.dataset.mag)));
  });

  zoomStage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const curIdx = ZOOM_MAGS.indexOf(state.zoomMag);
    const nextIdx = clamp(curIdx + (e.deltaY < 0 ? 1 : -1), 0, ZOOM_MAGS.length - 1);
    if (nextIdx !== curIdx) setZoomMag(ZOOM_MAGS[nextIdx]);
  }, { passive: false });

  toggleZoom.addEventListener('change', () => {
    state.showZoom = toggleZoom.checked;
    render();
  });

  function nudge(target, deltaLog) {
    cancelAnimation();
    if (target === 'cursor') {
      state.cursorLog = clamp(state.cursorLog + deltaLog, FIXED_MIN_LOG, FIXED_MAX_LOG);
      if (state.step === 1) state.targetALog = state.cursorLog;
    } else {
      if (state.step === 1) {
        state.targetALog = state.cursorLog;
        state.step = 2;
      } else if (state.step === 3) {
        state.cursorLog = state.targetALog;
        state.step = 2;
      }
      state.slideLog = clamp(state.slideLog + deltaLog, SLIDE_MIN_LOG, SLIDE_MAX_LOG);
    }
    render();
  }

  function getFineStep(baseDelta) {
    return state.showZoom ? baseDelta / (state.zoomMag / 4) : baseDelta;
  }

  cursorGroup.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      nudge('cursor', (e.key === 'ArrowRight' ? 1 : -1) * getFineStep(e.shiftKey ? 0.015 : 0.002));
    }
  });
  slideGroup.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      nudge('slide', (e.key === 'ArrowRight' ? 1 : -1) * getFineStep(e.shiftKey ? 0.015 : 0.002));
    }
  });

  document.getElementById('cursor-dec-lg').addEventListener('click', () => nudge('cursor', -getFineStep(0.015)));
  document.getElementById('cursor-dec').addEventListener('click', () => nudge('cursor', -getFineStep(0.0015)));
  document.getElementById('cursor-inc').addEventListener('click', () => nudge('cursor', getFineStep(0.0015)));
  document.getElementById('cursor-inc-lg').addEventListener('click', () => nudge('cursor', getFineStep(0.015)));

  document.getElementById('slide-dec-lg').addEventListener('click', () => nudge('slide', -getFineStep(0.015)));
  document.getElementById('slide-dec').addEventListener('click', () => nudge('slide', -getFineStep(0.0015)));
  document.getElementById('slide-inc').addEventListener('click', () => nudge('slide', getFineStep(0.0015)));
  document.getElementById('slide-inc-lg').addEventListener('click', () => nudge('slide', getFineStep(0.015)));

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.mode === btn.dataset.mode) return;
      state.mode = btn.dataset.mode;
      updateModeUI();
      resetState();
    });
  });

  stepEls.forEach((el) => {
    el.addEventListener('click', () => {
      cancelAnimation();
      const s = Number(el.dataset.step);
      if (s === 1) {
        state.step = 1;
        state.slideLog = 0;
      } else if (s === 2) {
        if (state.step === 3) state.cursorLog = state.targetALog;
        else state.targetALog = state.cursorLog;
        state.step = 2;
      } else if (s === 3) {
        const rel = state.cursorLog - state.slideLog;
        if (rel >= -0.002 && rel <= 1.002) {
          state.targetALog = state.cursorLog;
          state.targetBLog = state.mode === 'mul' ? (1 - clamp(rel, 0, 1)) : clamp(rel, 0, 1);
          state.step = 3;
        }
      }
      render();
    });
  });

  btnAlignAction.addEventListener('click', async () => {
    cancelAnimation();
    if (state.step === 1) {
      state.targetALog = state.cursorLog;
      state.step = 2;
      render();
    } else if (state.step === 2) {
      const rel = state.cursorLog - state.slideLog;
      if (rel >= -0.002 && rel <= 1.002) {
        state.targetALog = state.cursorLog;
        state.targetBLog = state.mode === 'mul' ? (1 - clamp(rel, 0, 1)) : clamp(rel, 0, 1);
        state.step = 3;
        render();
        const targetEnd = getStep3TargetEndLog();
        await animateProp('cursorLog', clamp(targetEnd, 0, 1), 520);
        state.animating = false;
        render();
      } else {
        await animateProp('slideLog', 0, 420);
        state.animating = false;
        render();
      }
    } else {
      const info = computeInfo();
      if (info.answerReady) {
        resetState();
      } else {
        await animateProp('cursorLog', clamp(info.targetEndLog, 0, 1), 480);
        state.animating = false;
        render();
      }
    }
  });

  btnReset.addEventListener('click', resetState);

  toggleSnap.addEventListener('change', () => {
    state.snap = toggleSnap.checked;
  });

  toggleLogBars.addEventListener('change', () => {
    state.showLogBars = toggleLogBars.checked;
    render();
  });

  customForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const a = clamp(parseFloat(inputA.value) || 2, 1, 10);
    const b = clamp(parseFloat(inputB.value) || 3, 1, 10);
    inputA.value = String(a);
    inputB.value = String(b);
    playDemo(a, b);
  });

  // ===== 初期化 =====
  buildFixedScale();
  buildSlideScale();
  buildCursor();
  updateModeUI();
  render();
})();
