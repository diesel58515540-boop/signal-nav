window.SN_ENGINE = (() => {
  const DEFAULTS = {
    fallback_start: [36.3968, 138.2500],
    fallback_goal: [36.4125, 138.2680],
    default_cycle: 120,
    default_green: 50,
    default_yellow: 3,
    default_rho: 0.30,
    default_detect_delay: 3.0,
    default_clearance: 5.0,
    default_min_main_green: 25.0,
    default_max_main_green: 60.0,
    default_gap_threshold: 3.0,
    default_arrival_rate: 0.25,
    default_cooldown_prob: 0.20
  };

  const LAT_STEP = 0.025;
  const LNG_STEP = 0.030;
  const DIR_ORDER = ["L", "S", "R"];
  const DIR_SYMBOL = { L: "←", S: "↑", R: "→" };
  const DIR_LABEL = { L: "←左折", S: "↑直進", R: "→右折" };
  const actuatedCache = new Map();

  function normalizeDirs(arr) {
    if (!Array.isArray(arr)) return [];
    return DIR_ORDER.filter(d => arr.includes(d));
  }

  function formatDirs(arr) {
    return normalizeDirs(arr).map(d => DIR_SYMBOL[d]).join("");
  }

  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    return function() {
      let t = (seed += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function haversineMeters(a, b) {
    const R = 6371000;
    const toRad = x => x * Math.PI / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const s = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }

  function pointToSegmentMetrics(pLat, pLng, aLat, aLng, bLat, bLng) {
    const cosLat = Math.cos(pLat * Math.PI / 180);
    const mLat = 111320, mLng = 111320 * cosLat;
    const ax = (aLng - pLng) * mLng, ay = (aLat - pLat) * mLat;
    const bx = (bLng - pLng) * mLng, by = (bLat - pLat) * mLat;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-6) t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
    return { dist: Math.hypot(ax + t * dx, ay + t * dy), t };
  }

  function getTimeProfile(date = new Date()) {
    const day = date.getDay();
    const isWeekend = (day === 0 || day === 6);
    const mins = date.getHours() * 60 + date.getMinutes();

    if (mins < 6 * 60 + 30 || mins >= 21 * 60) {
      return { label: "早朝・夜間（閑散）", congScale: 0.85, arterialFactor: 0.94, bypassFactor: 0.98 };
    }
    if (!isWeekend) {
      if (mins >= 7 * 60 + 15 && mins <= 8 * 60 + 45) {
        return { label: "平日・朝通勤ピーク", congScale: 1.35, arterialFactor: 1.18, bypassFactor: 1.04 };
      }
      if (mins >= 17 * 60 && mins <= 18 * 60 + 45) {
        return { label: "平日・夕帰宅ピーク", congScale: 1.30, arterialFactor: 1.15, bypassFactor: 1.04 };
      }
      if ((mins >= 6 * 60 + 30 && mins < 7 * 60 + 15) || (mins > 8 * 60 + 45 && mins <= 9 * 60 + 30)) {
        return { label: "平日・朝準ピーク", congScale: 1.15, arterialFactor: 1.07, bypassFactor: 1.01 };
      }
      return { label: "平日・日中（平常）", congScale: 1.00, arterialFactor: 1.00, bypassFactor: 1.00 };
    }
    if (mins >= 10 * 60 && mins <= 18 * 60) {
      return { label: "休日・日中（やや混雑）", congScale: 1.10, arterialFactor: 1.06, bypassFactor: 1.01 };
    }
    return { label: "休日・朝夕（平常）", congScale: 0.95, arterialFactor: 0.98, bypassFactor: 0.99 };
  }

  function offsetMidpoint(startPos, goalPos, sideSign = 1, ratio = 0.18) {
    const midLat = (startPos[0] + goalPos[0]) / 2;
    const midLng = (startPos[1] + goalPos[1]) / 2;
    const cosLat = Math.cos(midLat * Math.PI / 180);
    const dx = (goalPos[1] - startPos[1]) * cosLat;
    const dy = goalPos[0] - startPos[0];
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) return [midLat, midLng];
    const shift = len * ratio * sideSign;
    return [midLat + (dx / len) * shift, midLng + (-dy / len) * shift / Math.max(0.2, cosLat)];
  }

  function areRoutesSimilar(coordsA, coordsB) {
    if (!coordsA?.length || !coordsB?.length) return false;
    let closeCount = 0;
    for (const frac of [0.25, 0.5, 0.75]) {
      const pA = coordsA[Math.min(coordsA.length - 1, Math.floor(coordsA.length * frac))];
      let minDist = Infinity;
      const step = Math.max(1, Math.floor(coordsB.length / 40));
      for (let i = 0; i < coordsB.length; i += step) {
        const d = haversineMeters([pA[1], pA[0]], [coordsB[i][1], coordsB[i][0]]);
        if (d < minDist) minDist = d;
      }
      if (minDist < 220) closeCount++;
    }
    return closeCount >= 2;
  }

  function getMeshId(lat, lng) {
    return `${Math.floor(lat / LAT_STEP)}_${Math.floor(lng / LNG_STEP)}`;
  }

  function meshIdToBbox(meshId) {
    const [la, ln] = meshId.split("_").map(Number);
    return [la * LAT_STEP, ln * LNG_STEP, (la + 1) * LAT_STEP, (ln + 1) * LNG_STEP];
  }

  function getMeshesForBbox(s, w, n, e) {
    const res = [];
    for (let la = Math.floor(s / LAT_STEP); la <= Math.floor(n / LAT_STEP); la++) {
      for (let ln = Math.floor(w / LNG_STEP); ln <= Math.floor(e / LNG_STEP); ln++) {
        res.push(`${la}_${ln}`);
      }
    }
    return res;
  }

  function getNowSec() {
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
  }

  function buildSignalObj(base, overridesMap) {
    const ov = overridesMap[base.id] || {};
    const defaultOffset = hashStr(base.id) % DEFAULTS.default_cycle;
    return {
      id: base.id,
      name: ov.name || base.name || "信号交差点",
      lat: base.lat,
      lng: base.lng,
      mode: ov.mode === "actuated" ? "actuated" : "fixed",
      cycle: Number(ov.cycle ?? DEFAULTS.default_cycle),
      green: Number(ov.green ?? DEFAULTS.default_green),
      yellow: Number(ov.yellow ?? DEFAULTS.default_yellow),
      offset: Number(ov.offset ?? defaultOffset),
      base_rho: Number(ov.base_rho ?? DEFAULTS.default_rho),
      // 矢印信号・自分の進行方向（L:左折, S:直進, R:右折）
      pass_dir: DIR_ORDER.includes(ov.pass_dir) ? ov.pass_dir : "S",
      arrow1_dirs: normalizeDirs(ov.arrow1_dirs),
      arrow1_sec: Math.max(0, Number(ov.arrow1_sec ?? 0)),
      arrow2_dirs: normalizeDirs(ov.arrow2_dirs),
      arrow2_sec: Math.max(0, Number(ov.arrow2_sec ?? 0)),
      // 半感応パラメータ
      detect_delay: Number(ov.detect_delay ?? DEFAULTS.default_detect_delay),
      clearance: Number(ov.clearance ?? DEFAULTS.default_clearance),
      min_main_green: Number(ov.min_main_green ?? DEFAULTS.default_min_main_green),
      max_main_green: Number(ov.max_main_green ?? DEFAULTS.default_max_main_green),
      gap_threshold: Number(ov.gap_threshold ?? DEFAULTS.default_gap_threshold),
      base_arrival_rate: Number(ov.base_arrival_rate ?? DEFAULTS.default_arrival_rate),
      cooldown_prob: Number(ov.cooldown_prob ?? DEFAULTS.default_cooldown_prob),
      calibrated: Boolean(ov.calibrated),
      isManual: Boolean(base.isManual),
      fromStatic: Boolean(base.fromStatic)
    };
  }

  // 1サイクル内の全フェーズ（青 → 黄 → 赤+矢印1 → 黄 → 赤+矢印2 → 黄 → 赤）を構築
  function buildPhaseTimeline(sig) {
    const C = Math.max(25, Number(sig.cycle || 120));
    const y = Math.max(1, Number(sig.yellow || 3));
    const segs = [];
    let cursor = 0;

    function pushSeg(type, dirs, dur) {
      if (dur <= 0 || cursor >= C) return;
      const end = Math.min(C, cursor + dur);
      if (end > cursor) {
        segs.push({ type, dirs, start: cursor, end });
        cursor = end;
      }
    }

    const g = Math.max(0, Number(sig.green ?? 0));
    if (g > 0) {
      pushSeg("green", ["L", "S", "R"], g);
      pushSeg("yellow", [], y);
    }

    const a1Dirs = normalizeDirs(sig.arrow1_dirs);
    const a1Sec = Math.max(0, Number(sig.arrow1_sec || 0));
    if (a1Sec > 0 && a1Dirs.length > 0) {
      pushSeg("arrow", a1Dirs, a1Sec);
      pushSeg("yellow", [], y);
    }

    const a2Dirs = normalizeDirs(sig.arrow2_dirs);
    const a2Sec = Math.max(0, Number(sig.arrow2_sec || 0));
    if (a2Sec > 0 && a2Dirs.length > 0) {
      pushSeg("arrow", a2Dirs, a2Sec);
      pushSeg("yellow", [], y);
    }

    if (cursor < C) {
      segs.push({ type: "red", dirs: [], start: cursor, end: C });
    }
    return { C, segs };
  }

  function canPassSegment(seg, passDir) {
    if (seg.type === "green") return true;
    if (seg.type === "arrow") return seg.dirs.includes(passDir);
    return false;
  }

  function getFixedState(t, sig) {
    const { C, segs } = buildPhaseTimeline(sig);
    const phase = ((t - sig.offset) % C + C) % C;
    const passDir = DIR_ORDER.includes(sig.pass_dir) ? sig.pass_dir : "S";

    let cur = segs[segs.length - 1];
    for (const s of segs) {
      if (phase >= s.start && phase < s.end) { cur = s; break; }
    }
    const rem = Math.max(0.1, cur.end - phase);
    const passable = canPassSegment(cur, passDir);

    if (cur.type === "green") {
      return { type: "green", passable: true, label: "青", hex: "#16a34a", cls: "dot-green", rem, phase };
    }
    if (cur.type === "arrow") {
      const sym = formatDirs(cur.dirs);
      return {
        type: "arrow",
        passable,
        label: `赤+${sym}`,
        hex: passable ? "#0d9488" : "#dc2626",
        cls: passable ? "dot-arrow" : "dot-red",
        rem,
        phase
      };
    }
    if (cur.type === "yellow") {
      return { type: "yellow", passable: false, label: "黄", hex: "#eab308", cls: "dot-yellow", rem, phase };
    }
    return { type: "red", passable: false, label: "赤", hex: "#dc2626", cls: "dot-red", rem, phase };
  }

  // 進行方向別の通過可能区間を考慮した衝撃波（待ち行列）待ち時間計算
  function queueWaitSec(t, sig, scale) {
    const rho = Math.min(0.85, Math.max(0.05, sig.base_rho * scale));
    const { C, segs } = buildPhaseTimeline(sig);
    const phase = ((t - sig.offset) % C + C) % C;
    const passDir = DIR_ORDER.includes(sig.pass_dir) ? sig.pass_dir : "S";

    // 自分の進行方向が通過できる区間一覧を抽出
    const passIntervals = segs
      .filter(s => canPassSegment(s, passDir))
      .map(s => ({ start: s.start, end: s.end }));

    if (!passIntervals.length) {
      // 通過可能区間が未設定の場合は赤残り時間を返す
      return C - phase;
    }

    // 2サイクル分へ展開して直前停止長・次回通過開始を一貫算出
    const ext = [];
    for (let k = -1; k <= 1; k++) {
      for (const iv of passIntervals) {
        ext.push({ start: iv.start + k * C, end: iv.end + k * C });
      }
    }

    for (let i = 0; i < ext.length; i++) {
      const iv = ext[i];
      if (phase >= iv.start && phase < iv.end) {
        // 通過可能区間（青または自方向矢印）に到着
        const prevEnd = i > 0 ? ext[i - 1].end : (iv.end - C);
        const stopLen = Math.max(0, iv.start - prevEnd);
        const elapsedInPass = phase - iv.start;
        return Math.max(0, stopLen * rho - elapsedInPass * (1.0 - rho));
      }
      if (phase < iv.start) {
        // 停止区間（赤・黄・他方向矢印）に到着 -> 次の通過可能区間 iv.start まで待機
        const stopStart = i > 0 ? ext[i - 1].end : (iv.end - C);
        const remStop = iv.start - phase;
        const elapsedStop = Math.max(0, phase - stopStart);
        return remStop + elapsedStop * rho;
      }
    }
    return 0;
  }

  function getActuatedStats(sig, scale) {
    const key = [
      sig.id, scale.toFixed(2), sig.detect_delay, sig.clearance,
      sig.min_main_green, sig.max_main_green, sig.gap_threshold,
      sig.base_arrival_rate, sig.cooldown_prob
    ].join("|");
    if (actuatedCache.has(key)) return actuatedCache.get(key);

    const rng = mulberry32(hashStr(sig.id) ^ 0x9e3779b9);
    const rate = Math.max(0.01, sig.base_arrival_rate * scale);
    const cdProb = Math.min(0.95, Math.max(0, sig.cooldown_prob * scale));
    const minG = Math.max(5, sig.min_main_green);
    const maxG = Math.max(minG, sig.max_main_green);

    function simMainGreen(startG, limitG) {
      let t = startG;
      while (t < limitG) {
        const u = Math.min(0.999999, Math.max(1e-7, rng()));
        const hw = -Math.log(1 - u) / rate;
        if (hw > sig.gap_threshold) return Math.min(t + sig.gap_threshold, limitG);
        t += hw;
      }
      return limitG;
    }

    const trials = 300;
    const arr = new Array(trials);
    let sum = 0;
    for (let i = 0; i < trials; i++) {
      let waitBeforeYellow;
      if (rng() < cdProb) {
        const elapsed = rng() * minG;
        const total = simMainGreen(minG, maxG);
        waitBeforeYellow = Math.max(sig.detect_delay, total - elapsed);
      } else {
        const extBudget = Math.max(0, maxG - minG);
        waitBeforeYellow = Math.max(sig.detect_delay, simMainGreen(0, extBudget));
      }
      const w = waitBeforeYellow + sig.clearance;
      arr[i] = w;
      sum += w;
    }
    arr.sort((a, b) => a - b);
    const res = { mean: sum / trials, p90: arr[Math.floor(trials * 0.9)] };
    actuatedCache.set(key, res);
    return res;
  }

  function hasAnyArrow(sig) {
    return (sig.arrow1_sec > 0 && sig.arrow1_dirs?.length > 0) ||
           (sig.arrow2_sec > 0 && sig.arrow2_dirs?.length > 0);
  }

  function evaluateSignal(nowSec, arriveT, sig, scale) {
    if (sig.mode === "actuated") {
      const st = getActuatedStats(sig, scale);
      return {
        isActuated: true,
        mapColor: "#9333ea",
        nowText: `半感応(平均${Math.round(st.mean)}s)`,
        nowCls: "dot-actuated",
        arrText: "半感応",
        arrCls: "dot-actuated",
        waitSec: st.mean,
        p90Sec: st.p90
      };
    }
    const nowSt = getFixedState(nowSec, sig);
    const arrSt = getFixedState(arriveT, sig);
    const waitSec = queueWaitSec(arriveT, sig, scale);

    let arrText = arrSt.label;
    let arrCls = arrSt.cls;
    if (arrSt.passable && waitSec >= 3) {
      arrText = `${arrSt.label}(列待)`;
      arrCls = "dot-queue";
    } else if (arrSt.type === "arrow" && !arrSt.passable) {
      arrText = `${arrSt.label}(停)`;
      arrCls = "dot-red";
    }

    return {
      isActuated: false,
      mapColor: nowSt.hex,
      nowText: `${nowSt.label}(残${Math.ceil(nowSt.rem)}s)`,
      nowCls: nowSt.cls,
      arrText,
      arrCls,
      waitSec,
      p90Sec: waitSec
    };
  }

  return {
    DEFAULTS,
    DIR_ORDER,
    DIR_SYMBOL,
    DIR_LABEL,
    normalizeDirs,
    formatDirs,
    hasAnyArrow,
    haversineMeters,
    pointToSegmentMetrics,
    getTimeProfile,
    offsetMidpoint,
    areRoutesSimilar,
    getMeshId,
    meshIdToBbox,
    getMeshesForBbox,
    getNowSec,
    buildSignalObj,
    evaluateSignal,
    clearActuatedCache: () => actuatedCache.clear()
  };
})();