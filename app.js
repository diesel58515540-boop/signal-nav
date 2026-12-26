(() => {
  const ENG = window.SN_ENGINE;
  const STO = window.SN_STORAGE;
  const ROUTE_COLORS = ["#2563eb", "#7c3aed", "#0d9488"];
  const FETCH_RADIUS_M = 350;
  const DISPLAY_RADIUS_M = 400;

  // style.cssを変更せずに矢印UI用スタイルを追加注入
  (function injectArrowStyles() {
    if (document.getElementById("sn-arrow-styles")) return;
    const style = document.createElement("style");
    style.id = "sn-arrow-styles";
    style.textContent = `
      .dot-arrow { background: #0d9488; box-shadow: 0 0 0 1.5px #dc2626; }
      .tag-arrow { background: #0d9488; color: #fff; font-size: 10px; padding: 1px 6px; border-radius: 99px; margin-left: 4px; }
      .dir-row { display: flex; gap: 4px; margin: 4px 0 6px; }
      .dir-btn {
        flex: 1; min-height: 30px; border: 1px solid #cbd5e1; border-radius: 7px;
        background: #f8fafc; color: #334155; font-size: 11.5px; font-weight: 700; cursor: pointer;
      }
      .dir-btn.active { background: #0d9488; color: #fff; border-color: #0f766e; }
      .dir-btn.active-pass { background: #0f172a; color: #fff; border-color: #0f172a; }
      .arrow-card {
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;
        padding: 6px 8px; margin: 6px 0;
      }
      .arrow-card-head {
        display: flex; justify-content: space-between; align-items: center;
        font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 4px;
      }
      .arrow-sec-input {
        width: 68px !important; padding: 4px 6px !important; font-size: 14px !important; text-align: right;
      }
    `;
    document.head.appendChild(style);
  })();

  const FALLBACK_MANUAL_HTML = `
    <div class="card manual-sec">
      <h3>1. 画面とアイコンの見方</h3>
      <ul>
        <li><span class="dot dot-green"></span><b>緑丸</b>：待ち列なしで通過できる青信号</li>
        <li><span class="dot dot-arrow"></span><b>青緑丸（赤+→ 等）</b>：赤信号＋自分の進行方向へ進める矢印点灯中</li>
        <li><span class="dot dot-queue"></span><b>青丸（列待）</b>：青・矢印でも前の車列が捌けるまで待つ予想</li>
        <li><span class="dot dot-yellow"></span><span class="dot dot-red"></span><b>黄・赤丸</b>：黄・赤（または別方向の矢印のみ点灯）</li>
        <li><span class="dot dot-actuated"></span><b>紫丸</b>：半感応（センサー式）信号</li>
      </ul>
    </div>
    <div class="card manual-sec">
      <h3>2. 赤時の矢印信号（前進↑・左右←→）の設定方法</h3>
      <ol>
        <li>地図上の信号アイコンをタップし、<b>「自分の進行方向（←左折／↑直進／→右折）」</b>を選びます。</li>
        <li>「詳細パラメータを編集」を開き、<b>赤時矢印1（必要なら矢印2）</b>の方向（← ↑ →）と点灯秒数を設定して保存します。</li>
        <li>青信号がなく矢印だけで制御される交差点は、<b>青時間(秒)を 0</b> にして矢印1・矢印2を設定してください。</li>
      </ol>
    </div>
    <div class="card manual-sec">
      <h3>3. 2タップ自動計測（矢印秒数も同時計測）</h3>
      <ol>
        <li>進行方向が青（青0秒なら矢印1）になった瞬間に<b>「2タップで周期を自動計測」</b>を押します。</li>
        <li>（任意）黄・赤で<b>「今、黄/赤」</b>、矢印が出たら<b>「矢印開始 → 矢印終了」</b>を押すと秒数も自動記録されます。</li>
        <li>次に青になった瞬間に<b>「2回目の青！（計算して保存）」</b>を押して完了です。</li>
      </ol>
    </div>
    <div class="manual-warn">
      <b>安全上の注意：</b>運転中の計測・画面操作は危険であり道路交通法違反となります。必ず徒歩での確認、同乗者の操作、または完全停車中に行ってください。
    </div>
  `;

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, s => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[s]));
  }
  function toLngLat(p) { return [p[1], p[0]]; }

  function elapsedSec(fromSec, toSec) {
    let diff = toSec - fromSec;
    if (diff < 0) diff += 86400;
    return diff;
  }

  function formatArrivalClock(addSec) {
    const d = new Date(Date.now() + addSec * 1000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}着`;
  }

  function lerpAngle(curr, target, alpha) {
    const diff = ((target - curr + 540) % 360) - 180;
    return (curr + diff * alpha + 360) % 360;
  }

  function angleDiff(a, b) {
    return Math.abs(((b - a + 540) % 360) - 180);
  }

  function ensureManualRendered() {
    const box = document.getElementById("manualContainer");
    if (!box) return;
    // 最新の矢印説明を常に表示
    box.innerHTML = FALLBACK_MANUAL_HTML;
  }
  ensureManualRendered();

  const state = {
    currentPos: [...ENG.DEFAULTS.fallback_start],
    goalPos: [...ENG.DEFAULTS.fallback_goal],
    goalName: "設定中の目的地",
    manualStart: false,
    gpsPreferred: true,
    autoTimeCong: true,
    congScale: ENG.getTimeProfile().congScale,
    is3D: true,
    wakeWanted: false,
    presets: [],
    sigOverrides: {},
    pinnedIds: new Set(),
    manualSignals: [],
    fetchedRouteKeys: {}
  };

  // 2タップ自動計測（青＋任意で矢印1の開始/終了も計測）
  const measureState = {
    sigId: null,
    t1: null,
    tYellow: null,
    tArrowStart: null,
    tArrowEnd: null
  };

  // ヘディングアップ状態
  const headingState = {
    enabled: false,
    listening: false,
    smoothedHeading: null,
    lastAppliedHeading: null,
    lastApplyMs: 0,
    gpsHeading: null,
    gpsSpeedMps: 0,
    lastGpsHeadingMs: 0
  };

  const allSignals = new Map();
  const visibleSignalIds = new Set();
  const badgeMarkers = new Map();
  let routesData = [];
  let lastBestRouteId = null;
  let gpsWatchId = null;
  let wakeLockSentinel = null;
  let clickMode = null;
  let activePopupSigId = null;
  let activePopup = null;
  let sheetState = "mid";
  let isFetchingSignals = false;
  let pendingRefetchForce = null;

  function applyLoadedState(data) {
    if (!data || typeof data !== "object") return;
    if (Array.isArray(data.start) && data.start.length === 2) state.currentPos = [Number(data.start[0]), Number(data.start[1])];
    if (Array.isArray(data.goal) && data.goal.length === 2) state.goalPos = [Number(data.goal[0]), Number(data.goal[1])];
    if (typeof data.goalName === "string" && data.goalName) state.goalName = data.goalName;
    if (typeof data.manualStart === "boolean") state.manualStart = data.manualStart;
    if (typeof data.gpsPreferred === "boolean") state.gpsPreferred = data.gpsPreferred;
    if (typeof data.autoTimeCong === "boolean") state.autoTimeCong = data.autoTimeCong;
    if (typeof data.congScale === "number") state.congScale = data.congScale;
    if (typeof data.is3D === "boolean") state.is3D = data.is3D;
    if (typeof data.wakeWanted === "boolean") state.wakeWanted = data.wakeWanted;
    if (Array.isArray(data.presets)) state.presets = data.presets;
    if (data.overrides && typeof data.overrides === "object") state.sigOverrides = data.overrides;
    if (Array.isArray(data.pinned)) state.pinnedIds = new Set(data.pinned);
    if (Array.isArray(data.manualSignals)) state.manualSignals = data.manualSignals;
    if (data.fetchedRouteKeys && typeof data.fetchedRouteKeys === "object") state.fetchedRouteKeys = data.fetchedRouteKeys;

    allSignals.clear();
    const list = Array.isArray(data.routeSignals) ? data.routeSignals : [];
    list.forEach(s => allSignals.set(s.id, ENG.buildSignalObj(s, state.sigOverrides)));
    state.manualSignals.forEach(ms => allSignals.set(ms.id, ENG.buildSignalObj(ms, state.sigOverrides)));
  }

  const localInitial = STO.loadLocalState();
  applyLoadedState(localInitial);

  function syncTimeProfile(forceAuto = false) {
    const prof = ENG.getTimeProfile(new Date());
    if (forceAuto) state.autoTimeCong = true;
    if (state.autoTimeCong) {
      state.congScale = prof.congScale;
      updateCongLabel();
    }
    return prof;
  }

  function setStatus(msg) {
    const el = document.getElementById("statusMsg");
    if (el) el.textContent = msg;
    const sub = document.getElementById("hudSub");
    if (sub) sub.textContent = msg;
  }

  function updateSaveMeta() {
    const calCount = Object.values(state.sigOverrides).filter(o => o && o.calibrated).length;
    const actCount = Object.values(state.sigOverrides).filter(o => o && o.mode === "actuated").length;
    const arrCount = [...allSignals.values()].filter(s => ENG.hasAnyArrow(s)).length;
    const el = document.getElementById("saveMeta");
    if (el) {
      el.innerHTML =
        `・保存済の現在地: <b>${state.currentPos[0].toFixed(4)}, ${state.currentPos[1].toFixed(4)}</b>${state.manualStart ? "（手動固定）" : "（GPS）"}<br>` +
        `・保存済の目的地: <b>${escapeHtml(state.goalName)}</b>（${state.goalPos[0].toFixed(4)}, ${state.goalPos[1].toFixed(4)}）<br>` +
        `・ルート周辺表示: <b>${visibleSignalIds.size}基</b> ／ 記憶済合計: <b>${allSignals.size}基</b>（補正済 ${calCount}・矢印付 ${arrCount}・半感応 ${actCount}）`;
    }
    const wc = document.getElementById("watchCount");
    if (wc) wc.textContent = String(state.pinnedIds.size);
  }

  function persist() {
    const r = STO.saveState(state, allSignals);
    if (!r.ok) setStatus("ブラウザ保存容量の上限です。「未補正キャッシュ整理」をお試しください");
    updateSaveMeta();
  }

  const map = new maplibregl.Map({
    container: "map",
    style: "https://tiles.openfreemap.org/styles/liberty",
    center: toLngLat(state.currentPos),
    zoom: 14.0,
    pitch: state.is3D ? 35 : 0,
    bearing: 0
  });

  const startEl = document.createElement("div");
  startEl.className = "pin-marker pin-start";
  startEl.textContent = "現在地";
  const startMarker = new maplibregl.Marker({ element: startEl, draggable: true })
    .setLngLat(toLngLat(state.currentPos)).addTo(map);

  const goalEl = document.createElement("div");
  goalEl.className = "pin-marker pin-goal";
  goalEl.textContent = "目的地";
  const goalMarker = new maplibregl.Marker({ element: goalEl, draggable: true })
    .setLngLat(toLngLat(state.goalPos)).addTo(map);

  startMarker.on("dragend", () => {
    const ll = startMarker.getLngLat();
    stopGPS(false);
    state.manualStart = true; state.gpsPreferred = false;
    state.currentPos = [ll.lat, ll.lng];
    persist();
    setStatus("現在地を記憶しました。複数ルートと信号機を再計算中...");
    refreshRoutesAndSignals(false);
  });

  goalMarker.on("dragend", () => {
    const ll = goalMarker.getLngLat();
    state.goalPos = [ll.lat, ll.lng]; state.goalName = "地図で選んだ目的地";
    persist();
    setStatus("目的地を記憶しました。複数ルートと信号機を再計算中...");
    refreshRoutesAndSignals(false);
  });

  map.on("dragstart", e => {
    if (e.originalEvent && headingState.enabled) {
      disableHeading(false);
      setStatus("地図を手動移動したため方位追従を一時停止しました（「方位」で再開）");
    }
  });

  // =========================================================
  // ヘディングアップ（向いている方向連動）
  // =========================================================
  function updateHeadingButtonUI() {
    const btn = document.getElementById("fabHeading");
    if (!btn) return;
    if (headingState.enabled) {
      btn.innerHTML = "方位<br>進行方向";
      btn.className = "fab on-green";
      startEl.textContent = "▲ 現在地";
    } else {
      btn.innerHTML = "方位<br>北固定";
      btn.className = "fab";
      startEl.textContent = "現在地";
    }
  }

  function applyHeadingToMap(rawDeg, recenter = false) {
    if (!headingState.enabled || typeof rawDeg !== "number" || Number.isNaN(rawDeg)) return;
    const normalized = ((rawDeg % 360) + 360) % 360;
    headingState.smoothedHeading = headingState.smoothedHeading === null
      ? normalized : lerpAngle(headingState.smoothedHeading, normalized, 0.25);

    const now = Date.now();
    const movedEnough = headingState.lastAppliedHeading === null ||
      angleDiff(headingState.lastAppliedHeading, headingState.smoothedHeading) >= 2.0;
    if (!recenter && (now - headingState.lastApplyMs < 140 || !movedEnough)) return;

    headingState.lastApplyMs = now;
    headingState.lastAppliedHeading = headingState.smoothedHeading;
    const opts = { bearing: headingState.smoothedHeading, pitch: state.is3D ? 48 : 0, duration: 180, easing: t => t };
    if (recenter) {
      opts.center = toLngLat(state.currentPos);
      if (map.getZoom() < 15.2) opts.zoom = 15.6;
    }
    map.easeTo(opts);
  }

  function onDeviceOrientation(ev) {
    if (!headingState.enabled) return;
    const gpsFresh = (Date.now() - headingState.lastGpsHeadingMs) < 5000;
    if (gpsFresh && headingState.gpsSpeedMps >= 2.8 && headingState.gpsHeading !== null) return;

    let heading = null;
    if (typeof ev.webkitCompassHeading === "number" && !Number.isNaN(ev.webkitCompassHeading)) {
      heading = ev.webkitCompassHeading;
    } else if (typeof ev.alpha === "number" && ev.alpha !== null) {
      const screenAngle = (window.screen?.orientation?.angle ?? window.orientation ?? 0);
      heading = (360 - ev.alpha + screenAngle) % 360;
    }
    if (heading !== null) applyHeadingToMap(heading, false);
  }

  function startOrientationListener() {
    if (headingState.listening) return;
    window.addEventListener("deviceorientationabsolute", onDeviceOrientation, true);
    window.addEventListener("deviceorientation", onDeviceOrientation, true);
    headingState.listening = true;
  }

  function disableHeading(resetNorth = true) {
    headingState.enabled = false;
    headingState.smoothedHeading = null;
    headingState.lastAppliedHeading = null;
    updateHeadingButtonUI();
    if (resetNorth) map.easeTo({ bearing: 0, pitch: state.is3D ? 35 : 0, duration: 400 });
  }

  window.toggleHeading = async function() {
    if (headingState.enabled) {
      disableHeading(true);
      setStatus("地図を北上向き（ノースアップ）に戻しました");
      return;
    }
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      try {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== "granted") {
          setStatus("方位センサーが拒否されました。アプリを再起動して再度「方位」を押してください");
          return;
        }
      } catch (err) {
        setStatus("方位センサーの許可取得に失敗しました（HTTPS環境でお試しください）");
        return;
      }
    }
    headingState.enabled = true;
    headingState.smoothedHeading = null;
    headingState.lastAppliedHeading = null;
    startOrientationListener();
    updateHeadingButtonUI();
    map.easeTo({ center: toLngLat(state.currentPos), zoom: Math.max(map.getZoom(), 15.6), pitch: state.is3D ? 48 : 0, duration: 350 });
    if (gpsWatchId === null && !state.manualStart) startGPS(false);
    setStatus("進行方向モードON：向いている方向を上に表示します");
  };

  // =========================================================
  // シート・タブ・スリープ防止
  // =========================================================
  window.setSheetState = function(st) {
    sheetState = st;
    document.getElementById("sheet").className = `state-${st}`;
    const hint = document.getElementById("handleHint");
    if (hint) {
      hint.textContent = st === "min" ? "タップでパネルを広げる"
        : st === "mid" ? "タップで全画面表示" : "タップで地図を広く見る";
    }
    setTimeout(() => map.resize(), 240);
  };
  window.cycleSheetSize = () => setSheetState(sheetState === "mid" ? "max" : sheetState === "max" ? "min" : "mid");
  window.openRouteSheet = () => { switchTab("routes"); if (sheetState === "min") setSheetState("mid"); };
  window.switchTab = function(name) {
    ["routes", "watch", "settings", "manual"].forEach(t => {
      const btn = document.getElementById(`tabBtn-${t}`);
      const pane = document.getElementById(`pane-${t}`);
      if (btn) btn.classList.toggle("active", t === name);
      if (pane) pane.classList.toggle("active", t === name);
    });
    if (sheetState === "min") setSheetState("mid");
    if (name === "settings") { renderPresets(); updateSaveMeta(); }
    if (name === "manual") ensureManualRendered();
  };

  window.toggleAutoTimeCong = function() {
    state.autoTimeCong = !state.autoTimeCong;
    if (state.autoTimeCong) syncTimeProfile(true);
    persist(); updateAll();
    setStatus(state.autoTimeCong ? "時間帯別の自動混雑補正をONにしました" : "混雑倍率を手動モードにしました");
  };

  async function applyWakeLock(enable) {
    const btn = document.getElementById("fabWake");
    if (!("wakeLock" in navigator)) { btn.innerHTML = "点灯<br>非対応"; return; }
    if (!enable) {
      if (wakeLockSentinel) { try { await wakeLockSentinel.release(); } catch (e) {} wakeLockSentinel = null; }
      btn.innerHTML = "点灯<br>OFF"; btn.className = "fab"; return;
    }
    try {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      btn.innerHTML = "点灯<br>ON"; btn.className = "fab on-amber";
    } catch (e) { btn.innerHTML = "点灯<br>OFF"; btn.className = "fab"; }
  }
  window.toggleWakeLock = async function() {
    state.wakeWanted = !state.wakeWanted;
    persist(); await applyWakeLock(state.wakeWanted);
    setStatus(state.wakeWanted ? "画面スリープ防止をONにしました" : "画面スリープ防止をOFFにしました");
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.wakeWanted) applyWakeLock(true);
  });

  // =========================================================
  // ルート沿いOverpass取得＆複数ルート探索
  // =========================================================
  function samplePolyline(coords, stepMeters = 380) {
    if (!coords || !coords.length) return [];
    const pts = [[coords[0][1], coords[0][0]]];
    let acc = 0;
    for (let i = 1; i < coords.length; i++) {
      const prev = [coords[i - 1][1], coords[i - 1][0]];
      const cur = [coords[i][1], coords[i][0]];
      acc += ENG.haversineMeters(prev, cur);
      if (acc >= stepMeters) { pts.push(cur); acc = 0; }
    }
    const last = [coords[coords.length - 1][1], coords[coords.length - 1][0]];
    if (ENG.haversineMeters(pts[pts.length - 1], last) > 40) pts.push(last);
    if (pts.length === 1) pts.push([pts[0][0] + 0.0001, pts[0][1] + 0.0001]);
    return pts;
  }

  function splitIntoChunks(pts, maxPerChunk = 28) {
    if (pts.length <= maxPerChunk) return [pts];
    const chunks = [];
    for (let i = 0; i < pts.length; i += (maxPerChunk - 1)) {
      const slice = pts.slice(i, i + maxPerChunk);
      if (slice.length >= 2) chunks.push(slice);
      if (i + maxPerChunk >= pts.length) break;
    }
    return chunks;
  }

  async function queryOverpass(query) {
    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
      "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter"
    ];
    for (const url of endpoints) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 16000);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(query),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) continue;
        const text = await res.text();
        if (!text || text[0] !== "{") continue;
        const data = JSON.parse(text);
        if (Array.isArray(data.elements)) return data.elements;
      } catch (e) {}
    }
    return null;
  }

  async function fetchSignalsAlongCurrentRoutes(force = false) {
    if (!routesData.length) return;
    const routeKey = `${STO.makeRouteCacheKey(state.currentPos, state.goalPos)}_n${routesData.length}`;
    if (!force && STO.isRouteKeyFresh(state.fetchedRouteKeys, routeKey)) {
      matchSignalsToRoutes(); updateAll();
      setStatus(`保存済みのルート周辺信号（${visibleSignalIds.size}基・${routesData.length}ルート比較中）`);
      return;
    }
    if (isFetchingSignals) { pendingRefetchForce = Boolean(pendingRefetchForce || force); return; }

    isFetchingSignals = true;
    try {
      const allChunks = [];
      routesData.forEach(r => splitIntoChunks(samplePolyline(r.coords, 420), 28).forEach(ch => allChunks.push(ch)));
      const fetchedNodes = new Map();
      let failedChunks = 0;

      for (let i = 0; i < allChunks.length; i++) {
        setStatus(`候補ルートの信号機を取得中（${i + 1}/${allChunks.length}区間・半径${FETCH_RADIUS_M}m）...`);
        const flat = allChunks[i].map(p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(",");
        const query = `[out:json][timeout:18];node["highway"="traffic_signals"](around:${FETCH_RADIUS_M},${flat});out body;`;
        const elems = await queryOverpass(query);
        if (elems) elems.forEach(nd => fetchedNodes.set(nd.id, nd));
        else failedChunks++;
        if (i < allChunks.length - 1) await new Promise(r => setTimeout(r, 650));
      }

      if (fetchedNodes.size > 0 || failedChunks === 0) {
        const clusters = [];
        fetchedNodes.forEach(nd => {
          const name = nd.tags?.["name:ja"] || nd.tags?.name || "";
          let matched = null;
          for (const c of clusters) {
            if (ENG.haversineMeters([nd.lat, nd.lon], [c.lat, c.lng]) <= 35) { matched = c; break; }
          }
          if (matched) {
            const cnt = matched.count + 1;
            matched.lat = (matched.lat * matched.count + nd.lat) / cnt;
            matched.lng = (matched.lng * matched.count + nd.lon) / cnt;
            matched.count = cnt;
            matched.minId = Math.min(matched.minId, nd.id);
            if (!matched.name && name) matched.name = name;
          } else {
            clusters.push({ minId: nd.id, lat: nd.lat, lng: nd.lon, name, count: 1 });
          }
        });
        clusters.forEach(c => {
          const id = `osm_${c.minId}`;
          const label = c.name || `信号 #${String(c.minId).slice(-4)}`;
          allSignals.set(id, ENG.buildSignalObj({ id, name: label, lat: c.lat, lng: c.lng }, state.sigOverrides));
        });
        if (failedChunks === 0) state.fetchedRouteKeys[routeKey] = Date.now();
        matchSignalsToRoutes(); persist(); updateAll();
        setStatus(failedChunks === 0
          ? `${routesData.length}ルート・周辺信号 ${visibleSignalIds.size}基を保存（次回から即表示）`
          : `一部区間で通信エラー（現在 ${visibleSignalIds.size}基表示・右上の「信号取得」で再試行可）`);
      } else {
        setStatus("信号機サーバーが混雑しています。数秒後に右上の「信号取得」を押してください");
      }
    } finally {
      isFetchingSignals = false;
      if (pendingRefetchForce !== null) {
        const nextForce = pendingRefetchForce;
        pendingRefetchForce = null;
        fetchSignalsAlongCurrentRoutes(nextForce);
      }
    }
  }

  window.fetchSignalsInView = async (_u = true, force = true) => fetchSignalsAlongCurrentRoutes(force);

  function buildRouteObject(r, index, label, isArterial) {
    const coords = r.geometry.coordinates;
    const cumDur = [0];
    const legDurs = [];
    if (Array.isArray(r.legs)) {
      r.legs.forEach(leg => {
        if (Array.isArray(leg.annotation?.duration)) leg.annotation.duration.forEach(d => legDurs.push(d));
      });
    }
    if (legDurs.length === coords.length - 1) {
      for (let k = 0; k < legDurs.length; k++) cumDur.push(cumDur[k] + legDurs[k]);
    } else {
      const cumDist = [0];
      for (let k = 0; k < coords.length - 1; k++) {
        cumDist.push(cumDist[k] + ENG.haversineMeters([coords[k][1], coords[k][0]], [coords[k + 1][1], coords[k + 1][0]]));
      }
      const totalD = cumDist[cumDist.length - 1] || 1;
      for (let k = 1; k < cumDist.length; k++) cumDur.push(r.duration * (cumDist[k] / totalD));
    }
    return {
      id: `route_${index}`, name: label, isArterial,
      color: ROUTE_COLORS[index % ROUTE_COLORS.length],
      coords, cumDur, baseDuration: r.duration, distance: r.distance, matchedSignals: []
    };
  }

  async function queryOsrmWaypoints(waypoints, alternatives = false) {
    const coordStr = waypoints.map(p => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(";");
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=${alternatives ? "3" : "false"}&annotations=duration`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!data.routes || !data.routes.length) throw new Error("No routes");
    return data.routes;
  }

  async function fetchRoutes() {
    const prof = syncTimeProfile(false);
    setStatus(`現在（${prof.label}）の複数ルート候補を探索中...`);
    const collected = [];
    try {
      const primaryRoutes = await queryOsrmWaypoints([state.currentPos, state.goalPos], true);
      primaryRoutes.slice(0, 3).forEach((r, i) => {
        collected.push(buildRouteObject(r, collected.length, i === 0 ? "標準ルート（幹線）" : `代替ルート ${i}`, i === 0));
      });
      const directMeters = ENG.haversineMeters(state.currentPos, state.goalPos);
      if (collected.length < 3 && directMeters > 1200) {
        const baseDur = collected[0]?.baseDuration || 600;
        const baseDist = collected[0]?.distance || directMeters;
        const detours = await Promise.allSettled([
          { side: 1, ratio: 0.18, label: "迂回ルートA" },
          { side: -1, ratio: 0.18, label: "迂回ルートB" }
        ].map(c => queryOsrmWaypoints([state.currentPos, ENG.offsetMidpoint(state.currentPos, state.goalPos, c.side, c.ratio), state.goalPos], false)
          .then(rs => ({ r: rs[0], label: c.label }))));

        detours.forEach(item => {
          if (collected.length >= 3 || item.status !== "fulfilled") return;
          const { r, label } = item.value;
          if (r.distance > baseDist * 1.45 || r.duration > baseDur * 1.45) return;
          if (!collected.some(ex => ENG.areRoutesSimilar(ex.coords, r.geometry.coordinates))) {
            collected.push(buildRouteObject(r, collected.length, label, false));
          }
        });
      }
      routesData = collected;
    } catch (e) {
      const dist = ENG.haversineMeters(state.currentPos, state.goalPos) * 1.25;
      const dur = dist / (35 * 1000 / 3600);
      routesData = [{
        id: "route_0", name: "概算ルート", isArterial: true, color: ROUTE_COLORS[0],
        coords: [toLngLat(state.currentPos), toLngLat(state.goalPos)],
        cumDur: [0, dur], baseDuration: dur, distance: dist, matchedSignals: []
      }];
    }
    lastBestRouteId = null;
    drawRouteLayers(); matchSignalsToRoutes(); updateAll();
  }

  function drawRouteLayers(bestRouteId = null) {
    for (let i = 0; i < 3; i++) {
      const srcId = `route-src-${i}`, lyrId = `route-lyr-${i}`;
      const r = routesData[i];
      const geojson = r ? { type: "Feature", geometry: { type: "LineString", coordinates: r.coords } }
        : { type: "FeatureCollection", features: [] };
      const isBest = Boolean(r && (!bestRouteId || r.id === bestRouteId));
      if (map.getSource(srcId)) {
        map.getSource(srcId).setData(geojson);
        if (map.getLayer(lyrId)) {
          map.setPaintProperty(lyrId, "line-width", isBest ? 7 : 4.5);
          map.setPaintProperty(lyrId, "line-opacity", isBest ? 0.92 : 0.45);
        }
      } else if (map.isStyleLoaded()) {
        map.addSource(srcId, { type: "geojson", data: geojson });
        map.addLayer({
          id: lyrId, type: "line", source: srcId,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": ROUTE_COLORS[i], "line-width": isBest ? 7 : 4.5, "line-opacity": isBest ? 0.92 : 0.45 }
        }, map.getLayer("signals-circle") ? "signals-circle" : undefined);
      }
    }
  }

  function matchSignalsToRoutes() {
    visibleSignalIds.clear();
    const sigArr = [...allSignals.values()];
    const minDistBySig = new Map();
    routesData.forEach(r => {
      const found = [];
      for (const sig of sigArr) {
        let bestDist = Infinity, bestBaseSec = 0;
        for (let k = 0; k < r.coords.length - 1; k++) {
          const a = r.coords[k], b = r.coords[k + 1];
          const m = ENG.pointToSegmentMetrics(sig.lat, sig.lng, a[1], a[0], b[1], b[0]);
          if (m.dist < bestDist) { bestDist = m.dist; bestBaseSec = r.cumDur[k] + m.t * (r.cumDur[k + 1] - r.cumDur[k]); }
        }
        const prevMin = minDistBySig.get(sig.id) ?? Infinity;
        if (bestDist < prevMin) minDistBySig.set(sig.id, bestDist);
        if (bestDist <= 35) found.push({ sigId: sig.id, baseSec: bestBaseSec });
      }
      found.sort((a, b) => a.baseSec - b.baseSec);
      r.matchedSignals = found;
    });
    sigArr.forEach(sig => {
      const d = minDistBySig.get(sig.id) ?? Infinity;
      if (d <= DISPLAY_RADIUS_M || state.pinnedIds.has(sig.id) || sig.isManual) visibleSignalIds.add(sig.id);
    });
  }

  window.refreshRoutesAndSignals = async function(forceSignals = false) {
    syncTimeProfile(false);
    await fetchRoutes();
    await fetchSignalsAlongCurrentRoutes(forceSignals);
  };

  // =========================================================
  // 2タップ自動計測（青＋矢印の開始/終了も同時計測可能）
  // =========================================================
  function resetMeasureState() {
    measureState.sigId = null;
    measureState.t1 = null;
    measureState.tYellow = null;
    measureState.tArrowStart = null;
    measureState.tArrowEnd = null;
  }

  window.handleMeasureGreen = function(sigId) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    const now = ENG.getNowSec();

    if (measureState.sigId !== sigId || measureState.t1 === null) {
      measureState.sigId = sigId;
      measureState.t1 = now;
      measureState.tYellow = null;
      measureState.tArrowStart = null;
      measureState.tArrowEnd = null;
      setStatus(`「${sig.name}」の周期計測を開始しました。次の青で2回目を押してください`);
      openSignalPopup(sigId, false);
      return;
    }

    const cycle = Math.round(elapsedSec(measureState.t1, now));
    if (cycle < 25) {
      setStatus(`間隔が短すぎます（${cycle}秒）。25秒以上空けて次の青で押してください`);
      return;
    }
    if (cycle > 360) {
      resetMeasureState();
      setStatus(`計測時間が長すぎたためリセットしました（${cycle}秒）`);
      openSignalPopup(sigId, false);
      return;
    }

    let green, greenNote;
    if (measureState.tYellow !== null) {
      green = Math.max(0, Math.min(cycle - 5, Math.round(elapsedSec(measureState.t1, measureState.tYellow))));
      greenNote = `青 ${green}s(実測)`;
    } else if (sig.green === 0 && ENG.hasAnyArrow(sig)) {
      green = 0;
      greenNote = "青 0s(矢印専用)";
    } else {
      green = Math.max(5, Math.min(cycle - 5, Math.round(cycle * 0.42)));
      greenNote = `青 ${green}s(目安)`;
    }

    let arrowNote = "";
    const ovUpdate = { mode: "fixed", cycle, green, calibrated: true };
    if (measureState.tArrowStart !== null && measureState.tArrowEnd !== null) {
      const aSec = Math.max(3, Math.min(cycle - 5, Math.round(elapsedSec(measureState.tArrowStart, measureState.tArrowEnd))));
      sig.arrow1_sec = aSec;
      if (!sig.arrow1_dirs || !sig.arrow1_dirs.length) sig.arrow1_dirs = ["R"];
      ovUpdate.arrow1_sec = aSec;
      ovUpdate.arrow1_dirs = sig.arrow1_dirs;
      arrowNote = ` / 矢印${ENG.formatDirs(sig.arrow1_dirs)} ${aSec}s`;
    }

    const offset = Math.round(((now % cycle) + cycle) % cycle);
    sig.mode = "fixed"; sig.cycle = cycle; sig.green = green; sig.offset = offset; sig.calibrated = true;
    ovUpdate.offset = offset;
    state.sigOverrides[sigId] = { ...(state.sigOverrides[sigId] || {}), ...ovUpdate };

    resetMeasureState();
    persist();
    setStatus(`「${sig.name}」自動保存: 周期${cycle}s / ${greenNote}${arrowNote}`);
    openSignalPopup(sigId, false);
  };

  window.handleMeasureYellow = function(sigId) {
    if (measureState.sigId !== sigId || measureState.t1 === null) return;
    const now = ENG.getNowSec();
    const gSec = Math.round(elapsedSec(measureState.t1, now));
    if (gSec < 3) { setStatus("青開始から3秒以上経ってから押してください"); return; }
    measureState.tYellow = now;
    setStatus(`青時間 ${gSec}秒を記録しました。矢印が出たら「矢印開始」、そのままなら次の青で完了`);
    openSignalPopup(sigId, false);
  };

  window.handleMeasureArrow = function(sigId) {
    if (measureState.sigId !== sigId || measureState.t1 === null) return;
    const now = ENG.getNowSec();
    if (measureState.tArrowStart === null || measureState.tArrowEnd !== null) {
      measureState.tArrowStart = now;
      measureState.tArrowEnd = null;
      setStatus("赤時矢印の計測を開始しました。矢印が消えた瞬間に「矢印終了」を押してください");
    } else {
      const aSec = Math.round(elapsedSec(measureState.tArrowStart, now));
      if (aSec < 2) { setStatus("矢印開始から2秒以上経ってから押してください"); return; }
      measureState.tArrowEnd = now;
      setStatus(`矢印時間 ${aSec}秒を記録しました。次の青で「2回目の青！」を押して保存してください`);
    }
    openSignalPopup(sigId, false);
  };

  window.cancelMeasure = function(sigId) {
    resetMeasureState();
    setStatus("周期の自動計測を中止しました");
    if (sigId) openSignalPopup(sigId, false);
  };

  // =========================================================
  // 矢印方向・進行方向の即時切替
  // =========================================================
  window.setPassDir = function(sigId, dir) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    sig.pass_dir = dir;
    state.sigOverrides[sigId] = { ...(state.sigOverrides[sigId] || {}), pass_dir: dir };
    persist();
    setStatus(`「${sig.name}」の進行方向を「${ENG.DIR_LABEL[dir]}」に変更しました`);
    openSignalPopup(sigId, false);
  };

  window.toggleArrowDir = function(sigId, slot, dir) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    const dirsKey = slot === 1 ? "arrow1_dirs" : "arrow2_dirs";
    const secKey = slot === 1 ? "arrow1_sec" : "arrow2_sec";
    const set = new Set(sig[dirsKey] || []);
    if (set.has(dir)) set.delete(dir);
    else set.add(dir);
    const nextDirs = ENG.normalizeDirs([...set]);
    sig[dirsKey] = nextDirs;
    // 初めて方向をONにしたとき秒数が0なら、一般的な12秒を自動で入れる
    if (nextDirs.length > 0 && (!sig[secKey] || sig[secKey] <= 0)) {
      sig[secKey] = 12;
    }
    sig.calibrated = true;
    state.sigOverrides[sigId] = {
      ...(state.sigOverrides[sigId] || {}),
      [dirsKey]: nextDirs,
      [secKey]: sig[secKey],
      calibrated: true
    };
    persist();
    openSignalPopup(sigId, false, true);
  };

  // =========================================================
  // 信号レイヤー＆ポップアップ
  // =========================================================
  function initSignalLayers() {
    if (map.getSource("all-signals")) return;
    map.addSource("all-signals", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "signals-halo", type: "circle", source: "all-signals",
      paint: {
        "circle-radius": ["case", ["get", "pinned"], 14, ["get", "onRoute"], 11.5, 8],
        "circle-color": ["case", ["get", "pinned"], "#f59e0b", "#ffffff"],
        "circle-opacity": 0.94
      }
    });
    map.addLayer({
      id: "signals-circle", type: "circle", source: "all-signals",
      paint: {
        "circle-radius": ["case", ["get", "pinned"], 10, ["get", "onRoute"], 8.5, 6],
        "circle-color": ["get", "color"],
        "circle-stroke-width": 1.6, "circle-stroke-color": "#0f172a"
      }
    });
    map.on("click", "signals-circle", e => {
      if (clickMode) return;
      const feat = e.features?.[0];
      if (feat) openSignalPopup(feat.properties.id, false);
    });
  }

  window.switchSignalMode = function(sigId, mode) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    if (mode === "actuated" && measureState.sigId === sigId) resetMeasureState();
    sig.mode = mode; sig.calibrated = true;
    state.sigOverrides[sigId] = { ...(state.sigOverrides[sigId] || {}), mode, calibrated: true };
    persist();
    openSignalPopup(sigId, false);
  };

  window.openSignalPopup = function(sigId, panToSig = false, keepDetailsOpen = false) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    if (panToSig) {
      if (sheetState === "max") setSheetState("mid");
      map.easeTo({ center: [sig.lng, sig.lat], zoom: Math.max(map.getZoom(), 15.5) });
    }
    const isPinned = state.pinnedIds.has(sigId);
    const isAct = sig.mode === "actuated";
    const isMeasuringThis = !isAct && measureState.sigId === sigId && measureState.t1 !== null;

    // 自分の進行方向ボタン（定周期の矢印判定に使用）
    const passDirHtml = !isAct ? `
      <div style="font-size:11px;color:#475569;font-weight:700;margin-top:2px;">この交差点での自分の進行方向</div>
      <div class="dir-row">
        ${ENG.DIR_ORDER.map(d => `
          <button class="dir-btn ${sig.pass_dir === d ? "active-pass" : ""}" onclick="setPassDir('${sigId}','${d}')">
            ${ENG.DIR_LABEL[d]}
          </button>`).join("")}
      </div>` : "";

    let measureBoxHtml = "";
    if (!isAct) {
      if (isMeasuringThis) {
        const recordedGreen = measureState.tYellow !== null
          ? Math.round(elapsedSec(measureState.t1, measureState.tYellow)) : null;
        const arrowRunning = measureState.tArrowStart !== null && measureState.tArrowEnd === null;
        const recordedArrow = (measureState.tArrowStart !== null && measureState.tArrowEnd !== null)
          ? Math.round(elapsedSec(measureState.tArrowStart, measureState.tArrowEnd)) : null;

        measureBoxHtml = `
          <div style="background:#fefce8;border:1.5px solid #eab308;border-radius:9px;padding:8px;margin-bottom:7px;">
            <div id="measure-live-${sigId}" style="font-size:11.5px;font-weight:700;color:#854d0e;margin-bottom:6px;">
              計測中... 次の青でタップ
            </div>
            <button class="btn compact green" style="width:100%;margin-bottom:5px;" onclick="handleMeasureGreen('${sigId}')">
              2回目の青！（計算して保存）
            </button>
            <div class="btn-row" style="margin-bottom:5px;">
              <button class="btn compact secondary" style="flex:1;" onclick="handleMeasureYellow('${sigId}')">
                ${recordedGreen !== null ? `黄/赤済(${recordedGreen}s)` : "(任意) 今、黄/赤"}
              </button>
              <button class="btn compact ${arrowRunning ? "accent" : "secondary"}" style="flex:1;" onclick="handleMeasureArrow('${sigId}')">
                ${arrowRunning ? "矢印終了！" : (recordedArrow !== null ? `矢印済(${recordedArrow}s)` : "(任意) 矢印開始")}
              </button>
            </div>
            <button class="btn compact danger" style="width:100%;" onclick="cancelMeasure('${sigId}')">計測を中止</button>
          </div>`;
      } else {
        measureBoxHtml = `
          <div style="margin-bottom:6px;">
            <button class="btn compact green" style="width:100%;" onclick="handleMeasureGreen('${sigId}')">
              2タップで周期を自動計測（1回目の青）
            </button>
          </div>`;
      }
    }

    const renderArrowSlot = (slot, title, dirs, sec) => `
      <div class="arrow-card">
        <div class="arrow-card-head">
          <span>${title}</span>
          <span style="display:flex;align-items:center;gap:4px;">
            <input id="ed-a${slot}sec-${sigId}" class="arrow-sec-input" type="number" min="0" max="120" value="${sec}" /> 秒
          </span>
        </div>
        <div class="dir-row" style="margin:0;">
          ${ENG.DIR_ORDER.map(d => `
            <button class="dir-btn ${dirs.includes(d) ? "active" : ""}" onclick="toggleArrowDir('${sigId}',${slot},'${d}')">
              ${ENG.DIR_LABEL[d]}
            </button>`).join("")}
        </div>
      </div>`;

    const fields = isAct ? `
      <div class="popup-grid">
        <label>名称<input id="ed-name-${sigId}" type="text" value="${escapeHtml(sig.name)}" /></label>
        <label>検知遅れ(秒)<input id="ed-det-${sigId}" type="number" step="0.5" value="${sig.detect_delay}" /></label>
        <label>黄+全赤(秒)<input id="ed-clr-${sigId}" type="number" step="0.5" value="${sig.clearance}" /></label>
        <label>主 最低青(秒)<input id="ed-ming-${sigId}" type="number" value="${sig.min_main_green}" /></label>
        <label>主 最大青(秒)<input id="ed-maxg-${sigId}" type="number" value="${sig.max_main_green}" /></label>
        <label>途切れ間隔(秒)<input id="ed-gap-${sigId}" type="number" step="0.5" value="${sig.gap_threshold}" /></label>
        <label>交通量(台/秒)<input id="ed-rate-${sigId}" type="number" step="0.05" value="${sig.base_arrival_rate}" /></label>
        <label>直前確率(0-1)<input id="ed-cd-${sigId}" type="number" step="0.05" value="${sig.cooldown_prob}" /></label>
      </div>` : `
      <div class="popup-grid">
        <label>名称<input id="ed-name-${sigId}" type="text" value="${escapeHtml(sig.name)}" /></label>
        <label>混雑度<input id="ed-rho-${sigId}" type="number" step="0.05" value="${sig.base_rho}" /></label>
        <label>周期(秒)<input id="ed-cyc-${sigId}" type="number" value="${sig.cycle}" /></label>
        <label>青時間(0=矢印のみ)<input id="ed-grn-${sigId}" type="number" min="0" value="${sig.green}" /></label>
      </div>
      ${renderArrowSlot(1, "赤時矢印1（青の直後）", sig.arrow1_dirs, sig.arrow1_sec)}
      ${renderArrowSlot(2, "赤時矢印2（任意・矢印1の後）", sig.arrow2_dirs, sig.arrow2_sec)}
    `;

    const html = `
      <div class="popup-box">
        <div style="font-weight:800;font-size:13.5px;">${escapeHtml(sig.name)}</div>
        <div class="seg-row">
          <button class="seg-btn ${!isAct ? "active-fixed" : ""}" onclick="switchSignalMode('${sigId}','fixed')">定周期</button>
          <button class="seg-btn ${isAct ? "active-actuated" : ""}" onclick="switchSignalMode('${sigId}','actuated')">半感応（センサー）</button>
        </div>
        <div id="popup-live-${sigId}" style="margin-bottom:6px;">計算中...</div>
        ${passDirHtml}
        ${measureBoxHtml}
        <div class="btn-row" style="margin-bottom:6px;">
          ${!isAct && !isMeasuringThis ? `<button class="btn compact accent" style="flex:1;" onclick="calibrateGreen('${sigId}')">位相のみ補正（今青）</button>` : ""}
          <button class="btn compact ${isPinned ? "danger" : "secondary"}" style="flex:1;" onclick="togglePin('${sigId}')">
            ${isPinned ? "ウォッチ解除" : "★ウォッチ登録"}
          </button>
        </div>
        <details ${keepDetailsOpen ? "open" : ""}>
          <summary style="cursor:pointer;font-size:12px;color:#475569;padding:4px 0;">詳細・赤時矢印パラメータを編集</summary>
          ${fields}
          <button class="btn compact green" style="width:100%;margin-top:4px;" onclick="saveSignalEdit('${sigId}')">設定を保存</button>
        </details>
      </div>`;

    if (activePopup) activePopup.remove();
    activePopupSigId = sigId;
    activePopup = new maplibregl.Popup({ offset: 14, maxWidth: "305px" })
      .setLngLat([sig.lng, sig.lat]).setHTML(html).addTo(map);
    activePopup.on("close", () => { activePopupSigId = null; activePopup = null; });
    updateAll();
  };

  window.togglePin = function(sigId) {
    if (state.pinnedIds.has(sigId)) state.pinnedIds.delete(sigId);
    else state.pinnedIds.add(sigId);
    matchSignalsToRoutes(); persist(); openSignalPopup(sigId, false);
  };
  window.clearPinned = function() {
    if (!state.pinnedIds.size || !confirm("ウォッチ登録をすべて解除しますか？")) return;
    state.pinnedIds.clear(); matchSignalsToRoutes(); persist(); updateAll();
  };
  window.calibrateGreen = function(sigId) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    sig.offset = Math.round(((ENG.getNowSec() % sig.cycle) + sig.cycle) % sig.cycle);
    sig.calibrated = true;
    state.sigOverrides[sigId] = { ...(state.sigOverrides[sigId] || {}), offset: sig.offset, calibrated: true };
    persist();
    setStatus(`「${sig.name}」の位相を補正保存しました（オフセット ${sig.offset}秒）`);
    updateAll();
  };

  window.saveSignalEdit = function(sigId) {
    const sig = allSignals.get(sigId);
    if (!sig) return;
    sig.name = document.getElementById(`ed-name-${sigId}`)?.value.trim() || sig.name;
    sig.calibrated = true;
    if (sig.mode === "actuated") {
      const det = Math.max(0, Number(document.getElementById(`ed-det-${sigId}`)?.value ?? sig.detect_delay));
      const clr = Math.max(2, Number(document.getElementById(`ed-clr-${sigId}`)?.value ?? sig.clearance));
      const ming = Math.max(5, Number(document.getElementById(`ed-ming-${sigId}`)?.value ?? sig.min_main_green));
      const maxg = Math.max(ming, Number(document.getElementById(`ed-maxg-${sigId}`)?.value ?? sig.max_main_green));
      const gap = Math.max(1, Number(document.getElementById(`ed-gap-${sigId}`)?.value ?? sig.gap_threshold));
      const rate = Math.max(0.02, Math.min(1.5, Number(document.getElementById(`ed-rate-${sigId}`)?.value ?? sig.base_arrival_rate)));
      const cd = Math.max(0, Math.min(0.95, Number(document.getElementById(`ed-cd-${sigId}`)?.value ?? sig.cooldown_prob)));
      Object.assign(sig, { detect_delay: det, clearance: clr, min_main_green: ming, max_main_green: maxg, gap_threshold: gap, base_arrival_rate: rate, cooldown_prob: cd });
      state.sigOverrides[sigId] = { ...(state.sigOverrides[sigId] || {}), mode: "actuated", name: sig.name, detect_delay: det, clearance: clr, min_main_green: ming, max_main_green: maxg, gap_threshold: gap, base_arrival_rate: rate, cooldown_prob: cd, calibrated: true };
      ENG.clearActuatedCache();
    } else {
      const cycle = Math.max(25, Number(document.getElementById(`ed-cyc-${sigId}`)?.value || sig.cycle));
      const green = Math.max(0, Math.min(cycle - 5, Number(document.getElementById(`ed-grn-${sigId}`)?.value ?? sig.green)));
      const rho = Math.max(0.05, Math.min(0.85, Number(document.getElementById(`ed-rho-${sigId}`)?.value || sig.base_rho)));
      const a1Sec = Math.max(0, Math.min(cycle - 5, Number(document.getElementById(`ed-a1sec-${sigId}`)?.value ?? sig.arrow1_sec)));
      const a2Sec = Math.max(0, Math.min(cycle - 5, Number(document.getElementById(`ed-a2sec-${sigId}`)?.value ?? sig.arrow2_sec)));
      Object.assign(sig, { cycle, green, base_rho: rho, arrow1_sec: a1Sec, arrow2_sec: a2Sec });
      state.sigOverrides[sigId] = {
        ...(state.sigOverrides[sigId] || {}),
        mode: "fixed", name: sig.name, cycle, green, base_rho: rho,
        pass_dir: sig.pass_dir,
        arrow1_dirs: sig.arrow1_dirs, arrow1_sec: a1Sec,
        arrow2_dirs: sig.arrow2_dirs, arrow2_sec: a2Sec,
        calibrated: true
      };
    }
    persist();
    setStatus(`「${sig.name}」の設定を保存しました`);
    openSignalPopup(sigId, false, false);
  };

  // =========================================================
  // プリセット・バックアップ・検索・GPS
  // =========================================================
  function renderPresets() {
    const el = document.getElementById("presetList");
    if (!el) return;
    if (!state.presets.length) {
      el.innerHTML = `<div class="hint">「職場」「自宅」など名前を入れて保存しておくと1タップで切り替えられます。</div>`;
      return;
    }
    el.innerHTML = state.presets.map((p, idx) => `
      <div class="preset-item">
        <div style="min-width:0;flex:1;">
          <div class="preset-name">${escapeHtml(p.name)}</div>
          <div class="preset-coord">${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}</div>
        </div>
        <div class="btn-row" style="flex-shrink:0;">
          <button class="btn compact accent" onclick="selectPreset(${idx},'goal')">目的地へ</button>
          <button class="btn compact secondary" onclick="selectPreset(${idx},'start')">現在地へ</button>
          <button class="btn compact danger" onclick="deletePreset(${idx})">削除</button>
        </div>
      </div>`).join("");
  }

  window.saveCurrentGoalAsPreset = function() {
    const input = document.getElementById("presetNameInput");
    const name = input.value.trim() || `場所 ${state.presets.length + 1}`;
    const item = { name, lat: state.goalPos[0], lng: state.goalPos[1] };
    const i = state.presets.findIndex(p => p.name === name);
    if (i >= 0) state.presets[i] = item; else state.presets.push(item);
    state.goalName = name; input.value = "";
    persist(); renderPresets();
    setStatus(`「${name}」をプリセット保存しました`);
    updateAll();
  };
  window.selectPreset = function(idx, target) {
    const p = state.presets[idx];
    if (!p) return;
    if (target === "goal") {
      state.goalPos = [p.lat, p.lng]; state.goalName = p.name;
      goalMarker.setLngLat([p.lng, p.lat]);
    } else {
      stopGPS(false); state.manualStart = true; state.gpsPreferred = false;
      state.currentPos = [p.lat, p.lng]; startMarker.setLngLat([p.lng, p.lat]);
    }
    persist(); fitRouteBounds(); refreshRoutesAndSignals(false); switchTab("routes");
  };
  window.deletePreset = function(idx) { state.presets.splice(idx, 1); persist(); renderPresets(); };
  window.swapStartGoal = function() {
    stopGPS(false); state.manualStart = true; state.gpsPreferred = false;
    const prevS = [...state.currentPos];
    state.currentPos = [...state.goalPos]; state.goalPos = prevS;
    state.goalName = "入替後の目的地";
    startMarker.setLngLat(toLngLat(state.currentPos));
    goalMarker.setLngLat(toLngLat(state.goalPos));
    persist(); fitRouteBounds(); refreshRoutesAndSignals(false);
  };

  window.downloadBackupFile = function() {
    const payload = STO.buildPayload(state, allSignals);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `signal_nav_backup_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("バックアップJSONファイルを保存しました");
  };
  window.triggerImportFile = () => document.getElementById("importFileInput").click();
  window.handleImportFile = ev => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try { STO.importJsonString(String(reader.result || "")); alert("復元しました。再読み込みします。"); location.reload(); }
      catch (e) { setStatus("JSONファイルの形式が正しくありません"); }
    };
    reader.readAsText(file, "utf-8");
    ev.target.value = "";
  };
  window.copyBackupText = async function() {
    const text = JSON.stringify(STO.buildPayload(state, allSignals));
    try { await navigator.clipboard.writeText(text); setStatus("設定JSONをコピーしました"); }
    catch (e) { prompt("コピーしてください:", text); }
  };
  window.pasteBackupText = function() {
    const text = prompt("バックアップJSONを貼り付けてください:");
    if (!text) return;
    try { STO.importJsonString(text); alert("復元しました。再読み込みします。"); location.reload(); }
    catch (e) { setStatus("JSON形式が正しくありません"); }
  };
  window.clearExtraCache = function() {
    allSignals.forEach((sig, id) => {
      if (!sig.isManual && !sig.calibrated && !state.pinnedIds.has(id)) allSignals.delete(id);
    });
    state.fetchedRouteKeys = {};
    matchSignalsToRoutes(); persist(); updateAll();
    setStatus(`未補正キャッシュを整理しました（現在 ${allSignals.size} 基）`);
  };

  window.setClickMode = function(mode) {
    clickMode = (clickMode === mode) ? null : mode;
    const banner = document.getElementById("modeBanner");
    if (clickMode) {
      banner.classList.add("show");
      document.getElementById("modeBannerText").textContent =
        clickMode === "start" ? "地図をタップして「現在地」を指定"
        : clickMode === "goal" ? "地図をタップして「目的地」を指定" : "地図をタップして信号機を追加";
      setSheetState("min");
    } else {
      banner.classList.remove("show");
    }
  };
  map.on("click", e => {
    if (!clickMode) return;
    const lat = e.lngLat.lat, lng = e.lngLat.lng, mode = clickMode;
    setClickMode(null);
    if (mode === "start") {
      stopGPS(false); state.manualStart = true; state.gpsPreferred = false;
      state.currentPos = [lat, lng]; startMarker.setLngLat([lng, lat]);
      persist(); refreshRoutesAndSignals(false);
    } else if (mode === "goal") {
      state.goalPos = [lat, lng]; state.goalName = "地図で選んだ目的地";
      goalMarker.setLngLat([lng, lat]);
      persist(); refreshRoutesAndSignals(false);
    } else if (mode === "addSignal") {
      const id = `manual_${Date.now()}`;
      const item = { id, name: `手動信号 #${state.manualSignals.length + 1}`, lat, lng, isManual: true };
      state.manualSignals.push(item);
      allSignals.set(id, ENG.buildSignalObj(item, state.sigOverrides));
      state.pinnedIds.add(id);
      matchSignalsToRoutes(); persist(); openSignalPopup(id, false);
    }
  });

  window.searchPlace = async function() {
    const q = document.getElementById("searchInput").value.trim();
    if (!q) return;
    const box = document.getElementById("searchResults");
    box.innerHTML = `<div class="hint">検索中...</div>`;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=jp&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "ja" } });
      const items = await res.json();
      if (!items.length) { box.innerHTML = `<div class="hint">候補が見つかりませんでした</div>`; return; }
      box.innerHTML = items.map(it => {
        const lat = Number(it.lat), lng = Number(it.lon);
        const shortName = escapeHtml(String(it.display_name).split(",")[0]);
        return `<div class="search-item"><div class="search-item-title">${escapeHtml(it.display_name)}</div>
          <div class="btn-row">
            <button class="btn compact accent" style="flex:1;" onclick="applySearchPos('goal',${lat},${lng},'${shortName}')">目的地に設定</button>
            <button class="btn compact secondary" style="flex:1;" onclick="applySearchPos('start',${lat},${lng},'${shortName}')">現在地に設定</button>
          </div></div>`;
      }).join("");
    } catch (e) { box.innerHTML = `<div class="hint">検索に失敗しました</div>`; }
  };
  document.getElementById("searchInput").addEventListener("keydown", e => { if (e.key === "Enter") searchPlace(); });
  window.applySearchPos = function(target, lat, lng, label) {
    document.getElementById("searchResults").innerHTML = "";
    if (target === "start") {
      stopGPS(false); state.manualStart = true; state.gpsPreferred = false;
      state.currentPos = [lat, lng]; startMarker.setLngLat([lng, lat]);
    } else {
      state.goalPos = [lat, lng]; state.goalName = label || "検索した目的地";
      goalMarker.setLngLat([lng, lat]);
    }
    persist(); fitRouteBounds(); refreshRoutesAndSignals(false); switchTab("routes");
  };

  function startGPS(isAutoInit = false) {
    const btn = document.getElementById("fabGps");
    if (!navigator.geolocation) { btn.innerHTML = "GPS<br>非対応"; if (isAutoInit) refreshRoutesAndSignals(false); return; }
    btn.innerHTML = "GPS<br>ON"; btn.className = "fab on-green";
    state.gpsPreferred = true;
    let firstFix = true;
    gpsWatchId = navigator.geolocation.watchPosition(
      pos => {
        const next = [pos.coords.latitude, pos.coords.longitude];
        const moved = ENG.haversineMeters(state.currentPos, next);
        state.manualStart = false; state.currentPos = next;
        startMarker.setLngLat(toLngLat(next));

        const spd = typeof pos.coords.speed === "number" && !Number.isNaN(pos.coords.speed) ? pos.coords.speed : 0;
        headingState.gpsSpeedMps = spd;
        if (typeof pos.coords.heading === "number" && !Number.isNaN(pos.coords.heading) && spd >= 2.8) {
          headingState.gpsHeading = pos.coords.heading;
          headingState.lastGpsHeadingMs = Date.now();
          if (headingState.enabled) applyHeadingToMap(pos.coords.heading, true);
        } else if (headingState.enabled && moved > 6) {
          map.easeTo({ center: toLngLat(next), duration: 250 });
        }

        if (firstFix) {
          firstFix = false; persist(); fitRouteBounds(); refreshRoutesAndSignals(false);
        } else if (moved > 25) {
          persist();
          if (!headingState.enabled) map.easeTo({ center: toLngLat(next) });
          refreshRoutesAndSignals(false);
        }
      },
      err => {
        stopGPS(false);
        if (isAutoInit) {
          setStatus("保存済みの現在地・目的地で表示中（右上のGPSボタンで現在地追従ON）");
          fitRouteBounds(); refreshRoutesAndSignals(false);
        } else {
          setStatus(`GPSエラー(${err.code}): Safariの位置情報と「正確な位置情報」を許可してください`);
        }
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
  }
  function stopGPS(showMsg = true) {
    if (gpsWatchId !== null) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId = null; }
    const btn = document.getElementById("fabGps");
    btn.innerHTML = "GPS<br>OFF"; btn.className = "fab";
    if (showMsg) { state.gpsPreferred = false; persist(); setStatus("GPS追従を停止しました"); }
  }
  window.toggleGPS = () => (gpsWatchId !== null ? stopGPS(true) : startGPS(false));
  window.toggle3D = () => {
    state.is3D = !state.is3D;
    const btn = document.getElementById("fab3d");
    btn.textContent = state.is3D ? "3D" : "2D";
    btn.className = state.is3D ? "fab on-blue" : "fab";
    const targetPitch = state.is3D ? (headingState.enabled ? 48 : 35) : 0;
    map.easeTo({ pitch: targetPitch, bearing: headingState.enabled ? map.getBearing() : 0, duration: 400 });
    persist();
  };
  function fitRouteBounds() {
    if (headingState.enabled) return;
    const b = new maplibregl.LngLatBounds();
    b.extend(toLngLat(state.currentPos)); b.extend(toLngLat(state.goalPos));
    map.fitBounds(b, { padding: { top: 105, right: 65, bottom: 210, left: 30 }, maxZoom: 15.5, duration: 450 });
  }

  const congSlider = document.getElementById("congSlider");
  function updateCongLabel() {
    congSlider.value = String(state.congScale);
    const modeTag = state.autoTimeCong ? "時間帯自動" : "手動";
    document.getElementById("congVal").textContent = `${state.congScale.toFixed(2)}x（${modeTag}）`;
  }
  updateCongLabel();
  congSlider.addEventListener("input", e => {
    state.autoTimeCong = false; state.congScale = parseFloat(e.target.value);
    updateCongLabel(); updateAll();
  });
  congSlider.addEventListener("change", persist);

  function evaluateRouteAt(r, depSec, nowSec, prof) {
    const routeCong = state.autoTimeCong
      ? state.congScale * (r.isArterial ? prof.arterialFactor : prof.bypassFactor) : state.congScale;
    const travelFactor = (0.85 + 0.15 * state.congScale) * (r.isArterial ? prof.arterialFactor : prof.bypassFactor);
    let cumWait = 0, extraRisk = 0, hasActuated = false;
    const sigResults = [];
    r.matchedSignals.forEach(ms => {
      const sig = allSignals.get(ms.sigId);
      if (!sig) return;
      const arriveT = depSec + ms.baseSec * travelFactor + cumWait;
      const ev = ENG.evaluateSignal(nowSec, arriveT, sig, routeCong);
      cumWait += ev.waitSec;
      if (ev.isActuated) { hasActuated = true; extraRisk += Math.max(0, ev.p90Sec - ev.waitSec); }
      sigResults.push({ sig, ev, etaSec: arriveT - depSec });
    });
    return { route: r, totalSec: r.baseDuration * travelFactor + cumWait, totalWait: cumWait, extraRisk, hasActuated, sigResults };
  }

  function arrowSummaryText(sig) {
    const parts = [];
    if (sig.arrow1_sec > 0 && sig.arrow1_dirs?.length) parts.push(`${ENG.formatDirs(sig.arrow1_dirs)}${sig.arrow1_sec}s`);
    if (sig.arrow2_sec > 0 && sig.arrow2_dirs?.length) parts.push(`${ENG.formatDirs(sig.arrow2_dirs)}${sig.arrow2_sec}s`);
    return parts.join("・");
  }

  function signalTagsHtml(sig) {
    if (sig.mode === "actuated") return '<span class="tag-act">半感応</span>';
    let h = "";
    if (ENG.hasAnyArrow(sig)) h += `<span class="tag-arrow">矢印(${ENG.DIR_SYMBOL[sig.pass_dir]})</span>`;
    if (sig.calibrated) h += '<span class="tag-cal">補正済</span>';
    return h;
  }

  // =========================================================
  // 1秒ごとの更新
  // =========================================================
  function updateAll() {
    const nowDate = new Date();
    const prof = ENG.getTimeProfile(nowDate);
    if (state.autoTimeCong && Math.abs(state.congScale - prof.congScale) > 0.001) {
      state.congScale = prof.congScale;
      updateCongLabel();
    }

    document.getElementById("clock").textContent = nowDate.toLocaleTimeString("ja-JP");
    document.getElementById("hudGoal").textContent = `目的地: ${state.goalName}`;
    const nowSec = ENG.getNowSec();

    const routeArrivalMap = new Map();
    const summaries = routesData.map(r => {
      const res = evaluateRouteAt(r, nowSec, nowSec, prof);
      res.sigResults.forEach(info => { if (!routeArrivalMap.has(info.sig.id)) routeArrivalMap.set(info.sig.id, info); });
      return res;
    });

    let bestNow = null;
    if (summaries.length) {
      bestNow = summaries.reduce((a, b) => (a.totalSec <= b.totalSec ? a : b));
      document.getElementById("hudMain").textContent =
        `最速 ${Math.floor(bestNow.totalSec / 60)}分${Math.round(bestNow.totalSec % 60)}秒（${formatArrivalClock(bestNow.totalSec)} / 信号待 ${Math.round(bestNow.totalWait)}秒）`;
      if (bestNow.route.id !== lastBestRouteId) {
        lastBestRouteId = bestNow.route.id;
        drawRouteLayers(lastBestRouteId);
      }
    }

    let timingAdvice = "";
    if (routesData.length && bestNow) {
      let bestOffset = 0, bestFutureTotal = bestNow.totalSec, bestFutureName = bestNow.route.name;
      for (const off of [30, 60]) {
        for (const r of routesData) {
          const sim = evaluateRouteAt(r, nowSec + off, nowSec, prof);
          if (sim.totalSec + 10 < bestFutureTotal) {
            bestFutureTotal = sim.totalSec; bestOffset = off; bestFutureName = r.name;
          }
        }
      }
      timingAdvice = bestOffset > 0
        ? `<b>+${bestOffset}秒後出発</b>（${bestFutureName}）だと信号待ち減で <b>約${Math.round(bestNow.totalSec - bestFutureTotal)}秒短縮</b>`
        : `<b>今すぐ出発</b>が最もスムーズなタイミングです`;
    }

    if (map.getSource("all-signals")) {
      const features = [];
      visibleSignalIds.forEach(id => {
        const sig = allSignals.get(id);
        if (!sig) return;
        const ev = ENG.evaluateSignal(nowSec, nowSec, sig, state.congScale);
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [sig.lng, sig.lat] },
          properties: { id: sig.id, color: ev.mapColor, pinned: state.pinnedIds.has(sig.id), onRoute: routeArrivalMap.has(sig.id) }
        });
      });
      map.getSource("all-signals").setData({ type: "FeatureCollection", features });
    }

    const baseTravelFactor = 0.85 + 0.15 * state.congScale;
    badgeMarkers.forEach((m, id) => {
      if (!state.pinnedIds.has(id) || !allSignals.has(id)) { m.marker.remove(); badgeMarkers.delete(id); }
    });
    state.pinnedIds.forEach(id => {
      const sig = allSignals.get(id);
      if (!sig) return;
      let info = routeArrivalMap.get(id), pre = "";
      if (!info) {
        const est = (ENG.haversineMeters(state.currentPos, [sig.lat, sig.lng]) * 1.25) / (35 * 1000 / 3600) * baseTravelFactor;
        info = { etaSec: est, ev: ENG.evaluateSignal(nowSec, nowSec + est, sig, state.congScale) };
        pre = "概算";
      }
      let entry = badgeMarkers.get(id);
      if (!entry) {
        const el = document.createElement("div");
        el.className = "sig-badge";
        el.addEventListener("click", ev => { ev.stopPropagation(); openSignalPopup(id, false); });
        entry = { marker: new maplibregl.Marker({ element: el, offset: [0, -28] }).setLngLat([sig.lng, sig.lat]).addTo(map), el };
        badgeMarkers.set(id, entry);
      }
      const dirTag = ENG.hasAnyArrow(sig) ? ` [${ENG.DIR_SYMBOL[sig.pass_dir]}]` : "";
      entry.el.innerHTML = info.ev.isActuated
        ? `<div class="name">★ ${escapeHtml(sig.name)} [半感応]</div><div>${pre}着(${Math.round(info.etaSec)}s後):<span class="dot dot-actuated"></span>平均${Math.round(info.ev.waitSec)}s/P90:${Math.round(info.ev.p90Sec)}s</div>`
        : `<div class="name">★ ${escapeHtml(sig.name)}${dirTag}</div><div>今:<span class="dot ${info.ev.nowCls}"></span>${info.ev.nowText}</div><div>${pre}着(${Math.round(info.etaSec)}s後):<span class="dot ${info.ev.arrCls}"></span>${info.ev.arrText} 待${Math.round(info.ev.waitSec)}s</div>`;
    });

    if (activePopupSigId && allSignals.has(activePopupSigId)) {
      const liveEl = document.getElementById(`popup-live-${activePopupSigId}`);
      if (liveEl) {
        const sig = allSignals.get(activePopupSigId);
        let info = routeArrivalMap.get(activePopupSigId), tag = "ルート到達予想";
        if (!info) {
          const est = (ENG.haversineMeters(state.currentPos, [sig.lat, sig.lng]) * 1.25) / (35 * 1000 / 3600) * baseTravelFactor;
          info = { etaSec: est, ev: ENG.evaluateSignal(nowSec, nowSec + est, sig, state.congScale) };
          tag = "現在地から概算到達";
        }
        const aSummary = arrowSummaryText(sig);
        liveEl.innerHTML = info.ev.isActuated
          ? `<span class="tag-act" style="margin-left:0;">半感応</span> 主道路 青 ${sig.min_main_green}〜${sig.max_main_green}s<br><b>${tag}（${Math.round(info.etaSec)}秒後）：</b><br>平均待 <b>約${Math.round(info.ev.waitSec)}秒</b> ／ P90 <b>約${Math.round(info.ev.p90Sec)}秒</b>`
          : `周期 ${sig.cycle}s / 青 ${sig.green}s${aSummary ? ` / 矢印 ${aSummary}` : ""} ${sig.calibrated ? '<span class="tag-cal">補正済</span>' : ""}<br><b>今：</b><span class="dot ${info.ev.nowCls}"></span>${info.ev.nowText}<br><b>${tag}（${Math.round(info.etaSec)}秒後）：</b><span class="dot ${info.ev.arrCls}"></span>${info.ev.arrText}（待 約${Math.round(info.ev.waitSec)}秒）`;
      }
      if (measureState.sigId === activePopupSigId && measureState.t1 !== null) {
        const mEl = document.getElementById(`measure-live-${activePopupSigId}`);
        if (mEl) {
          const sec = Math.floor(elapsedSec(measureState.t1, nowSec));
          const notes = [];
          if (measureState.tYellow !== null) notes.push(`青${Math.round(elapsedSec(measureState.t1, measureState.tYellow))}s`);
          if (measureState.tArrowStart !== null && measureState.tArrowEnd === null) {
            notes.push(`矢印計測中 ${Math.floor(elapsedSec(measureState.tArrowStart, nowSec))}s`);
          } else if (measureState.tArrowEnd !== null) {
            notes.push(`矢印${Math.round(elapsedSec(measureState.tArrowStart, measureState.tArrowEnd))}s`);
          }
          mEl.textContent = `⏱ 計測中: ${sec}秒経過${notes.length ? `（${notes.join(" / ")}）` : ""} — 次の青でタップ`;
        }
      }
    }

    const pinnedEl = document.getElementById("pinnedList");
    const pinnedArr = [...state.pinnedIds].map(id => allSignals.get(id)).filter(Boolean);
    pinnedEl.innerHTML = !pinnedArr.length
      ? `<div class="hint">地図上の丸アイコンをタップして「★ウォッチ登録」すると常時表示されます。</div>`
      : pinnedArr.map(sig => {
          let info = routeArrivalMap.get(sig.id), pre = "着";
          if (!info) {
            const est = (ENG.haversineMeters(state.currentPos, [sig.lat, sig.lng]) * 1.25) / (35 * 1000 / 3600) * baseTravelFactor;
            info = { etaSec: est, ev: ENG.evaluateSignal(nowSec, nowSec + est, sig, state.congScale) };
            pre = "概算着";
          }
          const line = info.ev.isActuated
            ? `<span class="dot dot-actuated"></span>半感応 ｜ ${pre}(${Math.round(info.etaSec)}s後): <b>平均待${Math.round(info.ev.waitSec)}s</b> (P90:${Math.round(info.ev.p90Sec)}s)`
            : `今: <span class="dot ${info.ev.nowCls}"></span>${info.ev.nowText} ｜ ${pre}(${Math.round(info.etaSec)}s後): <span class="dot ${info.ev.arrCls}"></span>${info.ev.arrText} <b>待${Math.round(info.ev.waitSec)}s</b>`;
          return `<div class="sig-row" onclick="openSignalPopup('${sig.id}',true)">
            <div class="sig-row-head"><span>★ ${escapeHtml(sig.name)}${signalTagsHtml(sig)}</span></div>
            <div>${line}</div>
            <div class="watch-actions" onclick="event.stopPropagation()">
              ${sig.mode !== "actuated" ? `<button class="btn compact accent" style="flex:1;" onclick="calibrateGreen('${sig.id}')">今、青になった！</button>` : ""}
              <button class="btn compact secondary" onclick="openSignalPopup('${sig.id}',true)">地図で見る</button>
            </div></div>`;
        }).join("");

    const routeListEl = document.getElementById("routeList");
    if (!summaries.length) return;
    const sorted = [...summaries].sort((a, b) => a.totalSec - b.totalSec);
    const bestTotal = sorted[0].totalSec;

    const timeBannerHtml = `
      <div class="card" style="background:#f8fafc;border-color:#cbd5e1;margin-bottom:8px;padding:9px 11px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
          <span style="font-size:12px;font-weight:700;color:#0f172a;">時間帯: ${prof.label}（${state.congScale.toFixed(2)}x）</span>
          <button class="btn compact ${state.autoTimeCong ? "green" : "secondary"}" onclick="toggleAutoTimeCong()">
            ${state.autoTimeCong ? "自動補正 ON" : "手動（自動に戻す）"}
          </button>
        </div>
        <div style="font-size:11.5px;color:#334155;">${timingAdvice}</div>
      </div>`;

    const cardsHtml = sorted.map(s => {
      const isBest = s.totalSec === bestTotal;
      const diffSec = Math.round(s.totalSec - bestTotal);
      const diffTag = isBest ? `<span class="badge-best">最速予想</span>` : `<span style="font-size:11px;color:#64748b;font-weight:700;">+${diffSec}秒</span>`;
      const riskNote = s.hasActuated ? ` / 感応上振れ +${Math.round(s.extraRisk)}s` : "";
      const rows = s.sigResults.length ? s.sigResults.map(r => {
        const detail = r.ev.isActuated
          ? `<span class="dot dot-actuated"></span>半感応 ｜ 着(${Math.round(r.etaSec)}s後): <b>平均待${Math.round(r.ev.waitSec)}s</b> (P90:${Math.round(r.ev.p90Sec)}s)`
          : `今: <span class="dot ${r.ev.nowCls}"></span>${r.ev.nowText} ｜ 着(${Math.round(r.etaSec)}s後): <span class="dot ${r.ev.arrCls}"></span>${r.ev.arrText} <b>待${Math.round(r.ev.waitSec)}s</b>`;
        return `<div class="sig-row" onclick="openSignalPopup('${r.sig.id}',true)">
          <div class="sig-row-head"><span>${escapeHtml(r.sig.name)}${signalTagsHtml(r.sig)}</span>${state.pinnedIds.has(r.sig.id) ? '<span class="tag-pin">★</span>' : ""}</div>
          ${detail}</div>`;
      }).join("") : `<div class="hint" style="padding-top:4px;">ルート上に信号がありません。右上の「信号取得」を押してください。</div>`;
      return `<div class="card route-card ${isBest ? "best" : ""}" style="border-left-color:${s.route.color};">
        <div class="route-title"><span>${s.route.name}（${(s.route.distance / 1000).toFixed(1)}km・信号${s.sigResults.length}基）</span>${diffTag}</div>
        <div class="route-meta">予想所要: <b>${Math.floor(s.totalSec / 60)}分${Math.round(s.totalSec % 60)}秒</b>（${formatArrivalClock(s.totalSec)} / 信号待 ${Math.round(s.totalWait)}秒${riskNote}）</div>
        ${rows}</div>`;
    }).join("");

    routeListEl.innerHTML = timeBannerHtml + cardsHtml;
  }

  map.on("load", async () => {
    initSignalLayers();
    ensureManualRendered();
    updateHeadingButtonUI();

    const serverData = await STO.loadServerState();
    const merged = STO.pickNewerState(localInitial, serverData);
    applyLoadedState(merged);
    syncTimeProfile(false);

    startMarker.setLngLat(toLngLat(state.currentPos));
    goalMarker.setLngLat(toLngLat(state.goalPos));
    document.getElementById("fab3d").textContent = state.is3D ? "3D" : "2D";
    document.getElementById("fab3d").className = state.is3D ? "fab on-blue" : "fab";
    map.jumpTo({ center: toLngLat(state.currentPos), pitch: state.is3D ? 35 : 0 });
    updateCongLabel();
    renderPresets();
    updateSaveMeta();
    if (state.wakeWanted) applyWakeLock(true);

    if (state.gpsPreferred && !state.manualStart) {
      startGPS(true);
    } else {
      fitRouteBounds();
      refreshRoutesAndSignals(false);
    }
    setInterval(updateAll, 1000);
  });
})();