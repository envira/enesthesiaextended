/* ==========================================================================
   Enesthesia Clinical Simulation Suite v5.0 — Unified Age-Aware
   Cardiopulmonary, GE Avance CS2 & ICU Ventilator Mechanics,
   Patient-Triggered Spontaneous Breath Registration, Curare Cleft,
   Volatile Anaesthetic Gases (Mapleson MAC), Pharmacology (PK/PD) & ABG Engine
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  function clamp(v, min, max) {
    if (!isFinite(v)) return min;
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  function calcMAP(sbp, dbp) {
    return Math.round(dbp + (sbp - dbp) / 3);
  }

  function hasMechanicalPulse(rhythm) {
    return rhythm !== 'VF' && rhythm !== 'ASYSTOLE' && rhythm !== 'PEA';
  }

  function pao2ToSao2Frac(pao2, ph, tempC) {
    var t = typeof tempC === 'number' ? tempC : 37.0;
    var p50 = 26.8 * Math.pow(10, -0.48 * (ph - 7.40) + 0.024 * (t - 37.0));
    var p = Math.max(0.5, pao2);
    var n = 2.7;
    var pn = Math.pow(p, n);
    return pn / (pn + Math.pow(p50, n));
  }

  function spo2ToPao2(spo2Pct, ph, tempC) {
    var t = typeof tempC === 'number' ? tempC : 37.0;
    var p50 = 26.8 * Math.pow(10, -0.48 * (ph - 7.40) + 0.024 * (t - 37.0));
    var s = clamp(spo2Pct / 100, 0.35, 0.996);
    return clamp(p50 * Math.pow(s / (1 - s), 1 / 2.7), 22, 320);
  }

  function solveOxygenation(fio2Pct, setPeep, paco2, ph, tempC, shuntPct, mapVal, mapRef, rrTot, mechPulse) {
    var hb = 13.0;

    if (!mechPulse) {
      return { pao2: 32, spo2: 0, effShunt: clamp(shuntPct + 25, 25, 75) };
    }
    if (rrTot <= 0) {
      return { pao2: 36, spo2: 64, effShunt: clamp(shuntPct + 20, 20, 70) };
    }

    var recruit = shuntPct > 15
      ? clamp((setPeep - 5) * (shuntPct / 45) * 1.15, -6, 14)
      : clamp((setPeep - 5) * 0.25, -3, 3);
    var effShunt = clamp(shuntPct - recruit, 2.5, 65);

    var pao2Alv = Math.max(35, (fio2Pct / 100) * (760 - 47) - (paco2 / 0.8));
    var pcO2 = Math.max(32, pao2Alv - 4);

    var scO2 = pao2ToSao2Frac(pcO2, ph, tempC);
    var ccO2 = (1.34 * hb * scO2) + (0.0031 * pcO2);

    var mapDeficit = Math.max(0, (mapRef * 0.78) - mapVal);
    var avDiff = clamp(4.6 + mapDeficit * 0.11, 3.8, 7.8);

    var qsQt = effShunt / 100;
    var caO2 = ccO2 - (qsQt / Math.max(0.25, 1 - qsQt)) * avDiff;
    caO2 = clamp(caO2, 6.5, ccO2);

    var lo = 18.0;
    var hi = Math.min(620.0, pcO2);
    for (var i = 0; i < 18; i++) {
      var mid = 0.5 * (lo + hi);
      var cMid = (1.34 * hb * pao2ToSao2Frac(mid, ph, tempC)) + (0.0031 * mid);
      if (cMid < caO2) lo = mid;
      else hi = mid;
    }
    var pao2 = 0.5 * (lo + hi);
    var spo2 = clamp(pao2ToSao2Frac(pao2, ph, tempC) * 100, 42, 100);
    return { pao2: pao2, spo2: spo2, effShunt: effShunt };
  }

  function ensureSim(state) {
    if (!state.sim) {
      var L = state.live || {};
      state.sim = {
        hr: Number(L.hr) || 78,
        spo2: Number(L.spo2) || 98,
        sbp: Number(L.sbp) || 122,
        dbp: Number(L.dbp) || 76,
        etco2: Number(L.etco2) || 36,
        cvp: Number(L.cvp) || 7,
        ppv: Number(L.ppv) || 7,
        paco2: Number(L.paco2) || 40,
        pao2: Number(L.pao2) || 118,
        hco3: Number(L.hco3) || 24.0,
        lactate: Number(L.lactate) || 1.1
      };
    }
    var defs = { hr: 78, spo2: 98, sbp: 122, dbp: 76, etco2: 36, cvp: 7, ppv: 7, paco2: 40, pao2: 118, hco3: 24.0, lactate: 1.1 };
    Object.keys(defs).forEach(function (k) {
      if (!isFinite(state.sim[k])) state.sim[k] = defs[k];
    });
    return state.sim;
  }

  // Sum all active infusions, boluses, NMBA/TOF block, and Anaesthesia OT volatile gases
  function computeDrugAndGasDeltas(state, dt, nowMs, ageModel, snapImmediate) {
    var deltas = {
      hr: 0, sbp: 0, dbp: 0, cvp: 0, raw: 0, crs: 0,
      drive: 0, hco3: 0, lactate: 0, shunt: 0, co2Bump: 0, ppvDelta: 0
    };

    var naloxoneFactor = 0;
    var nmbaReversalFactor = 0;
    var dantroleneFactor = 0;
    var propofolBolusW = 0;
    var rocBolusW = 0;

    state.activeBoluses = (state.activeBoluses || []).filter(function (b) {
      return (nowMs - b.givenAtMs) < (b.durationSec || 120) * 1000;
    });

    // Pass 1: Detect reversal antidotes & key boluses
    state.activeBoluses.forEach(function (b) {
      var elapsed = Math.max(0, (nowMs - b.givenAtMs) / 1000);
      var dur = Math.max(10, b.durationSec || 120);
      var onset = Math.min(1, elapsed / 2.2);
      var decay = Math.max(0, 1 - Math.pow(elapsed / dur, 1.4));
      var w = onset * decay;
      if (b.reversesOpioid) naloxoneFactor = Math.max(naloxoneFactor, w);
      if (b.reversesNmba) nmbaReversalFactor = Math.max(nmbaReversalFactor, w);
      if (b.reversesMH) dantroleneFactor = Math.max(dantroleneFactor, w);
      if (b.id === 'propofol_bolus') propofolBolusW = Math.max(propofolBolusW, w);
      if (b.id === 'rocuronium') rocBolusW = Math.max(rocBolusW, w);
    });

    // If Neostigmine or Sugammadex was given, permanently clear baseline NMBA smoothly
    if (nmbaReversalFactor > 0.15 && state.nmbaBaseline > 0) {
      state.nmbaBaseline = Math.max(0, state.nmbaBaseline - dt * 0.45 * nmbaReversalFactor);
      if (state.nmbaBaseline < 0.02) state.nmbaBaseline = 0;
    }

    // Pass 2: Sum bolus effects
    state.activeBoluses.forEach(function (b) {
      var elapsed = Math.max(0, (nowMs - b.givenAtMs) / 1000);
      var dur = Math.max(10, b.durationSec || 120);
      var onset = Math.min(1, elapsed / 2.2);
      var decay = Math.max(0, 1 - Math.pow(elapsed / dur, 1.4));
      var w = onset * decay;
      var eff = b.effects || {};
      Object.keys(deltas).forEach(function (k) {
        if (typeof eff[k] === 'number') {
          var val = eff[k] * w;
          if (b.id === 'rocuronium' && k === 'drive' && nmbaReversalFactor > 0) {
            val *= (1 - 0.96 * nmbaReversalFactor);
          }
          deltas[k] += val;
        }
      });
    });

    // Pass 3: Continuous IV infusions
    var allInfusions = E.INFUSIONS.concat(
      (state.customDrugs || []).filter(function (d) { return d.type === 'infusion'; })
    );

    allInfusions.forEach(function (inf) {
      var targetDose = Number(state.infusionDoses[inf.id] || 0);
      var targetFrac = inf.max > 0 ? clamp(targetDose / inf.max, 0, 1) : 0;
      var curFrac = Number(state.infusionEffect[inf.id] || 0);
      var tau = Math.max(1.5, inf.tauSec || 4.0);
      var nextFrac = snapImmediate ? targetFrac : (curFrac + (targetFrac - curFrac) * (1 - Math.exp(-dt / tau)));
      if (Math.abs(nextFrac - targetFrac) < 0.0005) nextFrac = targetFrac;
      state.infusionEffect[inf.id] = nextFrac;

      if (nextFrac > 0) {
        var eff = inf.effectsAtMax || {};
        Object.keys(deltas).forEach(function (k) {
          if (typeof eff[k] === 'number') {
            var val = eff[k] * nextFrac;
            if ((inf.id === 'fentanyl' || inf.id === 'remifentanil') && k === 'drive' && naloxoneFactor > 0) {
              val *= (1 - 0.92 * naloxoneFactor);
            }
            if (inf.id === 'cisatracurium' && k === 'drive' && nmbaReversalFactor > 0) {
              val *= (1 - 0.85 * nmbaReversalFactor);
            }
            deltas[k] += val;
          }
        });
      }
    });

    // Age-proportional drug effect scaling
    var bpScale = clamp(ageModel.sbp / 122, 0.5, 1.15);
    var crsScale = clamp(ageModel.crs / 55, 0.08, 1.2);
    var rawScale = clamp(ageModel.raw / 8, 1.0, 3.0);
    var driveScale = clamp(ageModel.rr / 14, 1.0, 2.8);
    var hrScale = ageModel.ageYears >= 65 ? 0.82 : clamp(ageModel.hr / 78, 0.9, 1.35);

    deltas.hr *= hrScale;
    deltas.sbp *= bpScale;
    deltas.dbp *= bpScale;
    deltas.crs *= crsScale;
    deltas.raw *= rawScale;
    deltas.drive *= driveScale;

    // Unified Neuromuscular Blockade (NMBA) fraction & Train-Of-Four (TOF 0..4)
    var nmbaInf = Number(state.infusionEffect.cisatracurium || 0);
    var baseNmba = clamp(Number(state.nmbaBaseline || 0), 0, 1);
    var rawBlock = Math.max(baseNmba, rocBolusW * 1.15, nmbaInf);
    var nmbaBlock = clamp(rawBlock - (nmbaReversalFactor * 1.15), 0, 1);
    var tof = Math.round(clamp(4 * (1 - nmbaBlock), 0, 4));

    // ------------------------------------------------------------------
    // Pass 4: ANAESTHESIA OT VOLATILE GASES & WORKSTATION PHARMACODYNAMICS
    // ------------------------------------------------------------------
    var clin = state.clinical;
    var n2oActivePct = 0;

    if (clin && clin.profile === 'anaesthesia' && clin.anaesthesia) {
      var an = clin.anaesthesia;
      var ag = (E.VOLATILE_AGENTS && E.VOLATILE_AGENTS[an.agent]) ? E.VOLATILE_AGENTS[an.agent] : E.VOLATILE_AGENTS.Sevoflurane;
      var fgf = clamp(Number(an.fgf !== undefined ? an.fgf : 2.0), 0.5, 10.0);
      var dial = ag.id === 'Off' ? 0 : clamp(Number(an.dialAA !== undefined ? an.dialAA : an.etAA) || 0, 0, ag.maxDial);
      an.dialAA = dial;

      var fgfSpeed = clamp(0.45 + fgf * 0.25, 0.55, 2.6);
      var washTau = Math.max(1.2, ag.tauSec / fgfSpeed);
      var curEt = isFinite(an.etAA) ? Number(an.etAA) : dial;
      var nextEt = snapImmediate ? dial : (curEt + (dial - curEt) * (1 - Math.exp(-dt / washTau)));
      if (Math.abs(nextEt - dial) < 0.01) nextEt = dial;
      an.etAA = Number(nextEt.toFixed(2));
      an.fiAA = Number(lerp(nextEt, dial, 0.72).toFixed(2));

      // Desflurane rapid upward dial change triggers transient sympathetic surge
      var prevSurge = Number(an.desSurge || 0);
      if (ag.id === 'Desflurane' && (dial - curEt) > 1.8) {
        prevSurge = clamp(prevSurge + ((dial - curEt) * 0.14) * dt * 2.5, 0, 1.0);
      } else {
        prevSurge = snapImmediate ? 0 : (prevSurge * Math.exp(-dt / 5.5));
      }
      if (prevSurge < 0.01) prevSurge = 0;
      an.desSurge = Number(prevSurge.toFixed(3));

      var n2oDial = (nowMs < state.o2BoostUntilMs) ? 0 : clamp(Number(an.n2o) || 0, 0, 70);
      n2oActivePct = n2oDial;

      var mac1Vol = ag.id === 'Off' ? 1.0 : E.calcAgeAdjustedMac1(ag.mac40, ageModel.ageYears);
      var mac1N2o = E.calcAgeAdjustedMac1(105, ageModel.ageYears);
      var macVol = ag.id === 'Off' ? 0 : (nextEt / Math.max(0.2, mac1Vol));
      var macN2o = n2oDial / Math.max(40, mac1N2o);
      var totalMac = macVol + macN2o;
      an.mac = Number(totalMac.toFixed(2));

      if (macVol > 0.02) {
        var ageSens = ageModel.ageYears >= 65 ? 1.22 : 1.0;
        deltas.sbp += (ag.sbpPerMac * macVol * ageSens) * bpScale;
        deltas.dbp += (ag.dbpPerMac * macVol * ageSens) * bpScale;
        deltas.hr += (ag.hrPerMac * macVol) * hrScale;
        deltas.raw += (ag.rawPerMac * macVol) * rawScale;
        // Volatile suppresses spontaneous drive mildly at 0.5-1.0 MAC, strongly at >1.4 MAC
        deltas.drive += (ag.drivePerMac * Math.max(0, macVol - 0.35)) * driveScale;
      }

      if (prevSurge > 0.02) {
        deltas.hr += 24 * prevSurge * hrScale;
        deltas.sbp += 18 * prevSurge * bpScale;
        deltas.dbp += 10 * prevSurge * bpScale;
      }

      if (macN2o > 0.02) {
        deltas.sbp += 8 * macN2o * bpScale;
        deltas.hr += 4 * macN2o * hrScale;
        deltas.drive -= 2.5 * macN2o * driveScale;
      }

      var propInf = Number(state.infusionEffect.propofol || 0);
      var remiInf = Number(state.infusionEffect.remifentanil || 0);
      var dexInf = Number(state.infusionEffect.dexmed || 0);

      var bisDrop = (macVol * ag.bisPerMac) + (macN2o * 16) + (propInf * 38) + (propofolBolusW * 34) + (remiInf * 12) + (dexInf * 18);
      an.bis = Math.round(clamp(97 - bisDrop, 16, 98));
      an.tof = tof;

      if (state.scenarioId === 'ot_mh' && ag.id !== 'Off' && nextEt > 0.2 && dantroleneFactor < 0.3) {
        var mhBoost = clamp(macVol, 0.2, 1.5);
        deltas.hr += 14 * mhBoost;
        deltas.lactate += 1.2 * mhBoost;
      } else if (state.scenarioId === 'ot_mh' && (ag.id === 'Off' || nextEt <= 0.15)) {
        deltas.co2Bump -= 14;
        deltas.hr -= 12;
      }
    }

    state.drugDeltas = deltas;
    return {
      deltas: deltas,
      n2oActivePct: n2oActivePct,
      dantroleneFactor: dantroleneFactor,
      nmbaBlock: nmbaBlock,
      tof: tof
    };
  }

  function stepPatientTrend(state, dt) {
    var dur = state.trendDurationSec || 0;
    var numericKeys = ['crs', 'raw', 'shunt', 'vdFrac', 'vco2', 'baseHco3', 'baseLactate', 'baseHr', 'baseSbp', 'baseDbp', 'baseCvp', 'baseDrive', 'temp', 'refTemp'];
    if (dur <= 0.1) {
      numericKeys.forEach(function (k) {
        if (state.targetPatient[k] !== undefined) state.patient[k] = state.targetPatient[k];
      });
      state.patient.rhythm = state.targetPatient.rhythm;
      state.patient.ibpDamping = state.targetPatient.ibpDamping;
      state.patient.capnoShape = state.targetPatient.capnoShape;
      return;
    }
    var alpha = 1 - Math.exp(-dt / Math.max(1, dur * 0.35));
    numericKeys.forEach(function (k) {
      if (state.targetPatient[k] !== undefined) {
        var cur = state.patient[k] !== undefined ? state.patient[k] : state.targetPatient[k];
        state.patient[k] = lerp(cur, state.targetPatient[k], alpha);
      }
    });
    state.patient.rhythm = state.targetPatient.rhythm;
    state.patient.ibpDamping = state.targetPatient.ibpDamping;
    state.patient.capnoShape = state.targetPatient.capnoShape;
  }

  E.stepPhysiology = function (state, dt, nowMs, snapImmediate) {
    stepPatientTrend(state, dt);

    var ageModel = E.getAgeModel(state.patientAgeYears !== undefined ? state.patientAgeYears : 45);
    var res = computeDrugAndGasDeltas(state, dt, nowMs, ageModel, snapImmediate);
    var d = res.deltas;
    var p = state.patient;
    var v = state.vent;
    var L = state.live;
    var S = ensureSim(state);
    var r = ageModel.ranges;
    var profId = (state.clinical && state.clinical.profile) ? state.clinical.profile : 'critical';

    var crs = clamp(p.crs + d.crs, Math.max(0.8, r.crsMin * 0.7), Math.max(95, r.crsMax));
    var raw = clamp(p.raw + d.raw, 4, Math.max(42, r.rawMax + 6));
    var shunt = clamp(p.shunt + d.shunt, 3, 64);
    var baseVdFrac = typeof p.vdFrac === 'number' ? p.vdFrac : ageModel.vdFrac;

    var tempC = Number(p.temp) || 36.8;
    if (state.scenarioId === 'ot_mh' && res.dantroleneFactor > 0.1) {
      tempC = Math.max(36.9, tempC - 2.2 * res.dantroleneFactor);
    }
    var refTemp = typeof p.refTemp === 'number' ? p.refTemp : 36.8;
    var tempDelta = tempC - refTemp;

    // ------------------------------------------------------------------
    // SPONTANEOUS DRIVE & NMBA PARALYSIS COUPLING
    // ------------------------------------------------------------------
    var isFullyParalyzed = res.nmbaBlock >= 0.85;
    var chemoDrive = 0;
    if (!isFullyParalyzed) {
      var opioidBlunt = clamp(1 + Math.min(0, d.drive) / (18 * clamp(ageModel.rr / 14, 1.0, 2.5)), 0.15, 1.0);
      var co2Stim = (S.paco2 - 42) * 0.14 * clamp(ageModel.rr / 14, 1.0, 2.0);
      var o2Stim = Math.max(0, 91 - S.spo2) * 0.16 * clamp(ageModel.rr / 14, 1.0, 2.0);
      chemoDrive = clamp((co2Stim + o2Stim) * opioidBlunt, -3.5, 12.0);
    }

    var rawSpontDrive = clamp(p.baseDrive + d.drive + chemoDrive, 0, Math.max(42, r.rrMax + 6));
    // NMBA scales effective spontaneous breathing effort: 0 at TOF 0, ~65-85% rate (weaker Vt) at TOF 1-3, 100% at TOF 4
    var drive = isFullyParalyzed ? 0 : (res.nmbaBlock > 0.15 ? rawSpontDrive * clamp(1 - res.nmbaBlock * 0.35, 0.45, 0.95) : rawSpontDrive);
    var spontStrength = isFullyParalyzed ? 0 : clamp(1 - res.nmbaBlock * 0.65, 0.25, 1.0);

    var maxFio2WithN2o = Math.max(21, 100 - res.n2oActivePct);
    var effFio2 = (nowMs < state.o2BoostUntilMs) ? 100 : clamp(Math.min(v.fio2, maxFio2WithN2o), 21, 100);
    var setPeep = clamp(v.peep, 0, 24);
    var prevAutoPeep = Number(L.autoPeep) || 0;

    // ------------------------------------------------------------------
    // 1. GE AVANCE CS2 & ICU VENTILATOR MECHANICS + PATIENT BREATH REGISTRATION
    // ------------------------------------------------------------------
    var mode = v.mode || 'VC-CMV';
    var isVC = (mode === 'VC-CMV' || mode === 'VCV');
    var isPC = (mode === 'PC-CMV' || mode === 'PCV');
    var isVG = (mode === 'PRVC' || mode === 'PCV-VG');
    var isSimvVC = (mode === 'SIMV-VC');
    var isSimvPC = (mode === 'SIMV-PC');
    var isSimvVG = (mode === 'SIMV-PCV-VG');
    var isSimv = isSimvVC || isSimvPC || isSimvVG;
    var isPsvPro = (mode === 'PSVPro');
    var isManSpont = (mode === 'Man/Spont');
    var isPurePsv = (mode === 'PSV');

    var minVteAllowed = Math.max(6, Math.round(ageModel.wt * 2.2));
    var maxVteAllowed = Math.min(920, Math.max(40, Math.round(ageModel.wt * 14.5)));

    var rrSet = (isPurePsv || isPsvPro || isManSpont) ? 0 : v.rr;
    var rrSpont = 0;
    var rrTot = v.rr;
    var patientTriggered = false;
    var simvSpontFrac = 0;
    var psvProBackup = false;

    var vte = v.vt;
    var spontVte = v.vt;
    var ti = clamp(v.ti || ageModel.ti, 0.22, 2.2);
    var flowLpm = clamp(v.flow || ageModel.flow, 3, 90);
    var peakInspFlow = flowLpm;
    var ppeak = 20;
    var pplat = 15;
    var autoPeep = 0;

    // Spontaneous tidal volume when patient breathes on PS or Man/Spont
    var psVal = Math.max(0, Number(v.ps || 6));
    var pmusBase = clamp((3.2 + (drive - ageModel.rr) * 0.12) * spontStrength, 1.2, 6.5);
    var tauPS = raw * (crs / 1000);
    var tiSpont = clamp(ageModel.ti * 0.68 + tauPS * 0.55, r.tiMin, r.tiMax);
    var drivePspont = isManSpont
      ? clamp((5.5 + psVal * 0.6) * spontStrength, 2.0, 18)
      : clamp(psVal + pmusBase - prevAutoPeep * 0.4, 3, 28);
    spontVte = drive >= 2
      ? clamp(drivePspont * crs * 0.92 * (1 - Math.exp(-tiSpont / Math.max(0.06, tauPS))), minVteAllowed, maxVteAllowed)
      : 0;

    var spontRateInt = drive >= 2 ? Math.round(drive) : 0;

    if (isVC || isPC || isVG) {
      // Assist-Control / Mandatory modes: patient breaths register whenever spontaneous drive >= 2!
      if (spontRateInt > 0) {
        patientTriggered = true;
        rrTot = Math.max(v.rr, spontRateInt);
        rrSpont = spontRateInt;
      } else {
        patientTriggered = false;
        rrTot = v.rr;
        rrSpont = 0;
      }

      if (isVC) {
        vte = clamp(v.vt, minVteAllowed, maxVteAllowed);
        ti = clamp((vte / 1000) / (flowLpm / 60) + (ageModel.ageYears < 1 ? 0.08 : 0.15), r.tiMin, r.tiMax);
        peakInspFlow = flowLpm;
      } else if (isPC) {
        ti = clamp(v.ti || ageModel.ti, r.tiMin, r.tiMax);
        var fillPC = 1 - Math.exp(-ti / Math.max(0.06, raw * (crs / 1000)));
        var effPinsp = Math.max(2, v.pinsp - prevAutoPeep * 0.55);
        vte = clamp(effPinsp * crs * fillPC, minVteAllowed, maxVteAllowed);
        peakInspFlow = clamp((effPinsp / Math.max(4, raw)) * 60, 4, 88);
      } else {
        // PCV-VG (GE Avance CS2) / PRVC: auto-adjusts decelerating Pinsp to guarantee Vt target
        ti = clamp(v.ti || ageModel.ti, r.tiMin, r.tiMax);
        vte = clamp(v.vt, minVteAllowed, maxVteAllowed);
        peakInspFlow = clamp((vte / 1000) / Math.max(0.18, ti) * 95, 4, 85);
      }
    } else if (isSimv) {
      // SIMV modes: set mandatory breaths + interleaved spontaneous PS breaths registered!
      var extraSpont = Math.max(0, spontRateInt - v.rr);
      patientTriggered = spontRateInt > 0;
      rrTot = v.rr + extraSpont;
      rrSpont = spontRateInt;
      simvSpontFrac = rrTot > 0 ? (extraSpont / rrTot) : 0;

      var mandVte = v.vt;
      if (isSimvVC) {
        mandVte = clamp(v.vt, minVteAllowed, maxVteAllowed);
        ti = clamp((mandVte / 1000) / (flowLpm / 60) + (ageModel.ageYears < 1 ? 0.08 : 0.15), r.tiMin, r.tiMax);
        peakInspFlow = flowLpm;
      } else if (isSimvPC) {
        ti = clamp(v.ti || ageModel.ti, r.tiMin, r.tiMax);
        var fillSPC = 1 - Math.exp(-ti / Math.max(0.06, raw * (crs / 1000)));
        var effSP = Math.max(2, v.pinsp - prevAutoPeep * 0.55);
        mandVte = clamp(effSP * crs * fillSPC, minVteAllowed, maxVteAllowed);
        peakInspFlow = clamp((effSP / Math.max(4, raw)) * 60, 4, 88);
      } else {
        // SIMV-PCV-VG
        ti = clamp(v.ti || ageModel.ti, r.tiMin, r.tiMax);
        mandVte = clamp(v.vt, minVteAllowed, maxVteAllowed);
        peakInspFlow = clamp((mandVte / 1000) / Math.max(0.18, ti) * 95, 4, 85);
      }
      // Effective mean delivered Vte blends mandatory + spontaneous breaths
      vte = mandVte;
    } else if (isPsvPro) {
      // GE Avance CS2 PSVPro: spontaneous PS breaths + automatic Apnea Backup!
      if (spontRateInt > 0) {
        psvProBackup = false;
        patientTriggered = true;
        rrTot = spontRateInt;
        rrSpont = spontRateInt;
        ti = tiSpont;
        vte = spontVte;
        peakInspFlow = clamp((drivePspont / Math.max(4, raw)) * 60, 4, 85);
      } else {
        // Automatic Backup Ventilation engages on apnea!
        psvProBackup = true;
        patientTriggered = false;
        var bRr = clamp(Number(v.backupRr || 12), 6, 40);
        rrSet = bRr;
        rrTot = bRr;
        rrSpont = 0;
        ti = clamp(v.ti || ageModel.ti, r.tiMin, r.tiMax);
        var bPinsp = Math.max(10, Number(v.pinsp || 14));
        var bFill = 1 - Math.exp(-ti / Math.max(0.06, raw * (crs / 1000)));
        vte = clamp(bPinsp * crs * bFill, minVteAllowed, maxVteAllowed);
        peakInspFlow = clamp((bPinsp / Math.max(4, raw)) * 60, 4, 85);
      }
    } else {
      // Pure PSV or Manual/Spont (APL)
      rrTot = spontRateInt;
      rrSpont = spontRateInt;
      patientTriggered = spontRateInt > 0;
      if (rrTot === 0) {
        vte = 0;
        ti = ageModel.ti;
        peakInspFlow = 0;
      } else {
        ti = tiSpont;
        vte = spontVte;
        peakInspFlow = clamp((drivePspont / Math.max(4, raw)) * 60, 4, 85);
      }
    }

    var tCycle = rrTot > 0 ? (60 / rrTot) : 6.0;
    var te = Math.max(0.20, tCycle - ti);
    var tauExp = Math.max(0.08, raw * (crs / 1000) * 1.15);

    var trappedFrac = Math.exp(-te / tauExp);
    autoPeep = rrTot > 0 ? clamp((vte / crs) * trappedFrac * 1.15, 0, 14) : 0;
    if (autoPeep < 0.25) autoPeep = 0;
    var totalPeep = setPeep + autoPeep;

    var elasticP = vte / crs;
    if (isVC || isSimvVC) {
      var resP = (flowLpm / 60) * raw;
      pplat = totalPeep + elasticP;
      ppeak = pplat + resP;
    } else if (isPC || isSimvPC) {
      ppeak = setPeep + v.pinsp;
      pplat = Math.min(ppeak, totalPeep + elasticP);
    } else if (isVG || isSimvVG) {
      // PCV-VG / PRVC delivers square pressure at minimal Pinsp needed for target Vt
      pplat = totalPeep + elasticP;
      ppeak = Math.max(pplat + 1, pplat + (peakInspFlow / 60) * raw * 0.32);
    } else if (isPsvPro && psvProBackup) {
      var bP = Math.max(10, Number(v.pinsp || 14));
      ppeak = setPeep + bP;
      pplat = Math.min(ppeak, totalPeep + elasticP);
    } else if (isManSpont) {
      ppeak = rrTot > 0 ? (setPeep + 2.5 + psVal * 0.4) : setPeep;
      pplat = rrTot > 0 ? (setPeep + 1.5) : setPeep;
    } else {
      ppeak = rrTot > 0 ? (setPeep + psVal) : setPeep;
      pplat = rrTot > 0 ? Math.min(ppeak, totalPeep + elasticP * 0.85) : setPeep;
    }

    var drivingP = Math.max(0, pplat - totalPeep);
    var pmean = rrTot > 0 ? (totalPeep + (ppeak - totalPeep) * (ti / tCycle) * 0.65) : setPeep;

    // Minute ventilation accounts for blended mandatory + spontaneous breaths in SIMV
    var effMeanVte = isSimv && simvSpontFrac > 0
      ? (vte * (1 - simvSpontFrac) + spontVte * simvSpontFrac)
      : vte;
    var mve = (effMeanVte * rrTot) / 1000;
    var ieDen = Math.max(0.4, te / Math.max(0.15, ti));
    var ieRatio = ieDen >= 1 ? ('1:' + ieDen.toFixed(1)) : ((1 / ieDen).toFixed(1) + ':1');
    var rsbi = (effMeanVte > 5 && rrTot > 0) ? Math.round(rrTot / (effMeanVte / 1000)) : 0;

    if (state.ventHold.type && nowMs < state.ventHold.untilMs) {
      state.ventHold.pplat = pplat;
      state.ventHold.cstat = crs;
      state.ventHold.totalPeep = totalPeep;
      state.ventHold.autoPeep = autoPeep;
    } else if (state.ventHold.type && nowMs >= state.ventHold.untilMs) {
      state.ventHold.type = null;
    }

    // ------------------------------------------------------------------
    // 2. GAS EXCHANGE, METABOLIC TEMPERATURE COUPLING & LIVE ABG
    // ------------------------------------------------------------------
    var rhythm = p.rhythm;
    var mechPulse = hasMechanicalPulse(rhythm);

    var effVco2 = p.vco2 * Math.pow(1.07, tempDelta);
    if (state.scenarioId === 'ot_mh' && res.dantroleneFactor > 0.1) {
      effVco2 *= (1 - 0.52 * res.dantroleneFactor);
    }
    var effVdFrac = clamp(baseVdFrac + autoPeep * 0.012 + Math.max(0, (raw - ageModel.raw * 2.2) * 0.003), 0.25, 0.78);
    var minVa = Math.max(0.05, (ageModel.vco2 * 0.863) / 105);
    var va = rrTot > 0 ? Math.max(minVa, (effMeanVte * (1 - effVdFrac) * rrTot) / 1000) : minVa;
    var targetPaco2 = clamp((0.863 * effVco2) / va + d.co2Bump, 18, 105);

    var gasAlpha = snapImmediate ? 1.0 : (1 - Math.exp(-dt / 3.0));
    var metabAlpha = snapImmediate ? 1.0 : (1 - Math.exp(-dt / 4.2));
    var hemoAlpha = snapImmediate ? 1.0 : (1 - Math.exp(-dt / 1.6));

    var mapRef = calcMAP(ageModel.sbp, ageModel.dbp);
    var curMap = mechPulse ? (S.dbp + (S.sbp - S.dbp) / 3) : 0;
    var arrestLac = !mechPulse ? 4.5 : 0;
    var shockMapThresh = ageModel.limits.mapCrit;
    var targetLactate = clamp(p.baseLactate + d.lactate + arrestLac + (S.pao2 < 52 ? 1.6 : 0) + (mechPulse && curMap < shockMapThresh ? 1.4 : 0), 0.5, 16.0);
    S.lactate = lerp(S.lactate, targetLactate, metabAlpha);

    var lactDelta = Math.max(0, S.lactate - p.baseLactate);
    var targetHco3 = clamp(p.baseHco3 + d.hco3 - lactDelta * 0.75, 7.0, 44.0);
    S.hco3 = lerp(S.hco3, targetHco3, metabAlpha);

    var ph = 7.40;
    var be = 0.0;
    var pfRatio = 393;
    var spo2Target = 98;
    var etco2Target = 36;
    var effShuntOut = shunt;

    if (state.coupled) {
      S.paco2 = lerp(S.paco2, targetPaco2, gasAlpha);
      ph = clamp(6.1 + Math.log10(Math.max(4, S.hco3) / (0.03 * Math.max(10, S.paco2))), 6.80, 7.72);
      be = (S.hco3 - 24.4) + (14.8 * (ph - 7.40));

      var oxy = solveOxygenation(effFio2, setPeep, S.paco2, ph, tempC, shunt, curMap, mapRef, rrTot, mechPulse);
      effShuntOut = oxy.effShunt;
      S.pao2 = lerp(S.pao2, oxy.pao2, gasAlpha);
      spo2Target = mechPulse ? clamp(pao2ToSao2Frac(S.pao2, ph, tempC) * 100, 42, 100) : 0;
      pfRatio = Math.round(S.pao2 / (effFio2 / 100));

      var shockGrad = mechPulse ? Math.max(0, ageModel.limits.mapWarn - curMap) * 0.24 : 0;
      var etco2Grad = 3.0 + (oxy.effShunt * 0.16) + shockGrad;
      etco2Target = !mechPulse ? 8 : (rrTot === 0 ? 0 : clamp(S.paco2 - etco2Grad, 8, 95));
    } else {
      var manEtco2 = Number(state.manual.etco2) || 0;
      var manSpo2 = Number(state.manual.spo2) || 98;
      S.paco2 = manEtco2 > 0 ? clamp(manEtco2 + 4, 18, 105) : clamp(S.paco2, 40, 105);
      ph = clamp(6.1 + Math.log10(Math.max(4, S.hco3) / (0.03 * Math.max(10, S.paco2))), 6.80, 7.72);
      be = (S.hco3 - 24.4) + (14.8 * (ph - 7.40));
      S.pao2 = mechPulse ? spo2ToPao2(manSpo2, ph, tempC) : 32;
      pfRatio = Math.round(S.pao2 / (effFio2 / 100));
      spo2Target = mechPulse ? manSpo2 : 0;
      etco2Target = manEtco2;
    }

    // ------------------------------------------------------------------
    // 3. AGE-AWARE HEART-LUNG HEMODYNAMICS + RHYTHM + TEMPERATURE
    // ------------------------------------------------------------------
    var bpScale = clamp(ageModel.sbp / 122, 0.5, 1.15);
    var peepExcess = Math.max(0, totalPeep - 6);
    var peepBpDrop = peepExcess * 1.9 * bpScale;
    var peepHrComp = peepExcess * 1.1;
    var peepCvpRise = peepExcess * 0.45;
    var hypoxHr = (mechPulse && spo2Target < 90) ? (90 - spo2Target) * 0.85 : 0;
    var hypoxBpDrop = (mechPulse && spo2Target < 82) ? (82 - spo2Target) * 0.85 * bpScale : 0;
    var tempHr = tempDelta * 8.0;

    var baseHrForRhythm = p.baseHr;
    var baseSbpForRhythm = p.baseSbp;
    var baseDbpForRhythm = p.baseDbp;
    var lim = ageModel.limits;

    if (rhythm === 'SBRADY') {
      baseHrForRhythm = Math.min(Math.round(lim.hrLow * 0.82), p.baseHr);
    } else if (rhythm === 'STACH') {
      baseHrForRhythm = Math.max(Math.round(lim.hrHigh * 0.96), p.baseHr);
    } else if (rhythm === 'AFIB') {
      baseHrForRhythm = Math.max(Math.round(lim.hrHigh * 0.90), p.baseHr);
    } else if (rhythm === 'SVT') {
      baseHrForRhythm = Math.max(ageModel.ageYears < 2 ? 215 : 170, p.baseHr);
      baseSbpForRhythm = Math.min(Math.round(ageModel.sbp * 0.76), p.baseSbp);
      baseDbpForRhythm = Math.min(Math.round(ageModel.dbp * 0.76), p.baseDbp);
    } else if (rhythm === 'VT') {
      baseHrForRhythm = Math.max(ageModel.ageYears < 2 ? 195 : 160, p.baseHr);
      baseSbpForRhythm = Math.min(Math.round(ageModel.sbp * 0.68), p.baseSbp);
      baseDbpForRhythm = Math.min(Math.round(ageModel.dbp * 0.68), p.baseDbp);
    }

    var hrTarget = clamp(baseHrForRhythm + d.hr + peepHrComp + hypoxHr + tempHr, 24, 235);
    var sbpTarget = clamp(baseSbpForRhythm + d.sbp - peepBpDrop - hypoxBpDrop, 32, 235);
    var dbpTarget = clamp(baseDbpForRhythm + d.dbp - (peepBpDrop + hypoxBpDrop) * 0.55, 18, 140);
    if (dbpTarget > sbpTarget - 12) dbpTarget = Math.max(16, sbpTarget - 12);
    var cvpTarget = clamp(p.baseCvp + d.cvp + peepCvpRise, 0, 26);

    if (rhythm === 'VF' || rhythm === 'ASYSTOLE') {
      hrTarget = 0; sbpTarget = 0; dbpTarget = 0;
    } else if (rhythm === 'PEA') {
      sbpTarget = 0; dbpTarget = 0;
    }

    var lowBpThresh = Math.round(ageModel.sbp * 0.78);
    var ppvTarget = mechPulse
      ? clamp(6 + peepExcess * 0.75 + (sbpTarget < lowBpThresh ? 7 : 0) + (p.ibpDamping === 'high_ppv' ? 11 : 0) + d.ppvDelta, 3, 28)
      : 0;

    // ------------------------------------------------------------------
    // 4. INTEGRATE IN FULL FLOAT64, THEN COMMIT DISPLAY VALUES TO state.live
    // ------------------------------------------------------------------
    if (state.coupled) {
      S.hr = (mechPulse || rhythm === 'PEA') ? lerp(S.hr, hrTarget, hemoAlpha) : 0;
      if (mechPulse) {
        S.spo2 = lerp(S.spo2, spo2Target, gasAlpha);
        S.sbp = lerp(S.sbp, sbpTarget, hemoAlpha);
        S.dbp = lerp(S.dbp, dbpTarget, hemoAlpha);
        S.etco2 = lerp(S.etco2, etco2Target, gasAlpha);
        S.ppv = lerp(S.ppv, ppvTarget, hemoAlpha);
      } else {
        S.spo2 = 0; S.sbp = 0; S.dbp = 0;
        S.etco2 = lerp(S.etco2, 8, gasAlpha);
        S.ppv = 0;
      }
      S.cvp = lerp(S.cvp, cvpTarget, hemoAlpha);

      var hrv = 0;
      if (mechPulse && (rhythm === 'NSR' || rhythm === 'STACH' || rhythm === 'SBRADY')) {
        hrv = Math.sin((nowMs / 1000) * ((Math.max(8, rrTot) / 60) * Math.PI * 2)) * 0.8;
      }

      L.hr = (mechPulse || rhythm === 'PEA') ? Math.max(0, Math.round(S.hr + hrv)) : 0;
      L.spo2 = mechPulse ? Math.round(clamp(S.spo2, 42, 100)) : 0;
      L.sbp = mechPulse ? Math.round(S.sbp) : 0;
      L.dbp = mechPulse ? Math.round(S.dbp) : 0;
      L.etco2 = Math.round(Math.max(0, S.etco2));
      L.rr = rrTot;
      L.cvp = Math.round(S.cvp);
      L.ppv = mechPulse ? Math.round(S.ppv) : 0;
      L.temp = Number(tempC.toFixed(1));
    } else {
      var mSbp = Math.round(state.manual.sbp);
      var mDbp = Math.min(Math.round(state.manual.dbp), Math.max(18, mSbp - 12));
      L.hr = (mechPulse || rhythm === 'PEA') ? Math.round(state.manual.hr) : 0;
      L.spo2 = mechPulse ? Math.round(state.manual.spo2) : 0;
      L.sbp = mechPulse ? mSbp : 0;
      L.dbp = mechPulse ? mDbp : 0;
      L.etco2 = Math.round(state.manual.etco2);
      L.rr = rrTot;
      L.cvp = Math.round(state.manual.cvp);
      L.ppv = mechPulse ? Math.round(ppvTarget) : 0;
      L.temp = Number(Number(state.manual.temp).toFixed(1));
      S.hr = L.hr; S.spo2 = L.spo2; S.sbp = L.sbp; S.dbp = L.dbp; S.etco2 = L.etco2; S.cvp = L.cvp;
    }

    L.map = mechPulse ? calcMAP(L.sbp, L.dbp) : 0;
    L.rhythm = rhythm;
    L.ibpDamping = p.ibpDamping;

    // Capnogram morphology (Auto detects Apnea, Shark-Fin, and OT Curare Cleft!)
    var isMandatoryOrSimv = isVC || isPC || isVG || isSimv;
    var curareAuto = (
      profId === 'anaesthesia' &&
      patientTriggered &&
      rrTot > 0 &&
      (isMandatoryOrSimv || (res.tof >= 1 && res.tof <= 3))
    );

    if (p.capnoShape === 'auto') {
      var sharkThresh = Math.max(18, ageModel.raw * 2.1);
      if (rrTot === 0) L.capnoShape = 'apnea';
      else if (raw >= sharkThresh) L.capnoShape = 'sharkfin';
      else if (curareAuto) L.capnoShape = 'curare';
      else L.capnoShape = 'normal';
    } else {
      L.capnoShape = p.capnoShape;
    }
    L.curareDepth = (L.capnoShape === 'curare') ? clamp(0.36 + spontStrength * 0.20, 0.35, 0.56) : 0;
    L.tof = res.tof;

    L.ppeak = Math.round(ppeak);
    L.pplat = Math.round(pplat);
    L.pmean = Math.round(pmean);
    L.drivingP = Math.round(drivingP);
    L.autoPeep = Number(autoPeep.toFixed(1));
    L.totalPeep = Number(totalPeep.toFixed(1));
    L.vte = Math.round(effMeanVte);
    L.mandVte = Math.round(vte);
    L.spontVte = Math.round(spontVte);
    L.mve = Number(mve.toFixed(mve < 2.0 ? 2 : 1));
    L.rrTot = rrTot;
    L.rrSet = rrSet;
    L.rrSpont = rrSpont;
    L.patientTriggered = patientTriggered;
    L.simvSpontFrac = simvSpontFrac;
    L.psvProBackup = psvProBackup;
    L.cstat = ageModel.ageYears < 1.5 ? Number(crs.toFixed(1)) : Math.round(crs);
    L.rawEff = Math.round(raw);
    L.shuntEff = Math.round(effShuntOut);
    L.driveEff = Math.round(drive);
    L.ieRatio = ieRatio;
    L.rsbi = rsbi;
    L.effFio2 = Math.round(effFio2);
    L.tiEff = ti;
    L.teEff = te;
    L.peakInspFlow = Math.round(peakInspFlow);
    L.limits = Object.assign({}, lim);

    L.ph = Number(ph.toFixed(2));
    L.paco2 = Math.round(S.paco2);
    L.hco3 = Number(S.hco3.toFixed(1));
    L.be = Number(be.toFixed(1));
    L.lactate = Number(S.lactate.toFixed(1));
    L.pao2 = Math.round(S.pao2);
    L.pfRatio = pfRatio;

    // ------------------------------------------------------------------
    // 5. EVALUATE AGE-ADJUSTED CLINICAL ALARMS (with Hysteresis)
    // ------------------------------------------------------------------
    var crits = [];
    var warns = [];
    var flash = [];
    var prevFlags = (state.alarms && state.alarms.flags) ? state.alarms.flags : {};
    var flags = {};

    var hrEval = Math.round(S.hr);
    var spo2Eval = S.spo2;
    var isMat = profId === 'maternity';

    if (!mechPulse) {
      flags.arrest = true;
      crits.push('CARDIAC ARREST (' + L.rhythm + ')');
      flash.push('ecg', 'ibp', 'spo2');
    } else {
      if (state.modules.ecg) {
        var hrCritOn = (hrEval < lim.hrCritLow || hrEval > lim.hrCritHigh) || (prevFlags.hrCrit && (hrEval < lim.hrCritLow + 3 || hrEval > lim.hrCritHigh - 3));
        var hrWarnOn = (hrEval < lim.hrLow || hrEval > lim.hrHigh) || (prevFlags.hrWarn && (hrEval < lim.hrLow + 3 || hrEval > lim.hrHigh - 3));
        if (hrCritOn) { flags.hrCrit = true; crits.push('HR CRITICAL (' + L.hr + ')'); flash.push('ecg'); }
        else if (hrWarnOn) { flags.hrWarn = true; warns.push('HR OUT OF RANGE (' + L.hr + ')'); }
      }

      if (state.modules.spo2) {
        var spo2CritOn = (spo2Eval < 86) || (prevFlags.spo2Crit && spo2Eval < 87.5);
        var spo2WarnOn = (spo2Eval < 92) || (prevFlags.spo2Warn && spo2Eval < 93.2);
        if (spo2CritOn) { flags.spo2Crit = true; crits.push('SEVERE HYPOXIA SpO₂ ' + L.spo2 + '%'); flash.push('spo2'); }
        else if (spo2WarnOn) { flags.spo2Warn = true; warns.push('LOW SpO₂ ' + L.spo2 + '%'); }
      }

      var bpMonitorActive = (state.modules.ibp && L.ibpDamping !== 'line_off' && nowMs >= state.ibpZeroUntilMs) || isMat;
      if (bpMonitorActive) {
        var petCrit = isMat && (L.sbp >= 160 || L.dbp >= 110);
        var bpCritOn = (L.map < lim.mapCrit) || petCrit || (prevFlags.bpCrit && (L.map < lim.mapCrit + 2 || (isMat && L.sbp >= 156)));
        var bpWarnOn = (L.map < lim.mapWarn || L.sbp > lim.sbpHigh) || (prevFlags.bpWarn && (L.map < lim.mapWarn + 2 || L.sbp > lim.sbpHigh - 3));
        if (bpCritOn) {
          flags.bpCrit = true;
          crits.push(petCrit ? ('SEVERE HTN / PET ' + L.sbp + '/' + L.dbp) : ('SEVERE HYPOTENSION MAP ' + L.map));
          flash.push('ibp');
        } else if (bpWarnOn) {
          flags.bpWarn = true;
          warns.push('BP ALERT ' + L.sbp + '/' + L.dbp);
        }
      }
    }

    if (L.rrTot === 0 || L.capnoShape === 'apnea') {
      flags.apnea = true;
      crits.push('APNEA DETECTED');
      flash.push('etco2');
    } else if (state.modules.etco2) {
      var co2WarnOn = (L.etco2 > 55 || L.etco2 < 24) || (prevFlags.co2Warn && (L.etco2 > 53 || L.etco2 < 26));
      if (co2WarnOn) { flags.co2Warn = true; warns.push('EtCO₂ ' + L.etco2 + ' mmHg'); }
    }

    var highPpeakCrit = ageModel.ageYears < 1.5 ? 30 : 38;
    var highPpeakWarn = ageModel.ageYears < 1.5 ? 25 : 32;
    var showVentAlarms = (profId === 'critical' || profId === 'anaesthesia' || profId === 'paediatric');
    if (showVentAlarms) {
      if (psvProBackup) { warns.push('PSVPro APNEA BACKUP ACTIVE'); }
      var ppCritOn = (L.ppeak >= highPpeakCrit) || (prevFlags.ppCrit && L.ppeak >= highPpeakCrit - 1);
      var ppWarnOn = (L.ppeak >= highPpeakWarn) || (prevFlags.ppWarn && L.ppeak >= highPpeakWarn - 1);
      if (ppCritOn) { flags.ppCrit = true; crits.push('HIGH AIRWAY PRESSURE Ppeak ' + L.ppeak); }
      else if (ppWarnOn) { flags.ppWarn = true; warns.push('ELEVATED Ppeak ' + L.ppeak); }

      var apWarnOn = (L.autoPeep >= 3.0) || (prevFlags.apWarn && L.autoPeep >= 2.5);
      if (apWarnOn) { flags.apWarn = true; warns.push('AUTO-PEEP ' + L.autoPeep + ' cmH₂O'); }
    }

    if (crits.length > 0) {
      state.alarms = { level: 'critical', messages: crits.concat(warns), flashingBoxes: flash, flags: flags };
    } else if (warns.length > 0) {
      state.alarms = { level: 'warning', messages: warns, flashingBoxes: flash, flags: flags };
    } else {
      state.alarms = { level: 'none', messages: [], flashingBoxes: [], flags: {} };
    }
  };

  E.calcMAP = calcMAP;
  E.hasMechanicalPulse = hasMechanicalPulse;
})(window.Enesthesia);
