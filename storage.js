window.SN_STORAGE = (() => {
  const STORE_KEY = "signal_nav_ios_v6_state";
  const LEGACY_KEYS = ["signal_nav_ios_v5_state", "signal_nav_ios_v4_state", "signal_nav_v3_state"];
  const ROUTE_CACHE_TTL_MS = 30 * 24 * 3600 * 1000;
  const MAX_ROUTE_SIGNALS = 300;

  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
      // 旧バージョンからはユーザー設定のみ引き継ぎ、不要な広域信号キャッシュは破棄
      for (const k of LEGACY_KEYS) {
        const old = localStorage.getItem(k);
        if (old) {
          const parsed = JSON.parse(old);
          return {
            start: parsed.start,
            manualStart: parsed.manualStart,
            gpsPreferred: parsed.gpsPreferred,
            goal: parsed.goal,
            goalName: parsed.goalName,
            congScale: parsed.congScale,
            is3D: parsed.is3D,
            wakeWanted: parsed.wakeWanted,
            presets: parsed.presets,
            overrides: parsed.overrides,
            pinned: parsed.pinned,
            manualSignals: parsed.manualSignals
          };
        }
      }
    } catch (e) {}
    return {};
  }

  async function loadServerState() {
    try {
      const res = await fetch("./api/state", { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data === "object" && Object.keys(data).length > 0) {
        return data;
      }
    } catch (e) {}
    return null;
  }

  function pickNewerState(localData, serverData) {
    if (!serverData) return localData || {};
    if (!localData || !Object.keys(localData).length) return serverData;
    const tLocal = Date.parse(localData.updatedAt || "") || 0;
    const tServer = Date.parse(serverData.updatedAt || "") || 0;
    return tServer >= tLocal ? serverData : localData;
  }

  function buildPayload(state, allSignals) {
    const routeSignals = [];
    allSignals.forEach(sig => {
      if (!sig.isManual) {
        routeSignals.push({
          id: sig.id,
          name: sig.name,
          lat: Number(sig.lat.toFixed(6)),
          lng: Number(sig.lng.toFixed(6)),
          priority: (state.pinnedIds.has(sig.id) || sig.calibrated) ? 1 : 0
        });
      }
    });
    routeSignals.sort((a, b) => b.priority - a.priority);
    const trimmed = routeSignals
      .slice(0, MAX_ROUTE_SIGNALS)
      .map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));

    return {
      version: 6,
      updatedAt: new Date().toISOString(),
      start: state.currentPos,
      manualStart: state.manualStart,
      gpsPreferred: state.gpsPreferred,
      goal: state.goalPos,
      goalName: state.goalName,
      congScale: state.congScale,
      is3D: state.is3D,
      wakeWanted: state.wakeWanted,
      presets: state.presets,
      overrides: state.sigOverrides,
      pinned: [...state.pinnedIds],
      manualSignals: state.manualSignals,
      fetchedRouteKeys: state.fetchedRouteKeys,
      routeSignals: trimmed
    };
  }

  function saveState(state, allSignals) {
    const payload = buildPayload(state, allSignals);
    let ok = true;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(payload));
    } catch (e) {
      ok = false;
    }
    // PCローカルサーバー稼働時は user_state.json へも非同期保存（静的公開時は無視）
    fetch("./api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).catch(() => {});
    return { ok, payload };
  }

  function makeRouteCacheKey(startPos, goalPos) {
    const r = v => Math.round(v * 200); // 約500m単位のキー
    return `${r(startPos[0])}_${r(startPos[1])}->${r(goalPos[0])}_${r(goalPos[1])}`;
  }

  function isRouteKeyFresh(fetchedRouteKeys, key) {
    const ts = fetchedRouteKeys?.[key];
    return typeof ts === "number" && (Date.now() - ts) < ROUTE_CACHE_TTL_MS;
  }

  function importJsonString(text) {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) throw new Error("Invalid JSON");
    parsed.updatedAt = new Date().toISOString();
    localStorage.setItem(STORE_KEY, JSON.stringify(parsed));
    fetch("./api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed)
    }).catch(() => {});
  }

  return {
    loadLocalState,
    loadServerState,
    pickNewerState,
    buildPayload,
    saveState,
    makeRouteCacheKey,
    isRouteKeyFresh,
    importJsonString
  };
})();