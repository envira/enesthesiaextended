/* ==========================================================================
   Enesthesia Clinical Simulation Suite v5.1 — Main UI Controller & Viewport Manager
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  var state = E.createInitialState();
  var isWorkspaceOpen = false;
  var isFaculty = true;
  var currentViewMode = 'split'; // 'split' | 'monitor' | 'vent'
  var qrTargetView = 'split';
  var snapshots = [];
  var debriefLog = [];
  var rafId = null;
  var bgIntervalId = null;
  var lastFrameMs = performance.now();
  var lastUiPaintMs = 0;
  var lastPhysMs = performance.now();
  var lastRemotePacketMs = 0;
  var localSilenceUntilMs = 0;
  var lastAppliedRowWeightsRev = -1;
  var lastAppliedPaneSplitRev = -1;
  var resizeObs = null;
  var resizeRafId = null;
  var pendingResizeMon = false;
  var pendingResizeVent = false;
  var lastMedsHtml = '';
  var lastAlarmKey = '';

  function getActiveProfileId() {
    return (state.clinical && state.clinical.profile) ? state.clinical.profile : 'critical';
  }
  function getActiveProfile() {
    return (E.MONITOR_PROFILES && E.MONITOR_PROFILES[getActiveProfileId()]) || E.MONITOR_PROFILES.critical;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function formatClock(d) {
    var date = d || new Date();
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(function (n) { return String(n).padStart(2, '0'); })
      .join(':');
  }

  function showToast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 2400);
  }

  function addLog(text) {
    debriefLog.unshift({ time: formatClock(), text: text });
    if (debriefLog.length > 200) debriefLog.pop();
    renderDebriefLog();
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { showToast('Copied to clipboard'); },
        function () { fallbackCopy(text); }
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Copied to clipboard'); } catch (e) {}
    document.body.removeChild(ta);
  }

  // ------------------------------------------------------------------------
  // PAGE ROUTING: LOBBY <-> WORKSPACE
  // ------------------------------------------------------------------------
  function startBackgroundSyncLoop() {
    if (bgIntervalId) clearInterval(bgIntervalId);
    // Keeps physiology & sync alive even when Faculty tab is in the background
    bgIntervalId = setInterval(function () {
      if (!isWorkspaceOpen) return;
      var nowPerf = performance.now();
      var nowMs = Date.now();
      if (isFaculty && (nowPerf - lastPhysMs) >= 350) {
        var dt = Math.min(0.6, (nowPerf - lastPhysMs) / 1000);
        lastPhysMs = nowPerf;
        E.stepPhysiology(state, dt, nowMs, false);
        E.SyncManager.broadcastState(state, false);
      }
    }, 450);
  }

  function enterWorkspace(opts) {
    isFaculty = opts.isFaculty !== false;
    currentViewMode = opts.view || 'split';
    var code = (opts.code || E.SyncManager.generateCode()).toUpperCase();
    var syncEngine = opts.syncEngine || 'webrtc';
    if (!state.clinical && E.createDefaultClinicalState) {
      state.clinical = E.createDefaultClinicalState(state.scenarioId);
    }
    if (E.TelemetryStats) E.TelemetryStats.recordSessionStart();

    $('lobby-view').classList.add('hidden');
    syncViewportHeight();
    $('workspace-view').classList.remove('hidden');
    document.body.classList.add('workspace-active');
    isWorkspaceOpen = true;

    $('ws-session-badge').textContent = code + (isFaculty ? ' · FAC' : ' · VIEW');
    $('faculty-pane').classList.toggle('hidden', !isFaculty);
    if ($('col-resizer-fac')) $('col-resizer-fac').classList.toggle('hidden', !isFaculty);
    $('btn-toggle-faculty').classList.toggle('hidden', !isFaculty);
    $('btn-toggle-faculty').textContent = 'Hide Controls';
    $('btn-toggle-coupled').classList.toggle('hidden', !isFaculty);

    // Restrict faculty-only controls on participant tablets (keep Loops, View, Audio, Silence, Heights, Fullscreen)
    document.querySelectorAll('#vent-mode-pills .mode-pill').forEach(function (p) {
      p.disabled = !isFaculty;
    });
    ['btn-insp-hold', 'btn-exp-hold', 'btn-o2-boost', 'btn-bedside-zero-ibp', 'btn-cycle-nibp', 'btn-tool-bookmark', 'btn-tool-reset-case'].forEach(function (bid) {
      var el = $(bid);
      if (el) el.classList.toggle('hidden', !isFaculty);
    });
    if ($('ws-profile-select')) $('ws-profile-select').disabled = !isFaculty;

    applyViewMode(currentViewMode);
    applyPaneWidths();
    applyModuleVisibility();
    applyRowWeights();
    updateMechanicsSliderRanges();
    buildVentControls();
    updateCoupledButtonUI();
    if (isFaculty && opts.profile && E.ClinicalSuite) {
      E.ClinicalSuite.applyProfile(opts.profile, true, !!opts.keepView);
    }

    try {
      var u = new URL(window.location.href);
      u.searchParams.set('session', code);
      u.searchParams.set('view', currentViewMode);
      u.searchParams.set('sync', syncEngine);
      if (isFaculty) u.searchParams.set('faculty', '1');
      else u.searchParams.delete('faculty');
      window.history.replaceState({}, '', u.toString());
    } catch (e) {}

    requestAnimationFrame(function () {
      E.WaveformManager.initWorkspace();
      E.WaveformManager.resizeAll();
      setupResizeObserver();
    });

    E.SyncManager.connect({
      code: code,
      isFaculty: isFaculty,
      engine: syncEngine,
      getState: function () { return state; },
      onRemoteState: function (payload) {
        applyRemotePayload(payload);
      },
      onLearnerAction: function (action) {
        if (E.ClinicalSuite) E.ClinicalSuite.onLearnerAction(action);
      },
      onStatus: function (text, dotClass) {
        $('sync-status-text').textContent = text;
        var dot = $('sync-status-dot');
        dot.className = 'dot ' + (dotClass || 'dot-green');
        var qrStatus = $('qr-sync-status');
        if (qrStatus) qrStatus.textContent = text;
      }
    });

    startBackgroundSyncLoop();
    addLog((isFaculty ? 'Faculty' : 'Participant') + ' session started (' + code + ' · ' + currentViewMode.toUpperCase() + ')');
    syncFacultyInputsFromState();
    paintTelemetry(Date.now());
    if (E.ClinicalSuite) E.ClinicalSuite.onRemoteUpdated(state);
  }

  function returnToLobby() {
    if (bgIntervalId) { clearInterval(bgIntervalId); bgIntervalId = null; }
    E.SyncManager.disconnect();
    isWorkspaceOpen = false;
    $('workspace-view').classList.add('hidden');
    $('lobby-view').classList.remove('hidden');
    document.body.classList.remove('workspace-active');
    try {
      var cleanUrl = window.location.href.split('?')[0];
      window.history.replaceState({}, '', cleanUrl);
    } catch (e) {}
    requestAnimationFrame(function () {
      if (E.WaveformManager.lobbyPreview) E.WaveformManager.lobbyPreview.resize();
    });
  }

  function updateCoupledButtonUI() {
    var btn = $('btn-toggle-coupled');
    if (btn) {
      btn.classList.toggle('active', !!state.coupled);
      btn.textContent = state.coupled ? 'Coupled' : 'Manual Mon';
    }
    var hint = $('override-hint');
    if (hint) {
      hint.textContent = state.coupled ? 'Auto-Coupled' : 'Manual Override Active';
    }
  }

  function applyRemotePayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    lastRemotePacketMs = Date.now();
    var prevModulesJson = JSON.stringify(state.modules);
    var prevVentMode = state.vent ? state.vent.mode : '';
    var prevVentJson = JSON.stringify(state.vent);

    var keys = [
      'scenarioId', 'scenarioName', 'patientAgeYears', 'patientWeightKg', 'ageGroupLabel', 'patientSex', 'patientGestation', 'nmbaBaseline',
      'coupled', 'driveManualOverride', 'trendDurationSec',
      'patient', 'targetPatient', 'vent', 'ventHold', 'o2BoostUntilMs',
      'modules', 'ibpScale', 'ibpZeroUntilMs', 'manual',
      'infusionDoses', 'infusionEffect', 'activeBoluses', 'customDrugs',
      'sim', 'live', 'drugDeltas', 'alarms',
      'nibp', 'silenceUntilMs', 'clinical'
    ];
    keys.forEach(function (k) {
      if (payload[k] !== undefined) state[k] = payload[k];
    });
    if (payload.rowWeights !== undefined) {
      var rev = Number(payload.rowWeightsRev || 0);
      if (isFaculty || rev !== lastAppliedRowWeightsRev) {
        state.rowWeights = payload.rowWeights;
        state.rowWeightsRev = rev;
        lastAppliedRowWeightsRev = rev;
      }
    }
    if (payload.paneSplitPct !== undefined) {
      var sRev = Number(payload.paneSplitRev || 0);
      if (isFaculty || sRev !== lastAppliedPaneSplitRev) {
        state.paneSplitPct = Number(payload.paneSplitPct);
        state.paneSplitRev = sRev;
        lastAppliedPaneSplitRev = sRev;
      }
    }

    if ($('faculty-scenario-name') && state.scenarioName) {
      $('faculty-scenario-name').textContent = 'Scenario: ' + state.scenarioName;
    }

    updateCoupledButtonUI();
    applyPaneWidths();
    applyRowWeights();

    if (JSON.stringify(state.modules) !== prevModulesJson) {
      applyModuleVisibility();
    }
    if (state.vent.mode !== prevVentMode || JSON.stringify(state.vent) !== prevVentJson) {
      buildVentControls();
    }

    paintTelemetry(Date.now());
    if (E.ClinicalSuite) E.ClinicalSuite.onRemoteUpdated(state);
  }

  // ------------------------------------------------------------------------
  // VIEW MODES, MODULES & DRAGGABLE FULL-HEIGHT ROW WEIGHTS
  // ------------------------------------------------------------------------
  function applyViewMode(mode) {
    currentViewMode = mode;
    var body = $('ws-body');
    body.classList.remove('mode-split', 'mode-monitor', 'mode-vent');
    body.classList.add('mode-' + mode);

    document.querySelectorAll('#view-mode-switch .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.view === mode);
    });

    requestAnimationFrame(function () {
      E.WaveformManager.resizeAll();
    });
  }

  function applyModuleVisibility() {
    var orderedRows = ['ecg', 'spo2', 'ibp', 'etco2', 'cvp', 'nibp'];
    var visibleRows = [];

    orderedRows.forEach(function (key) {
      var el = $('row-' + key);
      if (!el) return;
      var show = (key === 'nibp') ? true : !!state.modules[key];
      el.classList.toggle('hidden', !show);
      if (show) visibleRows.push(key);
    });

    var resizers = document.querySelectorAll('.row-resizer');
    resizers.forEach(function (r) { r.classList.add('hidden'); });
    for (var i = 0; i < visibleRows.length - 1; i++) {
      var aboveKey = visibleRows[i];
      var belowKey = visibleRows[i + 1];
      var rowEl = $('row-' + aboveKey);
      var nextSib = rowEl ? rowEl.nextElementSibling : null;
      while (nextSib && !nextSib.classList.contains('row-resizer')) {
        nextSib = nextSib.nextElementSibling;
      }
      if (nextSib && nextSib.classList.contains('row-resizer')) {
        nextSib.dataset.above = aboveKey;
        nextSib.dataset.below = belowKey;
        nextSib.classList.remove('hidden');
      }
    }

    renderModuleToggles();
    renderHeightSliders();
    requestAnimationFrame(function () {
      E.WaveformManager.resizeAll();
    });
  }

  function applyRowWeights() {
    Object.keys(state.rowWeights).forEach(function (k) {
      var el = $('row-' + k);
      if (el) el.style.flex = state.rowWeights[k].toFixed(2) + ' 1 0%';
    });
  }

  function syncViewportHeight() {
    var vh = (window.visualViewport && window.visualViewport.height)
      ? window.visualViewport.height
      : window.innerHeight;
    if (vh && vh > 200) {
      document.documentElement.style.setProperty('--app-h', Math.floor(vh) + 'px');
    }
  }

  function applyPaneWidths() {
    var body = $('ws-body');
    if (!body) return;
    var monPct = Math.max(28, Math.min(72, Math.round(Number(state.paneSplitPct) || 52)));
    var ventPct = 100 - monPct;
    body.style.setProperty('--split-mon', String(monPct));
    body.style.setProperty('--split-vent', String(ventPct));
    if (state.facultyWidthPx) {
      var vw = window.innerWidth || 1280;
      var maxAllowedFac = vw <= 1360 ? Math.max(240, Math.floor(vw * 0.27)) : 460;
      var clampedFac = Math.max(235, Math.min(maxAllowedFac, Math.round(state.facultyWidthPx)));
      body.style.setProperty('--fac-width', clampedFac + 'px');
    }
    var rng = $('rng-split-width');
    if (rng) rng.value = String(monPct);
    var lbl = $('lbl-split-width');
    if (lbl) lbl.textContent = monPct + '% / ' + ventPct + '%';
  }

  function initColResizers() {
    var mvHandle = $('col-resizer-mv');
    var facHandle = $('col-resizer-fac');
    var drag = null;
    var lastResizeRaf = 0;

    function scheduleCanvasResize() {
      var now = performance.now();
      if (now - lastResizeRaf > 60) {
        lastResizeRaf = now;
        E.WaveformManager.resizeAll();
      }
    }

    if (mvHandle) {
      mvHandle.addEventListener('pointerdown', function (ev) {
        if (currentViewMode !== 'split') return;
        ev.preventDefault();
        var monEl = $('monitor-pane');
        var ventEl = $('vent-pane');
        if (!monEl || !ventEl) return;
        var mr = monEl.getBoundingClientRect();
        var vr = ventEl.getBoundingClientRect();
        mvHandle.classList.add('dragging');
        mvHandle.setPointerCapture(ev.pointerId);
        drag = {
          type: 'mv',
          handle: mvHandle,
          startX: ev.clientX,
          monW: mr.width,
          totalW: Math.max(320, mr.width + vr.width)
        };
      });

      mvHandle.addEventListener('pointermove', function (ev) {
        if (!drag || drag.type !== 'mv') return;
        var dx = ev.clientX - drag.startX;
        var pct = ((drag.monW + dx) / drag.totalW) * 100;
        pct = Math.max(28, Math.min(72, Math.round(pct)));
        state.paneSplitPct = pct;
        if (isFaculty) state.paneSplitRev = (state.paneSplitRev || 0) + 1;
        applyPaneWidths();
        scheduleCanvasResize();
      });

      function endMv() {
        if (!drag || drag.type !== 'mv') return;
        mvHandle.classList.remove('dragging');
        drag = null;
        E.WaveformManager.resizeAll();
        E.SyncManager.broadcastState(state, true);
      }
      mvHandle.addEventListener('pointerup', endMv);
      mvHandle.addEventListener('pointercancel', endMv);
    }

    if (facHandle) {
      facHandle.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        var facEl = $('faculty-pane');
        if (!facEl || facEl.classList.contains('hidden')) return;
        facHandle.classList.add('dragging');
        facHandle.setPointerCapture(ev.pointerId);
        drag = {
          type: 'fac',
          handle: facHandle,
          startX: ev.clientX,
          startW: facEl.getBoundingClientRect().width
        };
      });

      facHandle.addEventListener('pointermove', function (ev) {
        if (!drag || drag.type !== 'fac') return;
        var dx = ev.clientX - drag.startX;
        var nw = Math.max(235, Math.min(460, Math.round(drag.startW - dx)));
        state.facultyWidthPx = nw;
        applyPaneWidths();
        scheduleCanvasResize();
      });

      function endFac() {
        if (!drag || drag.type !== 'fac') return;
        facHandle.classList.remove('dragging');
        drag = null;
        E.WaveformManager.resizeAll();
      }
      facHandle.addEventListener('pointerup', endFac);
      facHandle.addEventListener('pointercancel', endFac);
    }
  }

  function initRowResizers() {
    var activeDrag = null;

    document.querySelectorAll('.row-resizer').forEach(function (handle) {
      handle.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        var above = handle.dataset.above;
        var below = handle.dataset.below;
        var elAbove = $('row-' + above);
        var elBelow = $('row-' + below);
        if (!elAbove || !elBelow) return;

        handle.classList.add('dragging');
        handle.setPointerCapture(ev.pointerId);
        activeDrag = {
          handle: handle,
          above: above,
          below: below,
          startY: ev.clientY,
          hAbove: elAbove.getBoundingClientRect().height,
          hBelow: elBelow.getBoundingClientRect().height,
          wAbove: state.rowWeights[above],
          wBelow: state.rowWeights[below]
        };
      });

      handle.addEventListener('pointermove', function (ev) {
        if (!activeDrag || activeDrag.handle !== handle) return;
        var dy = ev.clientY - activeDrag.startY;
        var totalH = Math.max(80, activeDrag.hAbove + activeDrag.hBelow);
        var totalW = activeDrag.wAbove + activeDrag.wBelow;
        var frac = (activeDrag.hAbove + dy) / totalH;
        frac = Math.max(0.18, Math.min(0.82, frac));

        state.rowWeights[activeDrag.above] = Number((totalW * frac).toFixed(2));
        state.rowWeights[activeDrag.below] = Number((totalW * (1 - frac)).toFixed(2));
        if (isFaculty) state.rowWeightsRev = (state.rowWeightsRev || 0) + 1;
        applyRowWeights();
        renderHeightSliders();
      });

      function endDrag() {
        if (!activeDrag || activeDrag.handle !== handle) return;
        handle.classList.remove('dragging');
        activeDrag = null;
        E.WaveformManager.resizeAll();
        E.SyncManager.broadcastState(state, true);
      }

      handle.addEventListener('pointerup', endDrag);
      handle.addEventListener('pointercancel', endDrag);
    });
  }

  function renderHeightSliders() {
    var wrap = $('heights-sliders-container');
    if (!wrap) return;
    wrap.innerHTML = '';
    Object.keys(E.ROW_LABELS).forEach(function (k) {
      if (k !== 'nibp' && !state.modules[k]) return;
      var val = state.rowWeights[k] || 1.0;
      var row = document.createElement('label');
      row.className = 'slider-row';
      row.innerHTML =
        '<span>' + E.ROW_LABELS[k] + ' <strong>' + val.toFixed(2) + '×</strong></span>' +
        '<input type="range" min="0.4" max="2.5" step="0.05" value="' + val + '" data-hkey="' + k + '" />';
      row.querySelector('input').addEventListener('input', function (e) {
        var nw = parseFloat(e.target.value);
        state.rowWeights[k] = nw;
        if (isFaculty) state.rowWeightsRev = (state.rowWeightsRev || 0) + 1;
        row.querySelector('strong').textContent = nw.toFixed(2) + '×';
        applyRowWeights();
        E.WaveformManager.resizeAll();
        E.SyncManager.broadcastState(state, false);
      });
      wrap.appendChild(row);
    });
  }

  function setupResizeObserver() {
    if (resizeObs) resizeObs.disconnect();
    if (typeof ResizeObserver === 'undefined') return;
    var mon = $('monitor-rows');
    var vent = $('vent-scalars');
    resizeObs = new ResizeObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.target === mon) pendingResizeMon = true;
        else if (entry.target === vent) pendingResizeVent = true;
      });
      if (!resizeRafId) {
        resizeRafId = requestAnimationFrame(function () {
          resizeRafId = null;
          if (pendingResizeMon) { pendingResizeMon = false; E.WaveformManager.resizeMonitor(); }
          if (pendingResizeVent) { pendingResizeVent = false; E.WaveformManager.resizeVent(); }
        });
      }
    });
    if (mon) resizeObs.observe(mon);
    if (vent) resizeObs.observe(vent);
  }

  // ------------------------------------------------------------------------
  // VENTILATOR BOTTOM CONTROL DIALS
  // ------------------------------------------------------------------------
  function buildVentModePills() {
    var wrap = $('vent-mode-pills');
    if (!wrap) return;
    var profId = getActiveProfileId();
    var modes = (E.VENT_MODES_BY_PROFILE && E.VENT_MODES_BY_PROFILE[profId])
      ? E.VENT_MODES_BY_PROFILE[profId]
      : (E.VENT_MODES_BY_PROFILE ? E.VENT_MODES_BY_PROFILE.critical : []);

    var v = state.vent;
    if (modes.length && !modes.some(function (m) { return m.id === v.mode; })) {
      v.mode = modes[0].id;
    }

    wrap.innerHTML = '';
    modes.forEach(function (m) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mode-pill' + (v.mode === m.id ? ' active' : '');
      btn.dataset.mode = m.id;
      btn.title = m.desc || m.label;
      btn.textContent = m.label;
      btn.disabled = !isFaculty;
      wrap.appendChild(btn);
    });
  }

  function buildVentControls() {
    var bar = $('vent-controls-bar');
    if (!bar) return;
    buildVentModePills();
    var v = state.vent;
    var mode = v.mode || 'VC-CMV';
    if (v.backupRr === undefined) v.backupRr = 12;

    var r = E.getAgeModel(state.patientAgeYears !== undefined ? state.patientAgeYears : 45).ranges;
    var controls = [
      { key: 'fio2', label: 'FiO₂', unit: '%', min: 21, max: 100, step: 5 },
      { key: 'peep', label: (mode === 'Man/Spont' ? 'APL / PEEP' : 'PEEP'), unit: 'cmH₂O', min: 0, max: 22, step: 1 }
    ];

    if (mode === 'VC-CMV' || mode === 'VCV') {
      controls.push({ key: 'vt', label: 'Vt', unit: 'mL', min: r.vtMin, max: r.vtMax, step: r.vtStep });
      controls.push({ key: 'rr', label: 'RR', unit: '/min', min: r.rrMin, max: r.rrMax, step: 1 });
      controls.push({ key: 'flow', label: 'Flow', unit: 'L/m', min: r.flowMin, max: r.flowMax, step: r.flowStep });
    } else if (mode === 'PC-CMV' || mode === 'PCV') {
      controls.push({ key: 'pinsp', label: 'ΔPinsp', unit: 'cmH₂O', min: 6, max: 32, step: 1 });
      controls.push({ key: 'rr', label: 'RR', unit: '/min', min: r.rrMin, max: r.rrMax, step: 1 });
      controls.push({ key: 'ti', label: 'Ti', unit: 'sec', min: r.tiMin, max: r.tiMax, step: r.tiStep });
    } else if (mode === 'PRVC' || mode === 'PCV-VG') {
      controls.push({ key: 'vt', label: 'Vt Target', unit: 'mL', min: r.vtMin, max: r.vtMax, step: r.vtStep });
      controls.push({ key: 'rr', label: 'RR', unit: '/min', min: r.rrMin, max: r.rrMax, step: 1 });
      controls.push({ key: 'ti', label: 'Ti', unit: 'sec', min: r.tiMin, max: r.tiMax, step: r.tiStep });
    } else if (mode === 'SIMV-VC') {
      controls.push({ key: 'vt', label: 'Vt', unit: 'mL', min: r.vtMin, max: r.vtMax, step: r.vtStep });
      controls.push({ key: 'rr', label: 'SIMV RR', unit: '/min', min: 4, max: r.rrMax, step: 1 });
      controls.push({ key: 'ps', label: 'PS (Spont)', unit: 'cmH₂O', min: 2, max: 24, step: 1 });
    } else if (mode === 'SIMV-PC') {
      controls.push({ key: 'pinsp', label: 'ΔPinsp', unit: 'cmH₂O', min: 6, max: 32, step: 1 });
      controls.push({ key: 'rr', label: 'SIMV RR', unit: '/min', min: 4, max: r.rrMax, step: 1 });
      controls.push({ key: 'ps', label: 'PS (Spont)', unit: 'cmH₂O', min: 2, max: 24, step: 1 });
    } else if (mode === 'SIMV-PCV-VG') {
      controls.push({ key: 'vt', label: 'Vt Target', unit: 'mL', min: r.vtMin, max: r.vtMax, step: r.vtStep });
      controls.push({ key: 'rr', label: 'SIMV RR', unit: '/min', min: 4, max: r.rrMax, step: 1 });
      controls.push({ key: 'ps', label: 'PS (Spont)', unit: 'cmH₂O', min: 2, max: 24, step: 1 });
    } else if (mode === 'PSVPro') {
      controls.push({ key: 'ps', label: 'PS', unit: 'cmH₂O', min: 2, max: 24, step: 1 });
      controls.push({ key: 'backupRr', label: 'Backup RR', unit: '/min', min: 6, max: 30, step: 1 });
      controls.push({ key: 'pinsp', label: 'Backup P', unit: 'cmH₂O', min: 8, max: 26, step: 1 });
    } else if (mode === 'Man/Spont') {
      controls.push({ key: 'ps', label: 'Bag Assist', unit: 'cmH₂O', min: 0, max: 18, step: 1 });
    } else {
      controls.push({ key: 'ps', label: 'PS', unit: 'cmH₂O', min: 2, max: 24, step: 1 });
    }

    bar.innerHTML = '';
    controls.forEach(function (c) {
      var val = v[c.key] !== undefined ? v[c.key] : c.min;
      var dial = document.createElement('div');
      dial.className = 'vent-dial' + (isFaculty ? '' : ' readonly');
      var decs = c.step < 0.1 ? 2 : (c.step < 1 ? 1 : 0);
      var disp = decs > 0 ? Number(val).toFixed(decs) : Math.round(val);

      if (!isFaculty) {
        dial.innerHTML =
          '<div class="vd-top"><span class="vd-lbl">SET ' + c.label + '</span></div>' +
          '<div class="vd-val">' + disp + ' <small>' + c.unit + '</small></div>';
        bar.appendChild(dial);
        return;
      }

      dial.innerHTML =
        '<div class="vd-top"><span class="vd-lbl">' + c.label + '</span><span class="vd-val">' + disp + ' <small>' + c.unit + '</small></span></div>' +
        '<div class="vd-step-row">' +
          '<button type="button" class="vd-btn" data-dir="-1">−</button>' +
          '<input type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + val + '" />' +
          '<button type="button" class="vd-btn" data-dir="1">+</button>' +
        '</div>';

      var input = dial.querySelector('input');
      var valEl = dial.querySelector('.vd-val');

      function updateVal(nv) {
        nv = Math.max(c.min, Math.min(c.max, nv));
        if (c.step < 0.1) nv = Math.round(nv * 100) / 100;
        else if (c.step < 1) nv = Math.round(nv * 10) / 10;
        state.vent[c.key] = nv;
        if (!state.coupled) { state.coupled = true; updateCoupledButtonUI(); showToast('Auto-Coupled to Ventilator'); }
        input.value = nv;
        valEl.innerHTML = (decs > 0 ? nv.toFixed(decs) : Math.round(nv)) + ' <small>' + c.unit + '</small>';
        E.SyncManager.broadcastState(state, false);
      }

      input.addEventListener('input', function (e) { updateVal(parseFloat(e.target.value)); });
      input.addEventListener('change', function () {
        addLog('Vent ' + c.label + ' -> ' + state.vent[c.key] + ' ' + c.unit);
        E.SyncManager.broadcastState(state, true);
      });
      dial.querySelectorAll('.vd-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var dir = Number(btn.dataset.dir);
          updateVal(Number(state.vent[c.key] !== undefined ? state.vent[c.key] : c.min) + dir * c.step);
          addLog('Vent ' + c.label + ' -> ' + state.vent[c.key] + ' ' + c.unit);
          E.SyncManager.broadcastState(state, true);
        });
      });

      bar.appendChild(dial);
    });
  }

  // ------------------------------------------------------------------------
  // FACULTY CONSOLE RENDERERS (SCENARIOS, DRUGS, MONITOR, DEBRIEF)
  // ------------------------------------------------------------------------
  function updateMechanicsSliderRanges() {
    var r = E.getAgeModel(state.patientAgeYears !== undefined ? state.patientAgeYears : 45).ranges;
    var crsEl = $('rng-mech-crs');
    var rawEl = $('rng-mech-raw');
    var drvEl = $('rng-mech-drive');
    if (crsEl) { crsEl.min = r.crsMin; crsEl.max = r.crsMax; crsEl.step = r.crsStep; }
    if (rawEl) { rawEl.min = r.rawMin; rawEl.max = r.rawMax; rawEl.step = 1; }
    if (drvEl) { drvEl.min = 0; drvEl.max = Math.max(36, r.driveMax); drvEl.step = 1; }
  }

  function renderAgePresets() {
    var grid = $('age-preset-grid');
    if (!grid) return;
    grid.innerHTML = '';
    var prof = getActiveProfile();
    var presets = prof.agePresets || E.AGE_PRESETS;
    var curAge = state.patientAgeYears !== undefined ? state.patientAgeYears : 45;

    presets.forEach(function (pr) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var isClose = Math.abs(curAge - pr.ageYears) <= (curAge < 2 ? 0.35 : 3);
      btn.className = 'age-preset-btn' + (isClose ? ' active' : '');
      btn.innerHTML = '<strong>' + pr.label + '</strong><small>' + pr.short + '</small>';
      btn.addEventListener('click', function () {
        applyPatientAge(pr.ageYears);
      });
      grid.appendChild(btn);
    });

    var am = E.getAgeModel(curAge);
    var sexStr = prof.strictSex || state.patientSex || 'Male';
    var gestStr = (prof.id === 'maternity' && state.patientGestation) ? (' · ' + state.patientGestation) : '';
    if ($('lbl-age-summary')) $('lbl-age-summary').textContent = sexStr + gestStr + ' · ' + am.ageLabel + ' · ' + am.wt + ' kg';
    if ($('lbl-age-slider')) $('lbl-age-slider').textContent = am.ageLabel + ' (' + am.wt + ' kg)';
    if ($('lbl-age-range-title')) $('lbl-age-range-title').textContent = 'Fine-Tune Age (' + prof.ageMin + '–' + prof.ageMax + ' yrs)';
    var rng = $('rng-patient-age');
    if (rng) {
      rng.min = String(prof.ageMin);
      rng.max = String(prof.ageMax);
      rng.value = String(Math.max(prof.ageMin, Math.min(prof.ageMax, Math.round(am.ageYears))));
    }
  }

  function applyPatientAge(ageYears) {
    var sc = E.SCENARIOS.find(function (x) { return x.id === state.scenarioId; }) || E.SCENARIOS[0];
    var scaled = E.scaleScenarioForAge(sc, ageYears);
    var am = scaled.ageModel;

    state.patientAgeYears = am.ageYears;
    state.patientWeightKg = am.wt;
    state.ageGroupLabel = am.group;
    state.ibpScale = am.ibpScale;
    state.coupled = true;
    state.driveManualOverride = false;
    updateCoupledButtonUI();

    state.targetPatient = Object.assign({}, scaled.patient);
    state.vent = Object.assign({}, scaled.vent);
    state.ventHold = { type: null, untilMs: 0, pplat: 0, cstat: 0, totalPeep: 0, autoPeep: 0 };

    if (state.trendDurationSec === 0) {
      state.patient = Object.assign({}, scaled.patient);
      E.stepPhysiology(state, 0.05, Date.now(), true);
      state.nibp = {
        sbp: state.live.sbp,
        dbp: state.live.dbp,
        map: state.live.map,
        timeStr: formatClock().slice(0, 5),
        cycling: false
      };
    }

    E.WaveformManager.resetLoops();
    updateMechanicsSliderRanges();
    renderAgePresets();
    buildVentControls();
    syncFacultyInputsFromState();
    paintTelemetry(Date.now());
    addLog('Patient Age -> ' + am.group + ' (' + am.ageLabel + ', ' + am.wt + ' kg) · ' + state.scenarioName);
    showToast('Age: ' + am.group + ' (' + am.ageLabel + ', ' + am.wt + ' kg)');
    E.SyncManager.broadcastState(state, true);
  }

  function renderScenarios() {
    var grid = $('scenario-grid');
    if (!grid) return;
    grid.innerHTML = '';
    var profId = getActiveProfileId();
    var filtered = E.SCENARIOS.filter(function (sc) {
      return (sc.profile || 'critical') === profId;
    });

    filtered.forEach(function (sc) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var kCls = sc.kind === 'normal' ? ' sc-normal' : ' sc-abnormal';
      btn.className = 'scenario-btn' + kCls + (state.scenarioId === sc.id ? ' active' : '');
      btn.innerHTML = '<strong>' + sc.name + '</strong><small>' + sc.tag + '</small>';
      btn.addEventListener('click', function () {
        loadScenario(sc);
      });
      grid.appendChild(btn);
    });
  }

  function loadScenario(sc, silentToast) {
    var scAge = sc.defaultAge !== undefined ? sc.defaultAge : 45;
    var am = E.getAgeModel(scAge);
    var profId = sc.profile || getActiveProfileId();
    state.scenarioId = sc.id;
    state.scenarioName = sc.name;
    state.patientAgeYears = am.ageYears;
    state.patientWeightKg = am.wt;
    state.patientSex = profId === 'maternity' ? 'Female' : (sc.sex || 'Male');
    state.patientGestation = profId === 'maternity' ? (sc.gestation || '38w GA') : '';
    state.ageGroupLabel = am.group;
    state.ibpScale = am.ibpScale;
    state.coupled = true;
    state.driveManualOverride = false;
    updateCoupledButtonUI();

    state.targetPatient = Object.assign({}, sc.patient);
    state.vent = Object.assign({}, sc.vent);
    E.WaveformManager.resetLoops();
    updateMechanicsSliderRanges();

    state.ventHold = { type: null, untilMs: 0, pplat: 0, cstat: 0, totalPeep: 0, autoPeep: 0 };
    state.o2BoostUntilMs = 0;
    state.ibpZeroUntilMs = 0;
    state.silenceUntilMs = 0;
    // Clear previous case's IV infusions & active boluses so every scenario starts clean
    Object.keys(state.infusionDoses).forEach(function (k) { state.infusionDoses[k] = 0; });
    Object.keys(state.infusionEffect).forEach(function (k) { state.infusionEffect[k] = 0; });
    state.activeBoluses = [];
    state.nmbaBaseline = Number(sc.initialNmba || 0);
    if (sc.initialInfusions) {
      Object.keys(sc.initialInfusions).forEach(function (k) {
        var dose = Number(sc.initialInfusions[k]) || 0;
        state.infusionDoses[k] = dose;
        var infDef = E.INFUSIONS.find(function (x) { return x.id === k; });
        if (infDef && infDef.max > 0) {
          state.infusionEffect[k] = Math.max(0, Math.min(1, dose / infDef.max));
        }
      });
    }

    // Initialize clinical state (EPR, OT volatile gases, Maternity CTG, MAR, Fluids, Labs) BEFORE physics snap
    if (E.ClinicalSuite) E.ClinicalSuite.onScenarioLoaded(sc);

    if (state.trendDurationSec === 0) {
      state.patient = Object.assign({}, sc.patient);
      E.stepPhysiology(state, 0.05, Date.now(), true);
      state.nibp = {
        sbp: state.live.sbp,
        dbp: state.live.dbp,
        map: state.live.map,
        timeStr: formatClock().slice(0, 5),
        cycling: false
      };
    }

    $('faculty-scenario-name').textContent = 'Scenario: ' + sc.name;

    var intBox = $('scenario-intervention-box');
    var intBtn = $('btn-scenario-intervention');
    if (sc.interventionLabel) {
      intBox.classList.remove('hidden');
      intBtn.textContent = sc.interventionLabel;
      intBtn.onclick = function () {
        Object.assign(state.targetPatient, sc.interventionPatch);
        if (E.ClinicalSuite && E.ClinicalSuite.onScenarioIntervention) {
          E.ClinicalSuite.onScenarioIntervention(sc);
        }
        if (state.trendDurationSec === 0) {
          Object.assign(state.patient, sc.interventionPatch);
          E.stepPhysiology(state, 0.05, Date.now(), true);
          state.nibp = {
            sbp: state.live.sbp,
            dbp: state.live.dbp,
            map: state.live.map,
            timeStr: formatClock().slice(0, 5),
            cycling: false
          };
        }
        intBox.classList.add('hidden');
        syncFacultyInputsFromState();
        paintTelemetry(Date.now());
        addLog('Intervention performed: ' + sc.interventionLabel);
        showToast(sc.interventionLabel + ' applied');
        E.SyncManager.broadcastState(state, true);
      };
    } else {
      intBox.classList.add('hidden');
    }

    renderScenarios();
    buildVentControls();
    syncFacultyInputsFromState();
    paintTelemetry(Date.now());
    addLog('Loaded Scenario: ' + sc.name + (state.trendDurationSec > 0 ? ' (' + state.trendDurationSec + 's trend)' : ''));
    if (!silentToast) showToast('Scenario: ' + sc.name);
    E.SyncManager.broadcastState(state, true);
  }

  function renderInfusions() {
    var wrap = $('infusion-list');
    if (!wrap) return;
    wrap.innerHTML = '';

    var profId = getActiveProfileId();
    var all = E.INFUSIONS.filter(function (inf) {
      return !inf.profiles || inf.profiles.indexOf(profId) !== -1;
    }).concat((state.customDrugs || []).filter(function (d) { return d.type === 'infusion'; }));
    all.forEach(function (inf) {
      var dose = Number(state.infusionDoses[inf.id] || 0);
      var card = document.createElement('div');
      card.className = 'infusion-card' + (dose > 0 ? ' running' : '');
      card.innerHTML =
        '<div class="inf-top"><span class="inf-name">' + inf.name + '</span><span class="inf-dose">' + dose + ' ' + inf.unit + '</span></div>' +
        '<div class="inf-desc">' + (inf.desc || 'Custom IV infusion') + '</div>' +
        '<input type="range" min="' + inf.min + '" max="' + inf.max + '" step="' + inf.step + '" value="' + dose + '" />';

      var slider = card.querySelector('input');
      var doseEl = card.querySelector('.inf-dose');
      slider.addEventListener('input', function (e) {
        var v = parseFloat(e.target.value);
        state.infusionDoses[inf.id] = v;
        doseEl.textContent = v + ' ' + inf.unit;
        card.classList.toggle('running', v > 0);
        if (!state.coupled) {
          state.coupled = true;
          updateCoupledButtonUI();
          showToast('Switched to Coupled mode for live drug response');
        }
        E.SyncManager.broadcastState(state, false);
      });
      slider.addEventListener('change', function (e) {
        var v = parseFloat(e.target.value);
        addLog('Infusion ' + inf.name + ' set to ' + v + ' ' + inf.unit);
        E.SyncManager.broadcastState(state, true);
      });
      wrap.appendChild(card);
    });
  }

  function renderBoluses() {
    var grid = $('bolus-grid');
    if (!grid) return;
    grid.innerHTML = '';

    var profId = getActiveProfileId();
    var all = E.BOLUSES.filter(function (b) {
      return !b.profiles || b.profiles.indexOf(profId) !== -1;
    }).concat((state.customDrugs || []).filter(function (d) { return d.type === 'bolus'; }));
    all.forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bolus-btn';
      btn.innerHTML = '<strong>' + b.name + ' (' + b.dose + ')</strong><small>' + (b.desc || 'Custom bolus') + '</small>';
      btn.addEventListener('click', function () {
        if (!state.coupled) {
          state.coupled = true;
          updateCoupledButtonUI();
        }
        state.activeBoluses.push({
          id: b.id,
          name: b.name,
          dose: b.dose,
          durationSec: b.durationSec || 120,
          reversesOpioid: !!b.reversesOpioid,
          reversesNmba: !!b.reversesNmba,
          reversesMH: !!b.reversesMH,
          effects: b.effects,
          givenAtMs: Date.now()
        });
        addLog('Administered Stat Med: ' + b.name + ' ' + b.dose);
        showToast('Given: ' + b.name + ' ' + b.dose);
        E.SyncManager.broadcastState(state, true);
      });
      grid.appendChild(btn);
    });
  }

  function renderCustomDrugsList() {
    var list = $('custom-drug-list');
    if (!list) return;
    list.innerHTML = '';
    if (!state.customDrugs.length) {
      list.innerHTML = '<div class="empty-hint">Add your own ICU drugs (e.g., Ketamine, Vasopressin, Esmolol).</div>';
      return;
    }
    state.customDrugs.forEach(function (d, idx) {
      var item = document.createElement('div');
      item.className = 'snapshot-item';
      item.innerHTML = '<span><strong>' + d.name + '</strong> (' + d.type + ' · ' + d.dose + ')</span><button type="button" class="btn btn-xs btn-ghost">Remove</button>';
      item.querySelector('button').addEventListener('click', function () {
        delete state.infusionDoses[d.id];
        delete state.infusionEffect[d.id];
        state.activeBoluses = (state.activeBoluses || []).filter(function (b) { return b.id !== d.id; });
        state.customDrugs.splice(idx, 1);
        renderCustomDrugsList();
        renderInfusions();
        renderBoluses();
        E.SyncManager.broadcastState(state, true);
      });
      list.appendChild(item);
    });
  }

  function renderRhythms() {
    var grid = $('rhythm-grid');
    if (!grid) return;
    grid.innerHTML = '';
    E.RHYTHMS.forEach(function (r) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rhythm-btn' + (state.targetPatient.rhythm === r.id ? ' active' : '');
      btn.textContent = r.label;
      btn.addEventListener('click', function () {
        state.targetPatient.rhythm = r.id;
        state.patient.rhythm = r.id;
        renderRhythms();
        addLog('Cardiac Rhythm -> ' + r.label);
        E.SyncManager.broadcastState(state, true);
      });
      grid.appendChild(btn);
    });
  }

  function renderModuleToggles() {
    var wrap = $('module-toggles');
    if (!wrap) return;
    wrap.innerHTML = '';
    var mods = [
      { key: 'ecg', label: 'ECG' },
      { key: 'spo2', label: 'SpO₂' },
      { key: 'ibp', label: 'IBP (ART)' },
      { key: 'etco2', label: 'EtCO₂' },
      { key: 'cvp', label: 'CVP' }
    ];
    mods.forEach(function (m) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mod-chip' + (state.modules[m.key] ? ' active' : '');
      btn.textContent = m.label + (state.modules[m.key] ? ' ON' : ' OFF');
      btn.addEventListener('click', function () {
        state.modules[m.key] = !state.modules[m.key];
        applyModuleVisibility();
        addLog('Module ' + m.label + (state.modules[m.key] ? ' enabled' : ' disabled'));
        E.SyncManager.broadcastState(state, true);
      });
      wrap.appendChild(btn);
    });
  }

  function renderSnapshots() {
    var list = $('snapshot-list');
    if (!list) return;
    list.innerHTML = '';
    if (!snapshots.length) {
      list.innerHTML = '<div class="empty-hint">No snapshots saved yet.</div>';
      return;
    }
    snapshots.forEach(function (snap, idx) {
      var row = document.createElement('div');
      row.className = 'snapshot-item';
      row.innerHTML = '<span>' + snap.label + '</span><div class="btn-group"><button type="button" class="btn btn-xs btn-secondary" data-act="load">Load</button><button type="button" class="btn btn-xs btn-ghost" data-act="del">&times;</button></div>';
      row.querySelector('[data-act="load"]').addEventListener('click', function () {
        applyRemotePayload(JSON.parse(JSON.stringify(snap.data)));
        syncFacultyInputsFromState();
        addLog('Restored Snapshot: ' + snap.label);
        E.SyncManager.broadcastState(state, true);
      });
      row.querySelector('[data-act="del"]').addEventListener('click', function () {
        snapshots.splice(idx, 1);
        renderSnapshots();
      });
      list.appendChild(row);
    });
  }

  function renderDebriefLog() {
    var wrap = $('debrief-log');
    if (!wrap) return;
    wrap.innerHTML = '';
    debriefLog.forEach(function (entry) {
      var div = document.createElement('div');
      div.className = 'log-entry' + (entry.text.indexOf('★ BOOKMARK') === 0 ? ' bookmark-entry' : '');
      div.innerHTML = '<span class="log-time">[' + entry.time + ']</span><span>' + entry.text + '</span>';
      wrap.appendChild(div);
    });
  }

  function syncOverrideSlidersFromLive() {
    if (!isFaculty || !state.coupled) return;
    var activeEl = document.activeElement;
    var items = [
      ['rng-ov-hr', 'lbl-ov-hr', state.live.hr, ' bpm', false],
      ['rng-ov-spo2', 'lbl-ov-spo2', state.live.spo2, '%', false],
      ['rng-ov-sbp', 'lbl-ov-sbp', state.live.sbp, ' mmHg', false],
      ['rng-ov-dbp', 'lbl-ov-dbp', state.live.dbp, ' mmHg', false],
      ['rng-ov-etco2', 'lbl-ov-etco2', state.live.etco2, ' mmHg', false],
      ['rng-ov-cvp', 'lbl-ov-cvp', state.live.cvp, ' mmHg', false],
      ['rng-ov-temp', 'lbl-ov-temp', state.live.temp, '°C', true]
    ];
    items.forEach(function (it) {
      var rng = $(it[0]);
      var lbl = $(it[1]);
      if (!rng || !lbl || activeEl === rng) return;
      var val = it[4] ? Number(it[2]).toFixed(1) : Math.round(it[2]);
      rng.value = val;
      lbl.textContent = val + it[3];
    });
  }

  function syncFacultyInputsFromState() {
    var p = state.targetPatient;
    $('rng-mech-crs').value = p.crs < 15 ? Number(p.crs).toFixed(1) : Math.round(p.crs);
    $('lbl-mech-crs').textContent = (p.crs < 15 ? Number(p.crs).toFixed(1) : Math.round(p.crs)) + ' mL/cmH₂O';
    $('rng-mech-raw').value = Math.round(p.raw);
    $('lbl-mech-raw').textContent = Math.round(p.raw) + ' cmH₂O/L/s';
    $('rng-mech-shunt').value = Math.round(p.shunt);
    $('lbl-mech-shunt').textContent = Math.round(p.shunt) + '%';
    $('rng-mech-drive').value = Math.round(p.baseDrive);
    $('lbl-mech-drive').textContent = Math.round(p.baseDrive) + ' /min';

    $('sel-ibp-damping').value = p.ibpDamping || 'normal';
    $('sel-ibp-scale').value = String(state.ibpScale || 180);
    $('sel-capno-shape').value = p.capnoShape || 'auto';

    syncOverrideSlidersFromLive();
    renderRhythms();
    renderInfusions();
    renderBoluses();
    renderCustomDrugsList();
    updateMechanicsSliderRanges();
    renderAgePresets();
    renderScenarios();
  }

  // ------------------------------------------------------------------------
  // LIVE TELEMETRY DOM PAINTER (~5–6 Hz)
  // ------------------------------------------------------------------------
  function paintTelemetry(nowMs) {
    var L = state.live;
    var rObj = E.RHYTHMS.find(function (x) { return x.id === L.rhythm; }) || E.RHYTHMS[0];

    // Patient Age/Weight Badge & Age-Adjusted Limits
    var amLive = E.getAgeModel(state.patientAgeYears !== undefined ? state.patientAgeYears : 45);
    if ($('ws-patient-badge')) {
      var profLive = getActiveProfile();
      var sexLive = profLive.strictSex || state.patientSex || 'Male';
      var gestLive = (profLive.id === 'maternity' && state.patientGestation) ? (' · ' + state.patientGestation) : '';
      $('ws-patient-badge').textContent = sexLive + gestLive + ' · ' + amLive.ageLabel + ' · ' + amLive.wt + ' kg';
    }
    var lim = L.limits || amLive.limits;
    if ($('lim-hr')) $('lim-hr').textContent = lim.hrLow + '–' + lim.hrHigh;

    // Monitor readouts
    $('mon-rhythm-label').textContent = rObj.label;
    $('val-hr').textContent = state.modules.ecg ? (L.hr > 0 ? L.hr : '---') : 'OFF';
    $('val-spo2').textContent = (state.modules.spo2 && L.spo2 > 0) ? L.spo2 : '---';
    $('mon-spo2-sub').textContent = L.spo2 > 0 ? ('PI ' + Math.max(0.4, ((L.sbp - 45) / 22)).toFixed(1) + '%') : 'NO PULSE';

    // IBP readouts
    $('mon-ibp-scale-label').textContent = '0–' + state.ibpScale + ' mmHg';
    var ibpTag = $('mon-ibp-status-tag');
    if (nowMs < state.ibpZeroUntilMs) {
      ibpTag.textContent = 'ZEROING...';
      ibpTag.classList.remove('hidden');
      $('val-ibp').textContent = '0/0';
      $('val-map').textContent = '(0)';
    } else if (L.ibpDamping === 'line_off') {
      ibpTag.textContent = 'LINE OFF / CLOTTED';
      ibpTag.classList.remove('hidden');
      $('val-ibp').textContent = '---/---';
      $('val-map').textContent = '(---)';
    } else {
      if (L.ibpDamping !== 'normal') {
        ibpTag.textContent = L.ibpDamping.replace('_', ' ').toUpperCase();
        ibpTag.classList.remove('hidden');
      } else {
        ibpTag.classList.add('hidden');
      }
      var dispSbp = L.sbp;
      var dispDbp = L.dbp;
      if (L.ibpDamping === 'overdamped' && L.sbp > 0) {
        dispSbp = Math.round(L.map + (L.sbp - L.map) * 0.52);
        dispDbp = Math.round(L.map - (L.map - L.dbp) * 0.52);
      } else if (L.ibpDamping === 'underdamped' && L.sbp > 0) {
        dispSbp = Math.round(L.sbp + (L.sbp - L.dbp) * 0.25);
        dispDbp = Math.max(20, Math.round(L.dbp - 6));
      }
      $('val-ibp').textContent = L.sbp > 0 ? (dispSbp + '/' + dispDbp) : '---/---';
      $('val-map').textContent = L.map > 0 ? ('(' + L.map + ')') : '(---)';
    }
    $('val-ppv').textContent = 'PPV ' + L.ppv + '%';

    // EtCO2, CVP, NIBP, Temp
    $('val-etco2').textContent = L.rrTot > 0 ? L.etco2 : '0';
    $('val-rr').textContent = L.rr;
    var co2Scale = L.etco2 > 55 ? '0–95' : '0–60';
    var capName = L.capnoShape === 'sharkfin' ? 'Shark-Fin'
      : (L.capnoShape === 'curare' ? 'Curare Cleft (Spont)'
        : (L.capnoShape === 'apnea' ? 'APNEA' : 'Normal'));
    $('mon-capno-label').textContent = co2Scale + ' mmHg · ' + capName;
    if ($('mon-cvp-scale-label')) $('mon-cvp-scale-label').textContent = L.cvp > 17 ? '0–30 mmHg' : '0–20 mmHg';
    $('val-cvp').textContent = L.cvp;
    $('val-temp').textContent = L.temp.toFixed(1) + '°C';

    if (state.nibp.cycling) {
      $('val-nibp').textContent = 'CUFF...';
      $('val-nibp-map').textContent = '';
    } else if (state.nibp.sbp <= 0) {
      $('val-nibp').textContent = '---/---';
      $('val-nibp-map').textContent = '(---) mmHg';
      $('val-nibp-time').textContent = '@ ' + state.nibp.timeStr;
    } else {
      $('val-nibp').textContent = state.nibp.sbp + '/' + state.nibp.dbp;
      $('val-nibp-map').textContent = '(' + state.nibp.map + ') mmHg';
      $('val-nibp-time').textContent = '@ ' + state.nibp.timeStr;
    }

    // Live ABG Strip
    function setAbg(id, text, warn, crit) {
      var el = $(id);
      el.textContent = text;
      el.classList.remove('abg-warn', 'abg-crit');
      if (crit) el.classList.add('abg-crit');
      else if (warn) el.classList.add('abg-warn');
    }
    setAbg('abg-ph', L.ph.toFixed(2), L.ph < 7.35 || L.ph > 7.45, L.ph < 7.25 || L.ph > 7.55);
    setAbg('abg-paco2', L.paco2, L.paco2 < 35 || L.paco2 > 45, L.paco2 > 60 || L.paco2 < 25);
    setAbg('abg-hco3', L.hco3.toFixed(1), L.hco3 < 22 || L.hco3 > 26, L.hco3 < 16);
    setAbg('abg-be', (L.be >= 0 ? '+' : '') + L.be.toFixed(1), Math.abs(L.be) > 3, L.be < -8);
    setAbg('abg-lac', L.lactate.toFixed(1), L.lactate >= 2.0, L.lactate >= 4.0);
    setAbg('abg-pao2', L.pao2, L.pao2 < 75, L.pao2 < 60);
    setAbg('abg-pf', L.pfRatio, L.pfRatio < 300, L.pfRatio < 150);

    // Active IV Infusions & Boluses Strip + Live Net Drug Delta Bar
    var pills = [];
    var allInf = E.INFUSIONS.concat((state.customDrugs || []).filter(function (d) { return d.type === 'infusion'; }));
    allInf.forEach(function (inf) {
      var dose = Number(state.infusionDoses[inf.id] || 0);
      if (dose > 0) {
        pills.push('<span class="med-pill">' + inf.name + ' ' + dose + ' ' + inf.unit + '</span>');
      }
    });
    (state.activeBoluses || []).forEach(function (b) {
      var rem = Math.max(0, Math.round(b.durationSec - (nowMs - b.givenAtMs) / 1000));
      pills.push('<span class="med-pill bolus">' + b.name + ' (' + rem + 's)</span>');
    });
    var medsStrip = $('active-meds-strip');
    var nextMedsHtml = pills.join('');
    if (pills.length > 0) {
      if (medsStrip.classList.contains('hidden')) medsStrip.classList.remove('hidden');
      if (nextMedsHtml !== lastMedsHtml) {
        lastMedsHtml = nextMedsHtml;
        $('active-meds-pills').innerHTML = nextMedsHtml;
      }
    } else {
      if (!medsStrip.classList.contains('hidden')) medsStrip.classList.add('hidden');
      if (lastMedsHtml !== '') {
        lastMedsHtml = '';
        $('active-meds-pills').innerHTML = '';
      }
    }

    var deEl = $('drug-effects-vals');
    if (deEl && state.drugDeltas) {
      var dd = state.drugDeltas;
      var parts = [];
      function pushDelta(lbl, v, dec) {
        if (Math.abs(v) >= (dec ? 0.1 : 0.4)) {
          parts.push(lbl + ' ' + (v > 0 ? '+' : '') + (dec ? v.toFixed(1) : Math.round(v)));
        }
      }
      pushDelta('HR', dd.hr, false);
      pushDelta('SBP', dd.sbp, false);
      pushDelta('Raw', dd.raw, false);
      pushDelta('Crs', dd.crs, false);
      pushDelta('Drive', dd.drive, false);
      pushDelta('HCO₃', dd.hco3, true);
      pushDelta('Lac', dd.lactate, true);
      pushDelta('Shunt', dd.shunt, false);
      deEl.textContent = parts.length ? parts.join('  ·  ') : 'Baseline (no active meds)';
    }

    // Ventilator Telemetry & Age-Aware Dynamic Scales
    var ax = E.WaveformManager.getAxisScales(state);
    $('vent-paw-scale').textContent = '0–' + ax.maxPaw;
    if ($('vent-flow-scale')) $('vent-flow-scale').textContent = '-' + ax.maxFlow + ' to +' + ax.maxFlow;
    if ($('vent-vol-scale')) $('vent-vol-scale').textContent = '0–' + ax.maxVol;
    $('vent-ppeak').textContent = L.ppeak;
    $('vent-pplat').textContent = L.pplat + ' / ' + L.drivingP;
    $('vent-peep-tot').textContent = state.vent.peep + ' / ' + L.autoPeep.toFixed(1);
    $('vent-vte').textContent = L.vte;
    $('vent-mve').textContent = L.mve < 2.0 ? L.mve.toFixed(2) : L.mve.toFixed(1);
    var spMode = (state.vent.mode === 'PSV' || state.vent.mode === 'PSVPro' || state.vent.mode === 'Man/Spont');
    $('vent-rr-ie').textContent = L.rrTot + ' · ' + L.ieRatio;
    if (L.psvProBackup) {
      $('vent-rsbi-line').textContent = 'BACKUP · Cstat ' + L.cstat + ' · Raw ' + L.rawEff;
    } else if (spMode) {
      $('vent-rsbi-line').textContent = 'Spont ' + (L.rrSpont || 0) + '/m · RSBI ' + L.rsbi + ' · FiO₂ ' + L.effFio2 + '%';
    } else if ((L.rrSpont || 0) > 0) {
      $('vent-rsbi-line').textContent = 'Spont ' + L.rrSpont + '/m · Set ' + (L.rrSet || state.vent.rr) + ' · Cstat ' + L.cstat;
    } else {
      $('vent-rsbi-line').textContent = 'Ctrl · Cstat ' + L.cstat + ' · Raw ' + L.rawEff;
    }

    var trigBadge = $('vent-trig-badge');
    if (trigBadge) {
      if (L.psvProBackup) {
        trigBadge.textContent = 'BACKUP';
        trigBadge.className = 'vent-trig-badge trig-backup';
      } else if (L.rrTot <= 0) {
        trigBadge.textContent = 'APNEA';
        trigBadge.className = 'vent-trig-badge trig-backup';
      } else if (L.patientTriggered) {
        trigBadge.textContent = 'SPONT ' + (L.rrSpont || L.rrTot) + '/m';
        trigBadge.className = 'vent-trig-badge trig-spont' + (E.WaveformManager.isTriggerFlashing(state) ? ' pulse' : '');
      } else {
        trigBadge.textContent = 'CTRL';
        trigBadge.className = 'vent-trig-badge';
      }
    }

    // Hold Maneuver Banner & O2 Boost button state
    var holdBanner = $('vent-hold-banner');
    if (state.ventHold.type === 'insp' && nowMs < state.ventHold.untilMs) {
      holdBanner.classList.remove('hidden');
      holdBanner.textContent = 'INSPIRATORY HOLD ACTIVE · Pplat: ' + Math.round(state.ventHold.pplat) + ' cmH₂O · Cstat: ' + Math.round(state.ventHold.cstat) + ' mL/cmH₂O · ΔP: ' + L.drivingP + ' cmH₂O';
    } else if (state.ventHold.type === 'exp' && nowMs < state.ventHold.untilMs) {
      holdBanner.classList.remove('hidden');
      holdBanner.textContent = 'EXPIRATORY HOLD ACTIVE · Total PEEP: ' + state.ventHold.totalPeep.toFixed(1) + ' cmH₂O · Auto-PEEP: ' + state.ventHold.autoPeep.toFixed(1) + ' cmH₂O';
    } else {
      holdBanner.classList.add('hidden');
    }

    var o2Btn = $('btn-o2-boost');
    if (nowMs < state.o2BoostUntilMs) {
      var secLeft = Math.ceil((state.o2BoostUntilMs - nowMs) / 1000);
      o2Btn.classList.add('active');
      o2Btn.textContent = '100% O₂ (' + secLeft + 's)';
    } else {
      o2Btn.classList.remove('active');
      o2Btn.textContent = getActiveProfileId() === 'anaesthesia' ? 'O₂ Flush' : '100% O₂';
    }

    // Alarm Banner + Flashing Parameter Boxes + Silence Countdown
    var effSilenceUntil = Math.max(state.silenceUntilMs || 0, localSilenceUntilMs || 0);
    var silenced = nowMs < effSilenceUntil;
    var silenceBtn = $('btn-silence-alarms');
    if (silenced) {
      var sRem = Math.ceil((effSilenceUntil - nowMs) / 1000);
      var mm = Math.floor(sRem / 60);
      var ss = String(sRem % 60).padStart(2, '0');
      silenceBtn.textContent = 'Silenced ' + mm + ':' + ss;
      silenceBtn.classList.add('active');
    } else {
      silenceBtn.textContent = 'Silence';
      silenceBtn.classList.remove('active');
    }

    var banner = $('alarm-banner');
    var alarmLvl = (state.alarms && state.alarms.level) ? state.alarms.level : 'none';
    var alarmMsg = (state.alarms && state.alarms.messages) ? state.alarms.messages.join('  ·  ') : '';
    var alarmKey = alarmLvl + '|' + alarmMsg;
    if (alarmKey !== lastAlarmKey) {
      lastAlarmKey = alarmKey;
      if (alarmLvl === 'none') {
        banner.classList.add('hidden');
      } else {
        banner.classList.remove('hidden', 'warning', 'critical');
        banner.classList.add(alarmLvl);
        $('alarm-level-badge').textContent = alarmLvl === 'critical' ? 'CRITICAL' : 'WARNING';
        $('alarm-message-text').textContent = alarmMsg;
        banner.title = alarmMsg;
      }
    }

    var flashList = (state.alarms && state.alarms.flashingBoxes) ? state.alarms.flashingBoxes : [];
    ['ecg', 'spo2', 'ibp', 'etco2', 'cvp'].forEach(function (k) {
      var box = $('box-' + k);
      if (box) {
        box.classList.toggle('alarm-flash', flashList.indexOf(k) !== -1);
      }
    });

    if (isFaculty) {
      var tp = state.targetPatient;
      var tpCrsDisp = tp.crs < 15 ? Number(tp.crs).toFixed(1) : Math.round(tp.crs);
      var crsEffTxt = (Math.abs(L.cstat - tp.crs) >= (tp.crs < 15 ? 0.3 : 1)) ? (' (eff ' + L.cstat + ')') : '';
      var rawEffTxt = (Math.abs(L.rawEff - Math.round(tp.raw)) >= 1) ? (' (eff ' + L.rawEff + ')') : '';
      var shEffTxt = (L.shuntEff !== undefined && Math.abs(L.shuntEff - Math.round(tp.shunt)) >= 1) ? (' (eff ' + L.shuntEff + '%)') : '';
      var drvEffTxt = (L.driveEff !== undefined && Math.abs(L.driveEff - Math.round(tp.baseDrive)) >= 1) ? (' (eff ' + L.driveEff + ')') : '';
      $('lbl-mech-crs').textContent = tpCrsDisp + crsEffTxt + ' mL/cmH₂O';
      $('lbl-mech-raw').textContent = Math.round(tp.raw) + rawEffTxt + ' cmH₂O/L/s';
      $('lbl-mech-shunt').textContent = Math.round(tp.shunt) + '%' + shEffTxt;
      $('lbl-mech-drive').textContent = Math.round(tp.baseDrive) + drvEffTxt + ' /min';
    }
    syncOverrideSlidersFromLive();
    if (E.ClinicalSuite) E.ClinicalSuite.paintHud(state);
    E.AudioEngine.tickAlarms(state.alarms ? state.alarms.level : 'none', silenced, nowMs);
  }

  // ------------------------------------------------------------------------
  // QR MODAL HELPER
  // ------------------------------------------------------------------------
  function refreshQrModal() {
    var code = E.SyncManager.getSessionCode();
    var eng = E.SyncManager.getEngine();
    $('qr-session-code').textContent = code;
    document.querySelectorAll('.engine-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.engine === eng);
    });
    document.querySelectorAll('#qr-view-picker .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.qrview === qrTargetView);
    });
    var url = E.SyncManager.buildShareUrl(qrTargetView);
    $('qr-share-url').value = url;
    E.SyncManager.renderQR($('qr-canvas-container'), url);
  }

  // ------------------------------------------------------------------------
  // MAIN 60 FPS ANIMATION LOOP
  // ------------------------------------------------------------------------
  function loop(nowPerf) {
    var dt = Math.min(0.05, Math.max(0.001, (nowPerf - lastFrameMs) / 1000));
    lastFrameMs = nowPerf;
    var nowMs = Date.now();
    var tSec = nowPerf / 1000;

    if (isWorkspaceOpen) {
      if (nowPerf - lastPhysMs >= 50) {
        var physDt = Math.min(0.25, (nowPerf - lastPhysMs) / 1000);
        lastPhysMs = nowPerf;
        // Faculty is authoritative; participant trusts incoming live telemetry directly and only extrapolates if >1.2s since last packet
        if (isFaculty || (nowMs - lastRemotePacketMs) > 1200) {
          E.stepPhysiology(state, physDt, nowMs, false);
        }
      }
      E.WaveformManager.stepWorkspace(state, dt, tSec, nowMs);
      if (E.ClinicalSuite) E.ClinicalSuite.stepFrame(state, dt, tSec, nowMs);
      var tbEl = $('vent-trig-badge');
      if (tbEl && state.live && state.live.patientTriggered && !state.live.psvProBackup) {
        tbEl.classList.toggle('pulse', E.WaveformManager.isTriggerFlashing(state));
      }

      if (nowPerf - lastUiPaintMs >= 160) {
        lastUiPaintMs = nowPerf;
        paintTelemetry(nowMs);
        if (isFaculty) E.SyncManager.broadcastState(state, false);
      }
    } else if (E.WaveformManager.lobbyPreview) {
      E.WaveformManager.lobbyPreview.step(tSec, dt);
    }

    rafId = requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------------
  // EVENT BINDINGS
  // ------------------------------------------------------------------------
  function bindEvents() {
    // Lobby actions
    function getSelectedLobbyProfile() {
      var activeP = document.querySelector('.profile-pill.active');
      return activeP ? activeP.dataset.profile : 'critical';
    }
    $('btn-quick-demo').addEventListener('click', function () {
      enterWorkspace({ isFaculty: true, view: 'split', syncEngine: 'webrtc', profile: 'critical' });
    });
    $('btn-create-split').addEventListener('click', function () {
      var profId = getSelectedLobbyProfile();
      var profObj = (E.MONITOR_PROFILES && E.MONITOR_PROFILES[profId]) || E.MONITOR_PROFILES.critical;
      enterWorkspace({ isFaculty: true, view: profObj.view || 'split', syncEngine: 'webrtc', profile: profId });
    });
    $('btn-create-monitor').addEventListener('click', function () {
      var prof = getSelectedLobbyProfile();
      enterWorkspace({ isFaculty: true, view: 'monitor', syncEngine: 'webrtc', profile: prof, keepView: true });
    });
    $('btn-create-vent').addEventListener('click', function () {
      var prof = getSelectedLobbyProfile();
      var ventProf = (prof === 'anaesthesia' || prof === 'paediatric') ? prof : 'critical';
      enterWorkspace({ isFaculty: true, view: 'vent', syncEngine: 'webrtc', profile: ventProf, keepView: true });
    });

    $('join-session-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = $('join-code-input').value.trim().toUpperCase();
      if (!code) { showToast('Enter a session code'); return; }
      enterWorkspace({
        isFaculty: false,
        code: code,
        view: $('join-view-select').value,
        syncEngine: $('join-sync-select').value
      });
    });

    $('btn-open-about').addEventListener('click', function () {
      $('about-modal').classList.remove('hidden');
    });
    $('btn-open-sync-help').addEventListener('click', function () {
      $('about-modal').classList.remove('hidden');
    });

    document.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $(btn.dataset.close).classList.add('hidden');
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (bg) {
      bg.addEventListener('click', function (e) {
        if (e.target === bg) bg.classList.add('hidden');
      });
    });

    // Workspace Top Bar
    $('btn-back-home').addEventListener('click', returnToLobby);

    document.querySelectorAll('#view-mode-switch .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { applyViewMode(b.dataset.view); });
    });

    $('btn-toggle-coupled').addEventListener('click', function () {
      state.coupled = !state.coupled;
      updateCoupledButtonUI();
      if (!state.coupled) {
        state.manual = {
          hr: state.live.hr, spo2: state.live.spo2, sbp: state.live.sbp, dbp: state.live.dbp,
          etco2: state.live.etco2, rr: state.live.rr, cvp: state.live.cvp, temp: state.live.temp
        };
      }
      addLog('Monitor mode -> ' + (state.coupled ? 'Physiology Coupled' : 'Manual Override'));
      E.SyncManager.broadcastState(state, true);
    });

    // Audio & Volume Controls
    $('btn-audio-toggle').addEventListener('click', function () {
      var on = E.AudioEngine.toggle();
      var b = $('btn-audio-toggle');
      b.textContent = on ? 'Audio On' : 'Audio Off';
      b.classList.toggle('active', on);
      if (on) E.AudioEngine.playPulseBeep(state.live.spo2 || 98, true);
    });

    function togglePopover(id) {
      ['volume-popover', 'heights-popover'].forEach(function (pid) {
        if (pid === id) $(pid).classList.toggle('hidden');
        else $(pid).classList.add('hidden');
      });
    }

    $('btn-volume-popover').addEventListener('click', function (e) {
      e.stopPropagation();
      togglePopover('volume-popover');
    });
    $('btn-heights-popover').addEventListener('click', function (e) {
      e.stopPropagation();
      renderHeightSliders();
      togglePopover('heights-popover');
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.popover-anchor')) {
        $('volume-popover').classList.add('hidden');
        $('heights-popover').classList.add('hidden');
      }
    });

    $('rng-vol-master').addEventListener('input', function (e) {
      var pct = Number(e.target.value);
      E.AudioEngine.setVolumes({ master: pct / 100 });
      $('lbl-vol-master').textContent = pct + '%';
      $('vol-pct-label').textContent = pct + '%';
    });
    $('rng-vol-qrs').addEventListener('input', function (e) {
      var pct = Number(e.target.value);
      E.AudioEngine.setVolumes({ qrs: pct / 100 });
      $('lbl-vol-qrs').textContent = pct + '%';
    });
    $('rng-vol-alarm').addEventListener('input', function (e) {
      var pct = Number(e.target.value);
      E.AudioEngine.setVolumes({ alarm: pct / 100 });
      $('lbl-vol-alarm').textContent = pct + '%';
    });
    $('btn-test-pulse').addEventListener('click', function () { E.AudioEngine.testPulse(); });
    $('btn-test-alarm').addEventListener('click', function () { E.AudioEngine.testAlarm(); });

    $('btn-silence-alarms').addEventListener('click', function () {
      var now = Date.now();
      if (isFaculty) {
        if (now < state.silenceUntilMs) {
          state.silenceUntilMs = 0;
          localSilenceUntilMs = 0;
          addLog('Alarm silence cancelled');
        } else {
          state.silenceUntilMs = now + 120000;
          addLog('Alarms silenced for 2 minutes');
        }
        E.SyncManager.broadcastState(state, true);
      } else {
        if (now < localSilenceUntilMs) {
          localSilenceUntilMs = 0;
          showToast('Local alarm audio restored');
        } else {
          localSilenceUntilMs = now + 120000;
          showToast('Alarms muted on this device for 2 min');
        }
      }
    });

    // Monitor / Ventilator Split Width slider & presets inside Layout popover
    if ($('rng-split-width')) {
      $('rng-split-width').addEventListener('input', function (e) {
        state.paneSplitPct = Number(e.target.value);
        if (isFaculty) state.paneSplitRev = (state.paneSplitRev || 0) + 1;
        applyPaneWidths();
        E.WaveformManager.resizeAll();
        E.SyncManager.broadcastState(state, false);
      });
    }
    document.querySelectorAll('[data-split]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.paneSplitPct = Number(btn.dataset.split);
        if (isFaculty) state.paneSplitRev = (state.paneSplitRev || 0) + 1;
        applyPaneWidths();
        E.WaveformManager.resizeAll();
        E.SyncManager.broadcastState(state, true);
      });
    });

    $('btn-reset-heights').addEventListener('click', function () {
      state.rowWeights = Object.assign({}, E.DEFAULT_ROW_WEIGHTS);
      state.paneSplitPct = 52;
      state.facultyWidthPx = 325;
      if (isFaculty) {
        state.rowWeightsRev = (state.rowWeightsRev || 0) + 1;
        state.paneSplitRev = (state.paneSplitRev || 0) + 1;
      }
      applyPaneWidths();
      applyRowWeights();
      renderHeightSliders();
      E.WaveformManager.resizeAll();
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-toggle-faculty').addEventListener('click', function () {
      var p = $('faculty-pane');
      var hidden = p.classList.toggle('hidden');
      if ($('col-resizer-fac')) $('col-resizer-fac').classList.toggle('hidden', hidden);
      $('btn-toggle-faculty').textContent = hidden ? 'Show Controls' : 'Hide Controls';
      requestAnimationFrame(function () { E.WaveformManager.resizeAll(); });
    });

    // Continuous Patient Age Slider (0 -> Neonate 14d, 1..95 -> exact years)
    if ($('rng-patient-age')) {
      $('rng-patient-age').addEventListener('input', function (e) {
        var rawAge = Number(e.target.value);
        var ageY = rawAge === 0 ? 0.04 : rawAge;
        var am = E.getAgeModel(ageY);
        if ($('lbl-age-slider')) $('lbl-age-slider').textContent = am.ageLabel + ' (' + am.wt + ' kg)';
      });
      $('rng-patient-age').addEventListener('change', function (e) {
        var rawAge = Number(e.target.value);
        applyPatientAge(rawAge === 0 ? 0.04 : rawAge);
      });
    }

    $('btn-fullscreen').addEventListener('click', function () {
      if (!document.fullscreenElement) {
        var req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
        if (req) {
          req.call(document.documentElement).catch(function () { showToast('Fullscreen blocked by browser'); });
        }
      } else {
        var ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) ex.call(document);
      }
    });
    document.addEventListener('fullscreenchange', function () {
      $('btn-fullscreen').textContent = document.fullscreenElement ? 'Exit Full' : 'Fullscreen';
      setTimeout(function () { syncViewportHeight(); applyPaneWidths(); E.WaveformManager.resizeAll(); }, 120);
    });

    // Bedside Actions: Cycle NIBP, Zero IBP
    $('btn-cycle-nibp').addEventListener('click', function () {
      if (state.nibp.cycling) return;
      state.nibp.cycling = true;
      showToast('Cycling NIBP cuff...');
      E.SyncManager.broadcastState(state, true);
      setTimeout(function () {
        state.nibp.cycling = false;
        state.nibp.sbp = state.live.sbp;
        state.nibp.dbp = state.live.dbp;
        state.nibp.map = state.live.map;
        state.nibp.timeStr = formatClock().slice(0, 5);
        addLog('NIBP cycled: ' + state.nibp.sbp + '/' + state.nibp.dbp + ' (' + state.nibp.map + ')');
        E.SyncManager.broadcastState(state, true);
      }, 2200);
    });

    function triggerZeroIbp() {
      state.ibpZeroUntilMs = Date.now() + 2600;
      addLog('IBP arterial transducer zeroed to atmosphere');
      showToast('Zeroing arterial transducer...');
      E.SyncManager.broadcastState(state, true);
    }
    $('btn-bedside-zero-ibp').addEventListener('click', triggerZeroIbp);
    $('btn-faculty-zero-ibp').addEventListener('click', triggerZeroIbp);

    // Ventilator Modes & Maneuvers (event delegation supports dynamic GE CS2 + ICU mode pills)
    $('vent-mode-pills').addEventListener('click', function (ev) {
      var pill = ev.target.closest('.mode-pill');
      if (!pill || !isFaculty) return;
      state.vent.mode = pill.dataset.mode;
      buildVentControls();
      addLog('Ventilator Mode -> ' + state.vent.mode);
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-insp-hold').addEventListener('click', function () {
      state.ventHold = { type: 'insp', untilMs: Date.now() + 2800, pplat: state.live.pplat, cstat: state.live.cstat, totalPeep: state.live.totalPeep, autoPeep: state.live.autoPeep };
      addLog('Inspiratory Hold -> Pplat ' + state.live.pplat + ' cmH₂O, Cstat ' + state.live.cstat);
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-exp-hold').addEventListener('click', function () {
      state.ventHold = { type: 'exp', untilMs: Date.now() + 2800, pplat: state.live.pplat, cstat: state.live.cstat, totalPeep: state.live.totalPeep, autoPeep: state.live.autoPeep };
      addLog('Expiratory Hold -> Total PEEP ' + state.live.totalPeep.toFixed(1) + ', Auto-PEEP ' + state.live.autoPeep.toFixed(1));
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-o2-boost').addEventListener('click', function () {
      if (Date.now() < state.o2BoostUntilMs) {
        state.o2BoostUntilMs = 0;
        addLog('100% O₂ boost stopped');
      } else {
        state.o2BoostUntilMs = Date.now() + 60000;
        addLog('100% O₂ boost activated (60s)');
      }
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-toggle-loops').addEventListener('click', function () {
      var box = $('vent-loops');
      var hidden = box.classList.toggle('hidden');
      E.WaveformManager.loopsVisible = !hidden;
      $('btn-toggle-loops').classList.toggle('active', !hidden);
      requestAnimationFrame(function () { E.WaveformManager.resizeAll(); });
    });

    // Faculty Tabs
    document.querySelectorAll('#faculty-tabs .ftab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('#faculty-tabs .ftab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        ['scenarios', 'drugs', 'monitor', 'debrief'].forEach(function (name) {
          $('tab-' + name).classList.toggle('hidden', tab.dataset.tab !== name);
        });
      });
    });

    // Trend Speed Pills
    document.querySelectorAll('#trend-speed-pills .mini-pill').forEach(function (p) {
      p.addEventListener('click', function () {
        document.querySelectorAll('#trend-speed-pills .mini-pill').forEach(function (x) { x.classList.remove('active'); });
        p.classList.add('active');
        state.trendDurationSec = Number(p.dataset.sec);
      });
    });

    // Direct Lung Mechanics Sliders
    function bindMech(rngId, lblId, key, suffix) {
      $(rngId).addEventListener('input', function (e) {
        var v = Number(e.target.value);
        state.targetPatient[key] = v;
        if (state.trendDurationSec === 0) state.patient[key] = v;
        if (key === 'baseDrive') state.driveManualOverride = true;
        if (!state.coupled) { state.coupled = true; updateCoupledButtonUI(); }
        $(lblId).textContent = v + suffix;
        E.SyncManager.broadcastState(state, false);
      });
    }
    bindMech('rng-mech-crs', 'lbl-mech-crs', 'crs', ' mL/cmH₂O');
    bindMech('rng-mech-raw', 'lbl-mech-raw', 'raw', ' cmH₂O/L/s');
    bindMech('rng-mech-shunt', 'lbl-mech-shunt', 'shunt', '%');
    bindMech('rng-mech-drive', 'lbl-mech-drive', 'baseDrive', ' /min');

    // Drugs: Stop All Infusions & Custom Drug Designer
    $('btn-stop-all-pumps').addEventListener('click', function () {
      Object.keys(state.infusionDoses).forEach(function (k) { state.infusionDoses[k] = 0; });
      renderInfusions();
      addLog('All IV infusions stopped');
      showToast('All pumps stopped');
      E.SyncManager.broadcastState(state, true);
    });

    $('btn-toggle-custom-drug').addEventListener('click', function () {
      $('custom-drug-form').classList.toggle('hidden');
    });
    $('btn-cancel-custom-drug').addEventListener('click', function () {
      $('custom-drug-form').classList.add('hidden');
    });
    $('cd-type').addEventListener('change', function (e) {
      $('cd-dose').placeholder = e.target.value === 'infusion' ? 'e.g. mcg/kg/min' : 'e.g. 50 mg IV';
    });
    $('custom-drug-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('cd-name').value.trim();
      var type = $('cd-type').value;
      var dose = $('cd-dose').value.trim();
      if (!name || !dose) return;

      var eff = {
        hr: Number($('cd-hr').value) || 0,
        sbp: Number($('cd-sbp').value) || 0,
        dbp: Math.round((Number($('cd-sbp').value) || 0) * 0.55),
        raw: Number($('cd-raw').value) || 0,
        crs: Number($('cd-crs').value) || 0,
        drive: Number($('cd-drive').value) || 0,
        hco3: Number($('cd-hco3').value) || 0,
        lactate: Number($('cd-lac').value) || 0,
        shunt: Number($('cd-shunt').value) || 0
      };

      var id = 'custom_' + Date.now();
      var drugObj = {
        id: id,
        name: name,
        type: type,
        dose: dose,
        unit: dose,
        min: 0,
        max: 10,
        step: 1,
        tauSec: 3.5,
        durationSec: Number($('cd-duration').value) || 120,
        desc: 'Custom ICU ' + type,
        effects: eff,
        effectsAtMax: eff
      };

      state.customDrugs.push(drugObj);
      if (type === 'infusion') {
        state.infusionDoses[id] = 0;
        state.infusionEffect[id] = 0;
      }
      $('custom-drug-form').reset();
      $('custom-drug-form').classList.add('hidden');
      renderCustomDrugsList();
      renderInfusions();
      renderBoluses();
      addLog('Added Custom Drug: ' + name + ' (' + type + ')');
      showToast('Custom drug "' + name + '" added');
      E.SyncManager.broadcastState(state, true);
    });

    // Monitor Tab: IBP Damping, Scale, Capno Shape & Direct Overrides
    $('sel-ibp-damping').addEventListener('change', function (e) {
      state.targetPatient.ibpDamping = e.target.value;
      state.patient.ibpDamping = e.target.value;
      addLog('IBP waveform -> ' + e.target.value);
      E.SyncManager.broadcastState(state, true);
    });
    $('sel-ibp-scale').addEventListener('change', function (e) {
      state.ibpScale = Number(e.target.value);
      E.SyncManager.broadcastState(state, true);
    });
    $('sel-capno-shape').addEventListener('change', function (e) {
      state.targetPatient.capnoShape = e.target.value;
      state.patient.capnoShape = e.target.value;
      E.SyncManager.broadcastState(state, true);
    });

    function bindOverride(rngId, lblId, manKey, baseKey, suffix) {
      $(rngId).addEventListener('input', function (e) {
        var v = parseFloat(e.target.value);
        $(lblId).textContent = (manKey === 'temp' ? v.toFixed(1) : Math.round(v)) + suffix;
        if (manKey === 'spo2' || manKey === 'etco2') {
          if (state.coupled) {
            // Snapshot ALL current live vitals before switching to Manual Mon so nothing jumps
            state.manual = {
              hr: state.live.hr, spo2: state.live.spo2, sbp: state.live.sbp, dbp: state.live.dbp,
              etco2: state.live.etco2, rr: state.live.rr, cvp: state.live.cvp, temp: state.live.temp
            };
            state.coupled = false;
            updateCoupledButtonUI();
          }
          state.manual[manKey] = v;
        } else {
          state.manual[manKey] = v;
          if (baseKey) {
            if (manKey === 'temp') {
              state.targetPatient.temp = v;
              if (state.trendDurationSec === 0) state.patient.temp = v;
            } else {
              // Adjust baseline by delta so active drug/PEEP offsets are preserved without double-counting
              var activeOffset = Number(state.live[manKey] || 0) - Number(state.targetPatient[baseKey] || 0);
              var newBase = Math.max(0, v - activeOffset);
              state.targetPatient[baseKey] = newBase;
              if (state.trendDurationSec === 0) state.patient[baseKey] = newBase;
            }
          }
        }
        E.SyncManager.broadcastState(state, false);
      });
    }
    bindOverride('rng-ov-hr', 'lbl-ov-hr', 'hr', 'baseHr', ' bpm');
    bindOverride('rng-ov-spo2', 'lbl-ov-spo2', 'spo2', null, '%');
    bindOverride('rng-ov-sbp', 'lbl-ov-sbp', 'sbp', 'baseSbp', ' mmHg');
    bindOverride('rng-ov-dbp', 'lbl-ov-dbp', 'dbp', 'baseDbp', ' mmHg');
    bindOverride('rng-ov-etco2', 'lbl-ov-etco2', 'etco2', null, ' mmHg');
    bindOverride('rng-ov-cvp', 'lbl-ov-cvp', 'cvp', 'baseCvp', ' mmHg');
    bindOverride('rng-ov-temp', 'lbl-ov-temp', 'temp', 'temp', '°C');

    // Snapshots
    $('btn-save-snapshot').addEventListener('click', function () {
      var label = state.scenarioName + ' · ' + formatClock();
      snapshots.unshift({ label: label, data: JSON.parse(JSON.stringify(state)) });
      renderSnapshots();
      showToast('Snapshot saved');
    });

    // Debrief Log Actions
    $('btn-add-note').addEventListener('click', function () {
      var inp = $('debrief-note-input');
      var txt = inp.value.trim();
      if (!txt) return;
      addLog('NOTE: ' + txt);
      inp.value = '';
    });
    $('btn-clear-log').addEventListener('click', function () {
      debriefLog = [];
      renderDebriefLog();
    });
    $('btn-export-log').addEventListener('click', function () {
      var lines = ['ENESTHESIA ICU SIMULATION — DEBRIEF LOG', 'Session: ' + E.SyncManager.getSessionCode(), 'Exported: ' + new Date().toLocaleString(), '----------------------------------------'];
      debriefLog.slice().reverse().forEach(function (e) { lines.push('[' + e.time + '] ' + e.text); });
      var blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'enesthesia_debrief_' + E.SyncManager.getSessionCode() + '.txt';
      a.click();
    });

    // Popout & QR Sync Modal
    $('btn-popout-monitor').addEventListener('click', function () {
      var url = E.SyncManager.buildShareUrl(currentViewMode, 'local');
      window.open(url, '_blank');
    });

    function openQrModal() {
      refreshQrModal();
      $('qr-modal').classList.remove('hidden');
    }
    $('btn-open-qr').addEventListener('click', openQrModal);
    $('btn-faculty-qr').addEventListener('click', openQrModal);

    document.querySelectorAll('.engine-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var eng = btn.dataset.engine;
        E.SyncManager.connect({
          code: E.SyncManager.getSessionCode(),
          isFaculty: isFaculty,
          engine: eng,
          getState: function () { return state; },
          onRemoteState: applyRemotePayload,
          onLearnerAction: function (action) { if (E.ClinicalSuite) E.ClinicalSuite.onLearnerAction(action); },
          onStatus: function (text, dotClass) {
            $('sync-status-text').textContent = text;
            $('sync-status-dot').className = 'dot ' + (dotClass || 'dot-green');
            $('qr-sync-status').textContent = text;
          }
        });
        refreshQrModal();
      });
    });

    document.querySelectorAll('#qr-view-picker .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        qrTargetView = btn.dataset.qrview;
        refreshQrModal();
      });
    });

    $('btn-copy-share-url').addEventListener('click', function () {
      copyText($('qr-share-url').value);
    });

    var vpResizeTimer = null;
    function handleViewportChange() {
      syncViewportHeight();
      applyPaneWidths();
      clearTimeout(vpResizeTimer);
      vpResizeTimer = setTimeout(function () {
        E.WaveformManager.resizeAll();
      }, 60);
    }
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', function () {
      setTimeout(handleViewportChange, 150);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleViewportChange);
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && isWorkspaceOpen) {
        if (isFaculty) E.SyncManager.broadcastState(state, true);
        else E.SyncManager.requestLatestState();
      }
    });
    window.addEventListener('pagehide', function () {
      E.SyncManager.disconnect();
    });
  }

  // ------------------------------------------------------------------------
  // BOOTSTRAP
  // ------------------------------------------------------------------------
  E.AppBridge = {
    getState: function () { return state; },
    isFaculty: function () { return isFaculty; },
    applyViewMode: applyViewMode,
    buildVentControls: buildVentControls,
    applyModuleVisibility: applyModuleVisibility,
    applyPatientAge: applyPatientAge,
    loadScenarioObj: loadScenario,
    syncInputs: syncFacultyInputsFromState,
    paintTelemetry: function () { paintTelemetry(Date.now()); },
    addLog: addLog,
    showToast: showToast,
    resetEntireCase: function () {
      var curSc = E.SCENARIOS.find(function (x) { return x.id === state.scenarioId; }) || E.SCENARIOS[0];
      loadScenario(curSc);
      showToast('Case reset: vitals, meds, tests & fluids cleared');
    },
    broadcast: function (force) { E.SyncManager.broadcastState(state, !!force); }
  };

  document.addEventListener('DOMContentLoaded', function () {
    syncViewportHeight();
    if (E.createDefaultClinicalState) {
      state.clinical = E.createDefaultClinicalState(state.scenarioId);
    }
    if (E.ClinicalSuite) E.ClinicalSuite.init();
    if (E.TelemetryStats) E.TelemetryStats.init();
    E.WaveformManager.initLobby();
    initRowResizers();
    initColResizers();
    bindEvents();

    var params = new URLSearchParams(window.location.search);
    var code = params.get('session');
    if (code) {
      enterWorkspace({
        code: code,
        isFaculty: params.get('faculty') === '1',
        view: params.get('view') || 'split',
        syncEngine: params.get('sync') || 'webrtc'
      });
    }

    rafId = requestAnimationFrame(loop);
  });
})(window.Enesthesia);
