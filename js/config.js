/* ==========================================================================
   Enesthesia Clinical Simulation Suite v5.0 — Configuration, Age Models,
   GE Avance CS2 & ICU Modes, Volatile Gases, 50 Normal & Abnormal Scenarios
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  // Cloudflare Worker KV telemetry endpoint (auto-falls back to Firebase or LocalStorage)
  E.STATS_ENDPOINT = '/api/stats';

  // OPTIONAL: Paste your Firebase Web App config here for Cloud Sync
  E.FIREBASE_CONFIG = {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  };

  E.DEFAULT_ROW_WEIGHTS = {
    ecg: 1.15,
    spo2: 1.0,
    ibp: 1.05,
    etco2: 0.95,
    cvp: 0.8,
    nibp: 0.72
  };

  E.ROW_LABELS = {
    ecg: 'ECG (Lead II)',
    spo2: 'SpO₂ Pleth',
    ibp: 'IBP Arterial Line',
    etco2: 'EtCO₂ Capnography',
    cvp: 'CVP Trace',
    nibp: 'NIBP & Temp Bar'
  };

  E.RHYTHMS = [
    { id: 'NSR', label: 'Normal Sinus (NSR)', mechanical: true },
    { id: 'STACH', label: 'Sinus Tachycardia', mechanical: true },
    { id: 'SBRADY', label: 'Sinus Bradycardia', mechanical: true },
    { id: 'AFIB', label: 'Atrial Fibrillation', mechanical: true },
    { id: 'SVT', label: 'SVT (Narrow Complex)', mechanical: true },
    { id: 'STEMI', label: 'Anterior STEMI', mechanical: true },
    { id: 'VT', label: 'Ventricular Tach (VT)', mechanical: true },
    { id: 'VF', label: 'Ventricular Fib (VF)', mechanical: false },
    { id: 'PEA', label: 'PEA (Pulseless)', mechanical: false },
    { id: 'ASYSTOLE', label: 'Asystole (Flatline)', mechanical: false }
  ];

  // ------------------------------------------------------------------------
  // WORKSTATION & VENTILATOR MODES BY PROFILE (GE Avance CS2 in OT + ICU)
  // ------------------------------------------------------------------------
  E.VENT_MODES_BY_PROFILE = {
    anaesthesia: [
      { id: 'VCV',         label: 'VCV',         desc: 'Volume Control Ventilation' },
      { id: 'PCV',         label: 'PCV',         desc: 'Pressure Control Ventilation' },
      { id: 'PCV-VG',      label: 'PCV-VG',      desc: 'Pressure Control – Volume Guaranteed (GE CS2)' },
      { id: 'SIMV-VC',     label: 'SIMV-VC',     desc: 'SIMV Volume Control + PS' },
      { id: 'SIMV-PC',     label: 'SIMV-PC',     desc: 'SIMV Pressure Control + PS' },
      { id: 'SIMV-PCV-VG', label: 'SIMV-PCV-VG', desc: 'SIMV PCV-Volume Guaranteed + PS' },
      { id: 'PSVPro',      label: 'PSVPro',      desc: 'Pressure Support with Apnea Backup (GE CS2)' },
      { id: 'Man/Spont',   label: 'Man/Spont',   desc: 'Manual Bag / Spontaneous (APL Valve)' }
    ],
    critical: [
      { id: 'VC-CMV',  label: 'VC-CMV',  desc: 'Volume Control CMV' },
      { id: 'PC-CMV',  label: 'PC-CMV',  desc: 'Pressure Control CMV' },
      { id: 'PRVC',    label: 'PRVC',    desc: 'Pressure-Regulated Volume Control' },
      { id: 'SIMV-VC', label: 'SIMV-VC', desc: 'Synchronized Intermittent Mandatory + PS' },
      { id: 'PSV',     label: 'PSV',     desc: 'Pressure Support Ventilation' }
    ],
    paediatric: [
      { id: 'PC-CMV',  label: 'PC-CMV',  desc: 'Pressure Control CMV' },
      { id: 'VC-CMV',  label: 'VC-CMV',  desc: 'Volume Control CMV' },
      { id: 'PRVC',    label: 'PRVC',    desc: 'Pressure-Regulated Volume Control' },
      { id: 'SIMV-PC', label: 'SIMV-PC', desc: 'SIMV Pressure Control + PS' },
      { id: 'PSV',     label: 'PSV',     desc: 'Pressure Support Ventilation' }
    ]
  };

  // ------------------------------------------------------------------------
  // VOLATILE ANAESTHETIC AGENTS (Mapleson MAC40, Solubility & Haemodynamics)
  // ------------------------------------------------------------------------
  E.VOLATILE_AGENTS = {
    Off: {
      id: 'Off', short: 'OFF', mac40: 1.0, maxDial: 0, step: 0.1, tauSec: 3.0,
      sbpPerMac: 0, dbpPerMac: 0, hrPerMac: 0, rawPerMac: 0, drivePerMac: 0, bisPerMac: 0,
      color: '#94a3b8'
    },
    Sevoflurane: {
      id: 'Sevoflurane', short: 'SEV', mac40: 2.0, maxDial: 8.0, step: 0.2, tauSec: 4.2,
      sbpPerMac: -24, dbpPerMac: -15, hrPerMac: -3, rawPerMac: -6, drivePerMac: -10, bisPerMac: 44,
      color: '#facc15'
    },
    Isoflurane: {
      id: 'Isoflurane', short: 'ISO', mac40: 1.15, maxDial: 5.0, step: 0.1, tauSec: 6.2,
      sbpPerMac: -30, dbpPerMac: -20, hrPerMac: 12, rawPerMac: -6, drivePerMac: -10, bisPerMac: 43,
      color: '#c084fc'
    },
    Desflurane: {
      id: 'Desflurane', short: 'DES', mac40: 6.0, maxDial: 18.0, step: 0.5, tauSec: 2.6,
      sbpPerMac: -22, dbpPerMac: -14, hrPerMac: 16, rawPerMac: 3, drivePerMac: -10, bisPerMac: 48,
      color: '#38bdf8'
    }
  };

  E.calcAgeAdjustedMac1 = function (mac40, ageYears) {
    var a = Math.max(0.5, Math.min(95, Number(ageYears) || 40));
    return mac40 * Math.pow(10, -0.00269 * (a - 40));
  };

  // ------------------------------------------------------------------------
  // MONITOR SPECIALTY PROFILES (Strictly Isolated)
  // ------------------------------------------------------------------------
  E.MONITOR_PROFILES = {
    standard: {
      id: 'standard', label: 'Standard Ward', shortLabel: 'Standard',
      view: 'monitor', showVentToggle: false, showCtg: false, showOtGas: false,
      strictSex: null, ageMin: 18, ageMax: 95,
      modules: { ecg: true, spo2: true, ibp: false, etco2: false, cvp: false },
      ews: 'NEWS2',
      agePresets: [
        { label: 'Young', short: '25y', ageYears: 25 },
        { label: 'Adult', short: '45y', ageYears: 45 },
        { label: 'Mid', short: '60y', ageYears: 60 },
        { label: 'Senior', short: '72y', ageYears: 72 },
        { label: 'Elderly', short: '84y', ageYears: 84 }
      ]
    },
    critical: {
      id: 'critical', label: 'Critical Care (ICU)', shortLabel: 'ICU',
      view: 'split', showVentToggle: true, showCtg: false, showOtGas: false,
      strictSex: null, ageMin: 18, ageMax: 95,
      modules: { ecg: true, spo2: true, ibp: true, etco2: true, cvp: true },
      ews: 'NEWS2',
      agePresets: [
        { label: 'Young', short: '26y', ageYears: 26 },
        { label: 'Adult', short: '45y', ageYears: 45 },
        { label: 'Mid', short: '58y', ageYears: 58 },
        { label: 'Senior', short: '70y', ageYears: 70 },
        { label: 'Elderly', short: '82y', ageYears: 82 }
      ]
    },
    anaesthesia: {
      id: 'anaesthesia', label: 'Anaesthesia OT (GE CS2)', shortLabel: 'Anaesthesia OT',
      view: 'split', showVentToggle: true, showCtg: false, showOtGas: true,
      strictSex: null, ageMin: 18, ageMax: 95,
      modules: { ecg: true, spo2: true, ibp: true, etco2: true, cvp: false },
      ews: 'NEWS2',
      agePresets: [
        { label: 'Young', short: '28y', ageYears: 28 },
        { label: 'Adult', short: '42y', ageYears: 42 },
        { label: 'Mid', short: '56y', ageYears: 56 },
        { label: 'Senior', short: '68y', ageYears: 68 },
        { label: 'Elderly', short: '80y', ageYears: 80 }
      ]
    },
    paediatric: {
      id: 'paediatric', label: 'Paediatric ICU', shortLabel: 'Paediatric',
      view: 'split', showVentToggle: true, showCtg: false, showOtGas: false,
      strictSex: null, ageMin: 0, ageMax: 16,
      modules: { ecg: true, spo2: true, ibp: true, etco2: true, cvp: false },
      ews: 'PEWS',
      agePresets: [
        { label: 'Neonate', short: '14d', ageYears: 0.04 },
        { label: 'Infant', short: '6m', ageYears: 0.5 },
        { label: 'Toddler', short: '2y', ageYears: 2 },
        { label: 'Child', short: '6y', ageYears: 6 },
        { label: 'Teen', short: '12y', ageYears: 12 }
      ]
    },
    maternity: {
      id: 'maternity', label: 'Maternity & Antenatal', shortLabel: 'Maternity',
      view: 'monitor', showVentToggle: false, showCtg: true, showOtGas: false,
      strictSex: 'Female', ageMin: 18, ageMax: 45,
      modules: { ecg: true, spo2: true, ibp: false, etco2: false, cvp: false },
      ews: 'MEOWS',
      agePresets: [
        { label: '22y', short: 'F · 22y', ageYears: 22 },
        { label: '27y', short: 'F · 27y', ageYears: 27 },
        { label: '31y', short: 'F · 31y', ageYears: 31 },
        { label: '36y', short: 'F · 36y', ageYears: 36 },
        { label: '41y', short: 'F · 41y', ageYears: 41 }
      ]
    }
  };

  E.AGE_PRESETS = E.MONITOR_PROFILES.critical.agePresets;

  // ------------------------------------------------------------------------
  // AGE-RELATED CLINICAL PHYSIOLOGY MODELS (Neonate -> Geriatric)
  // ------------------------------------------------------------------------
  var AGE_ANCHORS = [
    { age: 0.02, wt: 2.8,  hr: 146, sbp: 62,  dbp: 38, cvp: 5, rr: 42, vt: 18,  crs: 3.2, raw: 32, vco2: 18,  flow: 7,  ti: 0.36, shunt: 7,  vdFrac: 0.36, ibpScale: 120, hrLow: 105, hrHigh: 185, hrCritLow: 85, hrCritHigh: 205, mapWarn: 38, mapCrit: 32, sbpHigh: 88 },
    { age: 0.08, wt: 4.0,  hr: 138, sbp: 70,  dbp: 42, cvp: 5, rr: 36, vt: 28,  crs: 4.8, raw: 26, vco2: 26,  flow: 9,  ti: 0.42, shunt: 6,  vdFrac: 0.35, ibpScale: 120, hrLow: 100, hrHigh: 175, hrCritLow: 80, hrCritHigh: 195, mapWarn: 42, mapCrit: 36, sbpHigh: 95 },
    { age: 0.5,  wt: 7.5,  hr: 128, sbp: 82,  dbp: 48, cvp: 5, rr: 28, vt: 54,  crs: 9.0, raw: 20, vco2: 48,  flow: 14, ti: 0.50, shunt: 6,  vdFrac: 0.34, ibpScale: 120, hrLow: 90,  hrHigh: 165, hrCritLow: 75, hrCritHigh: 185, mapWarn: 48, mapCrit: 42, sbpHigh: 108 },
    { age: 2.0,  wt: 12.5, hr: 114, sbp: 90,  dbp: 54, cvp: 6, rr: 24, vt: 88,  crs: 15,  raw: 16, vco2: 72,  flow: 18, ti: 0.60, shunt: 6,  vdFrac: 0.34, ibpScale: 120, hrLow: 80,  hrHigh: 150, hrCritLow: 65, hrCritHigh: 170, mapWarn: 52, mapCrit: 46, sbpHigh: 118 },
    { age: 6.0,  wt: 21.0, hr: 100, sbp: 98,  dbp: 60, cvp: 6, rr: 20, vt: 145, crs: 25,  raw: 13, vco2: 108, flow: 24, ti: 0.70, shunt: 6,  vdFrac: 0.34, ibpScale: 120, hrLow: 70,  hrHigh: 135, hrCritLow: 55, hrCritHigh: 155, mapWarn: 56, mapCrit: 50, sbpHigh: 128 },
    { age: 12.0, wt: 40.0, hr: 86,  sbp: 110, dbp: 68, cvp: 7, rr: 16, vt: 280, crs: 40,  raw: 10, vco2: 155, flow: 34, ti: 0.85, shunt: 6,  vdFrac: 0.34, ibpScale: 180, hrLow: 58,  hrHigh: 125, hrCritLow: 48, hrCritHigh: 145, mapWarn: 60, mapCrit: 52, sbpHigh: 145 },
    { age: 25.0, wt: 68.0, hr: 76,  sbp: 118, dbp: 74, cvp: 7, rr: 14, vt: 480, crs: 56,  raw: 8,  vco2: 205, flow: 45, ti: 1.00, shunt: 5,  vdFrac: 0.33, ibpScale: 180, hrLow: 50,  hrHigh: 120, hrCritLow: 45, hrCritHigh: 145, mapWarn: 65, mapCrit: 55, sbpHigh: 160 },
    { age: 45.0, wt: 70.0, hr: 78,  sbp: 122, dbp: 76, cvp: 7, rr: 14, vt: 480, crs: 55,  raw: 8,  vco2: 205, flow: 45, ti: 1.00, shunt: 6,  vdFrac: 0.34, ibpScale: 180, hrLow: 50,  hrHigh: 120, hrCritLow: 45, hrCritHigh: 145, mapWarn: 65, mapCrit: 55, sbpHigh: 175 },
    { age: 78.0, wt: 65.0, hr: 72,  sbp: 142, dbp: 74, cvp: 8, rr: 15, vt: 440, crs: 62,  raw: 10, vco2: 175, flow: 42, ti: 1.00, shunt: 11, vdFrac: 0.40, ibpScale: 180, hrLow: 50,  hrHigh: 115, hrCritLow: 45, hrCritHigh: 135, mapWarn: 68, mapCrit: 58, sbpHigh: 188 },
    { age: 95.0, wt: 60.0, hr: 70,  sbp: 148, dbp: 72, cvp: 8, rr: 16, vt: 410, crs: 65,  raw: 11, vco2: 160, flow: 40, ti: 1.00, shunt: 13, vdFrac: 0.43, ibpScale: 180, hrLow: 50,  hrHigh: 110, hrCritLow: 45, hrCritHigh: 130, mapWarn: 70, mapCrit: 60, sbpHigh: 192 }
  ];

  function interpAgeField(age, field) {
    var a = Math.max(0.02, Math.min(95, Number(age) || 0.02));
    if (a <= AGE_ANCHORS[0].age) return AGE_ANCHORS[0][field];
    var last = AGE_ANCHORS[AGE_ANCHORS.length - 1];
    if (a >= last.age) return last[field];
    for (var i = 0; i < AGE_ANCHORS.length - 1; i++) {
      var p0 = AGE_ANCHORS[i];
      var p1 = AGE_ANCHORS[i + 1];
      if (a >= p0.age && a <= p1.age) {
        var t = (a - p0.age) / (p1.age - p0.age);
        return p0[field] + (p1[field] - p0[field]) * t;
      }
    }
    return last[field];
  }

  E.formatAgeLabel = function (ageYears) {
    var a = Number(ageYears);
    if (isNaN(a)) a = 45;
    if (a < 0.09) return Math.max(1, Math.round(a * 365)) + 'd';
    if (a < 2.0) return Math.max(1, Math.round(a * 12)) + 'm';
    return Math.round(a) + 'y';
  };

  E.getAgeGroupName = function (ageYears) {
    var a = Number(ageYears);
    if (a < 0.1) return 'Neonate';
    if (a < 1.5) return 'Infant';
    if (a < 13) return 'Child';
    if (a < 18) return 'Adolescent';
    if (a < 65) return 'Adult';
    return 'Elderly';
  };

  E.getAgeModel = function (ageYears) {
    var a = Math.max(0.02, Math.min(95, Number(ageYears) || 0.04));
    var wt = Number(interpAgeField(a, 'wt').toFixed(a < 1.5 ? 1 : 0));
    var vtBase = Math.round(interpAgeField(a, 'vt'));
    var crsBase = Number(interpAgeField(a, 'crs').toFixed(a < 1.5 ? 1 : 0));
    var rawBase = Math.round(interpAgeField(a, 'raw'));
    var flowBase = Math.round(interpAgeField(a, 'flow'));
    var rrBase = Math.round(interpAgeField(a, 'rr'));
    var tiBase = Number(interpAgeField(a, 'ti').toFixed(2));
    var group = E.getAgeGroupName(a);

    var vtStep = wt < 6 ? 2 : (wt < 15 ? 5 : (wt < 35 ? 10 : 20));
    var vtMin = Math.max(8, Math.round((wt * 3.5) / vtStep) * vtStep);
    var vtMax = Math.min(850, Math.max(vtMin + vtStep * 10, Math.round((wt * 12.0) / vtStep) * vtStep));
    var rrMin = a < 0.15 ? 16 : (a < 2 ? 12 : (a < 12 ? 10 : 6));
    var rrMax = a < 0.15 ? 70 : (a < 2 ? 55 : (a < 12 ? 42 : 36));
    var flowMin = a < 0.2 ? 4 : (a < 2 ? 6 : (a < 12 ? 10 : 25));
    var flowMax = a < 0.2 ? 22 : (a < 2 ? 32 : (a < 12 ? 50 : 85));
    var flowStep = a < 2 ? 1 : (a < 12 ? 2 : 5);
    var tiMin = a < 0.2 ? 0.25 : (a < 2 ? 0.35 : (a < 12 ? 0.45 : 0.6));
    var tiMax = a < 0.2 ? 0.80 : (a < 2 ? 1.10 : (a < 12 ? 1.50 : 2.0));
    var tiStep = a < 2 ? 0.05 : 0.1;

    var crsMin = a < 0.2 ? 1 : (a < 2 ? 3 : (a < 12 ? 8 : 15));
    var crsMax = a < 0.2 ? 12 : (a < 2 ? 24 : (a < 12 ? 50 : 95));
    var crsStep = a < 0.2 ? 0.5 : 1;
    var rawMin = a < 0.2 ? 10 : (a < 2 ? 8 : 4);
    var rawMax = a < 0.2 ? 70 : (a < 2 ? 58 : (a < 12 ? 48 : 40));

    return {
      ageYears: a, ageLabel: E.formatAgeLabel(a), group: group, wt: wt,
      hr: Math.round(interpAgeField(a, 'hr')),
      sbp: Math.round(interpAgeField(a, 'sbp')),
      dbp: Math.round(interpAgeField(a, 'dbp')),
      cvp: Math.round(interpAgeField(a, 'cvp')),
      rr: rrBase, vt: vtBase, crs: crsBase, raw: rawBase,
      vco2: Math.round(interpAgeField(a, 'vco2')),
      flow: flowBase, ti: tiBase,
      shunt: Math.round(interpAgeField(a, 'shunt')),
      vdFrac: Number(interpAgeField(a, 'vdFrac').toFixed(2)),
      ibpScale: a < 10 ? 120 : 180,
      limits: {
        hrLow: Math.round(interpAgeField(a, 'hrLow')),
        hrHigh: Math.round(interpAgeField(a, 'hrHigh')),
        hrCritLow: Math.round(interpAgeField(a, 'hrCritLow')),
        hrCritHigh: Math.round(interpAgeField(a, 'hrCritHigh')),
        mapWarn: Math.round(interpAgeField(a, 'mapWarn')),
        mapCrit: Math.round(interpAgeField(a, 'mapCrit')),
        sbpHigh: Math.round(interpAgeField(a, 'sbpHigh'))
      },
      ranges: {
        vtMin: vtMin, vtMax: vtMax, vtStep: vtStep,
        rrMin: rrMin, rrMax: rrMax,
        flowMin: flowMin, flowMax: flowMax, flowStep: flowStep,
        tiMin: tiMin, tiMax: tiMax, tiStep: tiStep,
        crsMin: crsMin, crsMax: crsMax, crsStep: crsStep,
        rawMin: rawMin, rawMax: rawMax, driveMax: rrMax
      }
    };
  };

  // ------------------------------------------------------------------------
  // 50 PROFILE-SCOPED SCENARIOS (NORMAL + ABNORMAL IN EVERY SPECIALTY)
  // ------------------------------------------------------------------------
  E.SCENARIOS = [
    // ======================= 1. CRITICAL CARE (ICU) — 11 =======================
    {
      id: 'icu_normal', profile: 'critical', kind: 'normal', sex: 'Male',
      name: 'Normal Post-Op ICU', tag: 'Normal · 45y M · SpO₂ 98%', defaultAge: 45, initialNmba: 0.9,
      epr: { name: 'R. Sharma', mrn: 'ICU-2041', dx: 'Post-Op Exploratory Laparotomy (Stable ICU)', allergies: 'NKDA', pmh: 'Mild hypertension on Amlodipine 5mg OD. ASA II.' },
      patient: { crs: 55, raw: 8, shunt: 6, vdFrac: 0.34, vco2: 205, baseHco3: 24.0, baseLactate: 1.1, baseHr: 78, baseSbp: 122, baseDbp: 76, baseCvp: 7, baseDrive: 14, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 30, peep: 5, vt: 480, rr: 14, pinsp: 14, ps: 6, flow: 45, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'icu_weaning', profile: 'critical', kind: 'normal', sex: 'Male',
      name: 'Normal Weaning / SBT Trial', tag: 'Normal · 52y M · PSV · RSBI', defaultAge: 52, initialNmba: 0,
      epr: { name: 'L. Prasad', mrn: 'ICU-2191', dx: 'Recovering Post-Op Respiratory Failure (Spontaneous Breathing Trial)', allergies: 'NKDA', pmh: 'Day 3 post-laparotomy, awake, cooperative, ready for SBT.' },
      patient: { crs: 56, raw: 8, shunt: 8, vdFrac: 0.34, vco2: 200, baseHco3: 24.5, baseLactate: 1.0, baseHr: 82, baseSbp: 124, baseDbp: 74, baseCvp: 6, baseDrive: 16, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 35, peep: 5, vt: 460, rr: 14, pinsp: 12, ps: 6, flow: 45, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'icu_ards', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'Severe ARDS', tag: '48y M · P/F <100 · Low Crs', defaultAge: 48, initialNmba: 1.0,
      epr: { name: 'M. Rao', mrn: 'ICU-2088', dx: 'Severe Community-Acquired Pneumonia / ARDS', allergies: 'Penicillin (rash)', pmh: 'Type 2 DM, ex-smoker (20 pack-yrs).' },
      patient: { crs: 24, raw: 11, shunt: 48, vdFrac: 0.56, vco2: 235, baseHco3: 21.5, baseLactate: 2.6, baseHr: 114, baseSbp: 100, baseDbp: 60, baseCvp: 11, baseDrive: 22, temp: 38.4, refTemp: 38.4, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 80, peep: 12, vt: 380, rr: 22, pinsp: 22, ps: 12, flow: 55, ti: 0.9, backupRr: 14 }
    },
    {
      id: 'icu_copd', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'COPD Exacerbation', tag: '68y M · Auto-PEEP · Hypercapnia', defaultAge: 68, initialNmba: 0,
      epr: { name: 'K. Venkat', mrn: 'ICU-2104', dx: 'Acute Exacerbation of COPD (Type II RF)', allergies: 'NKDA', pmh: 'GOLD Stage III COPD, home tiotropium/salmeterol.' },
      patient: { crs: 68, raw: 24, shunt: 27, vdFrac: 0.62, vco2: 220, baseHco3: 31.0, baseLactate: 1.5, baseHr: 104, baseSbp: 136, baseDbp: 82, baseCvp: 10, baseDrive: 20, temp: 37.6, refTemp: 37.6, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'VC-CMV', fio2: 35, peep: 5, vt: 460, rr: 16, pinsp: 18, ps: 10, flow: 48, ti: 1.1, backupRr: 12 }
    },
    {
      id: 'icu_asthma', profile: 'critical', kind: 'abnormal', sex: 'Female',
      name: 'Status Asthmaticus', tag: '28y F · High Raw · Shark-Fin', defaultAge: 28, initialNmba: 1.0,
      epr: { name: 'A. Nair', mrn: 'ICU-2119', dx: 'Near-Fatal Status Asthmaticus', allergies: 'Aspirin / NSAIDs (bronchospasm)', pmh: 'Childhood brittle asthma, poor inhaler adherence.' },
      patient: { crs: 52, raw: 33, shunt: 29, vdFrac: 0.56, vco2: 230, baseHco3: 23.0, baseLactate: 2.4, baseHr: 124, baseSbp: 130, baseDbp: 84, baseCvp: 9, baseDrive: 18, temp: 37.1, refTemp: 37.1, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'VC-CMV', fio2: 45, peep: 4, vt: 420, rr: 14, pinsp: 24, ps: 12, flow: 60, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'icu_pulm_edema', profile: 'critical', kind: 'abnormal', sex: 'Female',
      name: 'Cardiogenic Pulm Edema', tag: '70y F · Wet Lungs · EF 30%', defaultAge: 70, initialNmba: 0,
      epr: { name: 'S. Devi', mrn: 'ICU-2142', dx: 'Acute Decompensated Heart Failure / Pulm Edema', allergies: 'Sulfa drugs', pmh: 'IHD, EF 35%, CKD stage 3, hypertension.' },
      patient: { crs: 30, raw: 14, shunt: 38, vdFrac: 0.48, vco2: 215, baseHco3: 22.0, baseLactate: 2.2, baseHr: 116, baseSbp: 164, baseDbp: 98, baseCvp: 17, baseDrive: 22, temp: 36.7, refTemp: 36.7, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PC-CMV', fio2: 60, peep: 8, vt: 440, rr: 18, pinsp: 16, ps: 12, flow: 50, ti: 1.0, backupRr: 14 }
    },
    {
      id: 'icu_mucus_plug', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'Mucus Plug / Kinked ETT', tag: '45y M · High Ppeak · SpO₂ 89%', defaultAge: 45, initialNmba: 0.9,
      epr: { name: 'P. Kumar', mrn: 'ICU-2160', dx: 'Post-Trauma ICU Ventilation (Day 4)', allergies: 'NKDA', pmh: 'RTA rib fractures, thick tracheal secretions.' },
      interventionLabel: 'Suction & Unkink ETT',
      interventionPatch: { raw: 9, shunt: 8, vdFrac: 0.35, baseHr: 84, baseSbp: 124, baseDbp: 76, rhythm: 'NSR', capnoShape: 'auto' },
      patient: { crs: 52, raw: 36, shunt: 35, vdFrac: 0.54, vco2: 215, baseHco3: 24.0, baseLactate: 1.4, baseHr: 118, baseSbp: 138, baseDbp: 84, baseCvp: 9, baseDrive: 16, temp: 37.2, refTemp: 37.2, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'VC-CMV', fio2: 50, peep: 5, vt: 480, rr: 16, pinsp: 18, ps: 10, flow: 50, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'icu_pneumo', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'Tension Pneumothorax', tag: '34y M · Shock + Barcode POCUS', defaultAge: 34, initialNmba: 0.9,
      epr: { name: 'V. Reddy', mrn: 'ICU-2177', dx: 'Post-Subclavian Line / Blunt Chest Trauma', allergies: 'NKDA', pmh: 'Healthy adult, right CVC placed 20 min ago.' },
      interventionLabel: 'Needle Decompression + ICD',
      interventionPatch: { crs: 48, raw: 10, shunt: 10, vdFrac: 0.38, baseHr: 94, baseSbp: 114, baseDbp: 70, baseCvp: 8, baseLactate: 1.8, rhythm: 'NSR', ibpDamping: 'normal' },
      patient: { crs: 20, raw: 19, shunt: 46, vdFrac: 0.60, vco2: 225, baseHco3: 19.5, baseLactate: 4.4, baseHr: 138, baseSbp: 74, baseDbp: 46, baseCvp: 18, baseDrive: 20, temp: 36.9, refTemp: 36.9, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 80, peep: 8, vt: 450, rr: 20, pinsp: 22, ps: 10, flow: 50, ti: 1.0, backupRr: 14 }
    },
    {
      id: 'icu_sepsis', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'Geriatric Septic Shock', tag: '80y M · AFib · Lac 4.8', defaultAge: 80, initialNmba: 0,
      epr: { name: 'G. Murthy', mrn: 'ICU-305', dx: 'Urosepsis with Septic Shock & New AFib', allergies: 'Iodine contrast (urticaria)', pmh: 'BPH, HTN, osteoarthritis.' },
      interventionLabel: 'Fluid Resuscitation + Antibiotics',
      interventionPatch: { baseSbp: 104, baseDbp: 58, baseCvp: 8, baseLactate: 2.8, baseHco3: 20.5, ibpDamping: 'normal' },
      patient: { crs: 42, raw: 13, shunt: 36, vdFrac: 0.52, vco2: 205, baseHco3: 17.5, baseLactate: 4.8, baseHr: 126, baseSbp: 78, baseDbp: 42, baseCvp: 4, baseDrive: 24, temp: 38.9, refTemp: 38.9, rhythm: 'AFIB', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 65, peep: 8, vt: 410, rr: 18, pinsp: 18, ps: 10, flow: 45, ti: 0.95, backupRr: 14 }
    },
    {
      id: 'icu_pe', profile: 'critical', kind: 'abnormal', sex: 'Female',
      name: 'Massive Pulmonary Embolism', tag: '56y F · ↓EtCO₂ · S1Q3T3 · Shock', defaultAge: 56, initialNmba: 0,
      epr: { name: 'Mrs. Vasantha', mrn: 'ICU-318', dx: 'Saddle Pulmonary Embolism with Obstructive Shock', allergies: 'NKDA', pmh: 'Day 7 post-total knee replacement, sudden collapse & cyanosis.' },
      interventionLabel: 'IV Alteplase Thrombolysis + Fluid',
      interventionPatch: { shunt: 16, vdFrac: 0.40, baseSbp: 108, baseDbp: 66, baseHr: 98, baseCvp: 10, baseLactate: 2.4 },
      patient: { crs: 52, raw: 10, shunt: 44, vdFrac: 0.70, vco2: 200, baseHco3: 18.5, baseLactate: 5.2, baseHr: 136, baseSbp: 76, baseDbp: 48, baseCvp: 19, baseDrive: 26, temp: 36.8, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 100, peep: 5, vt: 440, rr: 20, pinsp: 16, ps: 10, flow: 50, ti: 0.9, backupRr: 14 }
    },
    {
      id: 'icu_arrest_vf', profile: 'critical', kind: 'abnormal', sex: 'Male',
      name: 'Hyperkalaemic VF Arrest', tag: '62y M · VF · Defib/AED Ready', defaultAge: 62, initialNmba: 1.0,
      epr: { name: 'S. Subramanian', mrn: 'ICU-325', dx: 'CKD Stage 5 Missed Dialysis — Hyperkalaemic VF Arrest (K+ 7.4)', allergies: 'NKDA', pmh: 'ESRD on MHD, T2DM, IHD.' },
      patient: { crs: 48, raw: 10, shunt: 22, vdFrac: 0.48, vco2: 200, baseHco3: 15.0, baseLactate: 6.4, baseHr: 102, baseSbp: 92, baseDbp: 56, baseCvp: 12, baseDrive: 0, temp: 36.4, refTemp: 36.8, rhythm: 'VF', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 100, peep: 5, vt: 460, rr: 10, pinsp: 16, ps: 8, flow: 45, ti: 1.0, backupRr: 10 }
    },

    // ======================= 2. ANAESTHESIA OT (GE AVANCE CS2) — 11 =======================
    {
      id: 'ot_ga', profile: 'anaesthesia', kind: 'normal', sex: 'Female',
      name: 'Normal GA Maintenance', tag: 'Normal · 42y F · PCV-VG · TOF 0/4', defaultAge: 42, initialNmba: 1.0,
      epr: { name: 'N. Kavitha', mrn: 'OT-101', dx: 'Elective Laparoscopic Cholecystectomy under GA', allergies: 'NKDA', pmh: 'ASA I, NPO 8 hrs, Mallampati II, normal airway.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 2.0, etAA: 1.9, n2o: 0, fgf: 2.0 },
      patient: { crs: 54, raw: 9, shunt: 6, vdFrac: 0.34, vco2: 195, baseHco3: 24.0, baseLactate: 1.0, baseHr: 78, baseSbp: 134, baseDbp: 82, baseCvp: 7, baseDrive: 14, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PCV-VG', fio2: 50, peep: 5, vt: 460, rr: 12, pinsp: 14, ps: 6, flow: 40, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ot_tiva', profile: 'anaesthesia', kind: 'normal', sex: 'Male',
      name: 'Normal TIVA (Propofol/Remi)', tag: 'Normal · 35y M · Gas Off · BIS 44', defaultAge: 35, initialNmba: 1.0,
      epr: { name: 'K. Mahesh', mrn: 'OT-104', dx: 'Elective Thyroidectomy under TIVA (Nerve Monitoring)', allergies: 'NKDA', pmh: 'ASA I, non-smoker, euthyroid.' },
      anaesthesia: { agent: 'Off', dialAA: 0, etAA: 0, n2o: 0, fgf: 2.0 },
      initialInfusions: { propofol: 110, remifentanil: 0.15 },
      patient: { crs: 56, raw: 8, shunt: 6, vdFrac: 0.34, vco2: 195, baseHco3: 24.2, baseLactate: 1.0, baseHr: 84, baseSbp: 138, baseDbp: 84, baseCvp: 7, baseDrive: 14, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PCV-VG', fio2: 45, peep: 5, vt: 480, rr: 12, pinsp: 14, ps: 6, flow: 45, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ot_reversal', profile: 'anaesthesia', kind: 'normal', sex: 'Female',
      name: 'Normal OT Reversal (Curare)', tag: 'Normal · 40y F · TOF 2/4 · Spont', defaultAge: 40, initialNmba: 0.50,
      epr: { name: 'Mrs. Archana', mrn: 'OT-106', dx: 'Skin Closure — Wearing-Off NMBA Ready for Reversal', allergies: 'NKDA', pmh: 'ASA I, elective laparoscopic ovarian cystectomy complete. TOF 2/4 with curare cleft on EtCO₂.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 0.6, etAA: 0.7, n2o: 0, fgf: 6.0 },
      interventionLabel: 'Give Neostigmine 2.5mg + Glyco & Switch PSVPro',
      interventionPatch: { baseHr: 84, baseSbp: 124, baseDbp: 76, baseDrive: 14 },
      interventionReverseNmba: true,
      interventionVentPatch: { mode: 'PSVPro', ps: 6, fio2: 80 },
      interventionGasPatch: { agent: 'Off', dialAA: 0, fgf: 8.0 },
      patient: { crs: 55, raw: 8, shunt: 7, vdFrac: 0.34, vco2: 200, baseHco3: 24.0, baseLactate: 1.0, baseHr: 82, baseSbp: 126, baseDbp: 78, baseCvp: 7, baseDrive: 14, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'SIMV-PCV-VG', fio2: 60, peep: 5, vt: 460, rr: 8, pinsp: 13, ps: 8, flow: 42, ti: 1.0, backupRr: 10 }
    },
    {
      id: 'ot_emergence', profile: 'anaesthesia', kind: 'normal', sex: 'Female',
      name: 'Normal Emergence & Extubation', tag: 'Normal · 46y F · PSVPro · TOF 4/4', defaultAge: 46, initialNmba: 0,
      epr: { name: 'S. Padma', mrn: 'OT-140', dx: 'Post-Reversal Smooth Emergence — Ready for Extubation', allergies: 'NKDA', pmh: 'Laparoscopic appendectomy complete, TOF 4/4, eyes opening, regular spontaneous breaths.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 0.0, etAA: 0.3, n2o: 0, fgf: 8.0 },
      patient: { crs: 56, raw: 8, shunt: 7, vdFrac: 0.34, vco2: 200, baseHco3: 24.2, baseLactate: 1.0, baseHr: 84, baseSbp: 126, baseDbp: 76, baseCvp: 7, baseDrive: 15, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSVPro', fio2: 100, peep: 5, vt: 460, rr: 12, pinsp: 12, ps: 6, flow: 45, ti: 1.0, backupRr: 10 }
    },
    {
      id: 'ot_curare', profile: 'anaesthesia', kind: 'abnormal', sex: 'Male',
      name: 'Mid-Case Curare Cleft (VCV)', tag: '48y M · TOF 2/4 · Spont Effort', defaultAge: 48, initialNmba: 0.50,
      epr: { name: 'V. Narasimha', mrn: 'OT-107', dx: 'Mid-Case Abdominal Closure — Diaphragmatic Effort / Curare Cleft', allergies: 'NKDA', pmh: 'Open colectomy, surgeon reports tight abdomen, curare cleft visible on capnogram.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 1.6, etAA: 1.5, n2o: 0, fgf: 2.0 },
      interventionLabel: 'Top-Up Rocuronium 20 mg IV',
      interventionPatch: { baseHr: 78, baseSbp: 128, baseDbp: 78 },
      interventionNmbaLevel: 1.0,
      patient: { crs: 50, raw: 10, shunt: 8, vdFrac: 0.35, vco2: 210, baseHco3: 23.8, baseLactate: 1.2, baseHr: 94, baseSbp: 142, baseDbp: 86, baseCvp: 8, baseDrive: 16, temp: 36.7, refTemp: 36.7, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VCV', fio2: 50, peep: 5, vt: 480, rr: 12, pinsp: 16, ps: 6, flow: 45, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ot_pneumoperitoneum', profile: 'anaesthesia', kind: 'abnormal', sex: 'Female',
      name: 'Laparoscopic Pneumoperitoneum', tag: '50y F · ↓Crs · ↑EtCO₂ · ↑Ppeak', defaultAge: 50, initialNmba: 1.0,
      epr: { name: 'Mrs. Renuka', mrn: 'OT-110', dx: 'Robotic / Laparoscopic Pelvic Surgery (Steep Trendelenburg, CO₂ 15 mmHg)', allergies: 'NKDA', pmh: 'BMI 34, decreased lung compliance & CO₂ absorption.' },
      anaesthesia: { agent: 'Desflurane', dialAA: 5.5, etAA: 5.4, n2o: 0, fgf: 1.5 },
      interventionLabel: 'Desufflate Abdomen & Level Table',
      interventionPatch: { crs: 52, vco2: 200, baseSbp: 128, baseDbp: 78 },
      patient: { crs: 29, raw: 13, shunt: 16, vdFrac: 0.42, vco2: 295, baseHco3: 23.5, baseLactate: 1.4, baseHr: 88, baseSbp: 148, baseDbp: 90, baseCvp: 13, baseDrive: 14, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PCV-VG', fio2: 50, peep: 8, vt: 450, rr: 14, pinsp: 22, ps: 8, flow: 45, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ot_broncho', profile: 'anaesthesia', kind: 'abnormal', sex: 'Male',
      name: 'Intra-Op Bronchospasm', tag: '36y M · Shark-Fin CO₂ · High Raw', defaultAge: 36, initialNmba: 1.0,
      epr: { name: 'S. Naidu', mrn: 'OT-108', dx: 'Post-Intubation Severe Bronchospasm (Elective Hernia)', allergies: 'NKDA', pmh: 'Smoker, mild intermittent asthma, recent URI.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 1.6, etAA: 1.4, n2o: 0, fgf: 4.0 },
      interventionLabel: 'Deepen Sevo + Salbutamol In-Line',
      interventionPatch: { raw: 11, shunt: 9, vdFrac: 0.36, baseHr: 88, capnoShape: 'auto' },
      patient: { crs: 50, raw: 34, shunt: 28, vdFrac: 0.54, vco2: 215, baseHco3: 23.5, baseLactate: 1.4, baseHr: 118, baseSbp: 144, baseDbp: 88, baseCvp: 8, baseDrive: 14, temp: 36.7, refTemp: 36.7, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'VCV', fio2: 80, peep: 5, vt: 440, rr: 14, pinsp: 22, ps: 8, flow: 50, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'ot_high_spinal', profile: 'anaesthesia', kind: 'abnormal', sex: 'Male',
      name: 'High Spinal Block', tag: '54y M · Man/Spont · Brady/Shock', defaultAge: 54, initialNmba: 0,
      epr: { name: 'R. Subbarao', mrn: 'OT-114', dx: 'TURP under Subarachnoid Block (Ascending High Spinal)', allergies: 'NKDA', pmh: 'BPH, controlled HTN on telmisartan.' },
      anaesthesia: { agent: 'Off', dialAA: 0, etAA: 0, n2o: 0, fgf: 6.0 },
      interventionLabel: 'Ephedrine + Atropine + Fluid Bolus',
      interventionPatch: { baseHr: 84, baseSbp: 112, baseDbp: 68, baseDrive: 14, rhythm: 'NSR', ibpDamping: 'normal' },
      patient: { crs: 54, raw: 8, shunt: 12, vdFrac: 0.38, vco2: 190, baseHco3: 23.5, baseLactate: 1.8, baseHr: 42, baseSbp: 72, baseDbp: 42, baseCvp: 4, baseDrive: 8, temp: 36.4, refTemp: 36.4, rhythm: 'SBRADY', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'Man/Spont', fio2: 60, peep: 4, vt: 420, rr: 10, pinsp: 10, ps: 4, flow: 40, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ot_mh', profile: 'anaesthesia', kind: 'abnormal', sex: 'Male',
      name: 'Malignant Hyperthermia', tag: '29y M · ↑↑EtCO₂ · 39.8°C', defaultAge: 29, initialNmba: 1.0,
      epr: { name: 'A. Kiran', mrn: 'OT-122', dx: 'Acute Malignant Hyperthermia (Post-Sux + Sevoflurane)', allergies: 'NKDA', pmh: 'Healthy adult, masseter spasm after induction, family history unknown.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 2.4, etAA: 2.3, n2o: 0, fgf: 3.0 },
      isMH: true,
      interventionLabel: 'Stop Volatile + Dantrolene 2.5 mg/kg + Cool',
      interventionPatch: { vco2: 220, temp: 37.6, baseHr: 96, baseHco3: 21.5, baseLactate: 2.2, rhythm: 'NSR' },
      interventionStopGas: true,
      patient: { crs: 44, raw: 12, shunt: 22, vdFrac: 0.44, vco2: 495, baseHco3: 17.0, baseLactate: 5.4, baseHr: 146, baseSbp: 148, baseDbp: 90, baseCvp: 9, baseDrive: 18, temp: 39.8, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VCV', fio2: 100, peep: 5, vt: 500, rr: 18, pinsp: 18, ps: 8, flow: 55, ti: 0.9, backupRr: 14 }
    },
    {
      id: 'ot_anaphylaxis', profile: 'anaesthesia', kind: 'abnormal', sex: 'Female',
      name: 'Perioperative Anaphylaxis', tag: '44y F · Shock + Wheeze', defaultAge: 44, initialNmba: 1.0,
      epr: { name: 'P. Madhavi', mrn: 'OT-129', dx: 'Grade III Perioperative Anaphylaxis (Post-Antibiotic/NMBA)', allergies: 'Suspected Beta-Lactam / Rocuronium', pmh: 'Elective total abdominal hysterectomy, ASA II.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 1.0, etAA: 1.0, n2o: 0, fgf: 6.0 },
      interventionLabel: 'IV Epinephrine 50mcg + 1L Fluid + 100% O₂',
      interventionPatch: { baseSbp: 114, baseDbp: 68, baseHr: 98, raw: 12, shunt: 12, ibpDamping: 'normal', capnoShape: 'auto' },
      patient: { crs: 42, raw: 31, shunt: 34, vdFrac: 0.50, vco2: 205, baseHco3: 20.5, baseLactate: 3.4, baseHr: 138, baseSbp: 74, baseDbp: 42, baseCvp: 3, baseDrive: 14, temp: 36.7, refTemp: 36.7, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'sharkfin' },
      vent: { mode: 'PCV-VG', fio2: 100, peep: 5, vt: 450, rr: 16, pinsp: 20, ps: 8, flow: 50, ti: 0.9, backupRr: 14 }
    },
    {
      id: 'ot_light', profile: 'anaesthesia', kind: 'abnormal', sex: 'Male',
      name: 'Light Anaesthesia / Surge', tag: '38y M · BIS 78 · ↑BP/HR · Curare', defaultAge: 38, initialNmba: 0.45,
      epr: { name: 'D. Rao', mrn: 'OT-135', dx: 'Surgical Incision Sympathetic Surge (Vaporizer Low)', allergies: 'NKDA', pmh: 'Open inguinal hernia repair, ASA I.' },
      anaesthesia: { agent: 'Sevoflurane', dialAA: 0.4, etAA: 0.4, n2o: 0, fgf: 2.0 },
      patient: { crs: 55, raw: 9, shunt: 6, vdFrac: 0.34, vco2: 225, baseHco3: 24.0, baseLactate: 1.2, baseHr: 122, baseSbp: 168, baseDbp: 102, baseCvp: 8, baseDrive: 18, temp: 36.8, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PCV-VG', fio2: 50, peep: 5, vt: 480, rr: 12, pinsp: 14, ps: 6, flow: 45, ti: 1.0, backupRr: 12 }
    },

    // ======================= 3. PAEDIATRIC ICU — 10 (Normal + Abnormal) =======================
    {
      id: 'ped_neo_normal', profile: 'paediatric', kind: 'normal', sex: 'Female',
      name: 'Normal Neonate Observation', tag: 'Normal · Neonate 7d · PEWS 0', defaultAge: 0.02, initialNmba: 0,
      epr: { name: 'Baby of Lavanya', mrn: 'NICU-01', dx: 'Term Neonate Post-Phototherapy Observation (Stable)', allergies: 'NKDA', pmh: '39w GA NVD, birth weight 3.0 kg, normal feeding & vitals.' },
      patient: { crs: 3.5, raw: 28, shunt: 6, vdFrac: 0.35, vco2: 18, baseHco3: 22.5, baseLactate: 1.2, baseHr: 144, baseSbp: 66, baseDbp: 40, baseCvp: 5, baseDrive: 40, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 4, vt: 18, rr: 38, pinsp: 10, ps: 4, flow: 7, ti: 0.36, backupRr: 36 }
    },
    {
      id: 'ped_normal', profile: 'paediatric', kind: 'normal', sex: 'Female',
      name: 'Normal Paediatric Post-Op', tag: 'Normal · Child 6y F · PEWS 0', defaultAge: 6, initialNmba: 0.9,
      epr: { name: 'Baby Meera', mrn: 'PICU-02', dx: 'Post-Op Congenital Hernia Repair (Stable PICU)', allergies: 'NKDA', pmh: 'Healthy 6-year-old child, 21 kg, up to date on vaccines.' },
      patient: { crs: 25, raw: 13, shunt: 6, vdFrac: 0.34, vco2: 108, baseHco3: 23.5, baseLactate: 1.0, baseHr: 100, baseSbp: 98, baseDbp: 60, baseCvp: 6, baseDrive: 20, temp: 36.9, refTemp: 36.9, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'VC-CMV', fio2: 30, peep: 5, vt: 145, rr: 20, pinsp: 12, ps: 6, flow: 24, ti: 0.7, backupRr: 18 }
    },
    {
      id: 'ped_neo_rds', profile: 'paediatric', kind: 'abnormal', sex: 'Female',
      name: 'Neonatal RDS (Preterm)', tag: 'Neonate 7d · Low Crs · Surfactant', defaultAge: 0.02, initialNmba: 0,
      epr: { name: 'Baby of K.', mrn: 'NICU-09', dx: 'Preterm Neonatal RDS (31 weeks GA)', allergies: 'NKDA', pmh: 'Emergency LSCS, Apgar 6/8, grunting & retractions.' },
      interventionLabel: 'Administer Surfactant + Recruit',
      interventionPatch: { crs: 3.4, raw: 26, shunt: 12, vdFrac: 0.38, baseHr: 146, baseSbp: 64, baseDbp: 40 },
      patient: { crs: 1.6, raw: 34, shunt: 44, vdFrac: 0.56, vco2: 19, baseHco3: 20.5, baseLactate: 3.1, baseHr: 168, baseSbp: 56, baseDbp: 34, baseCvp: 6, baseDrive: 48, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PC-CMV', fio2: 70, peep: 6, vt: 18, rr: 46, pinsp: 13, ps: 8, flow: 8, ti: 0.35, backupRr: 40 }
    },
    {
      id: 'ped_mas_pphn', profile: 'paediatric', kind: 'abnormal', sex: 'Male',
      name: 'Meconium Aspiration / PPHN', tag: 'Neonate 3d M · Severe Shunt', defaultAge: 0.02, initialNmba: 0.9,
      epr: { name: 'Baby of Jyothi', mrn: 'NICU-11', dx: 'Meconium Aspiration Syndrome with Persistent Pulmonary Hypertension', allergies: 'NKDA', pmh: 'Post-term 41w GA, thick meconium liquor, labile SpO₂.' },
      interventionLabel: 'Start Inhaled Nitric Oxide (20 ppm)',
      interventionPatch: { shunt: 16, raw: 30, baseHr: 148, baseSbp: 66, baseDbp: 40 },
      patient: { crs: 2.4, raw: 46, shunt: 52, vdFrac: 0.56, vco2: 20, baseHco3: 18.5, baseLactate: 4.2, baseHr: 176, baseSbp: 54, baseDbp: 32, baseCvp: 8, baseDrive: 48, temp: 36.7, refTemp: 36.7, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'PC-CMV', fio2: 100, peep: 6, vt: 18, rr: 48, pinsp: 16, ps: 8, flow: 8, ti: 0.36, backupRr: 42 }
    },
    {
      id: 'ped_bronch', profile: 'paediatric', kind: 'abnormal', sex: 'Male',
      name: 'Infant Bronchiolitis / Croup', tag: 'Infant 8m M · High Raw', defaultAge: 0.67, initialNmba: 0,
      epr: { name: 'Baby Arjun', mrn: 'PICU-14', dx: 'Severe RSV Bronchiolitis / Airway Edema', allergies: 'NKDA', pmh: 'Term infant, 3 days coryza, subcostal retractions & wheeze.' },
      interventionLabel: 'Neb Epinephrine + Airway Suction',
      interventionPatch: { raw: 20, shunt: 10, vdFrac: 0.36, baseHr: 132, capnoShape: 'auto' },
      patient: { crs: 9.5, raw: 46, shunt: 34, vdFrac: 0.54, vco2: 56, baseHco3: 22.5, baseLactate: 2.0, baseHr: 158, baseSbp: 88, baseDbp: 52, baseCvp: 7, baseDrive: 36, temp: 38.2, refTemp: 38.2, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'PC-CMV', fio2: 50, peep: 5, vt: 58, rr: 30, pinsp: 16, ps: 10, flow: 14, ti: 0.50, backupRr: 26 }
    },
    {
      id: 'ped_fb_airway', profile: 'paediatric', kind: 'abnormal', sex: 'Male',
      name: 'Toddler Foreign Body Airway', tag: 'Toddler 2y M · Ball-Valve Obstruction', defaultAge: 2, initialNmba: 0,
      epr: { name: 'Master Karthik', mrn: 'PICU-18', dx: 'Suspected Peanut Aspiration (Right Main Bronchus Ball-Valve)', allergies: 'NKDA', pmh: 'Sudden choking episode while eating nuts, unilateral wheeze.' },
      interventionLabel: 'Rigid Bronchoscopy Foreign Body Removal',
      interventionPatch: { raw: 16, shunt: 8, baseHr: 116, capnoShape: 'auto' },
      patient: { crs: 14, raw: 48, shunt: 32, vdFrac: 0.52, vco2: 78, baseHco3: 22.0, baseLactate: 2.1, baseHr: 152, baseSbp: 96, baseDbp: 58, baseCvp: 8, baseDrive: 34, temp: 37.0, refTemp: 37.0, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'PC-CMV', fio2: 65, peep: 4, vt: 86, rr: 24, pinsp: 18, ps: 8, flow: 18, ti: 0.55, backupRr: 22 }
    },
    {
      id: 'ped_asthma', profile: 'paediatric', kind: 'abnormal', sex: 'Female',
      name: 'Paediatric Status Asthmaticus', tag: 'Child 7y F · Shark-Fin CO₂', defaultAge: 7, initialNmba: 0,
      epr: { name: 'Baby Diya', mrn: 'PICU-28', dx: 'Life-Threatening Acute Severe Asthma', allergies: 'Dust mites', pmh: 'Recurrent wheeze, failed back-to-back nebulizers in ED.' },
      interventionLabel: 'IV MgSO₄ + Continuous Salbutamol',
      interventionPatch: { raw: 15, shunt: 10, baseHr: 116, capnoShape: 'auto' },
      patient: { crs: 26, raw: 38, shunt: 28, vdFrac: 0.52, vco2: 125, baseHco3: 21.5, baseLactate: 2.3, baseHr: 148, baseSbp: 104, baseDbp: 64, baseCvp: 8, baseDrive: 28, temp: 37.2, refTemp: 37.2, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'sharkfin' },
      vent: { mode: 'PC-CMV', fio2: 50, peep: 4, vt: 155, rr: 22, pinsp: 19, ps: 10, flow: 26, ti: 0.65, backupRr: 18 }
    },
    {
      id: 'ped_dka', profile: 'paediatric', kind: 'abnormal', sex: 'Male',
      name: 'Paediatric DKA Acidosis', tag: 'Child 8y M · Kussmaul pH 7.12', defaultAge: 8, initialNmba: 0,
      epr: { name: 'Master Rohan', mrn: 'PICU-22', dx: 'New-Onset Type 1 DM with Severe DKA', allergies: 'NKDA', pmh: '2 weeks polyuria/polydipsia, vomiting, Kussmaul breathing.' },
      interventionLabel: '0.9% Saline 10 mL/kg + Insulin',
      interventionPatch: { baseHco3: 15.5, baseLactate: 1.8, baseHr: 112, baseSbp: 104, baseDbp: 62, baseDrive: 22, ibpDamping: 'normal' },
      patient: { crs: 29, raw: 12, shunt: 9, vdFrac: 0.34, vco2: 128, baseHco3: 9.2, baseLactate: 3.4, baseHr: 138, baseSbp: 86, baseDbp: 50, baseCvp: 3, baseDrive: 30, temp: 37.3, refTemp: 37.3, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 35, peep: 5, vt: 180, rr: 26, pinsp: 12, ps: 6, flow: 26, ti: 0.70, backupRr: 18 }
    },
    {
      id: 'ped_sepsis', profile: 'paediatric', kind: 'abnormal', sex: 'Male',
      name: 'Paediatric Septic Shock', tag: 'Child 4y M · Hypotensive Cold Shock', defaultAge: 4, initialNmba: 0,
      epr: { name: 'Master Sai', mrn: 'PICU-33', dx: 'Meningococcal / Cold Septic Shock', allergies: 'NKDA', pmh: 'High fever 24h, lethargy, CRT 4s, mottled extremities.' },
      interventionLabel: '20 mL/kg Fluid + Ceftriaxone + Epi',
      interventionPatch: { baseSbp: 92, baseDbp: 54, baseHr: 124, baseLactate: 2.2, baseHco3: 20.5, ibpDamping: 'normal' },
      patient: { crs: 18, raw: 15, shunt: 26, vdFrac: 0.44, vco2: 96, baseHco3: 16.5, baseLactate: 4.9, baseHr: 164, baseSbp: 66, baseDbp: 38, baseCvp: 3, baseDrive: 32, temp: 39.2, refTemp: 39.2, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PC-CMV', fio2: 60, peep: 6, vt: 115, rr: 26, pinsp: 15, ps: 8, flow: 20, ti: 0.65, backupRr: 20 }
    },
    {
      id: 'ped_svt', profile: 'paediatric', kind: 'abnormal', sex: 'Female',
      name: 'Paediatric SVT Crisis', tag: 'Child 10y F · HR 210 · Adenosine', defaultAge: 10, initialNmba: 0,
      epr: { name: 'Baby Ananya', mrn: 'PICU-39', dx: 'Narrow-Complex Supraventricular Tachycardia (WPW)', allergies: 'NKDA', pmh: 'Sudden palpitations, pale, dizzy, HR 210 regular.' },
      interventionLabel: 'IV Adenosine 0.1 mg/kg Rapid Flush',
      interventionPatch: { rhythm: 'NSR', baseHr: 92, baseSbp: 106, baseDbp: 64 },
      patient: { crs: 34, raw: 11, shunt: 8, vdFrac: 0.34, vco2: 140, baseHco3: 22.0, baseLactate: 2.4, baseHr: 210, baseSbp: 82, baseDbp: 50, baseCvp: 9, baseDrive: 24, temp: 36.8, refTemp: 36.8, rhythm: 'SVT', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 40, peep: 4, vt: 230, rr: 22, pinsp: 12, ps: 6, flow: 30, ti: 0.80, backupRr: 16 }
    },

    // ======================= 4. MATERNITY & ANTENATAL — 10 (STRICTLY FEMALE) =======================
    {
      id: 'mat_antenatal', profile: 'maternity', kind: 'normal', sex: 'Female', gestation: '34w GA (G1P0)',
      name: 'Normal Antenatal Assessment', tag: 'Normal · 25y F · 34w · MEOWS 0', defaultAge: 25, initialNmba: 0,
      epr: { name: 'Mrs. Kavya S.', mrn: 'OBS-398', dx: 'Routine Antenatal Day Assessment at 34w+1d GA (Normal)', allergies: 'NKDA', pmh: 'Healthy primigravida, good fetal movements, urine protein negative.' },
      ctg: { baseline: 140, variability: 'moderate', accelerations: true, decelType: 'none', contractionsPer10: 1 },
      patient: { crs: 54, raw: 8, shunt: 5, vdFrac: 0.34, vco2: 210, baseHco3: 21.5, baseLactate: 1.0, baseHr: 84, baseSbp: 114, baseDbp: 70, baseCvp: 7, baseDrive: 15, temp: 36.7, refTemp: 36.7, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 460, rr: 15, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_normal', profile: 'maternity', kind: 'normal', sex: 'Female', gestation: '39w GA (G2P1)',
      name: 'Normal Active Labour', tag: 'Normal · 27y F · 39w · Reassuring CTG', defaultAge: 27, initialNmba: 0,
      epr: { name: 'Mrs. Priya Devi', mrn: 'OBS-401', dx: 'Normal Active Labour at 39w+2d GA (6 cm dilated)', allergies: 'NKDA', pmh: 'G2P1L1, uncomplicated antenatal course, Hb 11.8 g/dL.' },
      ctg: { baseline: 138, variability: 'moderate', accelerations: true, decelType: 'none', contractionsPer10: 3 },
      patient: { crs: 52, raw: 8, shunt: 6, vdFrac: 0.34, vco2: 215, baseHco3: 21.5, baseLactate: 1.1, baseHr: 88, baseSbp: 118, baseDbp: 72, baseCvp: 7, baseDrive: 16, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 460, rr: 16, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_postnatal', profile: 'maternity', kind: 'normal', sex: 'Female', gestation: 'Postnatal Day 1 (P1)',
      name: 'Normal Postnatal Recovery', tag: 'Normal · 29y F · Post-LSCS · MEOWS 0', defaultAge: 29, initialNmba: 0,
      epr: { name: 'Mrs. Bhavani P.', mrn: 'OBS-405', dx: 'Day 1 Post-Elective LSCS (Stable Postnatal Ward)', allergies: 'NKDA', pmh: 'Healthy baby delivered, uterus well contracted, lochia normal, mobilizing.' },
      ctg: { baseline: 136, variability: 'moderate', accelerations: true, decelType: 'none', contractionsPer10: 1 },
      patient: { crs: 54, raw: 8, shunt: 5, vdFrac: 0.34, vco2: 200, baseHco3: 23.5, baseLactate: 1.0, baseHr: 78, baseSbp: 116, baseDbp: 72, baseCvp: 7, baseDrive: 14, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 460, rr: 14, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_preeclampsia', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '36w GA (G1P0)',
      name: 'Severe Preeclampsia (PET)', tag: '31y F · BP 174/108 · Late Decels', defaultAge: 31, initialNmba: 0,
      epr: { name: 'Mrs. Lakshmi K.', mrn: 'OBS-412', dx: 'Severe Preeclampsia with Severe Features (36w GA, +3 Proteinuria)', allergies: 'NKDA', pmh: 'Primigravida, frontal headache, visual blurring, 3+ clonus.' },
      ctg: { baseline: 146, variability: 'minimal', accelerations: false, decelType: 'late', contractionsPer10: 3 },
      interventionLabel: 'IV Labetalol 20mg + MgSO₄ 4g Load',
      interventionPatch: { baseSbp: 138, baseDbp: 86, baseHr: 86, shunt: 8 },
      interventionCtgPatch: { variability: 'moderate', decelType: 'none', accelerations: true },
      patient: { crs: 44, raw: 9, shunt: 14, vdFrac: 0.36, vco2: 215, baseHco3: 21.0, baseLactate: 1.9, baseHr: 102, baseSbp: 174, baseDbp: 108, baseCvp: 11, baseDrive: 18, temp: 36.9, refTemp: 36.9, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 30, peep: 0, vt: 450, rr: 18, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_eclampsia', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '35w GA (G1P0)',
      name: 'Eclampsia / Maternal Seizure', tag: '26y F · BP 186/114 · Fetal Brady', defaultAge: 26, initialNmba: 0,
      epr: { name: 'Mrs. Anitha R.', mrn: 'OBS-419', dx: 'Eclamptic Tonic-Clonic Seizure at 35w GA', allergies: 'NKDA', pmh: 'Unbooked primigravida, presented with severe HTN & generalized seizure.' },
      ctg: { baseline: 102, variability: 'absent', accelerations: false, decelType: 'prolonged', contractionsPer10: 4 },
      interventionLabel: 'MgSO₄ 4g IV + Left Tilt + High-Flow O₂',
      interventionPatch: { baseSbp: 142, baseDbp: 88, baseHr: 96, shunt: 10, baseDrive: 16 },
      interventionCtgPatch: { baseline: 136, variability: 'minimal', decelType: 'none' },
      patient: { crs: 38, raw: 12, shunt: 28, vdFrac: 0.44, vco2: 265, baseHco3: 18.0, baseLactate: 4.2, baseHr: 132, baseSbp: 186, baseDbp: 114, baseCvp: 13, baseDrive: 24, temp: 37.3, refTemp: 37.3, rhythm: 'STACH', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 60, peep: 4, vt: 440, rr: 24, pinsp: 12, ps: 6, flow: 45, ti: 0.9, backupRr: 14 }
    },
    {
      id: 'mat_pph', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: 'Postpartum (P2)',
      name: 'Major Postpartum Haemorrhage', tag: '29y F · PPH · Shock HR 134', defaultAge: 29, initialNmba: 0,
      epr: { name: 'Mrs. Swathi M.', mrn: 'OBS-425', dx: 'Major Primary Postpartum Haemorrhage (Uterine Atony, EBL >1.8 L)', allergies: 'NKDA', pmh: 'G2P2 vaginal delivery 25 min ago, boggy uterus, brisk bleeding.' },
      ctg: { baseline: 135, variability: 'moderate', accelerations: true, decelType: 'none', contractionsPer10: 1 },
      interventionLabel: 'Oxytocin + TXA 1g + 2U PRBC + Fluid',
      interventionPatch: { baseSbp: 108, baseDbp: 66, baseHr: 96, baseCvp: 7, baseLactate: 2.1, ibpDamping: 'normal' },
      patient: { crs: 52, raw: 8, shunt: 14, vdFrac: 0.42, vco2: 200, baseHco3: 18.5, baseLactate: 4.4, baseHr: 134, baseSbp: 78, baseDbp: 46, baseCvp: 2, baseDrive: 24, temp: 36.2, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 60, peep: 0, vt: 460, rr: 24, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_sepsis', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '38w GA (G2P1)',
      name: 'Maternal Sepsis / Chorioamnionitis', tag: '30y F · 39.1°C · Fetal Tach', defaultAge: 30, initialNmba: 0,
      epr: { name: 'Mrs. Deepika S.', mrn: 'OBS-431', dx: 'Chorioamnionitis & Maternal Sepsis (PROM 28 hrs)', allergies: 'Penicillin (rash)', pmh: '38w GA, foul-smelling liquor, uterine tenderness, rigors.' },
      ctg: { baseline: 176, variability: 'minimal', accelerations: false, decelType: 'variable', contractionsPer10: 4 },
      interventionLabel: 'IV Broad-Spectrum Abx + 1L Crystalloid',
      interventionPatch: { baseSbp: 110, baseDbp: 66, baseHr: 102, temp: 37.8, baseLactate: 1.9 },
      interventionCtgPatch: { baseline: 148, variability: 'moderate', decelType: 'none' },
      patient: { crs: 48, raw: 9, shunt: 18, vdFrac: 0.40, vco2: 235, baseHco3: 19.5, baseLactate: 3.6, baseHr: 128, baseSbp: 88, baseDbp: 52, baseCvp: 4, baseDrive: 24, temp: 39.1, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 40, peep: 0, vt: 460, rr: 24, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_spinal', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '39w GA (LSCS)',
      name: 'C-Section Spinal Hypotension', tag: '28y F · BP 76/44 · Aortocaval', defaultAge: 28, initialNmba: 0,
      epr: { name: 'Mrs. Divya V.', mrn: 'OBS-438', dx: 'Elective LSCS — Post-Spinal Aortocaval Compression', allergies: 'NKDA', pmh: '39w GA breech presentation, spinal Bupivacaine 10mg given 4 min ago.' },
      ctg: { baseline: 132, variability: 'minimal', accelerations: false, decelType: 'late', contractionsPer10: 2 },
      interventionLabel: 'Left Uterine Tilt + Phenylephrine + Fluid',
      interventionPatch: { baseSbp: 116, baseDbp: 70, baseHr: 84, ibpDamping: 'normal' },
      interventionCtgPatch: { baseline: 140, variability: 'moderate', decelType: 'none', accelerations: true },
      patient: { crs: 52, raw: 8, shunt: 10, vdFrac: 0.36, vco2: 205, baseHco3: 21.5, baseLactate: 1.5, baseHr: 118, baseSbp: 76, baseDbp: 44, baseCvp: 4, baseDrive: 18, temp: 36.7, refTemp: 36.7, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 40, peep: 0, vt: 450, rr: 18, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_abruption', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '37w GA (G3P2)',
      name: 'Placental Abruption / Distress', tag: '33y F · Woody Uterus · Fetal Brady', defaultAge: 33, initialNmba: 0,
      epr: { name: 'Mrs. Madhuri G.', mrn: 'OBS-442', dx: 'Concealed Placental Abruption with Acute Fetal Distress (37w GA)', allergies: 'NKDA', pmh: 'Constant abdominal pain, woody hard uterus, dark vaginal bleeding.' },
      ctg: { baseline: 96, variability: 'absent', accelerations: false, decelType: 'prolonged', contractionsPer10: 6 },
      interventionLabel: 'Cat-1 Emergency CS + 2U PRBC + Fluid',
      interventionPatch: { baseSbp: 106, baseDbp: 64, baseHr: 98, baseLactate: 2.2, ibpDamping: 'normal' },
      interventionCtgPatch: { baseline: 138, variability: 'moderate', decelType: 'none', contractionsPer10: 2 },
      patient: { crs: 48, raw: 9, shunt: 18, vdFrac: 0.42, vco2: 215, baseHco3: 18.0, baseLactate: 4.5, baseHr: 132, baseSbp: 80, baseDbp: 48, baseCvp: 3, baseDrive: 24, temp: 36.4, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 60, peep: 0, vt: 450, rr: 24, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'mat_afe', profile: 'maternity', kind: 'abnormal', sex: 'Female', gestation: '39w GA (Labour)',
      name: 'Amniotic Fluid Embolism (AFE)', tag: '34y F · Acute Hypoxia + Shock', defaultAge: 34, initialNmba: 0,
      epr: { name: 'Mrs. Srilakshmi', mrn: 'OBS-449', dx: 'Suspected Amniotic Fluid Embolism — Cardiopulmonary Collapse', allergies: 'NKDA', pmh: 'Sudden dyspnoea, cyanosis, hypotension & DIC immediately after ROM.' },
      ctg: { baseline: 88, variability: 'absent', accelerations: false, decelType: 'prolonged', contractionsPer10: 4 },
      interventionLabel: '100% O₂ + Norepinephrine + Massive Transfusion',
      interventionPatch: { baseSbp: 104, baseDbp: 62, baseHr: 104, shunt: 18, baseLactate: 2.8 },
      interventionCtgPatch: { baseline: 132, variability: 'minimal', decelType: 'none' },
      patient: { crs: 32, raw: 14, shunt: 48, vdFrac: 0.62, vco2: 215, baseHco3: 16.5, baseLactate: 5.8, baseHr: 144, baseSbp: 68, baseDbp: 40, baseCvp: 16, baseDrive: 28, temp: 36.5, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 100, peep: 6, vt: 420, rr: 28, pinsp: 14, ps: 6, flow: 50, ti: 0.9, backupRr: 14 }
    },

    // ======================= 5. STANDARD WARD — 8 (Normal + Abnormal) =======================
    {
      id: 'ward_stable', profile: 'standard', kind: 'normal', sex: 'Male',
      name: 'Normal Surgical Ward', tag: 'Normal · 45y M · NEWS2 0', defaultAge: 45, initialNmba: 0,
      epr: { name: 'R. Venkanna', mrn: 'WRD-102', dx: 'Day 1 Post-Op Appendectomy (General Ward)', allergies: 'NKDA', pmh: 'Healthy adult, mobilizing well, tolerating oral fluids.' },
      patient: { crs: 56, raw: 8, shunt: 5, vdFrac: 0.33, vco2: 200, baseHco3: 24.0, baseLactate: 1.0, baseHr: 76, baseSbp: 122, baseDbp: 76, baseCvp: 7, baseDrive: 14, temp: 36.8, refTemp: 36.8, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 480, rr: 14, pinsp: 10, ps: 4, flow: 40, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ward_med_normal', profile: 'standard', kind: 'normal', sex: 'Female',
      name: 'Normal Medical Admission', tag: 'Normal · 38y F · NEWS2 0', defaultAge: 38, initialNmba: 0,
      epr: { name: 'Mrs. Geetha N.', mrn: 'WRD-106', dx: 'Recovering Uncomplicated UTI — Ready for Discharge', allergies: 'NKDA', pmh: 'Afebrile 24 hrs, oral antibiotics tolerated, stable vitals.' },
      patient: { crs: 56, raw: 8, shunt: 5, vdFrac: 0.33, vco2: 195, baseHco3: 24.2, baseLactate: 0.9, baseHr: 74, baseSbp: 118, baseDbp: 74, baseCvp: 6, baseDrive: 14, temp: 36.7, refTemp: 36.7, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 460, rr: 14, pinsp: 10, ps: 4, flow: 40, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ward_sepsis', profile: 'standard', kind: 'abnormal', sex: 'Female',
      name: 'Ward Sepsis Deterioration', tag: '64y F · NEWS2 High · 39.0°C', defaultAge: 64, initialNmba: 0,
      epr: { name: 'Mrs. Sarojini', mrn: 'WRD-115', dx: 'Community-Acquired Pneumonia / Early Sepsis', allergies: 'NKDA', pmh: 'Type 2 DM, fever 39.0°C, newly confused, rigors.' },
      interventionLabel: 'Sepsis 6 Bundle (O₂ + Abx + Fluid)',
      interventionPatch: { baseSbp: 112, baseDbp: 68, baseHr: 92, shunt: 10, temp: 37.8 },
      patient: { crs: 44, raw: 11, shunt: 22, vdFrac: 0.42, vco2: 220, baseHco3: 19.5, baseLactate: 3.5, baseHr: 124, baseSbp: 86, baseDbp: 52, baseCvp: 4, baseDrive: 26, temp: 39.0, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 440, rr: 26, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'ward_stemi', profile: 'standard', kind: 'abnormal', sex: 'Male',
      name: 'Acute Chest Pain / STEMI', tag: '58y M · Anterior ST↑', defaultAge: 58, initialNmba: 0,
      epr: { name: 'B. Srinivas', mrn: 'WRD-128', dx: 'Acute Crushing Central Chest Pain (Anterior STEMI)', allergies: 'NKDA', pmh: 'Smoker, hyperlipidaemia, diaphoretic, radiating to left arm.' },
      patient: { crs: 48, raw: 10, shunt: 14, vdFrac: 0.36, vco2: 210, baseHco3: 22.5, baseLactate: 2.2, baseHr: 112, baseSbp: 94, baseDbp: 60, baseCvp: 11, baseDrive: 22, temp: 36.7, refTemp: 36.7, rhythm: 'STEMI', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 28, peep: 0, vt: 460, rr: 22, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'ward_opioid', profile: 'standard', kind: 'abnormal', sex: 'Female',
      name: 'Post-Op Opioid Oversede', tag: '50y F · RR 6 · SpO₂ 85%', defaultAge: 50, initialNmba: 0,
      epr: { name: 'Mrs. Sujatha', mrn: 'WRD-134', dx: 'Post-Op Morphine PCA Respiratory Depression', allergies: 'NKDA', pmh: 'Day 0 post-knee replacement, pinpoint pupils, drowsy (Voice).' },
      interventionLabel: 'IV Naloxone 0.4 mg + O₂ Mask',
      interventionPatch: { baseDrive: 15, shunt: 7, baseHr: 82 },
      patient: { crs: 52, raw: 10, shunt: 16, vdFrac: 0.40, vco2: 195, baseHco3: 25.0, baseLactate: 1.3, baseHr: 58, baseSbp: 104, baseDbp: 64, baseCvp: 7, baseDrive: 6, temp: 36.6, refTemp: 36.6, rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 21, peep: 0, vt: 340, rr: 6, pinsp: 10, ps: 4, flow: 35, ti: 1.0, backupRr: 12 }
    },
    {
      id: 'ward_afib', profile: 'standard', kind: 'abnormal', sex: 'Male',
      name: 'Fast Atrial Fibrillation', tag: '72y M · HR 148 Irregular', defaultAge: 72, initialNmba: 0,
      epr: { name: 'N. Satyanarayana', mrn: 'WRD-141', dx: 'New-Onset Rapid Atrial Fibrillation with Palpitations', allergies: 'NKDA', pmh: 'Hypertension, mitral regurgitation, breathless on exertion.' },
      patient: { crs: 50, raw: 10, shunt: 12, vdFrac: 0.38, vco2: 200, baseHco3: 23.0, baseLactate: 1.8, baseHr: 148, baseSbp: 98, baseDbp: 62, baseCvp: 10, baseDrive: 20, temp: 36.9, refTemp: 36.9, rhythm: 'AFIB', ibpDamping: 'normal', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 28, peep: 0, vt: 440, rr: 20, pinsp: 10, ps: 4, flow: 40, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'ward_gibleed', profile: 'standard', kind: 'abnormal', sex: 'Male',
      name: 'Upper GI Bleed / Shock', tag: '61y M · BP 82/48 · HR 128', defaultAge: 61, initialNmba: 0,
      epr: { name: 'P. Ramana', mrn: 'WRD-148', dx: 'Acute Haematemesis & Melaena — Hypovolaemic Shock', allergies: 'NSAIDs (peptic ulcer)', pmh: 'Chronic NSAID use for knee OA, 2 episodes coffee-ground vomiting.' },
      interventionLabel: '2U PRBC + IV Pantoprazole + 1L Fluid',
      interventionPatch: { baseSbp: 112, baseDbp: 68, baseHr: 94, baseLactate: 1.8, ibpDamping: 'normal' },
      patient: { crs: 54, raw: 8, shunt: 10, vdFrac: 0.38, vco2: 195, baseHco3: 19.5, baseLactate: 3.8, baseHr: 128, baseSbp: 82, baseDbp: 48, baseCvp: 2, baseDrive: 22, temp: 36.4, refTemp: 36.8, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'auto' },
      vent: { mode: 'PSV', fio2: 40, peep: 0, vt: 450, rr: 22, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    },
    {
      id: 'ward_anaphylaxis', profile: 'standard', kind: 'abnormal', sex: 'Female',
      name: 'Ward Drug Anaphylaxis', tag: '32y F · Stridor + Shock', defaultAge: 32, initialNmba: 0,
      epr: { name: 'Mrs. Sandhya', mrn: 'WRD-152', dx: 'Acute Anaphylaxis 5 min after IV Ceftriaxone', allergies: 'Beta-Lactam (ANAPHYLAXIS)', pmh: 'Urticaria, lip swelling, wheeze, BP 74/42, SpO₂ 88%.' },
      interventionLabel: 'IM Epinephrine 0.5mg + O₂ + 1L Fluid',
      interventionPatch: { baseSbp: 114, baseDbp: 70, baseHr: 96, raw: 10, shunt: 8, ibpDamping: 'normal', capnoShape: 'auto' },
      patient: { crs: 48, raw: 28, shunt: 28, vdFrac: 0.46, vco2: 205, baseHco3: 21.0, baseLactate: 3.1, baseHr: 134, baseSbp: 74, baseDbp: 42, baseCvp: 3, baseDrive: 26, temp: 36.9, refTemp: 36.9, rhythm: 'STACH', ibpDamping: 'high_ppv', capnoShape: 'sharkfin' },
      vent: { mode: 'PSV', fio2: 60, peep: 0, vt: 420, rr: 26, pinsp: 10, ps: 4, flow: 45, ti: 0.9, backupRr: 12 }
    }
  ];

  // Proportionally adapts any scenario's baseline physiology & vent settings to a chosen patient age
  E.scaleScenarioForAge = function (sc, targetAgeYears) {
    var baseAge = sc.defaultAge !== undefined ? sc.defaultAge : 45;
    var baseM = E.getAgeModel(baseAge);
    var newM = E.getAgeModel(targetAgeYears);

    var p = Object.assign({}, sc.patient);
    var v = Object.assign({}, sc.vent);

    if (Math.abs(baseAge - targetAgeYears) < 0.01) {
      return { patient: p, vent: v, ageModel: newM };
    }

    var crsRatio = p.crs / Math.max(1, baseM.crs);
    var rawRatio = p.raw / Math.max(1, baseM.raw);
    var vco2Ratio = p.vco2 / Math.max(5, baseM.vco2);
    var hrRatio = p.baseHr / Math.max(30, baseM.hr);
    var sbpRatio = p.baseSbp / Math.max(40, baseM.sbp);
    var dbpRatio = p.baseDbp / Math.max(25, baseM.dbp);
    var driveRatio = p.baseDrive / Math.max(8, baseM.rr);
    var vtRatio = v.vt / Math.max(10, baseM.vt);
    var rrRatio = v.rr / Math.max(8, baseM.rr);

    p.crs = Number(Math.max(1.2, Math.min(95, newM.crs * crsRatio)).toFixed(newM.ageYears < 1.5 ? 1 : 0));
    p.raw = Math.round(Math.max(4, Math.min(72, newM.raw * rawRatio)));
    p.vco2 = Math.round(Math.max(10, newM.vco2 * vco2Ratio));
    p.baseHr = Math.round(Math.max(32, Math.min(195, newM.hr * hrRatio)));
    p.baseSbp = Math.round(Math.max(44, Math.min(220, newM.sbp * sbpRatio)));
    p.baseDbp = Math.round(Math.max(24, Math.min(p.baseSbp - 14, newM.dbp * dbpRatio)));
    p.baseDrive = Math.round(Math.max(6, Math.min(newM.ranges.rrMax, newM.rr * driveRatio)));
    p.baseCvp = Math.round(Math.max(2, Math.min(22, newM.cvp + (p.baseCvp - baseM.cvp))));
    p.shunt = Math.round(Math.max(3, Math.min(60, p.shunt + (newM.shunt - baseM.shunt))));
    p.vdFrac = Number(Math.max(0.28, Math.min(0.72, p.vdFrac + (newM.vdFrac - baseM.vdFrac))).toFixed(2));

    var r = newM.ranges;
    v.vt = Math.max(r.vtMin, Math.min(r.vtMax, Math.round((newM.vt * vtRatio) / r.vtStep) * r.vtStep));
    v.rr = Math.max(r.rrMin, Math.min(r.rrMax, Math.round(newM.rr * rrRatio)));
    v.flow = Math.max(r.flowMin, Math.min(r.flowMax, Math.round(newM.flow / r.flowStep) * r.flowStep));
    v.ti = Math.max(r.tiMin, Math.min(r.tiMax, Number(newM.ti.toFixed(2))));

    if (newM.ageYears < 1.0 && (v.mode === 'VC-CMV' || v.mode === 'VCV')) {
      v.mode = sc.profile === 'anaesthesia' ? 'PCV' : 'PC-CMV';
      v.pinsp = Math.max(8, Math.min(24, Math.round((v.vt / Math.max(1.2, p.crs)) + 3)));
    }

    return { patient: p, vent: v, ageModel: newM };
  };

  // ------------------------------------------------------------------------
  // PROFILE-AWARE IV INFUSION PUMPS
  // ------------------------------------------------------------------------
  E.INFUSIONS = [
    {
      id: 'norepi', profiles: ['critical', 'anaesthesia', 'paediatric', 'maternity', 'standard'],
      name: 'Norepinephrine', unit: 'mcg/kg/min', min: 0, max: 1.0, step: 0.05,
      desc: 'α1 vasoconstrictor · ↑SBP/DBP, reflex ↓HR', tauSec: 3.5,
      effectsAtMax: { hr: -14, sbp: 68, dbp: 42, cvp: 3, raw: 0, crs: 0, drive: 0, hco3: -1.0, lactate: 1.2, shunt: 0 }
    },
    {
      id: 'phenylephrine', profiles: ['anaesthesia', 'maternity', 'critical'],
      name: 'Phenylephrine', unit: 'mcg/min', min: 0, max: 100, step: 10,
      desc: 'Pure α1 agonist · ↑↑BP, reflex ↓HR (Spinal/OT hypotension)', tauSec: 2.8,
      effectsAtMax: { hr: -20, sbp: 56, dbp: 36, cvp: 2, raw: 0, crs: 0, drive: 0, hco3: 0, lactate: 0.3, shunt: 0 }
    },
    {
      id: 'epi', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Epinephrine', unit: 'mcg/kg/min', min: 0, max: 0.5, step: 0.02,
      desc: 'α/β agonist · ↑↑HR/BP, ↓Raw bronchodilation, β2 ↑Lactate', tauSec: 3.0,
      effectsAtMax: { hr: 52, sbp: 62, dbp: 24, cvp: 1, raw: -12, crs: 2, drive: 2, hco3: -3.2, lactate: 3.6, shunt: -3 }
    },
    {
      id: 'propofol', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Propofol (TIVA)', unit: 'mcg/kg/min', min: 0, max: 150, step: 10,
      desc: 'IV hypnotic · ↓BIS, ↓BP, ↓HR, ↓Spontaneous drive', tauSec: 3.8,
      effectsAtMax: { hr: -12, sbp: -38, dbp: -24, cvp: -2, raw: -2, crs: 1, drive: -15, hco3: 0, lactate: 0.2, shunt: 0 }
    },
    {
      id: 'remifentanil', profiles: ['anaesthesia'],
      name: 'Remifentanil', unit: 'mcg/kg/min', min: 0, max: 0.4, step: 0.05,
      desc: 'Ultra-short opioid · Blunts surgical surge, ↓↓HR & Resp drive', tauSec: 2.2,
      effectsAtMax: { hr: -24, sbp: -28, dbp: -16, cvp: 0, raw: 0, crs: 0, drive: -22, hco3: 0, lactate: 0, shunt: 0 }
    },
    {
      id: 'fentanyl', profiles: ['critical', 'anaesthesia', 'paediatric', 'standard'],
      name: 'Fentanyl', unit: 'mcg/hr', min: 0, max: 200, step: 25,
      desc: 'Opioid analgesic · ↓HR, strong ↓Resp drive (Naloxone reversible)', tauSec: 4.5,
      effectsAtMax: { hr: -16, sbp: -14, dbp: -8, cvp: 0, raw: 0, crs: 0, drive: -18, hco3: 0, lactate: 0, shunt: 0 }
    },
    {
      id: 'dexmed', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Dexmedetomidine', unit: 'mcg/kg/hr', min: 0, max: 1.4, step: 0.1,
      desc: 'α2 agonist · Pronounced ↓HR/BP while preserving drive', tauSec: 5.0,
      effectsAtMax: { hr: -28, sbp: -20, dbp: -12, cvp: 0, raw: 0, crs: 0, drive: -2, hco3: 0, lactate: 0, shunt: 0 }
    },
    {
      id: 'dobutamine', profiles: ['critical', 'paediatric'],
      name: 'Dobutamine', unit: 'mcg/kg/min', min: 0, max: 20, step: 1,
      desc: 'β1 inotrope · ↑↑HR, ↑Pulse pressure, ↓CVP', tauSec: 3.5,
      effectsAtMax: { hr: 42, sbp: 30, dbp: -8, cvp: -4, raw: -2, crs: 2, drive: 0, hco3: 0.4, lactate: -0.6, shunt: -4 }
    },
    {
      id: 'cisatracurium', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Cisatracurium (NMBA)', unit: 'mcg/kg/min', min: 0, max: 3.0, step: 0.5,
      desc: 'Paralytic · TOF 0/4, abolishes effort & curare cleft, ↑Crs', tauSec: 4.0,
      effectsAtMax: { hr: 0, sbp: 0, dbp: 0, cvp: 0, raw: 0, crs: 5, drive: -40, hco3: 0, lactate: -0.3, shunt: -3 }
    },
    {
      id: 'labetalol_inf', profiles: ['maternity', 'critical'],
      name: 'Labetalol Infusion', unit: 'mg/hr', min: 0, max: 120, step: 10,
      desc: 'α/β blocker · Smoothly lowers PET/severe HTN & HR', tauSec: 4.0,
      effectsAtMax: { hr: -24, sbp: -52, dbp: -32, cvp: 0, raw: 2, crs: 0, drive: 0, hco3: 0, lactate: 0, shunt: 0 }
    },
    {
      id: 'mgso4_inf', profiles: ['maternity'],
      name: 'Magnesium Sulphate', unit: 'g/hr', min: 0, max: 2.0, step: 0.5,
      desc: 'Eclampsia prophylaxis · Mild vasodilation (monitor RR)', tauSec: 5.0,
      effectsAtMax: { hr: -6, sbp: -14, dbp: -10, cvp: 0, raw: -3, crs: 0, drive: -3, hco3: 0, lactate: 0, shunt: 0 }
    },
    {
      id: 'oxytocin_inf', profiles: ['maternity'],
      name: 'Oxytocin (Syntocinon)', unit: 'IU/hr', min: 0, max: 20, step: 2,
      desc: 'Uterotonic · Controls PPH tone (high dose: mild ↓BP, ↑HR)', tauSec: 3.5,
      effectsAtMax: { hr: 12, sbp: -10, dbp: -6, cvp: 0, raw: 0, crs: 0, drive: 0, hco3: 0, lactate: 0, shunt: 0 }
    }
  ];

  // ------------------------------------------------------------------------
  // PROFILE-AWARE STAT IV BOLUSES & RESCUE MEDS
  // ------------------------------------------------------------------------
  E.BOLUSES = [
    {
      id: 'salbutamol', profiles: ['critical', 'anaesthesia', 'paediatric', 'standard'],
      name: 'Salbutamol Neb', dose: '5 mg Neb', desc: '↓Raw · Bronchodilation (+HR, ↑SpO₂)', durationSec: 180,
      effects: { hr: 18, sbp: 4, dbp: -4, raw: -12, crs: 2, drive: 0, hco3: -0.5, lactate: 0.6, shunt: -5, co2Bump: 0 }
    },
    {
      id: 'nahco3', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'NaHCO₃ 8.4%', dose: '50 mEq IV', desc: '↑HCO₃⁻ & pH · Transient ↑EtCO₂', durationSec: 160,
      effects: { hr: 4, sbp: 6, dbp: 3, raw: 0, crs: 0, drive: 0, hco3: 4.0, lactate: -0.2, shunt: 0, co2Bump: 8.0 }
    },
    {
      id: 'furosemide', profiles: ['critical', 'paediatric', 'maternity', 'standard'],
      name: 'Furosemide', dose: '40 mg IV', desc: 'Diuresis · ↓Shunt (↑SpO₂), ↓CVP, ↑Crs', durationSec: 220,
      effects: { hr: 5, sbp: -10, dbp: -6, cvp: -4, raw: -2, crs: 7, drive: -2, hco3: 0.8, lactate: 0, shunt: -14, co2Bump: 0 }
    },
    {
      id: 'fluid', profiles: ['critical', 'anaesthesia', 'paediatric', 'maternity', 'standard'],
      name: 'Balanced Fluid', dose: '500 mL IV', desc: '↑Preload · ↑BP, ↓HR, ↓PPV', durationSec: 200,
      effects: { hr: -12, sbp: 18, dbp: 10, cvp: 3, raw: 0, crs: -1, drive: 0, hco3: 0.3, lactate: -0.4, shunt: 2, co2Bump: 0, ppvDelta: -6 }
    },
    {
      id: 'propofol_bolus', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Propofol Bolus', dose: '100 mg IV', desc: 'Induction · ↓BIS, ↓BP, ↓HR, ↓Drive', durationSec: 90,
      effects: { hr: -10, sbp: -28, dbp: -16, cvp: -2, raw: -2, crs: 0, drive: -14, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'rocuronium', profiles: ['critical', 'anaesthesia', 'paediatric'],
      name: 'Rocuronium', dose: '50 mg IV', desc: 'Intubation NMBA · TOF 0/4 · Clears Cleft', durationSec: 240,
      effects: { hr: 6, sbp: 0, dbp: 0, cvp: 0, raw: 0, crs: 4, drive: -40, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'neostigmine', profiles: ['anaesthesia', 'paediatric'],
      name: 'Neostigmine + Glyco', dose: '2.5 / 0.5 mg', desc: 'OT Reversal · Restores TOF 4/4 & Spont Breaths', durationSec: 240,
      reversesNmba: true,
      effects: { hr: 6, sbp: 2, dbp: 1, raw: 0, crs: 0, drive: 6, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'sugammadex', profiles: ['anaesthesia', 'critical'],
      name: 'Sugammadex', dose: '200 mg IV', desc: 'Rapid NMBA Reversal · Instant TOF 4/4 & Drive', durationSec: 240,
      reversesNmba: true,
      effects: { hr: 2, sbp: 4, dbp: 2, raw: 0, crs: 0, drive: 8, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'phenyl_bolus', profiles: ['anaesthesia', 'maternity'],
      name: 'Phenylephrine', dose: '100 mcg IV', desc: 'Rapid ↑BP, reflex ↓HR (Spinal/OT)', durationSec: 110,
      effects: { hr: -14, sbp: 26, dbp: 16, cvp: 1, raw: 0, crs: 0, drive: 0, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'ephedrine', profiles: ['anaesthesia', 'maternity'],
      name: 'Ephedrine', dose: '6 mg IV', desc: 'Mixed α/β · ↑BP & ↑HR (Brady-hypotension)', durationSec: 150,
      effects: { hr: 16, sbp: 22, dbp: 12, cvp: 0, raw: -2, crs: 0, drive: 0, hco3: 0, lactate: 0.2, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'dantrolene', profiles: ['anaesthesia'],
      name: 'Dantrolene', dose: '2.5 mg/kg IV', desc: 'MH Antidote · Reverses ↑EtCO₂, ↑Temp & Acidosis', durationSec: 300,
      reversesMH: true,
      effects: { hr: -24, sbp: -6, dbp: -4, raw: 0, crs: 4, drive: 0, hco3: 3.5, lactate: -2.4, shunt: -6, co2Bump: -22 }
    },
    {
      id: 'labetalol_bolus', profiles: ['maternity', 'standard', 'critical'],
      name: 'Labetalol IV', dose: '20 mg IV', desc: 'Controls severe PET hypertension & ↓HR', durationSec: 240,
      effects: { hr: -14, sbp: -30, dbp: -18, cvp: 0, raw: 0, crs: 0, drive: 0, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'mgso4_bolus', profiles: ['maternity'],
      name: 'MgSO₄ Load', dose: '4 g IV', desc: 'Stops/prevents Eclampsia · Mild ↓BP', durationSec: 260,
      effects: { hr: -6, sbp: -14, dbp: -10, cvp: 0, raw: -3, crs: 0, drive: -2, hco3: 0, lactate: -0.4, shunt: -2, co2Bump: 0 }
    },
    {
      id: 'txa_bolus', profiles: ['maternity', 'critical'],
      name: 'Tranexamic Acid', dose: '1 g IV', desc: 'Antifibrinolytic · Stabilizes PPH haemodynamics', durationSec: 240,
      effects: { hr: -6, sbp: 8, dbp: 5, cvp: 1, raw: 0, crs: 0, drive: 0, hco3: 0.4, lactate: -0.4, shunt: 0, co2Bump: 0, ppvDelta: -3 }
    },
    {
      id: 'atropine', profiles: ['critical', 'anaesthesia', 'paediatric', 'maternity', 'standard'],
      name: 'Atropine', dose: '0.6 mg IV', desc: 'Anticholinergic · ↑↑HR & BP', durationSec: 150,
      effects: { hr: 34, sbp: 10, dbp: 5, cvp: 0, raw: -2, crs: 0, drive: 0, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    },
    {
      id: 'naloxone', profiles: ['critical', 'anaesthesia', 'paediatric', 'standard'],
      name: 'Naloxone', dose: '0.4 mg IV', desc: 'Reverses Opioids · ↑Drive & HR', durationSec: 180,
      reversesOpioid: true,
      effects: { hr: 16, sbp: 12, dbp: 6, cvp: 0, raw: 0, crs: 0, drive: 10, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0 }
    }
  ];

  E.createInitialState = function () {
    var s = E.SCENARIOS[0];
    var am = E.getAgeModel(s.defaultAge);
    var infusionDoses = {};
    var infusionEffect = {};
    E.INFUSIONS.forEach(function (inf) {
      infusionDoses[inf.id] = 0;
      infusionEffect[inf.id] = 0;
    });

    return {
      scenarioId: s.id,
      scenarioName: s.name,
      patientAgeYears: am.ageYears,
      patientWeightKg: am.wt,
      patientSex: s.sex || 'Male',
      patientGestation: s.gestation || '',
      ageGroupLabel: am.group,
      nmbaBaseline: Number(s.initialNmba || 0),
      coupled: true,
      driveManualOverride: false,
      trendDurationSec: 0,
      patient: Object.assign({}, s.patient),
      targetPatient: Object.assign({}, s.patient),
      vent: Object.assign({ backupRr: 12 }, s.vent),
      ventHold: { type: null, untilMs: 0, pplat: 0, cstat: 0, totalPeep: 0, autoPeep: 0 },
      o2BoostUntilMs: 0,
      modules: { ecg: true, spo2: true, ibp: true, etco2: true, cvp: true },
      ibpScale: am.ibpScale,
      ibpZeroUntilMs: 0,
      manual: { hr: 78, spo2: 98, sbp: 122, dbp: 76, etco2: 36, rr: 14, cvp: 7, temp: 36.8 },
      infusionDoses: infusionDoses,
      infusionEffect: infusionEffect,
      activeBoluses: [],
      customDrugs: [],
      sim: {
        hr: 78.0, spo2: 98.2, sbp: 122.0, dbp: 76.0, etco2: 36.0,
        cvp: 7.0, ppv: 7.0, paco2: 40.0, pao2: 118.0, hco3: 24.0, lactate: 1.1
      },
      drugDeltas: {
        hr: 0, sbp: 0, dbp: 0, cvp: 0, raw: 0, crs: 0,
        drive: 0, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0, ppvDelta: 0
      },
      live: {
        hr: 78, spo2: 98, sbp: 122, dbp: 76, map: 91, ppv: 7,
        etco2: 36, rr: 14, cvp: 7, temp: 36.8,
        rhythm: 'NSR', ibpDamping: 'normal', capnoShape: 'normal',
        ppeak: 21, pplat: 16, pmean: 9, drivingP: 11, autoPeep: 0.0, totalPeep: 5.0,
        vte: 480, spontVte: 360, mve: 6.7, rrTot: 14, rrSet: 14, rrSpont: 0,
        patientTriggered: false, simvSpontFrac: 0, psvProBackup: false,
        curareDepth: 0, tof: 0,
        cstat: 55, rawEff: 8, shuntEff: 6, driveEff: 14,
        ieRatio: '1:2.3', rsbi: 29, effFio2: 30, tiEff: 1.0, teEff: 3.3, peakInspFlow: 45,
        ph: 7.40, paco2: 40, hco3: 24.0, be: 0.0, lactate: 1.1, pao2: 118, pfRatio: 393,
        limits: Object.assign({}, am.limits)
      },
      nibp: { sbp: 122, dbp: 76, map: 91, timeStr: 'auto', cycling: false },
      alarms: { level: 'none', messages: [], flashingBoxes: [], flags: {} },
      silenceUntilMs: 0,
      rowWeights: Object.assign({}, E.DEFAULT_ROW_WEIGHTS),
      rowWeightsRev: 0,
      paneSplitPct: 52,
      paneSplitRev: 0,
      facultyWidthPx: 325,
      updatedAt: Date.now()
    };
  };
})(window.Enesthesia);
