/* ==========================================================================
   Enesthesia Clinical Simulation Suite v5.1 — Profile-Aware Clinical Modules
   - Strict Profile Separation: Standard, ICU, Anaesthesia OT, Paediatric, Maternity
   - OT Anaesthesia Workstation Live Vaporizer & Gas Control Deck
   - Live 60 FPS Sweeping 12-Lead ECG (+ Freeze & PNG Export), Live CTG, Defib & AED
   - EPR + Live NEWS2 / PEWS / MEOWS, Profile-Specific MAR & Fluid Balance
   - Investigations & Live Animated Imaging (Live CXR, Lung POCUS B+M, Cardiac Echo/IVC)
   - Multi-Stage Custom Scenario Builder, Clean Case Reset & Debrief Bookmarks
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  var CUSTOM_SCENARIOS_LS_KEY = 'enesthesia_custom_scenarios_v4';

  function defaultMarForProfile(profileId) {
    if (profileId === 'maternity') {
      return [
        { id: 'mar_1', drug: 'Labetalol IV', dose: '20 mg IV', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'labetalol_bolus' },
        { id: 'mar_2', drug: 'Magnesium Sulphate Load', dose: '4 g IV', route: 'IV', freq: 'STAT', status: 'scheduled', time: '--:--', linkedBolus: 'mgso4_bolus' },
        { id: 'mar_3', drug: 'Tranexamic Acid', dose: '1 g IV', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'txa_bolus' },
        { id: 'mar_4', drug: 'Phenylephrine', dose: '100 mcg IV', route: 'IV', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'phenyl_bolus' },
        { id: 'mar_5', drug: 'Balanced Crystalloid', dose: '500 mL IV', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'fluid' }
      ];
    }
    if (profileId === 'anaesthesia') {
      return [
        { id: 'mar_1', drug: 'Propofol Induction', dose: '100 mg IV', route: 'IV', freq: 'STAT', status: 'scheduled', time: '--:--', linkedBolus: 'propofol_bolus' },
        { id: 'mar_2', drug: 'Rocuronium', dose: '50 mg IV', route: 'IV', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'rocuronium' },
        { id: 'mar_3', drug: 'Neostigmine + Glyco', dose: '2.5 / 0.5 mg', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'neostigmine' },
        { id: 'mar_3b', drug: 'Sugammadex Reversal', dose: '200 mg IV', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'sugammadex' },
        { id: 'mar_4', drug: 'Phenylephrine', dose: '100 mcg IV', route: 'IV', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'phenyl_bolus' },
        { id: 'mar_5', drug: 'Ephedrine', dose: '6 mg IV', route: 'IV', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'ephedrine' },
        { id: 'mar_6', drug: 'Dantrolene (MH Rescue)', dose: '2.5 mg/kg IV', route: 'IV', freq: 'STAT', status: 'scheduled', time: '--:--', linkedBolus: 'dantrolene' }
      ];
    }
    return [
      { id: 'mar_1', drug: 'Paracetamol', dose: '1 g IV', route: 'IV', freq: 'Q6H', status: 'scheduled', time: '--:--', linkedBolus: null },
      { id: 'mar_2', drug: 'Salbutamol Neb', dose: '5 mg Neb', route: 'NEB', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'salbutamol' },
      { id: 'mar_3', drug: 'Balanced Crystalloid', dose: '500 mL IV', route: 'IV', freq: 'STAT/PRN', status: 'scheduled', time: '--:--', linkedBolus: 'fluid' },
      { id: 'mar_4', drug: 'Furosemide', dose: '40 mg IV', route: 'IV', freq: 'PRN', status: 'scheduled', time: '--:--', linkedBolus: 'furosemide' },
      { id: 'mar_5', drug: 'Ceftriaxone', dose: '2 g IV', route: 'IV', freq: 'Q24H', status: 'scheduled', time: '--:--', linkedBolus: null }
    ];
  }

  // Runtime local UI state
  var activeModal = null;
  var activeEprTab = 'summary';
  var activeMarTab = 'mar';
  var ctgHistory = [];
  var ctgLastSampleMs = 0;

  var ecg12 = {
    frozen: false, colX: 0, rhythmX: 0,
    prevLeadY: {}, prevRhythmY: null, gridCanvas: null,
    width: 0, height: 440, dpr: 1, phase: 0, afibJitter: 1.0, lastHeaderMs: 0
  };

  var expandedImagingKind = null;
  var expandedImagingTitle = '';
  var mModeScroll = 0;

  var defib = {
    mode: 'manual', energy: 200, sync: false,
    charged: false, charging: false, chargeTimer: null, aedTimer: null,
    aedStatus: 'Connect pads and press Analyze', aedShockAdvised: false,
    traceX: 0, prevY: null, phase: 0
  };

  var stageRunner = { active: false, scenarioId: null, startMs: 0, firedIndices: {} };
  var builderDraftStages = [];

  function $(id) { return document.getElementById(id); }
  function bridge() { return E.AppBridge || null; }
  function getState() { var b = bridge(); return b ? b.getState() : null; }
  function isFaculty() { var b = bridge(); return b ? b.isFaculty() : true; }

  function fmtTime(d) {
    var date = d || new Date();
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(function (n) { return String(n).padStart(2, '0'); })
      .join(':');
  }

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function defaultFluidsForAge(ageYears) {
    var t = fmtTime().slice(0, 5);
    if (ageYears < 1.5) {
      return [
        { id: 'fl_1', time: t, dir: 'in', type: 'IV Maintenance (D5 0.45% NS)', ml: 45 },
        { id: 'fl_2', time: t, dir: 'out', type: 'Urine Output', ml: 30 }
      ];
    }
    if (ageYears < 13) {
      return [
        { id: 'fl_1', time: t, dir: 'in', type: 'IV Crystalloid', ml: 220 },
        { id: 'fl_2', time: t, dir: 'out', type: 'Urine Output', ml: 150 }
      ];
    }
    return [
      { id: 'fl_1', time: t, dir: 'in', type: 'IV Crystalloid', ml: 500 },
      { id: 'fl_2', time: t, dir: 'out', type: 'Urine Output', ml: 320 }
    ];
  }

  // ------------------------------------------------------------------------
  // DEFAULT CLINICAL STATE INITIALIZER & CLEAN CASE RESET
  // ------------------------------------------------------------------------
  E.createDefaultClinicalState = function (scenarioId, ageYears, keepOpts) {
    var sc = E.SCENARIOS.find(function (x) { return x.id === scenarioId; }) || E.SCENARIOS[0];
    var keep = keepOpts || {};
    var profId = keep.profile || sc.profile || 'critical';
    var aY = ageYears !== undefined ? ageYears : (sc.defaultAge !== undefined ? sc.defaultAge : 45);
    var eprDef = sc.epr || {
      name: profId === 'maternity' ? 'Mrs. Priya Devi' : 'R. Sharma',
      mrn: 'EN-2041',
      dx: sc.dx || sc.name || 'Clinical Simulation Case',
      allergies: 'NKDA',
      pmh: 'No significant past medical history.'
    };
    var sex = profId === 'maternity' ? 'Female' : (sc.sex || 'Male');
    var gest = profId === 'maternity' ? (sc.gestation || '38w GA') : '';

    var anDef = sc.anaesthesia || { agent: 'Sevoflurane', dialAA: 2.0, etAA: 1.9, n2o: 0, fgf: 2.0 };
    var ctgDef = sc.ctg || { baseline: 138, variability: 'moderate', accelerations: true, decelType: 'none', contractionsPer10: 3 };

    return {
      profile: profId,
      anaesthesia: {
        agent: anDef.agent || 'Sevoflurane',
        dialAA: Number(anDef.dialAA !== undefined ? anDef.dialAA : 2.0),
        fiAA: Number(anDef.dialAA !== undefined ? anDef.dialAA : 2.0),
        etAA: Number(anDef.etAA !== undefined ? anDef.etAA : 1.9),
        n2o: Number(anDef.n2o || 0),
        fgf: Number(anDef.fgf || 2.0),
        mac: 0.95,
        bis: 46,
        tof: 4,
        desSurge: 0
      },
      ecg12Pathology: 'auto',
      ctg: {
        baseline: Number(ctgDef.baseline || 138),
        variability: ctgDef.variability || 'moderate',
        accelerations: ctgDef.accelerations !== false,
        decelType: ctgDef.decelType || 'none',
        contractionsPer10: Number(ctgDef.contractionsPer10 || 3),
        liveFhr: Number(ctgDef.baseline || 138),
        liveToco: 12
      },
      defibRefractory: false,
      epr: {
        name: eprDef.name,
        mrn: eprDef.mrn,
        sex: sex,
        gestation: gest,
        dx: keep.customDx || eprDef.dx,
        allergies: eprDef.allergies || 'NKDA',
        pmh: eprDef.pmh || '',
        codeStatus: 'Full Resuscitation',
        consciousness: 'A',
        observations: [],
        notes: [
          { time: fmtTime().slice(0, 5), author: 'Admission', text: 'Case started: ' + (keep.customDx || eprDef.dx) + '. Baseline monitoring initiated.' }
        ]
      },
      mar: defaultMarForProfile(profId),
      fluids: defaultFluidsForAge(aY),
      investigations: [],
      autoReleaseLabs: !!keep.autoReleaseLabs,
      bookmarks: []
    };
  };

  function ensureClinical(state) {
    if (!state.clinical) {
      state.clinical = E.createDefaultClinicalState(state.scenarioId, state.patientAgeYears);
    }
    return state.clinical;
  }

  function resetAllClinicalDataForScenario(sc) {
    var st = getState();
    if (!st) return;
    var oldC = st.clinical || {};
    var profId = sc.profile || oldC.profile || 'critical';
    var scAge = sc.defaultAge !== undefined ? sc.defaultAge : (st.patientAgeYears || 45);
    st.patientSex = profId === 'maternity' ? 'Female' : (sc.sex || 'Male');
    st.patientGestation = profId === 'maternity' ? (sc.gestation || '38w GA') : '';

    st.clinical = E.createDefaultClinicalState(sc.id, scAge, {
      profile: profId,
      autoReleaseLabs: !!oldC.autoReleaseLabs,
      customDx: sc.dx || ''
    });

    ctgHistory = [];
    resetLive12LeadBuffer();
    applyProfileChrome(profId);
    syncOtGasPanelInputs(st);
    refreshOpenModals(st);
  }

  function refreshOpenModals(state) {
    if (!state) return;
    paintClinicalHud(state);
    if (activeModal === 'inv-modal') renderInvestigationsModal();
    else if (activeModal === 'mar-modal') renderMarFluidModal();
    else if (activeModal === 'epr-modal') renderEprModal(true);
    else if (activeModal === 'ctg-modal') syncCtgInputs();
    else if (activeModal === 'ecg12-modal') {
      if ($('sel-ecg12-path')) $('sel-ecg12-path').value = ensureClinical(state).ecg12Pathology || 'auto';
    }
  }

  // ------------------------------------------------------------------------
  // 1. LIVE EARLY WARNING SCORE (NEWS2 / PEWS / MEOWS)
  // ------------------------------------------------------------------------
  function computeEWS(state) {
    var L = state.live;
    var c = ensureClinical(state);
    var prof = E.MONITOR_PROFILES[c.profile] || E.MONITOR_PROFILES.critical;
    var scheme = prof.ews || 'NEWS2';
    var rr = L.rrTot || 0;
    var spo2 = L.spo2 || 0;
    var sbp = L.sbp || 0;
    var dbp = L.dbp || 0;
    var hr = L.hr || 0;
    var temp = L.temp || 36.8;
    var avpu = (c.epr && c.epr.consciousness) ? c.epr.consciousness : 'A';
    var onO2 = (L.effFio2 || 21) > 21;

    var parts = [];
    var total = 0;
    var maxSingle = 0;

    function addScore(label, reading, pts) {
      parts.push({ label: label, reading: reading, pts: pts });
      total += pts;
      if (pts > maxSingle) maxSingle = pts;
    }

    if (scheme === 'PEWS') {
      var am = E.getAgeModel(state.patientAgeYears !== undefined ? state.patientAgeYears : 6);
      var hrPts = (hr === 0 || hr < am.limits.hrCritLow || hr > am.limits.hrCritHigh) ? 3 : ((hr < am.limits.hrLow || hr > am.limits.hrHigh) ? 2 : 0);
      var rrPts = (rr === 0 || rr > am.rr * 1.6 || rr < am.rr * 0.55) ? 3 : (rr > am.rr * 1.25 ? 2 : 0);
      var spo2Pts = spo2 < 90 ? 3 : (spo2 < 94 ? 2 : (onO2 ? 1 : 0));
      var bpPts = sbp < am.sbp * 0.75 ? 3 : (sbp < am.sbp * 0.85 ? 2 : 0);
      var avpuPts = avpu === 'A' ? 0 : (avpu === 'C' ? 1 : 3);
      addScore('Heart Rate', hr + ' bpm', hrPts);
      addScore('Resp Rate', rr + '/m', rrPts);
      addScore('SpO₂ / O₂', spo2 + '%' + (onO2 ? ' O₂' : ''), spo2Pts);
      addScore('Systolic BP', sbp + ' mmHg', bpPts);
      addScore('Neuro (ACVPU)', avpu, avpuPts);
    } else if (scheme === 'MEOWS') {
      // Obstetric MEOWS triggers: SBP >=160 or <90, DBP >=100, HR >=120 or <50, RR >=25 or <10, SpO2 <95%, Temp >=38 or <36
      var mRr = (rr <= 9 || rr >= 25) ? 3 : (rr >= 21 ? 2 : 0);
      var mSp = spo2 < 92 ? 3 : (spo2 < 95 ? 2 : 0);
      var mSbp = (sbp <= 90 || sbp >= 160) ? 3 : (sbp >= 140 || sbp <= 100 ? 2 : 0);
      var mDbp = dbp >= 100 ? 3 : (dbp >= 90 ? 2 : 0);
      var mHr = (hr <= 45 || hr >= 120) ? 3 : (hr >= 100 ? 2 : 0);
      var mTmp = (temp >= 38.0 || temp < 36.0) ? 2 : 0;
      var mCon = avpu === 'A' ? 0 : 3;
      addScore('Resp Rate', rr + '/m', mRr);
      addScore('SpO₂', spo2 + '%', mSp);
      addScore('Systolic BP', sbp + ' mmHg', mSbp);
      addScore('Diastolic BP', dbp + ' mmHg', mDbp);
      addScore('Heart Rate', hr + ' bpm', mHr);
      addScore('Temp', temp.toFixed(1) + '°C', mTmp);
      addScore('ACVPU', avpu, mCon);
    } else {
      var rrP = (rr <= 8 || rr >= 25) ? 3 : (rr >= 21 ? 2 : (rr <= 11 ? 1 : 0));
      var spP = spo2 <= 91 ? 3 : (spo2 <= 93 ? 2 : (spo2 <= 95 ? 1 : 0));
      var o2P = onO2 ? 2 : 0;
      var sbpP = (sbp <= 90 || sbp >= 220) ? 3 : (sbp <= 100 ? 2 : (sbp <= 110 ? 1 : 0));
      var hrP = (hr <= 40 || hr >= 131) ? 3 : (hr >= 111 ? 2 : ((hr <= 50 || hr >= 91) ? 1 : 0));
      var conP = avpu === 'A' ? 0 : 3;
      var tmpP = temp <= 35.0 ? 3 : (temp >= 39.1 ? 2 : ((temp <= 36.0 || temp >= 38.1) ? 1 : 0));
      addScore('Resp Rate', rr + '/m', rrP);
      addScore('SpO₂', spo2 + '%', spP);
      addScore('Air / O₂', onO2 ? ('FiO₂ ' + L.effFio2 + '%') : 'Room Air', o2P);
      addScore('Systolic BP', sbp + ' mmHg', sbpP);
      addScore('Heart Rate', hr + ' bpm', hrP);
      addScore('ACVPU', avpu, conP);
      addScore('Temp', temp.toFixed(1) + '°C', tmpP);
    }

    var risk = 'LOW';
    var cls = 'ews-low';
    if (total >= 7) { risk = 'HIGH'; cls = 'ews-high'; }
    else if (total >= 5 || maxSingle >= 3) { risk = 'MEDIUM'; cls = 'ews-med'; }

    return { scheme: scheme, total: total, risk: risk, cls: cls, parts: parts };
  }

  // ------------------------------------------------------------------------
  // 2. STRICT PROFILE SWITCHING, CHROME ADAPTATION & OT WORKSTATION GAS DECK
  // ------------------------------------------------------------------------
  function applyProfileChrome(profileId) {
    var prof = E.MONITOR_PROFILES[profileId] || E.MONITOR_PROFILES.critical;

    // Show CTG button strictly in Maternity profile
    if ($('btn-tool-ctg')) $('btn-tool-ctg').classList.toggle('hidden', !prof.showCtg);

    // Show OT Vaporizer & Fresh Gas Panel strictly in Anaesthesia OT profile
    if ($('ot-gas-panel')) $('ot-gas-panel').classList.toggle('hidden', !prof.showOtGas);

    // Rebrand Workstation/Ventilator Header per profile
    var vt = $('vent-pane-title');
    if (vt) {
      if (profileId === 'anaesthesia') vt.textContent = 'GE AVANCE CS2 · OT WORKSTATION';
      else if (profileId === 'paediatric') vt.textContent = 'PAEDIATRIC ICU VENTILATOR';
      else vt.textContent = 'ICU VENTILATOR';
    }

    // Rebrand O2 boost button to O2 Flush in OT
    var o2Btn = $('btn-o2-boost');
    if (o2Btn && !o2Btn.classList.contains('active')) {
      o2Btn.textContent = profileId === 'anaesthesia' ? 'O₂ Flush' : '100% O₂';
    }

    // Hide Ventilator view switch tabs in Standard Ward / Maternity to keep UI super clean
    var vmSwitch = $('view-mode-switch');
    if (vmSwitch) {
      vmSwitch.classList.toggle('hidden', !prof.showVentToggle);
    }

    // Rebrand Faculty Scenarios & Drugs headings cleanly
    if ($('lbl-scenarios-heading')) {
      $('lbl-scenarios-heading').textContent = prof.shortLabel + ' Scenarios';
    }

    syncProfileSelectors(prof.id);
  }

  function applyMonitorProfile(profileId, silent, keepView) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var prof = E.MONITOR_PROFILES[profileId] || E.MONITOR_PROFILES.critical;
    var c = ensureClinical(state);
    c.profile = prof.id;

    state.modules = Object.assign({}, prof.modules);
    applyProfileChrome(prof.id);
    if (!keepView) b.applyViewMode(prof.view);
    b.applyModuleVisibility();

    // Ensure the active scenario strictly belongs to this profile!
    var curSc = E.SCENARIOS.find(function (x) { return x.id === state.scenarioId; });
    if (!curSc || curSc.profile !== prof.id) {
      var firstMatch = E.SCENARIOS.find(function (x) { return x.profile === prof.id; }) || E.SCENARIOS[0];
      b.loadScenarioObj(firstMatch, true);
    } else {
      b.syncInputs();
      syncOtGasPanelInputs(state);
      paintSpecialtyStrips(state);
    }

    if (!silent) {
      b.addLog('Switched Profile -> ' + prof.label);
      b.showToast('Profile: ' + prof.label);
      b.broadcast(true);
    }
  }

  function syncProfileSelectors(profileId) {
    var sel = $('ws-profile-select');
    if (sel) sel.value = profileId;
    document.querySelectorAll('.profile-pill').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.profile === profileId);
    });
  }

  function syncOtGasPanelInputs(state) {
    if (!state) return;
    var c = ensureClinical(state);
    var an = c.anaesthesia;
    var ag = (E.VOLATILE_AGENTS && E.VOLATILE_AGENTS[an.agent]) ? E.VOLATILE_AGENTS[an.agent] : E.VOLATILE_AGENTS.Sevoflurane;
    var fac = isFaculty();

    document.querySelectorAll('#ot-agent-pills .ot-ag-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.agent === an.agent);
      btn.disabled = !fac;
    });

    var rngDial = $('rng-ot-dial');
    if (rngDial) {
      rngDial.max = String(ag.maxDial || 8);
      rngDial.step = String(ag.step || 0.2);
      rngDial.value = String(an.dialAA || 0);
      rngDial.disabled = !fac || ag.id === 'Off';
    }
    var rngFgf = $('rng-ot-fgf');
    if (rngFgf) {
      rngFgf.value = String(an.fgf !== undefined ? an.fgf : 2.0);
      rngFgf.disabled = !fac;
    }
    var rngN2o = $('rng-ot-n2o');
    if (rngN2o) {
      rngN2o.value = String(an.n2o || 0);
      rngN2o.disabled = !fac;
    }

    if ($('lbl-ot-dial')) $('lbl-ot-dial').textContent = ag.id === 'Off' ? 'OFF' : (Number(an.dialAA || 0).toFixed(1) + '%');
    if ($('lbl-ot-fgf')) $('lbl-ot-fgf').textContent = Number(an.fgf !== undefined ? an.fgf : 2.0).toFixed(1) + ' L/m';
    if ($('lbl-ot-n2o')) $('lbl-ot-n2o').textContent = Math.round(an.n2o || 0) + '%';
  }

  function paintSpecialtyStrips(state) {
    var c = ensureClinical(state);
    var anStrip = $('anaesthesia-strip');
    var matStrip = $('maternity-strip');

    if (anStrip) {
      var showAn = c.profile === 'anaesthesia';
      anStrip.classList.toggle('hidden', !showAn);
      if (showAn) {
        var an = c.anaesthesia;
        var ag = (E.VOLATILE_AGENTS && E.VOLATILE_AGENTS[an.agent]) ? E.VOLATILE_AGENTS[an.agent] : E.VOLATILE_AGENTS.Sevoflurane;
        $('an-agent-lbl').textContent = ag.short;
        $('an-fiaa-val').textContent = ag.id === 'Off' ? '0.0%' : Number(an.fiAA || 0).toFixed(1) + '%';
        $('an-etaa-val').textContent = ag.id === 'Off' ? '0.0%' : Number(an.etAA || 0).toFixed(1) + '%';
        $('an-mac-val').textContent = Number(an.mac || 0).toFixed(2);
        $('an-n2o-val').textContent = Math.round(an.n2o || 0) + '%';
        $('an-bis-val').textContent = Math.round(an.bis || 97);
        $('an-tof-val').textContent = Math.round(an.tof !== undefined ? an.tof : 4) + '/4';

        // Also update live telemetry inside OT Workstation Gas Panel
        if ($('ot-live-et')) $('ot-live-et').textContent = ag.short + ' ' + Number(an.etAA || 0).toFixed(1) + '%';
        if ($('ot-live-mac')) $('ot-live-mac').textContent = 'MAC ' + Number(an.mac || 0).toFixed(2);
        if ($('ot-live-bis')) $('ot-live-bis').textContent = 'BIS ' + Math.round(an.bis || 97);
        if ($('ot-live-tof')) $('ot-live-tof').textContent = 'TOF ' + Math.round(an.tof !== undefined ? an.tof : 4) + '/4';
      }
    }

    if (matStrip) {
      var showMat = c.profile === 'maternity';
      matStrip.classList.toggle('hidden', !showMat);
      if (showMat) {
        var ctg = c.ctg;
        $('mat-fhr-val').textContent = Math.round(ctg.liveFhr) + ' bpm';
        $('mat-toco-val').textContent = Math.round(ctg.liveToco) + ' mmHg';
        $('mat-ctg-class').textContent = classifyCTG(ctg).label;
      }
    }
  }

  function classifyCTG(ctg) {
    var base = Number(ctg.baseline) || 138;
    var path = base < 100 || base > 180 || ctg.variability === 'absent' || ctg.decelType === 'late' || ctg.decelType === 'prolonged';
    var susp = !path && (base < 110 || base > 160 || ctg.variability === 'minimal' || ctg.decelType === 'variable');
    if (path) return { label: 'PATHOLOGICAL', cls: 'ctg-pathological' };
    if (susp) return { label: 'SUSPICIOUS', cls: 'ctg-suspicious' };
    return { label: 'NORMAL (REASSURING)', cls: 'ctg-normal' };
  }

  function stepCTG(state, nowMs) {
    var c = ensureClinical(state);
    if (c.profile !== 'maternity' && activeModal !== 'ctg-modal') return;
    var ctg = c.ctg;
    if (nowMs - ctgLastSampleMs < 250) return;
    ctgLastSampleMs = nowMs;

    var tSec = nowMs / 1000;
    var periodSec = Math.max(30, 600 / Math.max(1, Number(ctg.contractionsPer10) || 3));
    var cyc = (tSec % periodSec) / periodSec;

    var contr = 0;
    if (cyc > 0.25 && cyc < 0.65) {
      var u = (cyc - 0.45) / 0.11;
      contr = 62 * Math.exp(-0.5 * u * u);
    }
    var toco = Math.max(5, Math.min(100, 12 + contr + Math.sin(tSec * 0.7) * 1.5));

    var varAmp = ctg.variability === 'absent' ? 0.6 : (ctg.variability === 'minimal' ? 3.5 : (ctg.variability === 'marked' ? 18 : 9.5));
    var noise = (Math.sin(tSec * 1.9) * 0.55 + Math.sin(tSec * 3.7) * 0.45) * varAmp;

    var accel = 0;
    if (ctg.accelerations && cyc > 0.75 && cyc < 0.90) {
      var au = (cyc - 0.825) / 0.04;
      accel = 18 * Math.exp(-0.5 * au * au);
    }

    var decel = 0;
    if (ctg.decelType === 'early') decel = -0.35 * contr;
    else if (ctg.decelType === 'late' && cyc > 0.42 && cyc < 0.82) {
      var lu = (cyc - 0.60) / 0.10;
      decel = -34 * Math.exp(-0.5 * lu * lu);
    } else if (ctg.decelType === 'variable' && cyc > 0.30 && cyc < 0.52) {
      var vu = (cyc - 0.41) / 0.032;
      decel = -48 * Math.exp(-0.5 * vu * vu);
    } else if (ctg.decelType === 'prolonged') {
      decel = -42 * (0.65 + 0.35 * Math.sin(tSec * 0.15));
    }

    var matHypox = Math.max(0, 90 - (state.live.spo2 || 98)) * 2.2;
    var matHypotension = Math.max(0, 86 - (state.live.sbp || 115)) * 0.8;
    var fhr = Math.max(55, Math.min(205, Number(ctg.baseline) + noise + accel + decel - matHypox - matHypotension));

    ctg.liveFhr = fhr;
    ctg.liveToco = toco;
    ctgHistory.push({ fhr: fhr, toco: toco });
    if (ctgHistory.length > 260) ctgHistory.shift();

    if (activeModal === 'ctg-modal') {
      drawCTGCanvas(ctg);
    }
  }

  function drawCTGCanvas(ctg) {
    var cv = $('canvas-ctg');
    if (!cv) return;
    var r = cv.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.floor(r.width * dpr) || cv.height !== Math.floor(r.height * dpr)) {
      cv.width = Math.floor(r.width * dpr);
      cv.height = Math.floor(r.height * dpr);
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var w = r.width, h = r.height;
    ctx.clearRect(0, 0, w, h);

    var topH = h * 0.64;
    var botTop = topH + 14;
    var botH = h - botTop - 10;

    var fhrY = function (v) { return topH - ((Math.max(50, Math.min(210, v)) - 50) / 160) * (topH - 14); };
    var y160 = fhrY(160), y110 = fhrY(110);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.08)';
    ctx.fillRect(0, y160, w, y110 - y160);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    [60, 80, 110, 140, 160, 180, 200].forEach(function (val) {
      var y = fhrY(val);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.fillText(String(val), 4, y - 2);
    });

    ctx.strokeStyle = '#243656';
    ctx.beginPath(); ctx.moveTo(0, botTop - 4); ctx.lineTo(w, botTop - 4); ctx.stroke();

    var tocoY = function (v) { return botTop + botH - (Math.max(0, Math.min(100, v)) / 100) * botH; };
    [0, 50, 100].forEach(function (val) {
      var y = tocoY(val);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.fillText(String(val), 4, y - 2);
    });

    if (ctgHistory.length > 1) {
      var stepX = (w - 30) / 260;
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctgHistory.forEach(function (pt, i) {
        var x = 28 + i * stepX;
        var y = fhrY(pt.fhr);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctgHistory.forEach(function (pt, i) {
        var x = 28 + i * stepX;
        var y = tocoY(pt.toco);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    var badge = $('ctg-classification-badge');
    if (badge) {
      var cl = classifyCTG(ctg);
      badge.textContent = cl.label + ' · FHR ' + Math.round(ctg.liveFhr);
      badge.className = 'ctg-status-pill ' + cl.cls;
    }
  }

  // ------------------------------------------------------------------------
  // 3. LIVE 60 FPS SWEEPING 12-LEAD ECG RENDERER (25 mm/s Clinical Paper)
  // ------------------------------------------------------------------------
  function gauss(x, m, s, a) {
    var d = (x - m) / s;
    return a * Math.exp(-0.5 * d * d);
  }

  var ECG12_LAYOUT = [
    ['I', 'aVR', 'V1', 'V4'],
    ['II', 'aVL', 'V2', 'V5'],
    ['III', 'aVF', 'V3', 'V6']
  ];

  function sample12LeadBeat(p, leadName, rhythm, pathology, tSec) {
    if (rhythm === 'ASYSTOLE') return 0.02 * Math.sin(tSec * 2.1);
    if (rhythm === 'VF') {
      var shift = leadName.charCodeAt(0) * 0.7 + (leadName.charCodeAt(1) || 0) * 0.3;
      return 0.42 * Math.sin(tSec * 27 + shift) + 0.25 * Math.cos(tSec * 41 + shift);
    }

    var axis = {
      I:   { r: 0.75, q: 0.08, s: 0.12, t: 0.22, p: 0.12, stAnt: 0,    stInf: -0.08 },
      II:  { r: 1.00, q: 0.10, s: 0.18, t: 0.28, p: 0.15, stAnt: 0,    stInf: 0.36  },
      III: { r: 0.45, q: 0.12, s: 0.22, t: 0.14, p: 0.08, stAnt: -0.05, stInf: 0.40 },
      aVR: { r: -0.80, q: -0.06, s: -0.10, t: -0.24, p: -0.12, stAnt: 0, stInf: -0.18 },
      aVL: { r: 0.42, q: 0.06, s: 0.15, t: 0.12, p: 0.06, stAnt: 0.12, stInf: -0.22 },
      aVF: { r: 0.72, q: 0.10, s: 0.16, t: 0.20, p: 0.11, stAnt: 0,    stInf: 0.38  },
      V1:  { r: 0.22, q: 0.00, s: 0.85, t: -0.06, p: 0.08, stAnt: 0.26, stInf: 0 },
      V2:  { r: 0.45, q: 0.00, s: 0.75, t: 0.22, p: 0.10, stAnt: 0.42, stInf: 0 },
      V3:  { r: 0.78, q: 0.00, s: 0.48, t: 0.30, p: 0.10, stAnt: 0.44, stInf: 0 },
      V4:  { r: 1.05, q: 0.05, s: 0.25, t: 0.32, p: 0.10, stAnt: 0.32, stInf: 0 },
      V5:  { r: 0.92, q: 0.08, s: 0.14, t: 0.26, p: 0.09, stAnt: 0.12, stInf: 0 },
      V6:  { r: 0.78, q: 0.08, s: 0.08, t: 0.22, p: 0.08, stAnt: 0.06, stInf: 0 }
    }[leadName] || { r: 1, q: 0.1, s: 0.2, t: 0.25, p: 0.12, stAnt: 0, stInf: 0 };

    if (rhythm === 'VT') {
      var sgn = leadName === 'aVR' ? -1 : 1;
      return sgn * (gauss(p, 0.26, 0.085, 0.95) - gauss(p, 0.50, 0.10, 0.55));
    }

    var stCur = getState();
    var scIdCur = stCur ? (stCur.scenarioId || '') : '';
    var autoPath = rhythm === 'STEMI' ? 'ant_stemi'
      : ((scIdCur === 'icu_pe' || scIdCur === 'mat_afe') ? 'pe'
        : ((scIdCur === 'ot_mh' || scIdCur === 'icu_arrest_vf') ? 'hyperk' : 'normal'));
    var effPath = pathology === 'auto' ? autoPath : pathology;
    var pWave = rhythm === 'AFIB'
      ? (0.045 * Math.sin(tSec * 36) + 0.03 * Math.cos(tSec * 52))
      : (rhythm === 'SVT' ? 0 : gauss(p, 0.15, 0.028, axis.p));

    var qrsW = effPath === 'lbbb' ? 0.030 : 0.012;
    var qVal = axis.q, sVal = axis.s, tAmp = axis.t, tStd = 0.052, stShift = 0;

    if (effPath === 'ant_stemi') stShift = axis.stAnt;
    else if (effPath === 'inf_stemi') stShift = axis.stInf;
    else if (effPath === 'hyperk') { tAmp = axis.t * 2.3; tStd = 0.024; pWave *= 0.3; }
    else if (effPath === 'pe') {
      if (leadName === 'I') sVal = 0.55;
      if (leadName === 'III') { qVal = 0.35; tAmp = -0.28; }
    } else if (effPath === 'lbbb') {
      if (leadName === 'V1' || leadName === 'V2') { sVal = 1.05; tAmp = 0.24; }
      if (leadName === 'I' || leadName === 'V5' || leadName === 'V6') { tAmp = -0.24; }
    }

    var q = -gauss(p, 0.255, 0.009, qVal);
    var r = gauss(p, 0.285, qrsW, axis.r);
    var s = -gauss(p, 0.318, qrsW * 1.1, sVal);
    var st = stShift !== 0 ? gauss(p, 0.41, 0.075, stShift) : 0;
    var tw = gauss(p, 0.54, tStd, tAmp);

    return pWave + q + r + s + st + tw;
  }

  function buildEcg12Grid(w, h, dpr) {
    var gc = document.createElement('canvas');
    gc.width = Math.floor(w * dpr);
    gc.height = Math.floor(h * dpr);
    var ctx = gc.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#180c0f';
    ctx.fillRect(0, 0, w, h);

    var small = 6;
    ctx.lineWidth = 0.6;
    for (var x = 0; x < w; x += small) {
      ctx.strokeStyle = (x % (small * 5) === 0) ? 'rgba(239, 68, 68, 0.30)' : 'rgba(239, 68, 68, 0.11)';
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (var y = 0; y < h; y += small) {
      ctx.strokeStyle = (y % (small * 5) === 0) ? 'rgba(239, 68, 68, 0.30)' : 'rgba(239, 68, 68, 0.11)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    var colW = (w - 20) / 4;
    var rowH = 92;
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.35)';
    ctx.lineWidth = 1;
    for (var ci = 1; ci < 4; ci++) {
      var lx = Math.floor(10 + ci * colW);
      ctx.beginPath(); ctx.moveTo(lx, 24); ctx.lineTo(lx, 302); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(10, 308); ctx.lineTo(w - 10, 308); ctx.stroke();

    ctx.fillStyle = '#fca5a5';
    ctx.font = 'bold 11px ui-monospace, monospace';
    for (var ri = 0; ri < 3; ri++) {
      for (var c2 = 0; c2 < 4; c2++) {
        ctx.fillText(ECG12_LAYOUT[ri][c2], 14 + c2 * colW, 42 + ri * rowH);
      }
    }
    ctx.fillText('II (Live 10s Rhythm Strip)', 14, 326);
    return gc;
  }

  function resetLive12LeadBuffer() {
    ecg12.colX = 0; ecg12.rhythmX = 0;
    ecg12.prevLeadY = {}; ecg12.prevRhythmY = null; ecg12.width = 0;
  }

  function initLive12LeadCanvas() {
    var cv = $('canvas-ecg12');
    if (!cv) return false;
    var rect = cv.getBoundingClientRect();
    if (rect.width < 40) return false;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.floor(rect.width);
    var h = 440;
    if (w !== ecg12.width || dpr !== ecg12.dpr || !ecg12.gridCanvas) {
      ecg12.width = w; ecg12.height = h; ecg12.dpr = dpr;
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
      ecg12.gridCanvas = buildEcg12Grid(w, h, dpr);
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(ecg12.gridCanvas, 0, 0, w, h);
      ecg12.colX = 0; ecg12.rhythmX = 0; ecg12.prevLeadY = {}; ecg12.prevRhythmY = null;
    }
    return true;
  }

  function paintEcg12Header(state, ctx, w) {
    var L = state.live;
    var c = ensureClinical(state);
    var am = E.getAgeModel(state.patientAgeYears || 45);
    var path = c.ecg12Pathology === 'auto' ? (L.rhythm === 'STEMI' ? 'Anterior STEMI' : L.rhythm) : c.ecg12Pathology.toUpperCase();
    var prMs = (L.rhythm === 'AFIB' || L.rhythm === 'VT' || L.rhythm === 'VF' || L.rhythm === 'ASYSTOLE') ? '---' : '158 ms';
    var qrsMs = (L.rhythm === 'VT' || c.ecg12Pathology === 'lbbb') ? '146 ms' : '88 ms';
    var qtcMs = L.hr > 0 ? (Math.round(395 + (L.hr - 70) * 0.45) + ' ms') : '---';

    ctx.fillStyle = '#180c0f';
    ctx.fillRect(0, 0, w, 22);
    ctx.fillStyle = ecg12.frozen ? '#fde047' : '#fecaca';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText(
      (ecg12.frozen ? '[FROZEN] ' : '[LIVE] ') +
      c.epr.name + ' (' + am.ageLabel + ' ' + (c.epr.sex ? c.epr.sex[0] : '') + ') · HR ' + (L.hr || '---') + ' bpm · ' + path +
      ' · PR ' + prMs + ' · QRS ' + qrsMs + ' · QTc ' + qtcMs + ' · 25 mm/s · ' + fmtTime(),
      10, 15
    );
  }

  function stepLive12Lead(state, dt, tSec, nowMs) {
    if (activeModal !== 'ecg12-modal') return;
    if (!initLive12LeadCanvas()) return;
    var cv = $('canvas-ecg12');
    var ctx = cv.getContext('2d');
    var w = ecg12.width, h = ecg12.height;

    if (nowMs - ecg12.lastHeaderMs >= 220) {
      ecg12.lastHeaderMs = nowMs;
      paintEcg12Header(state, ctx, w);
    }
    if (ecg12.frozen) return;

    var L = state.live;
    var c = ensureClinical(state);
    var bpm = Math.max(0, Number(L.hr) || 0);
    var effBpm = L.rhythm === 'AFIB' ? bpm * ecg12.afibJitter : bpm;

    if (effBpm > 0) {
      ecg12.phase += (effBpm / 60) * dt;
      if (ecg12.phase >= 1) {
        ecg12.phase = ecg12.phase % 1;
        if (L.rhythm === 'AFIB') ecg12.afibJitter = 0.72 + Math.random() * 0.58;
      }
    }

    var colW = (w - 20) / 4;
    var rowH = 92;
    var nextColX = ecg12.colX + (colW / 2.5) * dt;
    var gap = 10;

    if (nextColX >= colW - 2) {
      ecg12.colX = 0; ecg12.prevLeadY = {};
    } else {
      var eraseStart = Math.floor(ecg12.colX);
      var eraseW = Math.ceil(nextColX - ecg12.colX) + gap;

      for (var cIdx = 0; cIdx < 4; cIdx++) {
        var xBase = 10 + cIdx * colW;
        var sx = xBase + eraseStart;
        var sw = Math.min(eraseW, (xBase + colW - 1) - sx);
        if (sw > 0) {
          ctx.drawImage(ecg12.gridCanvas, sx * ecg12.dpr, 23 * ecg12.dpr, sw * ecg12.dpr, 282 * ecg12.dpr, sx, 23, sw, 282);
        }
        for (var rIdx = 0; rIdx < 3; rIdx++) {
          var lead = ECG12_LAYOUT[rIdx][cIdx];
          var yMid = 72 + rIdx * rowH;
          var val = sample12LeadBeat(ecg12.phase, lead, L.rhythm, c.ecg12Pathology, tSec);
          var py = Math.max(28, Math.min(300, yMid - val * 28));
          if (ecg12.prevLeadY[lead] !== undefined) {
            ctx.strokeStyle = '#f8fafc';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(xBase + ecg12.colX, ecg12.prevLeadY[lead]);
            ctx.lineTo(xBase + nextColX, py);
            ctx.stroke();
          }
          ecg12.prevLeadY[lead] = py;
        }
      }
      ecg12.colX = nextColX;
    }

    var stripW = w - 20;
    var nextRx = ecg12.rhythmX + (stripW / 10.0) * dt;
    if (nextRx >= stripW - 2) {
      ecg12.rhythmX = 0; ecg12.prevRhythmY = null;
    } else {
      var rsx = 10 + Math.floor(ecg12.rhythmX);
      var rsw = Math.min(Math.ceil(nextRx - ecg12.rhythmX) + 14, (w - 10) - rsx);
      if (rsw > 0) {
        ctx.drawImage(ecg12.gridCanvas, rsx * ecg12.dpr, 310 * ecg12.dpr, rsw * ecg12.dpr, (h - 312) * ecg12.dpr, rsx, 310, rsw, h - 312);
      }
      var rVal = sample12LeadBeat(ecg12.phase, 'II', L.rhythm, c.ecg12Pathology, tSec);
      var rPy = Math.max(320, Math.min(h - 10, 384 - rVal * 32));
      if (ecg12.prevRhythmY !== null) {
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(10 + ecg12.rhythmX, ecg12.prevRhythmY);
        ctx.lineTo(10 + nextRx, rPy);
        ctx.stroke();
      }
      ecg12.prevRhythmY = rPy;
      ecg12.rhythmX = nextRx;
    }
  }

  // ------------------------------------------------------------------------
  // 4. LIVE ANIMATED CLINICAL IMAGING ENGINE (CXR, Lung POCUS, Cardiac Echo)
  // ------------------------------------------------------------------------
  function getImagingCondition(state) {
    var sc = state.scenarioId || '';
    var L = state.live || {};
    var crs = Number(L.cstat || 55);
    var raw = Number(L.rawEff || 8);
    var shunt = Number(L.shuntEff || 8);
    var isPneumo = sc === 'icu_pneumo' && crs < 34 && shunt > 24;
    var isArds = (sc.indexOf('ards') !== -1 || sc.indexOf('neo_rds') !== -1 || sc === 'ped_mas_pphn' || sc === 'mat_afe') && shunt > 24;
    var isEdema = sc.indexOf('pulm_edema') !== -1 && shunt > 18;
    var isObstr = (sc.indexOf('copd') !== -1 || sc.indexOf('asthma') !== -1 || sc.indexOf('bronch') !== -1 || sc === 'ped_fb_airway') && raw >= 18;
    var isSepsis = sc.indexOf('sepsis') !== -1 || sc.indexOf('pph') !== -1 || sc.indexOf('anaphylaxis') !== -1 || sc === 'ward_gibleed' || sc === 'mat_abruption';
    return { isPneumo: isPneumo, isArds: isArds, isEdema: isEdema, isObstr: isObstr, isSepsis: isSepsis };
  }

  function drawLiveCXR(cv, state, respPhase) {
    var rect = cv.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.floor(rect.width), h = Math.floor(rect.height);
    if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var L = state.live;
    var cond = getImagingCondition(state);
    var tiFrac = (L.tiEff || 1) / Math.max(0.4, (L.tiEff || 1) + (L.teEff || 3));
    var breath = L.rrTot > 0
      ? (respPhase < tiFrac ? Math.sin((respPhase / tiFrac) * Math.PI * 0.5) : Math.cos(((respPhase - tiFrac) / Math.max(0.1, 1 - tiFrac)) * Math.PI * 0.5))
      : 0;
    var exc = (cond.isArds ? 4 : (cond.isObstr ? 3 : 9)) * breath;

    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, w, h);

    var cx = w * 0.5;
    var medShift = cond.isPneumo ? w * 0.055 : 0;
    var diagBaseY = h * (cond.isObstr ? 0.85 : 0.77) + exc;

    var grd = ctx.createRadialGradient(cx, h * 0.48, w * 0.08, cx, h * 0.48, w * 0.52);
    grd.addColorStop(0, 'rgba(148, 163, 184, 0.22)');
    grd.addColorStop(1, 'rgba(15, 23, 42, 0.02)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(203, 213, 225, 0.16)';
    ctx.lineWidth = 3;
    for (var rb = 0; rb < 6; rb++) {
      var ry = h * (0.20 + rb * 0.105) - exc * 0.22;
      ctx.beginPath();
      ctx.ellipse(cx, ry, w * (0.28 + rb * 0.025), h * 0.06, 0, Math.PI, 0, true);
      ctx.stroke();
    }

    var lLungX = cx + w * 0.16 + medShift * 0.4;
    ctx.fillStyle = cond.isArds ? 'rgba(203, 213, 225, 0.42)' : (cond.isEdema ? 'rgba(186, 200, 220, 0.30)' : 'rgba(15, 23, 42, 0.85)');
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + w * 0.04 + medShift, h * 0.16);
    ctx.quadraticCurveTo(lLungX + w * 0.16, h * 0.22, lLungX + w * 0.15, diagBaseY);
    ctx.quadraticCurveTo(lLungX, diagBaseY - (cond.isObstr ? 2 : 10), cx + w * 0.04 + medShift, diagBaseY - 4);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    var rLungX = cx - w * 0.16;
    if (cond.isPneumo) {
      ctx.fillStyle = '#020408';
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.04 + medShift, h * 0.16);
      ctx.quadraticCurveTo(rLungX - w * 0.16, h * 0.22, rLungX - w * 0.15, h * 0.87);
      ctx.lineTo(cx - w * 0.04 + medShift, h * 0.84);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(cx - w * 0.07 + medShift, h * 0.48, w * 0.065, h * 0.17, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = cond.isArds ? 'rgba(203, 213, 225, 0.42)' : (cond.isEdema ? 'rgba(186, 200, 220, 0.30)' : 'rgba(15, 23, 42, 0.85)');
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.04, h * 0.16);
      ctx.quadraticCurveTo(rLungX - w * 0.16, h * 0.22, rLungX - w * 0.15, diagBaseY - 4);
      ctx.quadraticCurveTo(rLungX, diagBaseY - (cond.isObstr ? 4 : 14), cx - w * 0.04, diagBaseY - 6);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }

    if (cond.isArds || cond.isEdema) {
      ctx.fillStyle = cond.isArds ? 'rgba(226, 232, 240, 0.25)' : 'rgba(226, 232, 240, 0.32)';
      for (var k = 0; k < 10; k++) {
        var sx = cx + ((k % 2 === 0 ? -1 : 1) * w * (cond.isEdema ? (0.09 + (k % 3) * 0.03) : (0.12 + (k % 3) * 0.06)));
        var sy = h * (0.34 + (k % 4) * 0.10) + exc * 0.5;
        ctx.beginPath();
        ctx.ellipse(sx, sy, w * 0.055, h * 0.055, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(cx + medShift * 0.6, h * 0.04); ctx.lineTo(cx + medShift * 0.8, h * 0.34); ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(cx + medShift * 0.6, h * 0.04); ctx.lineTo(cx + medShift * 0.78, h * 0.28); ctx.stroke();
    ctx.setLineDash([]);

    var heartRx = w * (cond.isEdema ? 0.125 : (cond.isObstr ? 0.07 : 0.092));
    var heartRy = h * (cond.isEdema ? 0.19 : 0.165);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx + w * 0.045 + medShift, h * 0.58 + exc * 0.25, heartRx, heartRy, -0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText('R', 10, 18);
    ctx.fillText('L · AP PORTABLE', w - 108, 18);
    ctx.fillStyle = cond.isPneumo ? '#fca5a5' : (cond.isArds || cond.isEdema ? '#fde68a' : '#86efac');
    ctx.font = '10px ui-monospace, monospace';
    var tag = cond.isPneumo ? 'LIVE CXR · R TENSION PTX + SHIFT'
      : (cond.isArds ? 'LIVE CXR · BILAT ALVEOLAR INFILTRATES'
        : (cond.isEdema ? 'LIVE CXR · BAT-WING EDEMA + CARDIOMEGALY'
          : (cond.isObstr ? 'LIVE CXR · HYPERINFLATED / FLAT DIAPHRAGMS' : 'LIVE CXR · CLEAR FIELDS · NORMAL EXCURSION')));
    ctx.fillText(tag + ' · Vte ' + L.vte + ' mL', 10, h - 8);
  }

  function drawLiveLungPocus(cv, state, respPhase, tSec) {
    var rect = cv.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.floor(rect.width), h = Math.floor(rect.height);
    if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var L = state.live;
    var cond = getImagingCondition(state);
    var sliding = !cond.isPneumo && (L.rrTot > 0);
    var hasBLines = cond.isEdema || cond.isArds;
    var slideShift = sliding ? Math.sin(respPhase * Math.PI * 2) * 14 : 0;

    ctx.fillStyle = '#020408';
    ctx.fillRect(0, 0, w, h);

    var halfW = Math.floor(w * 0.54);
    var plY = Math.floor(h * 0.28);

    for (var y = 18; y < plY; y += 4) {
      ctx.fillStyle = 'rgba(148, 163, 184, ' + (0.09 + 0.04 * Math.sin(y * 0.7)) + ')';
      ctx.fillRect(6, y, halfW - 14, 2);
    }

    ctx.fillStyle = '#000000';
    ctx.fillRect(8, plY - 4, 22, h - plY - 8);
    ctx.fillRect(halfW - 32, plY - 4, 22, h - plY - 8);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(19, plY - 3, 11, Math.PI, 0); ctx.stroke();
    ctx.beginPath(); ctx.arc(halfW - 21, plY - 3, 11, Math.PI, 0); ctx.stroke();

    var px0 = 32, px1 = halfW - 34;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px0, plY); ctx.lineTo(px1, plY); ctx.stroke();

    if (sliding) {
      ctx.fillStyle = '#ffffff';
      for (var sx = px0; sx < px1; sx += 9) {
        var ox = ((sx + slideShift * 1.8 + tSec * 12) % (px1 - px0));
        if (ox < 0) ox += (px1 - px0);
        ctx.fillRect(px0 + ox, plY - 1.5, 4, 3);
      }
    }

    if (hasBLines) {
      var count = cond.isEdema ? 5 : 4;
      for (var bi = 0; bi < count; bi++) {
        var bx = px0 + 14 + (bi / Math.max(1, count - 1)) * (px1 - px0 - 28) + slideShift * 0.45;
        var bg = ctx.createLinearGradient(bx, plY, bx, h - 14);
        bg.addColorStop(0, 'rgba(248, 250, 252, 0.82)');
        bg.addColorStop(1, 'rgba(148, 163, 184, 0.14)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(bx - 2.5, plY + 2); ctx.lineTo(bx + 2.5, plY + 2);
        ctx.lineTo(bx + 9, h - 14); ctx.lineTo(bx - 9, h - 14);
        ctx.closePath(); ctx.fill();
      }
    } else {
      for (var ai = 1; ai <= 3; ai++) {
        var ay = plY + ai * (h - plY - 16) * 0.27;
        ctx.strokeStyle = 'rgba(203, 213, 225, ' + (0.45 - ai * 0.11) + ')';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(px0 + 4, ay); ctx.lineTo(px1 - 4, ay); ctx.stroke();
      }
    }

    var mx0 = halfW + 4, mw = w - mx0 - 8;
    ctx.strokeStyle = '#1e2c42';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx0, 18, mw, h - 32);

    for (var my = 20; my < plY; my += 4) {
      ctx.fillStyle = 'rgba(148, 163, 184, ' + (0.16 + 0.08 * Math.sin(my)) + ')';
      ctx.fillRect(mx0 + 1, my, mw - 2, 2);
    }
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(mx0 + 1, plY - 1, mw - 2, 2.5);

    if (sliding) {
      for (var sy2 = plY + 3; sy2 < h - 16; sy2 += 3) {
        for (var gx = 0; gx < mw - 4; gx += 4) {
          var hash = Math.sin((gx + mModeScroll) * 12.9898 + sy2 * 78.233) * 43758.5453;
          var br = (hash - Math.floor(hash));
          if (br > 0.45) {
            ctx.fillStyle = 'rgba(226, 232, 240, ' + (br * 0.48).toFixed(2) + ')';
            ctx.fillRect(mx0 + 2 + gx, sy2, 3, 2);
          }
        }
      }
    } else {
      for (var by = plY + 4; by < h - 16; by += 4) {
        ctx.fillStyle = 'rgba(203, 213, 225, ' + (0.18 + 0.10 * Math.sin(by * 0.9)) + ')';
        ctx.fillRect(mx0 + 1, by, mw - 2, 2);
      }
    }

    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText('B-MODE · ' + (hasBLines ? 'B-LINES' : (sliding ? 'SLIDING (+)' : 'NO SLIDING!')), 10, 13);
    ctx.fillStyle = sliding ? '#86efac' : '#fca5a5';
    ctx.fillText('M-MODE · ' + (sliding ? 'SEASHORE SIGN' : 'BARCODE SIGN (PTX)'), mx0 + 4, 13);
  }

  function drawLiveEchoPocus(cv, state, cardiacPhase, respPhase, tSec) {
    var rect = cv.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.floor(rect.width), h = Math.floor(rect.height);
    if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var L = state.live;
    var cond = getImagingCondition(state);
    var mech = E.hasMechanicalPulse(L.rhythm);

    ctx.fillStyle = '#020408';
    ctx.fillRect(0, 0, w, h);

    var halfW = Math.floor(w * 0.56);
    var sx = halfW * 0.5, sy = 16;
    var rad = Math.min(halfW * 0.56, h - 26);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, rad, Math.PI * 0.22, Math.PI * 0.78);
    ctx.closePath();
    ctx.fillStyle = '#0b111c';
    ctx.fill();
    ctx.clip();

    var systole = 0;
    if (L.rhythm === 'VF') systole = 0.08 * Math.sin(tSec * 36);
    else if (mech && L.hr > 0) {
      var rawSys = Math.exp(-Math.pow((cardiacPhase - 0.36) / 0.13, 2));
      var efScale = cond.isEdema ? 0.30 : (cond.isSepsis ? 0.82 : 0.62);
      systole = rawSys * efScale;
    }

    var hcY = sy + rad * 0.56;
    var outerRx = rad * (cond.isEdema ? 0.40 : 0.34) * (1 - systole * 0.12);
    var outerRy = rad * (cond.isEdema ? 0.39 : 0.34) * (1 - systole * 0.08);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.38)';
    ctx.beginPath(); ctx.ellipse(sx, hcY, outerRx, outerRy, 0, 0, Math.PI * 2); ctx.fill();

    var lvRx = outerRx * 0.42 * (1 - systole * 0.55);
    var lvRy = outerRy * 0.48 * (1 - systole * 0.35);
    ctx.fillStyle = '#020408';
    ctx.beginPath(); ctx.ellipse(sx + outerRx * 0.34, hcY - outerRy * 0.18, Math.max(4, lvRx), Math.max(6, lvRy), 0, 0, Math.PI * 2); ctx.fill();

    var rvRx = outerRx * 0.34 * (1 - systole * 0.42);
    var rvRy = outerRy * 0.44 * (1 - systole * 0.30);
    ctx.beginPath(); ctx.ellipse(sx - outerRx * 0.34, hcY - outerRy * 0.16, Math.max(4, rvRx), Math.max(6, rvRy), 0, 0, Math.PI * 2); ctx.fill();

    ctx.beginPath(); ctx.ellipse(sx + outerRx * 0.30, hcY + outerRy * 0.44, outerRx * 0.30, outerRy * 0.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(sx - outerRx * 0.30, hcY + outerRy * 0.44, outerRx * 0.28, outerRy * 0.24, 0, 0, Math.PI * 2); ctx.fill();

    var open = 1 - Math.min(1, systole * 2.2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx + outerRx * 0.16, hcY + outerRy * 0.18);
    ctx.lineTo(sx + outerRx * (0.28 - open * 0.06), hcY + outerRy * (0.18 - open * 0.16));
    ctx.moveTo(sx + outerRx * 0.48, hcY + outerRy * 0.18);
    ctx.lineTo(sx + outerRx * (0.36 + open * 0.06), hcY + outerRy * (0.18 - open * 0.16));
    ctx.stroke();
    ctx.restore();

    var ix0 = halfW + 8, iw = w - ix0 - 10;
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(ix0, 20, iw, h - 34);
    ctx.strokeStyle = '#1e2c42';
    ctx.strokeRect(ix0, 20, iw, h - 34);

    var baseDiam = Math.max(10, Math.min(34, 10 + (L.cvp || 7) * 1.35));
    var collFrac = Math.max(0.06, Math.min(0.65, ((L.ppv || 8) / 28) * 0.65));
    var curDiam = baseDiam * (1 - collFrac * (0.5 + 0.5 * Math.sin(respPhase * Math.PI * 2)));
    var ivcMid = 20 + (h - 34) * 0.52;

    ctx.fillStyle = '#020408';
    ctx.fillRect(ix0 + 2, ivcMid - curDiam * 0.5, iw - 4, curDiam);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ix0 + 2, ivcMid - curDiam * 0.5); ctx.lineTo(ix0 + iw - 2, ivcMid - curDiam * 0.5);
    ctx.moveTo(ix0 + 2, ivcMid + curDiam * 0.5); ctx.lineTo(ix0 + iw - 2, ivcMid + curDiam * 0.5);
    ctx.stroke();

    var efText = !mech ? (L.rhythm === 'VF' ? 'VF QUIVER' : 'STANDSTILL') : (cond.isEdema ? 'EF ~30% ↓' : (cond.isSepsis ? 'HYPERDYNAMIC' : 'EF ~60%'));
    var ivcCm = (baseDiam / 12.5).toFixed(1);
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText('FoCUS ECHO · ' + efText + ' · HR ' + (L.hr || 0), 10, 13);
    ctx.fillStyle = collFrac > 0.35 ? '#fde68a' : '#86efac';
    ctx.fillText('IVC ' + ivcCm + 'cm · Coll ' + Math.round(collFrac * 100) + '%', ix0 + 4, 13);
  }

  function stepLiveImaging(state, dt, tSec) {
    var respPhase = E.WaveformManager.getRespPhase ? E.WaveformManager.getRespPhase() : 0;
    var cardiacPhase = E.WaveformManager.getCardiacPhase ? E.WaveformManager.getCardiacPhase() : 0;
    mModeScroll = (mModeScroll + dt * 40) % 1000;

    if (activeModal === 'inv-modal') {
      document.querySelectorAll('#inv-results-list canvas[data-imgkind]').forEach(function (cv) {
        var kind = cv.dataset.imgkind;
        if (kind === 'cxr') drawLiveCXR(cv, state, respPhase);
        else if (kind === 'lung_pocus') drawLiveLungPocus(cv, state, respPhase, tSec);
        else if (kind === 'echo_pocus') drawLiveEchoPocus(cv, state, cardiacPhase, respPhase, tSec);
      });
    } else if (activeModal === 'imgview-modal' && expandedImagingKind) {
      var bigCv = $('canvas-imgview');
      if (bigCv) {
        if (expandedImagingKind === 'cxr') drawLiveCXR(bigCv, state, respPhase);
        else if (expandedImagingKind === 'lung_pocus') drawLiveLungPocus(bigCv, state, respPhase, tSec);
        else if (expandedImagingKind === 'echo_pocus') drawLiveEchoPocus(bigCv, state, cardiacPhase, respPhase, tSec);
      }
    }
  }

  // ------------------------------------------------------------------------
  // 5. MANUAL DEFIBRILLATOR & AED ENGINE
  // ------------------------------------------------------------------------
  function playDefibBeep(freq, dur) {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ac = new AudioCtx();
      var o = ac.createOscillator();
      var g = ac.createGain();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      g.gain.value = 0.08;
      o.connect(g); g.connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + dur);
      setTimeout(function () { ac.close().catch(function () {}); }, Math.round(dur * 1000) + 120);
    } catch (e) {}
  }

  function stepDefibWave(state, dt, tSec) {
    if (activeModal !== 'defib-modal') return;
    var cv = $('canvas-defib');
    if (!cv) return;
    var r = cv.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.floor(r.width), h = Math.floor(r.height);
    if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
      defib.traceX = 0; defib.prevY = null;
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var L = state.live;
    var bpm = Math.max(0, L.hr || 0);
    if (bpm > 0) defib.phase = (defib.phase + (bpm / 60) * dt) % 1;
    var val = sample12LeadBeat(defib.phase, 'II', L.rhythm, 'normal', tSec);
    var y = h * 0.65 - val * (h * 0.42);
    var nextX = defib.traceX + 115 * dt;

    if (nextX >= w) {
      defib.traceX = 0; defib.prevY = y;
      ctx.clearRect(0, 0, 18, h);
      return;
    }

    ctx.clearRect(Math.ceil(defib.traceX), 0, Math.ceil(nextX - defib.traceX) + 14, h);
    if (defib.prevY !== null) {
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(defib.traceX, defib.prevY);
      ctx.lineTo(nextX, y);
      ctx.stroke();

      if (defib.sync && bpm > 0 && Math.abs(defib.phase - 0.285) < 0.03) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(nextX, 12); ctx.lineTo(nextX - 4, 4); ctx.lineTo(nextX + 4, 4);
        ctx.closePath(); ctx.fill();
      }
    }
    defib.traceX = nextX;
    defib.prevY = y;
    if ($('defib-hr-readout')) $('defib-hr-readout').textContent = 'HR ' + (L.hr || '---') + ' · ' + L.rhythm;
  }

  function disarmDefib() {
    if (defib.chargeTimer) { clearTimeout(defib.chargeTimer); defib.chargeTimer = null; }
    if (defib.aedTimer) { clearTimeout(defib.aedTimer); defib.aedTimer = null; }
    defib.charged = false; defib.charging = false; defib.aedShockAdvised = false;
    updateDefibUI();
  }

  function updateDefibUI() {
    var isAed = defib.mode === 'aed';
    $('defib-manual-panel').classList.toggle('hidden', isAed);
    $('defib-aed-panel').classList.toggle('hidden', !isAed);
    document.querySelectorAll('#defib-mode-switch .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.dmode === defib.mode);
    });
    document.querySelectorAll('.energy-btn').forEach(function (b) {
      b.classList.toggle('active', Number(b.dataset.j) === defib.energy);
    });
    $('btn-defib-sync').classList.toggle('active', defib.sync);
    $('btn-defib-sync').textContent = defib.sync ? 'SYNC: ON' : 'SYNC: OFF';
    $('btn-defib-shock').disabled = !defib.charged;
    if ($('btn-defib-disarm')) $('btn-defib-disarm').disabled = !(defib.charged || defib.charging);
    $('btn-aed-shock').disabled = !(defib.charged && defib.aedShockAdvised);
    $('defib-energy-readout').textContent = defib.mode === 'aed' ? 'AED 200J' : (defib.energy + ' J' + (defib.sync ? ' SYNC' : ''));

    var prompt = $('defib-prompt-bar');
    if (defib.charging) {
      prompt.textContent = 'CHARGING TO ' + defib.energy + ' JOULES... STAND CLEAR';
      prompt.classList.remove('shock-ready');
    } else if (defib.charged) {
      prompt.textContent = 'SHOCK READY (' + defib.energy + 'J) — CLEAR PATIENT & PRESS SHOCK';
      prompt.classList.add('shock-ready');
    } else {
      prompt.textContent = isAed ? defib.aedStatus : 'Select energy and press CHARGE';
      prompt.classList.remove('shock-ready');
    }
  }

  function deliverShockAction(energyJ, syncMode, viaAed) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    playDefibBeep(440, 0.22);
    defib.charged = false; defib.charging = false; defib.aedShockAdvised = false;
    defib.aedStatus = 'Shock delivered — Resume CPR for 2 minutes';

    if (!isFaculty()) {
      E.SyncManager.sendLearnerAction({ type: 'DEFIB_SHOCK', energy: energyJ, sync: syncMode, viaAed: viaAed });
      b.showToast('Shock ' + energyJ + 'J sent to simulation');
      updateDefibUI();
      return;
    }
    executeDefibShockOnHost(energyJ, syncMode, viaAed);
    updateDefibUI();
  }

  function executeDefibShockOnHost(energyJ, syncMode, viaAed) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var c = ensureClinical(state);
    var rhy = state.live.rhythm;
    var modeTxt = viaAed ? 'AED' : (syncMode ? 'Sync Cardioversion' : 'Manual Defib');
    var outcome = 'No rhythm change';

    if (c.defibRefractory) {
      outcome = 'Refractory — remains ' + rhy;
    } else if ((rhy === 'VF' || rhy === 'VT') && energyJ >= 120) {
      state.targetPatient.rhythm = 'NSR'; state.patient.rhythm = 'NSR';
      state.targetPatient.baseHr = Math.max(76, state.targetPatient.baseHr || 82);
      state.targetPatient.baseSbp = Math.max(96, state.targetPatient.baseSbp || 105);
      state.targetPatient.baseDbp = Math.max(58, state.targetPatient.baseDbp || 64);
      E.stepPhysiology(state, 0.05, Date.now(), true);
      outcome = 'ROSC! Converted to NSR';
    } else if ((rhy === 'SVT' || rhy === 'AFIB') && syncMode && energyJ >= 50) {
      state.targetPatient.rhythm = 'NSR'; state.patient.rhythm = 'NSR';
      state.targetPatient.baseHr = 82;
      E.stepPhysiology(state, 0.05, Date.now(), true);
      outcome = 'Cardioverted to NSR';
    } else if ((rhy === 'SVT' || rhy === 'AFIB') && !syncMode) {
      state.targetPatient.rhythm = 'VF'; state.patient.rhythm = 'VF';
      E.stepPhysiology(state, 0.05, Date.now(), true);
      outcome = 'R-on-T Phenomenon! Degenerated to VF';
    } else if (rhy === 'PEA' || rhy === 'ASYSTOLE') {
      outcome = 'Non-shockable rhythm (' + rhy + ')';
    }

    b.addLog(modeTxt + ' ' + energyJ + 'J delivered (' + rhy + ') -> ' + outcome);
    b.showToast(outcome);
    b.syncInputs();
    b.paintTelemetry();
    b.broadcast(true);
  }

  // ------------------------------------------------------------------------
  // 6. EPR, MAR, FLUID BALANCE & INVESTIGATIONS RENDERERS
  // ------------------------------------------------------------------------
  function renderEprEwsOnly(state) {
    var ews = computeEWS(state);
    $('epr-ews-title').textContent = ews.scheme + ' Score: ' + ews.total + ' (' + ews.risk + ' RISK)';
    $('epr-ews-title').className = 'ews-chip ' + ews.cls;
    $('epr-ews-breakdown').innerHTML = ews.parts.map(function (pt) {
      var col = pt.pts >= 3 ? 'c-art' : (pt.pts >= 2 ? 'c-amber' : 'c-ecg');
      return '<div class="ews-box"><span>' + escHtml(pt.label) + '</span><strong class="' + col + '">' + escHtml(pt.reading) + '</strong><span>+' + pt.pts + ' pts</span></div>';
    }).join('');
  }

  function renderEprModal(forceFillInputs) {
    var state = getState();
    if (!state) return;
    var c = ensureClinical(state);
    var epr = c.epr;
    var am = E.getAgeModel(state.patientAgeYears || 45);
    var sexStr = c.profile === 'maternity' ? 'Female' : (epr.sex || state.patientSex || 'Male');
    var gestStr = (c.profile === 'maternity' && epr.gestation) ? (' · ' + epr.gestation) : '';

    $('epr-patient-name').textContent = epr.name + ' · ' + sexStr + ' · ' + am.ageLabel + ' (' + am.wt + ' kg)' + gestStr;
    $('epr-patient-mrn').textContent = 'MRN: ' + epr.mrn + ' · ' + epr.codeStatus;
    $('epr-allergy-badge').textContent = 'Allergies: ' + epr.allergies;

    $('epr-edit-box').classList.toggle('hidden', !isFaculty());
    if ($('btn-epr-reset-obs')) $('btn-epr-reset-obs').classList.toggle('hidden', !isFaculty());
    if ($('btn-epr-reset-notes')) $('btn-epr-reset-notes').classList.toggle('hidden', !isFaculty());

    var act = document.activeElement;
    var isEditingEpr = act && (act.id === 'epr-in-name' || act.id === 'epr-in-dx' || act.id === 'epr-in-allergies' || act.id === 'epr-in-pmh');
    if (isFaculty() && (forceFillInputs || !isEditingEpr)) {
      $('epr-in-name').value = epr.name;
      $('epr-in-dx').value = epr.dx;
      $('epr-in-allergies').value = epr.allergies;
      $('epr-in-pmh').value = epr.pmh;
    }
    $('epr-view-dx').textContent = epr.dx;
    $('epr-view-pmh').textContent = epr.pmh;
    $('epr-consciousness-sel').value = epr.consciousness || 'A';

    renderEprEwsOnly(state);

    var obsBody = $('epr-obs-tbody');
    if (!epr.observations.length) {
      obsBody.innerHTML = '<tr><td colspan="8" class="empty-hint prose-td">No observations charted yet. Click "+ Record Current Bedside Obs" above.</td></tr>';
    } else {
      obsBody.innerHTML = epr.observations.map(function (o) {
        return '<tr><td>' + escHtml(o.time) + '</td><td>' + o.hr + '</td><td>' + o.bp + '</td><td>' + o.spo2 + '%</td><td>' + o.rr + '</td><td>' + o.temp + '°C</td><td>' + escHtml(o.avpu) + '</td><td><strong>' + o.ews + '</strong></td></tr>';
      }).join('');
    }

    $('epr-notes-list').innerHTML = epr.notes.map(function (n) {
      return '<div class="log-entry"><span class="log-time">[' + escHtml(n.time) + ' · ' + escHtml(n.author) + ']</span><span>' + escHtml(n.text) + '</span></div>';
    }).join('');
  }

  function renderMarFluidModal() {
    var state = getState();
    if (!state) return;
    var c = ensureClinical(state);

    if ($('btn-reset-mar')) $('btn-reset-mar').classList.toggle('hidden', !isFaculty());
    if ($('btn-reset-fluids')) $('btn-reset-fluids').classList.toggle('hidden', !isFaculty());

    var marBody = $('mar-tbody');
    marBody.innerHTML = '';
    c.mar.forEach(function (item) {
      var tr = document.createElement('tr');
      var stCls = item.status === 'given' ? 'c-ecg' : (item.status === 'withheld' ? 'c-amber' : 'c-cyan');
      tr.innerHTML =
        '<td class="prose-td"><strong>' + escHtml(item.drug) + '</strong></td>' +
        '<td>' + escHtml(item.dose) + '</td>' +
        '<td>' + escHtml(item.route) + ' · ' + escHtml(item.freq) + '</td>' +
        '<td class="' + stCls + '">' + escHtml(item.status.toUpperCase()) + (item.time && item.time !== '--:--' ? (' @ ' + escHtml(item.time)) : '') + '</td>' +
        '<td><div class="btn-group">' +
          '<button type="button" class="btn btn-xs btn-accent" data-mact="given">Give</button>' +
          '<button type="button" class="btn btn-xs btn-ghost" data-mact="withheld">Withhold</button>' +
        '</div></td>';
      tr.querySelector('[data-mact="given"]').addEventListener('click', function () { handleMarAction(item.id, 'given'); });
      tr.querySelector('[data-mact="withheld"]').addEventListener('click', function () { handleMarAction(item.id, 'withheld'); });
      marBody.appendChild(tr);
    });

    var totIn = 0, totOut = 0;
    c.fluids.forEach(function (f) {
      if (f.dir === 'in') totIn += Number(f.ml) || 0;
      else totOut += Number(f.ml) || 0;
    });
    var net = totIn - totOut;
    $('fl-total-in').textContent = '+' + totIn + ' mL';
    $('fl-total-out').textContent = '-' + totOut + ' mL';
    $('fl-net-balance').textContent = (net >= 0 ? '+' : '') + net + ' mL';
    $('fl-net-balance').className = net > 1500 ? 'c-amber' : (net < -800 ? 'c-art' : 'c-ecg');

    var flBody = $('fluid-tbody');
    if (!c.fluids.length) {
      flBody.innerHTML = '<tr><td colspan="4" class="empty-hint prose-td">Fluid chart cleared (0 mL).</td></tr>';
    } else {
      flBody.innerHTML = c.fluids.slice().reverse().map(function (f) {
        var col = f.dir === 'in' ? 'c-spo2' : 'c-amber';
        return '<tr><td>' + escHtml(f.time) + '</td><td class="' + col + '">' + (f.dir === 'in' ? 'INTAKE' : 'OUTPUT') + '</td><td class="prose-td">' + escHtml(f.type) + '</td><td class="' + col + '">' + (f.dir === 'in' ? '+' : '-') + f.ml + ' mL</td></tr>';
      }).join('');
    }
    drawFluidBalanceChart(c.fluids);
  }

  function drawFluidBalanceChart(fluids) {
    var cv = $('canvas-fluid-chart');
    if (!cv) return;
    var r = cv.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(r.width * dpr); cv.height = Math.floor(r.height * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var w = r.width, h = r.height;
    ctx.clearRect(0, 0, w, h);

    var pts = [0], run = 0;
    fluids.forEach(function (f) {
      run += (f.dir === 'in' ? 1 : -1) * (Number(f.ml) || 0);
      pts.push(run);
    });

    var maxAbs = Math.max(500, Math.max.apply(null, pts.map(function (x) { return Math.abs(x); })) * 1.15);
    var padL = 46, padR = 14, padT = 14, padB = 18;
    var midY = padT + (h - padT - padB) * 0.5;
    var mapY = function (v) { return midY - (v / maxAbs) * ((h - padT - padB) * 0.46); };

    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, midY); ctx.lineTo(w - padR, midY); ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('+' + Math.round(maxAbs), 4, padT + 8);
    ctx.fillText('0 mL', 8, midY + 3);
    ctx.fillText('-' + Math.round(maxAbs), 4, h - padB);

    var stepX = (w - padL - padR) / Math.max(1, pts.length - 1);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    pts.forEach(function (v, idx) {
      var x = padL + idx * stepX, y = mapY(v);
      if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    pts.forEach(function (v, idx) {
      var x = padL + idx * stepX, y = mapY(v);
      ctx.fillStyle = v >= 0 ? '#22d3ee' : '#f59e0b';
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
    });
  }

  function handleMarAction(marId, action) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    if (!isFaculty()) {
      E.SyncManager.sendLearnerAction({ type: 'MAR_ACTION', marId: marId, action: action });
      b.showToast('MAR update sent (' + action + ')');
      return;
    }
    applyMarActionOnHost(marId, action, 'Faculty');
  }

  function applyMarActionOnHost(marId, action, actor) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var c = ensureClinical(state);
    var item = c.mar.find(function (m) { return m.id === marId; });
    if (!item) return;
    item.status = action;
    item.time = fmtTime().slice(0, 5);

    if (action === 'given' && item.linkedBolus) {
      var bol = E.BOLUSES.find(function (x) { return x.id === item.linkedBolus; });
      if (bol) {
        state.activeBoluses.push({
          id: bol.id, name: bol.name, dose: bol.dose, durationSec: bol.durationSec || 120,
          reversesOpioid: !!bol.reversesOpioid, reversesNmba: !!bol.reversesNmba, reversesMH: !!bol.reversesMH,
          effects: bol.effects, givenAtMs: Date.now()
        });
        if (bol.id === 'fluid') {
          c.fluids.push({ id: 'fl_' + Date.now(), time: fmtTime().slice(0, 5), dir: 'in', type: 'IV Balanced Crystalloid (MAR)', ml: 500 });
        }
      }
    }

    b.addLog('MAR (' + actor + '): ' + item.drug + ' ' + item.dose + ' -> ' + action.toUpperCase());
    b.showToast(item.drug + ': ' + action.toUpperCase());
    if (activeModal === 'mar-modal') renderMarFluidModal();
    b.broadcast(true);
  }

  // ------------------------------------------------------------------------
  // 7. INVESTIGATIONS & LIVE IMAGING QUEUE (Profile & Pathology Aware!)
  // ------------------------------------------------------------------------
  function generateInvestigationPayload(type, state) {
    var L = state.live;
    var sc = state.scenarioId || '';
    var cond = getImagingCondition(state);
    var am = E.getAgeModel(state.patientAgeYears || 45);
    var isSepsis = sc.indexOf('sepsis') !== -1 || sc === 'icu_ards';
    var isDka = sc === 'ped_dka';
    var isPet = sc === 'mat_preeclampsia' || sc === 'mat_eclampsia';
    var isPph = sc === 'mat_pph' || sc === 'ward_gibleed' || sc === 'mat_abruption';
    var isMh = sc === 'ot_mh' || sc === 'icu_arrest_vf';

    if (type === 'ABG') {
      return {
        title: 'Arterial Blood Gas (ABG)',
        category: 'Blood Gas',
        text: 'pH: ' + L.ph.toFixed(2) + '   |   PaCO₂: ' + L.paco2 + ' mmHg   |   PaO₂: ' + L.pao2 + ' mmHg (FiO₂ ' + L.effFio2 + '%)\n' +
              'HCO₃⁻: ' + L.hco3.toFixed(1) + ' mEq/L   |   BE: ' + (L.be >= 0 ? '+' : '') + L.be.toFixed(1) + '   |   Lactate: ' + L.lactate.toFixed(1) + ' mmol/L\n' +
              'SaO₂: ' + L.spo2 + '%   |   P/F Ratio: ' + L.pfRatio
      };
    }
    if (type === 'CBC') {
      var wbc = isSepsis ? '19.6 ×10⁹/L (HIGH)' : (isDka ? '14.2 ×10⁹/L' : '8.8 ×10⁹/L');
      var hb = isPph ? '7.4 g/dL (CRITICAL · Crossmatch 4U)' : (am.ageYears < 0.1 ? '16.2 g/dL' : (isPet ? '11.4 g/dL' : '12.9 g/dL'));
      var plt = isPet ? '78 ×10⁹/L (LOW · HELLP/PET)' : (isPph ? '118 ×10⁹/L · Fibrinogen 1.4 g/L' : (isSepsis ? '112 ×10⁹/L (LOW)' : '245 ×10⁹/L'));
      return { title: 'Complete Blood Count (CBC)', category: 'Bloods', text: 'Hb: ' + hb + '   |   WBC: ' + wbc + '   |   Platelets: ' + plt };
    }
    if (type === 'RFT') {
      var cr = isPet ? '1.4 mg/dL (HIGH)' : ((isSepsis || cond.isEdema) ? '2.1 mg/dL (HIGH)' : '0.8 mg/dL');
      var k = isMh ? '6.4 mEq/L (CRITICAL · CK 18,400 U/L)' : (isDka ? '5.7 mEq/L (HIGH)' : '4.2 mEq/L');
      var extra = isPet ? '\nAST: 148 U/L (HIGH)   |   ALT: 132 U/L (HIGH)   |   Urine PCR: 0.85 (Severe Proteinuria)'
        : (isDka ? '\nGlucose: 468 mg/dL (CRITICAL)   |   Blood Ketones: 5.4 mmol/L' : '\nGlucose: 112 mg/dL   |   LFT: Normal');
      return { title: 'Renal, Electrolytes & LFT / Urine', category: 'Bloods', text: 'Na⁺: 137 mEq/L   |   K⁺: ' + k + '   |   Creatinine: ' + cr + extra };
    }
    if (type === 'CARDIAC') {
      var trop = (L.rhythm === 'STEMI' || cond.isEdema) ? '1,420 ng/L (CRITICAL)' : '14 ng/L (Normal)';
      var bnp = cond.isEdema ? '1,850 pg/mL (HIGH)' : '62 pg/mL';
      return { title: 'Cardiac Biomarkers', category: 'Bloods', text: 'High-Sensitivity Troponin I: ' + trop + '\nNT-proBNP: ' + bnp };
    }
    if (type === 'SEPSIS') {
      var crp = isSepsis ? '218 mg/L (HIGH)' : '12 mg/L';
      var pct = isSepsis ? '11.4 ng/mL (HIGH)' : '0.18 ng/mL';
      return { title: 'Inflammatory / Sepsis Panel', category: 'Bloods', text: 'CRP: ' + crp + '   |   Procalcitonin: ' + pct + '\nSerum Lactate: ' + L.lactate.toFixed(1) + ' mmol/L   |   Blood Cultures: Pending' };
    }
    if (type === 'CXR') {
      var cxrImp = cond.isPneumo
        ? 'Large right-sided tension pneumothorax with collapsed visceral pleural margin, hyperlucent hemithorax, depressed right diaphragm, and contralateral mediastinal shift.'
        : (cond.isArds ? 'Bilateral diffuse patchy alveolar infiltrates ("white-out"), normal heart size, reduced diaphragmatic excursion. Consistent with severe ARDS/RDS.'
          : (cond.isEdema ? 'Cardiomegaly, perihilar bat-wing alveolar edema, Kerley B lines, blunted costophrenic angles.'
            : (cond.isObstr ? 'Hyperinflated lung fields (>10 posterior ribs), flattened hemidiaphragms, tubular heart.'
              : 'Clear aerated lung fields, normal cardiothoracic ratio, symmetric diaphragmatic excursion.')));
      return { title: 'Portable Chest X-Ray (Live AP)', category: 'Imaging', text: cxrImp, liveImgKind: 'cxr' };
    }
    if (type === 'LUNG_POCUS') {
      var lpImp = cond.isPneumo
        ? 'Absent pleural lung sliding on right anterior hemithorax with Barcode / Stratosphere sign on M-mode. Urgent needle decompression indicated.'
        : ((cond.isEdema || cond.isArds) ? 'Diffuse bilateral B-lines (>3 lung rockets per intercostal space) moving with respiration; interstitial-alveolar syndrome.'
          : 'Normal A-line profile with crisp shimmering pleural lung sliding and classic Seashore Sign on M-mode.');
      return { title: 'Bedside Lung Ultrasound (Live B+M Mode)', category: 'Imaging', text: lpImp, liveImgKind: 'lung_pocus' };
    }
    var epImp = !E.hasMechanicalPulse(L.rhythm)
      ? 'Cardiac standstill / disorganized fibrillation on subcostal 4-chamber view. Immediate high-quality CPR & ACLS indicated.'
      : (cond.isEdema ? 'Dilated left ventricle with severely reduced systolic squeeze (EF ~30%); plethoric IVC (>2.2 cm) with minimal respiratory collapse.'
        : (cond.isSepsis ? 'Hyperdynamic LV systolic function (EF ~75%); collapsible IVC (>50% respiratory variation) — fluid responsive.'
          : 'Normal biventricular size and systolic contractility (EF ~60%); normal IVC caliber with physiological respiratory variation.'));
    return { title: 'Bedside Cardiac Echo & IVC (Live FoCUS)', category: 'Imaging', text: epImp, liveImgKind: 'echo_pocus' };
  }

  function requestInvestigation(type) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    if (!isFaculty()) {
      E.SyncManager.sendLearnerAction({ type: 'REQUEST_INV', invType: type });
      b.showToast('Requested ' + type + ' — awaiting Faculty release');
      return;
    }
    createInvestigationOnHost(type, 'Faculty');
  }

  function createInvestigationOnHost(type, requester) {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var c = ensureClinical(state);
    var gen = generateInvestigationPayload(type, state);
    var status = (c.autoReleaseLabs || requester === 'Faculty') ? 'released' : 'pending';
    c.investigations.unshift({
      id: 'inv_' + Date.now() + '_' + Math.floor(Math.random() * 999),
      type: type, title: gen.title, category: gen.category,
      requestedBy: requester, time: fmtTime().slice(0, 5),
      status: status, text: gen.text, liveImgKind: gen.liveImgKind || ''
    });
    b.addLog('Investigation ' + gen.title + ' ordered by ' + requester + ' (' + status.toUpperCase() + ')');
    b.showToast(status === 'pending' ? ('New Learner Request: ' + gen.title) : ('Released: ' + gen.title));
    updatePendingBadge(state);
    if (activeModal === 'inv-modal') renderInvestigationsModal();
    b.broadcast(true);
  }

  function updatePendingBadge(state) {
    var c = ensureClinical(state);
    var pending = (c.investigations || []).filter(function (x) { return x.status === 'pending'; }).length;
    var badge = $('inv-pending-badge');
    if (badge) {
      badge.textContent = String(pending);
      badge.classList.toggle('hidden', pending === 0);
    }
  }

  function renderInvestigationsModal() {
    var state = getState();
    if (!state) return;
    var c = ensureClinical(state);
    var fac = isFaculty();

    if ($('inv-faculty-controls')) {
      $('inv-faculty-controls').classList.toggle('hidden', !fac);
      $('chk-auto-release').checked = !!c.autoReleaseLabs;
    }
    if ($('btn-clear-inv')) $('btn-clear-inv').classList.toggle('hidden', !fac);

    var list = $('inv-results-list');
    list.innerHTML = '';
    if (!c.investigations.length) {
      list.innerHTML = '<div class="empty-hint">No investigations ordered for this case yet. Select blood tests, live ABG, or live imaging studies above.</div>';
      return;
    }

    c.investigations.forEach(function (inv) {
      var card = document.createElement('div');
      card.className = 'inv-card ' + inv.status;
      var isPending = inv.status === 'pending';

      var bodyHtml = '';
      if (isPending && !fac) {
        bodyHtml = '<div class="empty-hint">Sample sent to lab / radiology. Waiting for Faculty to release result...</div>';
      } else {
        bodyHtml = '<pre class="inv-result-pre">' + escHtml(inv.text) + '</pre>';
        if (inv.liveImgKind) {
          bodyHtml +=
            '<div class="live-imaging-box">' +
              '<canvas class="live-imaging-canvas" data-imgkind="' + escHtml(inv.liveImgKind) + '"></canvas>' +
              '<div class="live-img-bar">' +
                '<span class="live-img-tag"><span class="dot dot-green"></span>LIVE PHYSIOLOGY-SYNCED IMAGING</span>' +
                '<button type="button" class="btn btn-xs btn-secondary" data-expand-kind="' + escHtml(inv.liveImgKind) + '" data-expand-title="' + escHtml(inv.title) + '">Expand Full View &#8599;</button>' +
              '</div>' +
            '</div>';
        }
      }

      var actionHtml = (fac && isPending) ? '<button type="button" class="btn btn-xs btn-primary" data-rel="' + inv.id + '">Release to Learners</button>' : '';

      card.innerHTML =
        '<div class="inv-head">' +
          '<div><strong>' + escHtml(inv.title) + '</strong> <span class="empty-hint">· ' + escHtml(inv.requestedBy) + ' @ ' + escHtml(inv.time) + '</span></div>' +
          '<div class="btn-group"><span class="inv-status ' + inv.status + '">' + inv.status.toUpperCase() + '</span>' + actionHtml + '</div>' +
        '</div>' + bodyHtml;

      var relBtn = card.querySelector('[data-rel]');
      if (relBtn) {
        relBtn.addEventListener('click', function () {
          inv.status = 'released';
          var b = bridge();
          b.addLog('Released Investigation: ' + inv.title);
          b.showToast('Released ' + inv.title + ' to tablets');
          updatePendingBadge(state);
          renderInvestigationsModal();
          b.broadcast(true);
        });
      }
      var expBtn = card.querySelector('[data-expand-kind]');
      if (expBtn) {
        expBtn.addEventListener('click', function () {
          expandedImagingKind = expBtn.dataset.expandKind;
          expandedImagingTitle = expBtn.dataset.expandTitle;
          openClinicalModal('imgview-modal');
        });
      }
      list.appendChild(card);
    });
  }

  // ------------------------------------------------------------------------
  // 8. CUSTOM SCENARIO BUILDER (PROFILE-TAGGED & MULTI-STAGE)
  // ------------------------------------------------------------------------
  function loadSavedCustomScenarios() {
    try {
      var raw = localStorage.getItem(CUSTOM_SCENARIOS_LS_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveCustomScenarios(arr) {
    try { localStorage.setItem(CUSTOM_SCENARIOS_LS_KEY, JSON.stringify(arr)); } catch (e) {}
  }

  function injectSavedCustomScenarios() {
    var saved = loadSavedCustomScenarios();
    saved.forEach(function (sc) {
      if (!E.SCENARIOS.some(function (x) { return x.id === sc.id; })) {
        E.SCENARIOS.push(sc);
      }
    });
  }

  function renderBuilderModal() {
    var stagesWrap = $('builder-stages-list');
    if (stagesWrap) {
      if (!builderDraftStages.length) {
        stagesWrap.innerHTML = '<div class="empty-hint">Optional: Add timed stages (e.g., at +60s drop SpO₂ / raise Raw).</div>';
      } else {
        stagesWrap.innerHTML = '';
        builderDraftStages.forEach(function (st, idx) {
          var row = document.createElement('div');
          row.className = 'builder-stage-item';
          row.innerHTML = '<span><strong>+' + st.atSec + 's</strong> · ' + escHtml(st.label) + ' (HR ' + st.patch.baseHr + ', BP ' + st.patch.baseSbp + '/' + st.patch.baseDbp + ', Shunt ' + st.patch.shunt + '%, Raw ' + st.patch.raw + ')</span><button type="button" class="btn btn-xs btn-ghost">&times;</button>';
          row.querySelector('button').addEventListener('click', function () {
            builderDraftStages.splice(idx, 1);
            renderBuilderModal();
          });
          stagesWrap.appendChild(row);
        });
      }
    }

    var savedList = $('builder-saved-list');
    if (savedList) {
      var saved = loadSavedCustomScenarios();
      if (!saved.length) {
        savedList.innerHTML = '<div class="empty-hint">No custom scenarios saved on this browser yet.</div>';
      } else {
        savedList.innerHTML = '';
        saved.forEach(function (sc) {
          var row = document.createElement('div');
          row.className = 'builder-stage-item';
          row.innerHTML = '<span><strong>' + escHtml(sc.name) + '</strong> (' + escHtml(sc.tag) + (sc.stages && sc.stages.length ? (' · ' + sc.stages.length + ' stages') : '') + ')</span>' +
            '<div class="btn-group"><button type="button" class="btn btn-xs btn-secondary" data-act="run">Launch</button><button type="button" class="btn btn-xs btn-ghost" data-act="del">&times;</button></div>';
          row.querySelector('[data-act="run"]').addEventListener('click', function () {
            closeAllClinicalModals();
            if (sc.profile) applyMonitorProfile(sc.profile, true);
            bridge().loadScenarioObj(sc);
            startScenarioStages(sc);
          });
          row.querySelector('[data-act="del"]').addEventListener('click', function () {
            var next = loadSavedCustomScenarios().filter(function (x) { return x.id !== sc.id; });
            saveCustomScenarios(next);
            E.SCENARIOS = E.SCENARIOS.filter(function (x) { return x.id !== sc.id; });
            bridge().syncInputs();
            renderBuilderModal();
          });
          savedList.appendChild(row);
        });
      }
    }
  }

  function startScenarioStages(sc) {
    if (sc && Array.isArray(sc.stages) && sc.stages.length > 0) {
      stageRunner = { active: true, scenarioId: sc.id, startMs: Date.now(), firedIndices: {} };
      bridge().showToast('Timed scenario started (' + sc.stages.length + ' planned stages)');
    } else {
      stageRunner = { active: false, scenarioId: null, startMs: 0, firedIndices: {} };
    }
  }

  function stepStageRunner(state, nowMs) {
    if (!stageRunner.active || !isFaculty()) return;
    var sc = E.SCENARIOS.find(function (x) { return x.id === stageRunner.scenarioId; });
    if (!sc || !sc.stages) { stageRunner.active = false; return; }
    var elapsedSec = (nowMs - stageRunner.startMs) / 1000;
    sc.stages.forEach(function (st, idx) {
      if (!stageRunner.firedIndices[idx] && elapsedSec >= st.atSec) {
        stageRunner.firedIndices[idx] = true;
        Object.assign(state.targetPatient, st.patch);
        if (state.trendDurationSec === 0) Object.assign(state.patient, st.patch);
        var b = bridge();
        b.addLog('PLANNED STAGE (+' + st.atSec + 's): ' + st.label);
        b.showToast('Stage Triggered: ' + st.label);
        b.syncInputs();
        b.broadcast(true);
      }
    });
  }

  function bookmarkDebriefMoment() {
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var c = ensureClinical(state);
    var L = state.live;
    var ews = computeEWS(state);
    var summary = '★ BOOKMARK · HR ' + L.hr + ' · BP ' + L.sbp + '/' + L.dbp + ' (' + L.map + ') · SpO₂ ' + L.spo2 + '% · EtCO₂ ' + L.etco2 + ' · pH ' + L.ph.toFixed(2) + ' · ' + ews.scheme + ' ' + ews.total;
    c.bookmarks.unshift({ time: fmtTime(), summary: summary });
    b.addLog(summary);
    b.showToast('Debrief moment bookmarked ★');
    b.broadcast(true);
  }

  // ------------------------------------------------------------------------
  // BIDIRECTIONAL LEARNER ACTION HANDLER (Runs on Faculty Host)
  // ------------------------------------------------------------------------
  function handleLearnerAction(action) {
    if (!isFaculty() || !action || !action.type) return;
    var state = getState();
    var b = bridge();
    if (!state || !b) return;
    var c = ensureClinical(state);

    if (action.type === 'REQUEST_INV') {
      createInvestigationOnHost(action.invType, 'Learner');
    } else if (action.type === 'DEFIB_SHOCK') {
      executeDefibShockOnHost(action.energy, action.sync, action.viaAed);
    } else if (action.type === 'RECORD_OBS') {
      c.epr.observations.unshift(action.obs);
      b.addLog('Learner recorded observation (' + action.obs.ews + ')');
      if (activeModal === 'epr-modal') renderEprModal(false);
      b.broadcast(true);
    } else if (action.type === 'ADD_NOTE') {
      c.epr.notes.unshift({ time: fmtTime().slice(0, 5), author: 'Learner', text: action.text });
      b.addLog('EPR Note (Learner): ' + action.text);
      if (activeModal === 'epr-modal') renderEprModal(false);
      b.broadcast(true);
    } else if (action.type === 'SET_AVPU') {
      c.epr.consciousness = action.value || 'A';
      b.addLog('Consciousness (Learner) -> ' + c.epr.consciousness);
      paintClinicalHud(state);
      if (activeModal === 'epr-modal') renderEprModal(false);
      b.broadcast(true);
    } else if (action.type === 'MAR_ACTION') {
      applyMarActionOnHost(action.marId, action.action, 'Learner');
    } else if (action.type === 'MAR_PRESCRIBE') {
      c.mar.unshift(action.order);
      b.addLog('Prescribed (Learner): ' + action.order.drug + ' ' + action.order.dose);
      if (activeModal === 'mar-modal') renderMarFluidModal();
      b.broadcast(true);
    } else if (action.type === 'ADD_FLUID') {
      c.fluids.push(action.entry);
      b.addLog('Fluid (' + action.entry.dir.toUpperCase() + '): ' + action.entry.type + ' ' + action.entry.ml + ' mL');
      if (activeModal === 'mar-modal') renderMarFluidModal();
      b.broadcast(true);
    }
  }

  // ------------------------------------------------------------------------
  // MODAL HELPERS & EVENT BINDINGS
  // ------------------------------------------------------------------------
  function openClinicalModal(id) {
    closeAllClinicalModals();
    var el = $(id);
    if (!el) return;
    el.classList.remove('hidden');
    activeModal = id;
    if (id === 'ecg12-modal') {
      var st = getState();
      if (st && $('sel-ecg12-path')) $('sel-ecg12-path').value = ensureClinical(st).ecg12Pathology || 'auto';
      ecg12.frozen = false;
      updateEcg12FreezeBtn();
      resetLive12LeadBuffer();
      requestAnimationFrame(initLive12LeadCanvas);
    } else if (id === 'ctg-modal') {
      syncCtgInputs();
      requestAnimationFrame(function () {
        var st = getState();
        if (st) drawCTGCanvas(ensureClinical(st).ctg);
      });
    } else if (id === 'defib-modal') {
      defib.traceX = 0; defib.prevY = null;
      var st2 = getState();
      if (st2 && $('chk-defib-refrac')) $('chk-defib-refrac').checked = !!ensureClinical(st2).defibRefractory;
      if ($('defib-faculty-refrac')) $('defib-faculty-refrac').classList.toggle('hidden', !isFaculty());
      updateDefibUI();
    } else if (id === 'epr-modal') {
      renderEprModal(true);
    } else if (id === 'mar-modal') {
      renderMarFluidModal();
    } else if (id === 'inv-modal') {
      renderInvestigationsModal();
    } else if (id === 'imgview-modal') {
      if ($('imgview-title')) $('imgview-title').textContent = expandedImagingTitle || 'Live Bedside Imaging';
    } else if (id === 'builder-modal') {
      prefillBuilderFromCurrent();
      renderBuilderModal();
    }
  }

  function closeAllClinicalModals() {
    if (activeModal === 'defib-modal') disarmDefib();
    ['ecg12-modal', 'ctg-modal', 'defib-modal', 'epr-modal', 'mar-modal', 'inv-modal', 'imgview-modal', 'builder-modal'].forEach(function (mid) {
      var el = $(mid);
      if (el) el.classList.add('hidden');
    });
    activeModal = null;
  }

  function updateEcg12FreezeBtn() {
    var btn = $('btn-ecg12-freeze');
    if (!btn) return;
    btn.textContent = ecg12.frozen ? 'Resume Live' : 'Freeze Trace';
    btn.classList.toggle('active', ecg12.frozen);
  }

  function syncCtgInputs() {
    var st = getState();
    if (!st) return;
    var ctg = ensureClinical(st).ctg;
    $('ctg-faculty-controls').classList.toggle('hidden', !isFaculty());
    $('rng-ctg-base').value = ctg.baseline;
    $('lbl-ctg-base').textContent = ctg.baseline + ' bpm';
    $('sel-ctg-var').value = ctg.variability;
    $('sel-ctg-decel').value = ctg.decelType;
    $('rng-ctg-contr').value = ctg.contractionsPer10;
    $('lbl-ctg-contr').textContent = ctg.contractionsPer10 + ' / 10m';
    $('chk-ctg-accel').checked = !!ctg.accelerations;
  }

  function prefillBuilderFromCurrent() {
    var st = getState();
    if (!st) return;
    var c = ensureClinical(st);
    $('sb-name').value = '';
    $('sb-dx').value = c.epr.dx || '';
    $('sb-age').value = Math.round(st.patientAgeYears || 45);
    $('sb-profile').value = c.profile || 'critical';
    if ($('sb-sex')) {
      $('sb-sex').value = c.profile === 'maternity' ? 'Female' : (c.epr.sex || 'Male');
      $('sb-sex').disabled = (c.profile === 'maternity');
    }
    $('sb-hr').value = Math.round(st.targetPatient.baseHr || 78);
    $('sb-sbp').value = Math.round(st.targetPatient.baseSbp || 120);
    $('sb-dbp').value = Math.round(st.targetPatient.baseDbp || 75);
    $('sb-shunt').value = Math.round(st.targetPatient.shunt || 8);
    $('sb-crs').value = Math.round(st.targetPatient.crs || 55);
    $('sb-raw').value = Math.round(st.targetPatient.raw || 8);
  }

  function bindClinicalEvents() {
    // Lobby Monitor Profile Pills (also updates Lobby Launch Button label dynamically)
    document.querySelectorAll('.profile-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.profile-pill').forEach(function (x) { x.classList.remove('active'); });
        btn.classList.add('active');
        var profId = btn.dataset.profile;
        var st = getState();
        if (st) ensureClinical(st).profile = profId;
        var launchBtn = $('btn-create-split');
        var prof = E.MONITOR_PROFILES[profId];
        if (launchBtn && prof) {
          var sub = profId === 'anaesthesia' ? 'OT Monitor + Anaesthesia Workstation + Gases & Drugs'
            : (profId === 'maternity' ? 'Female Obstetric Monitor + Live CTG + Maternity Scenarios'
              : (profId === 'paediatric' ? 'Paediatric Monitor + Paediatric ICU Ventilator + PEWS'
                : (profId === 'standard' ? 'Standard Ward Monitor + NEWS2 + Ward Scenarios'
                  : 'ICU Monitor + Mechanical Ventilator + Faculty Controls')));
          launchBtn.innerHTML = 'Start ' + prof.label + ' Session<small>' + sub + '</small>';
        }
      });
    });

    if ($('ws-profile-select')) {
      $('ws-profile-select').addEventListener('change', function (e) {
        applyMonitorProfile(e.target.value, false);
      });
    }
    if ($('btn-tool-ecg12')) $('btn-tool-ecg12').addEventListener('click', function () { openClinicalModal('ecg12-modal'); });
    if ($('btn-tool-ctg')) $('btn-tool-ctg').addEventListener('click', function () { openClinicalModal('ctg-modal'); });
    if ($('btn-open-ctg-from-strip')) $('btn-open-ctg-from-strip').addEventListener('click', function () { openClinicalModal('ctg-modal'); });
    if ($('btn-tool-defib')) $('btn-tool-defib').addEventListener('click', function () { openClinicalModal('defib-modal'); });
    if ($('btn-tool-epr')) $('btn-tool-epr').addEventListener('click', function () { openClinicalModal('epr-modal'); });
    if ($('ws-ews-chip')) $('ws-ews-chip').addEventListener('click', function () { openClinicalModal('epr-modal'); });
    if ($('btn-tool-mar')) $('btn-tool-mar').addEventListener('click', function () { openClinicalModal('mar-modal'); });
    if ($('btn-tool-inv')) $('btn-tool-inv').addEventListener('click', function () { openClinicalModal('inv-modal'); });
    if ($('btn-tool-bookmark')) $('btn-tool-bookmark').addEventListener('click', bookmarkDebriefMoment);
    if ($('btn-open-builder')) $('btn-open-builder').addEventListener('click', function () { openClinicalModal('builder-modal'); });

    if ($('btn-tool-reset-case')) {
      $('btn-tool-reset-case').addEventListener('click', function () {
        if (!isFaculty()) return;
        var b = bridge();
        if (b && b.resetEntireCase) b.resetEntireCase();
      });
    }

    document.querySelectorAll('[data-cclose]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (activeModal === 'imgview-modal') openClinicalModal('inv-modal');
        else closeAllClinicalModals();
      });
    });
    ['ecg12-modal', 'ctg-modal', 'defib-modal', 'epr-modal', 'mar-modal', 'inv-modal', 'imgview-modal', 'builder-modal'].forEach(function (mid) {
      var bg = $(mid);
      if (bg) bg.addEventListener('click', function (e) {
        if (e.target === bg) {
          if (mid === 'imgview-modal') openClinicalModal('inv-modal');
          else closeAllClinicalModals();
        }
      });
    });

    // ---- OT ANAESTHESIA WORKSTATION VAPORIZER & FRESH GAS CONTROLS ----
    document.querySelectorAll('#ot-agent-pills .ot-ag-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isFaculty()) return;
        var st = getState(); if (!st) return;
        var an = ensureClinical(st).anaesthesia;
        var newAg = btn.dataset.agent;
        an.agent = newAg;
        var agObj = E.VOLATILE_AGENTS[newAg];
        if (newAg === 'Off') {
          an.dialAA = 0;
        } else if (agObj) {
          // Set a clinically sensible 1.0 MAC starting dial when switching agents
          an.dialAA = Number(agObj.mac40.toFixed(1));
        }
        syncOtGasPanelInputs(st);
        paintSpecialtyStrips(st);
        bridge().addLog('OT Vaporizer -> ' + newAg + (newAg === 'Off' ? '' : (' ' + an.dialAA + '%')));
        bridge().broadcast(true);
      });
    });

    if ($('rng-ot-dial')) {
      $('rng-ot-dial').addEventListener('input', function (e) {
        if (!isFaculty()) return;
        var st = getState(); if (!st) return;
        var an = ensureClinical(st).anaesthesia;
        an.dialAA = parseFloat(e.target.value);
        if ($('lbl-ot-dial')) $('lbl-ot-dial').textContent = an.dialAA.toFixed(1) + '%';
        bridge().broadcast(false);
      });
      $('rng-ot-dial').addEventListener('change', function () {
        var st = getState(); if (!st) return;
        var an = ensureClinical(st).anaesthesia;
        bridge().addLog('OT ' + an.agent + ' dial -> ' + an.dialAA.toFixed(1) + '%');
        bridge().broadcast(true);
      });
    }

    if ($('rng-ot-fgf')) {
      $('rng-ot-fgf').addEventListener('input', function (e) {
        if (!isFaculty()) return;
        var st = getState(); if (!st) return;
        var an = ensureClinical(st).anaesthesia;
        an.fgf = parseFloat(e.target.value);
        if ($('lbl-ot-fgf')) $('lbl-ot-fgf').textContent = an.fgf.toFixed(1) + ' L/m';
        bridge().broadcast(false);
      });
    }

    if ($('rng-ot-n2o')) {
      $('rng-ot-n2o').addEventListener('input', function (e) {
        if (!isFaculty()) return;
        var st = getState(); if (!st) return;
        var an = ensureClinical(st).anaesthesia;
        an.n2o = Number(e.target.value);
        if ($('lbl-ot-n2o')) $('lbl-ot-n2o').textContent = an.n2o + '%';
        bridge().broadcast(false);
      });
      $('rng-ot-n2o').addEventListener('change', function () {
        var st = getState(); if (!st) return;
        bridge().addLog('OT N₂O carrier -> ' + ensureClinical(st).anaesthesia.n2o + '%');
        bridge().broadcast(true);
      });
    }

    // Live 12-Lead ECG Controls
    if ($('sel-ecg12-path')) {
      $('sel-ecg12-path').addEventListener('change', function (e) {
        var st = getState(); if (!st) return;
        ensureClinical(st).ecg12Pathology = e.target.value;
        ecg12.frozen = false;
        updateEcg12FreezeBtn();
        resetLive12LeadBuffer();
        initLive12LeadCanvas();
        bridge().broadcast(true);
      });
    }
    if ($('btn-ecg12-freeze')) {
      $('btn-ecg12-freeze').addEventListener('click', function () {
        ecg12.frozen = !ecg12.frozen;
        updateEcg12FreezeBtn();
        var st = getState();
        var cv = $('canvas-ecg12');
        if (st && cv) paintEcg12Header(st, cv.getContext('2d'), ecg12.width);
      });
    }
    if ($('btn-ecg12-capture')) {
      $('btn-ecg12-capture').addEventListener('click', function () {
        resetLive12LeadBuffer();
        initLive12LeadCanvas();
        bridge().addLog('Captured Live 12-Lead ECG (' + getState().live.rhythm + ', HR ' + getState().live.hr + ')');
        bridge().showToast('12-Lead ECG sweep reset & logged');
      });
    }
    if ($('btn-ecg12-download')) {
      $('btn-ecg12-download').addEventListener('click', function () {
        var cv = $('canvas-ecg12');
        if (!cv) return;
        var a = document.createElement('a');
        a.href = cv.toDataURL('image/png');
        a.download = 'enesthesia_live_12lead_ecg.png';
        a.click();
      });
    }

    // Maternity CTG Controls
    function bindCtg(id, key, isNum, lblId, suffix) {
      var el = $(id);
      if (!el) return;
      el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', function (e) {
        var st = getState(); if (!st) return;
        var ctg = ensureClinical(st).ctg;
        ctg[key] = el.type === 'checkbox' ? el.checked : (isNum ? Number(e.target.value) : e.target.value);
        if (lblId) $(lblId).textContent = ctg[key] + suffix;
        bridge().broadcast(true);
      });
    }
    bindCtg('rng-ctg-base', 'baseline', true, 'lbl-ctg-base', ' bpm');
    bindCtg('sel-ctg-var', 'variability', false);
    bindCtg('sel-ctg-decel', 'decelType', false);
    bindCtg('rng-ctg-contr', 'contractionsPer10', true, 'lbl-ctg-contr', ' / 10m');
    bindCtg('chk-ctg-accel', 'accelerations', false);

    // Defibrillator & AED Controls
    document.querySelectorAll('#defib-mode-switch .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { defib.mode = b.dataset.dmode; disarmDefib(); });
    });
    document.querySelectorAll('.energy-btn').forEach(function (b) {
      b.addEventListener('click', function () { defib.energy = Number(b.dataset.j); disarmDefib(); });
    });
    if ($('btn-defib-sync')) $('btn-defib-sync').addEventListener('click', function () { defib.sync = !defib.sync; updateDefibUI(); });
    if ($('btn-defib-disarm')) $('btn-defib-disarm').addEventListener('click', function () { disarmDefib(); bridge().showToast('Defibrillator disarmed'); });
    if ($('btn-defib-charge')) {
      $('btn-defib-charge').addEventListener('click', function () {
        if (defib.charging) return;
        defib.charging = true; defib.charged = false;
        playDefibBeep(620, 0.35);
        updateDefibUI();
        defib.chargeTimer = setTimeout(function () {
          defib.chargeTimer = null; defib.charging = false; defib.charged = true;
          playDefibBeep(1240, 0.18);
          updateDefibUI();
        }, 1200);
      });
    }
    if ($('btn-defib-shock')) $('btn-defib-shock').addEventListener('click', function () { if (defib.charged) deliverShockAction(defib.energy, defib.sync, false); });
    if ($('btn-aed-analyze')) {
      $('btn-aed-analyze').addEventListener('click', function () {
        disarmDefib();
        defib.aedStatus = 'ANALYZING RHYTHM... DO NOT TOUCH PATIENT';
        updateDefibUI();
        playDefibBeep(700, 0.15);
        defib.aedTimer = setTimeout(function () {
          defib.aedTimer = null;
          var st = getState();
          var rhy = st ? st.live.rhythm : 'NSR';
          if (rhy === 'VF' || rhy === 'VT') {
            defib.energy = 200; defib.aedShockAdvised = true; defib.charged = true;
            defib.aedStatus = 'SHOCK ADVISED (' + rhy + ') — CLEAR PATIENT';
            playDefibBeep(1320, 0.25);
          } else {
            defib.aedShockAdvised = false; defib.charged = false;
            defib.aedStatus = 'NO SHOCK ADVISED (' + rhy + ') — CHECK PULSE / RESUME CPR';
          }
          updateDefibUI();
        }, 1500);
      });
    }
    if ($('btn-aed-shock')) $('btn-aed-shock').addEventListener('click', function () { if (defib.charged && defib.aedShockAdvised) deliverShockAction(200, false, true); });
    if ($('chk-defib-refrac')) {
      $('chk-defib-refrac').addEventListener('change', function (e) {
        var st = getState(); if (!st) return;
        ensureClinical(st).defibRefractory = e.target.checked;
        bridge().broadcast(true);
      });
    }

    // EPR Tabs, Actions & Resets
    document.querySelectorAll('#epr-tabs .mtab').forEach(function (t) {
      t.addEventListener('click', function () {
        activeEprTab = t.dataset.etab;
        document.querySelectorAll('#epr-tabs .mtab').forEach(function (x) { x.classList.toggle('active', x === t); });
        ['summary', 'obs', 'notes'].forEach(function (name) {
          $('epr-tab-' + name).classList.toggle('hidden', name !== activeEprTab);
        });
      });
    });
    if ($('btn-epr-save-demo')) {
      $('btn-epr-save-demo').addEventListener('click', function () {
        var st = getState(); if (!st) return;
        var epr = ensureClinical(st).epr;
        epr.name = $('epr-in-name').value.trim() || epr.name;
        epr.dx = $('epr-in-dx').value.trim() || epr.dx;
        epr.allergies = $('epr-in-allergies').value.trim() || 'NKDA';
        epr.pmh = $('epr-in-pmh').value.trim() || '';
        renderEprModal(true);
        bridge().showToast('Patient record updated');
        bridge().broadcast(true);
      });
    }
    if ($('epr-consciousness-sel')) {
      $('epr-consciousness-sel').addEventListener('change', function (e) {
        var val = e.target.value;
        if (!isFaculty()) {
          E.SyncManager.sendLearnerAction({ type: 'SET_AVPU', value: val });
          bridge().showToast('Consciousness updated (' + val + ')');
          return;
        }
        var st = getState(); if (!st) return;
        ensureClinical(st).epr.consciousness = val;
        renderEprModal(false);
        paintClinicalHud(st);
        bridge().broadcast(true);
      });
    }
    if ($('btn-epr-record-obs')) {
      $('btn-epr-record-obs').addEventListener('click', function () {
        var st = getState(); if (!st) return;
        var L = st.live;
        var ews = computeEWS(st);
        var obs = {
          time: fmtTime().slice(0, 5), hr: L.hr, bp: L.sbp + '/' + L.dbp, spo2: L.spo2, rr: L.rrTot,
          temp: L.temp.toFixed(1), avpu: ensureClinical(st).epr.consciousness, ews: ews.scheme + ' ' + ews.total
        };
        if (!isFaculty()) {
          E.SyncManager.sendLearnerAction({ type: 'RECORD_OBS', obs: obs });
          bridge().showToast('Observation recorded');
          return;
        }
        ensureClinical(st).epr.observations.unshift(obs);
        bridge().addLog('Charted Obs: HR ' + obs.hr + ', BP ' + obs.bp + ', SpO₂ ' + obs.spo2 + '%, ' + obs.ews);
        renderEprModal(false);
        bridge().broadcast(true);
      });
    }
    if ($('btn-epr-reset-obs')) {
      $('btn-epr-reset-obs').addEventListener('click', function () {
        var st = getState(); if (!st || !isFaculty()) return;
        ensureClinical(st).epr.observations = [];
        renderEprModal(false);
        bridge().showToast('Observations cleared');
        bridge().broadcast(true);
      });
    }
    if ($('btn-epr-add-note')) {
      $('btn-epr-add-note').addEventListener('click', function () {
        var txt = $('epr-note-input').value.trim();
        if (!txt) return;
        $('epr-note-input').value = '';
        if (!isFaculty()) {
          E.SyncManager.sendLearnerAction({ type: 'ADD_NOTE', text: txt });
          bridge().showToast('Clinical note submitted');
          return;
        }
        var st = getState();
        ensureClinical(st).epr.notes.unshift({ time: fmtTime().slice(0, 5), author: 'Faculty', text: txt });
        bridge().addLog('EPR Note: ' + txt);
        renderEprModal(false);
        bridge().broadcast(true);
      });
    }
    if ($('btn-epr-reset-notes')) {
      $('btn-epr-reset-notes').addEventListener('click', function () {
        var st = getState(); if (!st || !isFaculty()) return;
        ensureClinical(st).epr.notes = [{ time: fmtTime().slice(0, 5), author: 'System', text: 'Clinical notes cleared.' }];
        renderEprModal(false);
        bridge().showToast('Clinical notes cleared');
        bridge().broadcast(true);
      });
    }

    // MAR & Fluid Balance
    document.querySelectorAll('#mar-tabs .mtab').forEach(function (t) {
      t.addEventListener('click', function () {
        activeMarTab = t.dataset.mtab;
        document.querySelectorAll('#mar-tabs .mtab').forEach(function (x) { x.classList.toggle('active', x === t); });
        $('mar-tab-mar').classList.toggle('hidden', activeMarTab !== 'mar');
        $('mar-tab-fluids').classList.toggle('hidden', activeMarTab !== 'fluids');
        if (activeMarTab === 'fluids') requestAnimationFrame(renderMarFluidModal);
      });
    });
    if ($('mar-prescribe-form')) {
      $('mar-prescribe-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var drug = $('mar-in-drug').value.trim();
        var dose = $('mar-in-dose').value.trim();
        if (!drug || !dose) return;
        var order = {
          id: 'mar_' + Date.now(), drug: drug, dose: dose,
          route: $('mar-in-route').value, freq: $('mar-in-freq').value,
          status: 'scheduled', time: '--:--', linkedBolus: null
        };
        $('mar-prescribe-form').reset();
        if (!isFaculty()) {
          E.SyncManager.sendLearnerAction({ type: 'MAR_PRESCRIBE', order: order });
          bridge().showToast('Prescription sent: ' + drug);
          return;
        }
        var st = getState();
        ensureClinical(st).mar.unshift(order);
        renderMarFluidModal();
        bridge().addLog('Prescribed: ' + drug + ' ' + dose);
        bridge().broadcast(true);
      });
    }
    if ($('btn-reset-mar')) {
      $('btn-reset-mar').addEventListener('click', function () {
        var st = getState(); if (!st || !isFaculty()) return;
        var c = ensureClinical(st);
        c.mar = defaultMarForProfile(c.profile);
        renderMarFluidModal();
        bridge().addLog('MAR reset to profile default chart');
        bridge().showToast('MAR chart reset');
        bridge().broadcast(true);
      });
    }
    if ($('fluid-log-form')) {
      $('fluid-log-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var ml = Number($('fl-in-ml').value);
        if (!ml || ml <= 0) return;
        var entry = {
          id: 'fl_' + Date.now(), time: fmtTime().slice(0, 5),
          dir: $('fl-in-dir').value, type: $('fl-in-type').value, ml: ml
        };
        $('fl-in-ml').value = '';
        if (!isFaculty()) {
          E.SyncManager.sendLearnerAction({ type: 'ADD_FLUID', entry: entry });
          bridge().showToast('Fluid logged');
          return;
        }
        var st = getState();
        ensureClinical(st).fluids.push(entry);
        bridge().addLog('Fluid ' + (entry.dir === 'in' ? '+' : '-') + entry.ml + ' mL (' + entry.type + ')');
        renderMarFluidModal();
        bridge().broadcast(true);
      });
    }
    if ($('btn-reset-fluids')) {
      $('btn-reset-fluids').addEventListener('click', function () {
        var st = getState(); if (!st || !isFaculty()) return;
        ensureClinical(st).fluids = [];
        renderMarFluidModal();
        bridge().addLog('Fluid balance chart cleared to 0 mL');
        bridge().showToast('Fluid balance reset to 0 mL');
        bridge().broadcast(true);
      });
    }

    // Investigations
    document.querySelectorAll('[data-inv]').forEach(function (btn) {
      btn.addEventListener('click', function () { requestInvestigation(btn.dataset.inv); });
    });
    if ($('chk-auto-release')) {
      $('chk-auto-release').addEventListener('change', function (e) {
        var st = getState(); if (!st) return;
        ensureClinical(st).autoReleaseLabs = e.target.checked;
        bridge().broadcast(true);
      });
    }
    if ($('btn-clear-inv')) {
      $('btn-clear-inv').addEventListener('click', function () {
        var st = getState(); if (!st || !isFaculty()) return;
        ensureClinical(st).investigations = [];
        updatePendingBadge(st);
        renderInvestigationsModal();
        bridge().addLog('Cleared all ordered investigations & imaging');
        bridge().showToast('All tests & imaging cleared');
        bridge().broadcast(true);
      });
    }

    // Scenario Builder: Enforce Female sex when Maternity selected
    if ($('sb-profile')) {
      $('sb-profile').addEventListener('change', function (e) {
        var isMat = e.target.value === 'maternity';
        if ($('sb-sex')) {
          if (isMat) $('sb-sex').value = 'Female';
          $('sb-sex').disabled = isMat;
        }
        if (isMat && Number($('sb-age').value) > 45) $('sb-age').value = 29;
        if (e.target.value === 'paediatric' && Number($('sb-age').value) > 16) $('sb-age').value = 6;
      });
    }
    if ($('btn-sb-add-stage')) {
      $('btn-sb-add-stage').addEventListener('click', function () {
        var atSec = Math.max(10, Number($('sb-st-sec').value) || 60);
        var label = $('sb-st-label').value.trim() || ('Stage at +' + atSec + 's');
        builderDraftStages.push({
          atSec: atSec, label: label,
          patch: {
            baseHr: Number($('sb-st-hr').value) || 120,
            baseSbp: Number($('sb-st-sbp').value) || 90,
            baseDbp: Math.round((Number($('sb-st-sbp').value) || 90) * 0.6),
            shunt: Number($('sb-st-shunt').value) || 32,
            raw: Number($('sb-st-raw').value) || 18
          }
        });
        builderDraftStages.sort(function (a, b) { return a.atSec - b.atSec; });
        $('sb-st-label').value = '';
        renderBuilderModal();
      });
    }
    if ($('scenario-builder-form')) {
      $('scenario-builder-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var name = $('sb-name').value.trim();
        if (!name) return;
        var profId = $('sb-profile').value;
        var prof = E.MONITOR_PROFILES[profId] || E.MONITOR_PROFILES.critical;
        var rawAge = Number($('sb-age').value);
        var age = Math.max(prof.ageMin, Math.min(prof.ageMax, isNaN(rawAge) ? 45 : rawAge));
        if (age === 0) age = 0.04;
        var sex = profId === 'maternity' ? 'Female' : ($('sb-sex') ? $('sb-sex').value : 'Male');
        var am = E.getAgeModel(age);
        var scObj = {
          id: 'custom_sc_' + Date.now(),
          profile: profId,
          sex: sex,
          gestation: profId === 'maternity' ? '38w GA' : '',
          name: name,
          tag: 'Custom · ' + am.ageLabel + ' ' + sex[0],
          defaultAge: age,
          epr: {
            name: sex === 'Female' ? 'Mrs. Custom Patient' : 'Mr. Custom Patient',
            mrn: 'CUS-' + String(Date.now()).slice(-4),
            dx: $('sb-dx').value.trim() || name,
            allergies: 'NKDA',
            pmh: 'Custom authored simulation case.'
          },
          patient: {
            crs: Number($('sb-crs').value) || am.crs,
            raw: Number($('sb-raw').value) || am.raw,
            shunt: Number($('sb-shunt').value) || am.shunt,
            vdFrac: am.vdFrac, vco2: am.vco2,
            baseHco3: 24.0, baseLactate: 1.4,
            baseHr: Number($('sb-hr').value) || am.hr,
            baseSbp: Number($('sb-sbp').value) || am.sbp,
            baseDbp: Number($('sb-dbp').value) || am.dbp,
            baseCvp: am.cvp, baseDrive: am.rr,
            temp: 37.0, refTemp: 37.0, rhythm: 'NSR',
            ibpDamping: 'normal', capnoShape: 'auto'
          },
          vent: {
            mode: age < 1 ? 'PC-CMV' : (prof.showVentToggle ? 'VC-CMV' : 'PSV'),
            fio2: prof.showVentToggle ? 40 : 21, peep: prof.showVentToggle ? 5 : 0,
            vt: am.vt, rr: am.rr, pinsp: 14, ps: 8, flow: am.flow, ti: am.ti
          },
          stages: builderDraftStages.slice()
        };

        var saved = loadSavedCustomScenarios();
        saved.push(scObj);
        saveCustomScenarios(saved);
        E.SCENARIOS.push(scObj);
        builderDraftStages = [];
        bridge().syncInputs();
        renderBuilderModal();
        bridge().showToast('Saved custom scenario to ' + prof.shortLabel);
      });
    }
    if ($('btn-sb-export')) {
      $('btn-sb-export').addEventListener('click', function () {
        var data = JSON.stringify(loadSavedCustomScenarios(), null, 2);
        var blob = new Blob([data], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'enesthesia_custom_scenarios.json';
        a.click();
      });
    }
    if ($('inp-sb-import')) {
      $('inp-sb-import').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var arr = JSON.parse(String(reader.result));
            if (Array.isArray(arr)) {
              var cur = loadSavedCustomScenarios();
              arr.forEach(function (sc) {
                if (sc && sc.id && sc.name && !cur.some(function (x) { return x.id === sc.id; })) {
                  cur.push(sc);
                  E.SCENARIOS.push(sc);
                }
              });
              saveCustomScenarios(cur);
              bridge().syncInputs();
              renderBuilderModal();
              bridge().showToast('Imported scenarios successfully');
            }
          } catch (err) {
            bridge().showToast('Invalid JSON scenario file');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });
    }
  }

  function paintClinicalHud(state) {
    if (!state) return;
    var c = ensureClinical(state);
    var ews = computeEWS(state);
    var chip = $('ws-ews-chip');
    if (chip) {
      chip.textContent = ews.scheme + ' ' + ews.total;
      chip.className = 'ews-chip ' + ews.cls;
    }
    applyProfileChrome(c.profile);
    paintSpecialtyStrips(state);
    updatePendingBadge(state);
    if (activeModal === 'epr-modal') {
      renderEprEwsOnly(state);
    }
  }

  // ------------------------------------------------------------------------
  // PUBLIC API FOR APP.JS INTEGRATION
  // ------------------------------------------------------------------------
  E.ClinicalSuite = {
    init: function () {
      injectSavedCustomScenarios();
      bindClinicalEvents();
    },

    onScenarioLoaded: function (sc) {
      resetAllClinicalDataForScenario(sc);
      startScenarioStages(sc);
      var st = getState();
      if (st) paintClinicalHud(st);
    },

    onScenarioIntervention: function (sc) {
      var st = getState();
      if (!st) return;
      var c = ensureClinical(st);
      if (sc.interventionCtgPatch && c.ctg) {
        Object.assign(c.ctg, sc.interventionCtgPatch);
      }
      if (sc.interventionStopGas && c.anaesthesia) {
        c.anaesthesia.agent = 'Off';
        c.anaesthesia.dialAA = 0;
        c.anaesthesia.etAA = 0;
        syncOtGasPanelInputs(st);
      }
      if (sc.interventionGasPatch && c.anaesthesia) {
        Object.assign(c.anaesthesia, sc.interventionGasPatch);
        syncOtGasPanelInputs(st);
      }
      if (sc.interventionReverseNmba) {
        st.nmbaBaseline = 0;
        st.activeBoluses = (st.activeBoluses || []).filter(function (b) { return b.id !== 'rocuronium'; });
        st.infusionDoses.cisatracurium = 0;
        st.infusionEffect.cisatracurium = 0;
      }
      if (typeof sc.interventionNmbaLevel === 'number') {
        st.nmbaBaseline = sc.interventionNmbaLevel;
      }
      if (sc.interventionVentPatch && st.vent) {
        Object.assign(st.vent, sc.interventionVentPatch);
        if (bridge() && bridge().buildVentControls) bridge().buildVentControls();
      }
      paintClinicalHud(st);
    },

    onRemoteUpdated: function (state) {
      if (state && state.clinical) {
        applyProfileChrome(state.clinical.profile);
        syncOtGasPanelInputs(state);
      }
      refreshOpenModals(state);
    },

    onLearnerAction: handleLearnerAction,

    applyProfile: applyMonitorProfile,

    syncOtGasPanel: syncOtGasPanelInputs,

    stepFrame: function (state, dt, tSec, nowMs) {
      stepCTG(state, nowMs);
      stepLive12Lead(state, dt, tSec, nowMs);
      stepLiveImaging(state, dt, tSec);
      stepDefibWave(state, dt, tSec);
      stepStageRunner(state, nowMs);
    },

    paintHud: paintClinicalHud
  };
})(window.Enesthesia);
