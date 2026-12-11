/* ==========================================================================
   Enesthesia Clinical Simulation Suite v5.0 — Crisp 60 FPS High-DPI Canvas
   Waveform Engine: GE Avance CS2 & ICU Modes, Patient Trigger Dips,
   Synchronized EtCO2 Curare Cleft, Live Respiration-Synced P-V & F-V Loops
   ========================================================================== */

window.Enesthesia = window.Enesthesia || {};

(function (E) {
  'use strict';

  function gaussian(x, mean, std, amp) {
    var d = (x - mean) / std;
    return amp * Math.exp(-0.5 * d * d);
  }

  // ------------------------------------------------------------------------
  // Dynamic Age-Aware Axis Scales (shared with UI overlay labels)
  // ------------------------------------------------------------------------
  function getAxisScales(state) {
    var L = state.live || {};
    var v = state.vent || {};
    var maxPaw = (L.ppeak || 21) > 42 ? 65 : 45;

    var refVol = Math.max(L.mandVte || L.vte || 0, v.vt || 0);
    var maxVol = 750;
    if (refVol <= 45) maxVol = 60;
    else if (refVol <= 110) maxVol = 140;
    else if (refVol <= 260) maxVol = 320;
    else if (refVol <= 700) maxVol = 750;
    else maxVol = 920;

    var refFlow = Math.max(L.peakInspFlow || 0, v.flow || 0);
    var maxFlow = 65;
    if (refFlow <= 14) maxFlow = 18;
    else if (refFlow <= 28) maxFlow = 35;
    else if (refFlow <= 60) maxFlow = 65;
    else maxFlow = 90;

    var maxEtco2 = (L.etco2 || 36) > 55 ? 95 : 65;
    var maxCvp = (L.cvp || 7) > 17 ? 30 : 22;

    return {
      maxPaw: maxPaw,
      maxVol: maxVol,
      maxFlow: maxFlow,
      maxEtco2: maxEtco2,
      maxCvp: maxCvp
    };
  }

  // ------------------------------------------------------------------------
  // Physiological Waveform Samplers
  // ------------------------------------------------------------------------
  function sampleECG(phase, rhythm, tSec) {
    if (rhythm === 'ASYSTOLE') {
      return 0.015 * Math.sin(tSec * 2.4);
    }
    if (rhythm === 'VF') {
      return (
        0.34 * Math.sin(tSec * 29.0) +
        0.24 * Math.sin(tSec * 41.3 + 1.1) +
        0.16 * Math.cos(tSec * 19.7)
      );
    }
    if (rhythm === 'VT') {
      var v = Math.sin(phase * Math.PI * 2);
      var wide = gaussian(phase, 0.25, 0.09, 0.92) - gaussian(phase, 0.52, 0.11, 0.52);
      return 0.15 * v + wide;
    }

    var pWave = 0;
    if (rhythm === 'AFIB') {
      pWave = 0.045 * Math.sin(tSec * 37.0) + 0.03 * Math.cos(tSec * 51.0);
    } else if (rhythm !== 'SVT') {
      pWave = gaussian(phase, 0.15, 0.028, 0.13);
    }

    var qWave = -gaussian(phase, 0.26, 0.008, 0.12);
    var rWave = gaussian(phase, 0.285, 0.011, 1.0);
    var sWave = -gaussian(phase, 0.312, 0.010, 0.24);
    var stSeg = rhythm === 'STEMI' ? gaussian(phase, 0.42, 0.08, 0.34) : 0;
    var tWave = gaussian(phase, 0.54, 0.052, rhythm === 'STEMI' ? 0.38 : 0.24);

    return pWave + qWave + rWave + sWave + stSeg + tWave;
  }

  function samplePleth(phase, live) {
    if (!E.hasMechanicalPulse(live.rhythm) || live.spo2 <= 0) return 0.02;
    var p = (phase + 0.82) % 1;
    var primary = gaussian(p, 0.24, 0.085, 0.88);
    var dicrotic = gaussian(p, 0.48, 0.095, 0.34);
    var ampScale = Math.max(0.32, Math.min(1.0, (live.sbp - 22) / 75));
    return (primary + dicrotic) * ampScale;
  }

  function sampleIBP(phase, live, respPhase, state, nowMs) {
    if (!state.modules.ibp || live.ibpDamping === 'line_off') return 0;
    if (nowMs < state.ibpZeroUntilMs) return 0;
    if (!E.hasMechanicalPulse(live.rhythm)) return 4;

    var p = (phase + 0.86) % 1;
    var sbp = live.sbp;
    var dbp = live.dbp;
    var map = live.map;
    var damp = live.ibpDamping;

    var ppvFrac = (live.ppv / 100) * 0.5;
    var respMod = 1 + ppvFrac * Math.sin(respPhase * Math.PI * 2);

    var pulse = (sbp - dbp) * respMod;
    var base = dbp;
    var shape = 0;

    if (damp === 'overdamped') {
      var narrow = pulse * 0.55;
      base = map - narrow * 0.38;
      shape = gaussian(p, 0.30, 0.14, 0.92) + gaussian(p, 0.56, 0.16, 0.28);
      return Math.max(0, base + narrow * shape);
    }

    var upstroke = gaussian(p, 0.20, 0.055, 0.98);
    var notchDip = -gaussian(p, 0.38, 0.032, 0.16);
    var dicrotic = gaussian(p, 0.46, 0.095, 0.44);
    var runoff = gaussian(p, 0.68, 0.18, 0.16);
    shape = upstroke + notchDip + dicrotic + runoff;

    if (damp === 'underdamped') {
      shape += gaussian(p, 0.175, 0.018, 0.34) - gaussian(p, 0.215, 0.016, 0.20) + gaussian(p, 0.255, 0.018, 0.12);
    }

    return Math.max(0, base + pulse * Math.max(0, shape));
  }

  // ------------------------------------------------------------------------
  // Workstation-Correlated Capnogram Sampler (Phase-Locked to Paw/Flow/Vol!)
  // Includes Normal, Shark-Fin, Curare Cleft (OT Spont Effort), & Hold States
  // ------------------------------------------------------------------------
  function sampleEtCO2(respPhase, state, nowMs, breathIsSpont) {
    var live = state.live;
    if (live.capnoShape === 'apnea' || live.rrTot <= 0 || live.etco2 <= 0) return 0;

    var holdType = (state.ventHold && state.ventHold.type && nowMs < state.ventHold.untilMs) ? state.ventHold.type : null;
    if (holdType === 'insp') return 0; // Fresh gas held in airway during inspiratory hold
    if (holdType === 'exp') return live.etco2 * 0.96; // Alveolar gas plateau held during expiratory hold

    var inspFrac = live.tiEff / Math.max(0.4, live.tiEff + live.teEff);
    if (respPhase < inspFrac) return 0; // Inspiration = 0 mmHg (synchronized with positive Flow!)

    var expP = (respPhase - inspFrac) / Math.max(0.1, 1 - inspFrac);
    // Smaller interleaved spontaneous SIMV breaths show slightly lower/shallower EtCO2 washout
    var peak = live.etco2 * (breathIsSpont ? 0.93 : 1.0);

    // Phase I: anatomical dead-space washout as expiratory flow starts
    if (expP < 0.07) return 0;

    if (live.capnoShape === 'sharkfin') {
      if (expP < 0.89) {
        var frac = (expP - 0.07) / 0.82;
        return peak * Math.pow(frac, 0.56);
      }
      return peak * Math.max(0, 1 - (expP - 0.89) / 0.11);
    }

    // Phase II: crisp S-curve upstroke (expP 0.07 -> 0.15)
    var val = 0;
    if (expP < 0.15) {
      var up = (expP - 0.07) / 0.08;
      val = peak * (0.94 * (up * up * (3 - 2 * up)));
    } else if (expP < 0.90) {
      // Phase III: gently upsloping alveolar plateau
      var platFrac = (expP - 0.15) / 0.75;
      val = peak * (0.94 + 0.06 * platFrac);

      // Curare Cleft: sharp downward V-notch in the last third of Phase III (expP ~0.64 -> 0.80)
      if (live.capnoShape === 'curare' && expP > 0.62 && expP < 0.82) {
        var depth = live.curareDepth || 0.45;
        var cleft = Math.exp(-0.5 * Math.pow((expP - 0.72) / 0.032, 2));
        val = val * (1 - depth * cleft);
      }
    } else {
      // Phase 0: rapid inspiratory drop to 0 mmHg aligned with next workstation breath
      val = peak * Math.max(0, 1 - (expP - 0.90) / 0.10);
    }

    return Math.max(0, val);
  }

  function sampleCVP(phase, live) {
    var base = live.cvp;
    var a = gaussian(phase, 0.16, 0.045, 2.2);
    var c = gaussian(phase, 0.28, 0.030, 1.1);
    var x = -gaussian(phase, 0.42, 0.065, 1.9);
    var v = gaussian(phase, 0.62, 0.065, 1.8);
    var y = -gaussian(phase, 0.80, 0.060, 1.2);
    return Math.max(0, base + a + c + x + v + y);
  }

  // ------------------------------------------------------------------------
  // GE Avance CS2 & ICU Workstation Scalar Sampler (Paw, Flow, Vol -> Scalars & Loops)
  // ------------------------------------------------------------------------
  function sampleVentScalars(respPhase, state, nowMs, breathIsSpont) {
    var L = state.live;
    var v = state.vent;
    var mode = v.mode || 'VC-CMV';
    var holdType = (state.ventHold && state.ventHold.type && nowMs < state.ventHold.untilMs) ? state.ventHold.type : null;

    if (holdType === 'insp') {
      return { paw: L.pplat, flow: 0, vol: L.mandVte || L.vte, phaseType: 'insp' };
    }
    if (holdType === 'exp') {
      return { paw: L.totalPeep, flow: 0, vol: Math.min(L.vte * 0.25, L.autoPeep * L.cstat * 0.35), phaseType: 'exp' };
    }
    if (L.rrTot <= 0) {
      return { paw: v.peep, flow: 0, vol: 0, phaseType: 'apnea' };
    }

    var tiFrac = L.tiEff / Math.max(0.4, L.tiEff + L.teEff);
    var peep = v.peep;
    var totalPeep = L.totalPeep || peep;
    var paw = peep;
    var flow = 0;
    var vol = 0;
    var phaseType = 'insp';

    // Select mandatory vs interleaved spontaneous breath parameters (SIMV!)
    var isSimvSpont = breathIsSpont && (mode === 'SIMV-VC' || mode === 'SIMV-PC' || mode === 'SIMV-PCV-VG');
    var isConstFlow = !isSimvSpont && (mode === 'VC-CMV' || mode === 'VCV' || mode === 'SIMV-VC');
    var isManSpont = (mode === 'Man/Spont');
    var isTriggered = Boolean(L.patientTriggered && !L.psvProBackup);

    var breathVte = isSimvSpont ? Math.max(20, L.spontVte || L.vte * 0.72) : (L.mandVte || L.vte);
    var breathPpeak = isSimvSpont ? (peep + Math.max(3, Number(v.ps || 6))) : L.ppeak;
    var breathPplat = isSimvSpont ? Math.min(breathPpeak, totalPeep + breathVte / Math.max(1, L.cstat)) : L.pplat;
    var trappedVol = L.autoPeep > 0.2 ? Math.min(breathVte * 0.18, L.autoPeep * L.cstat * 0.25) : 0;

    if (respPhase < tiFrac) {
      phaseType = 'insp';
      var ip = respPhase / tiFrac;

      if (isManSpont) {
        // Spontaneous Manual/APL circuit breath: negative inspiratory swing on Paw, smooth sinusoidal Flow
        var sinI = Math.sin(ip * Math.PI);
        var pkF = Math.min(75, Math.max(6, L.peakInspFlow || 32));
        flow = pkF * sinI;
        vol = trappedVol + (breathVte - trappedVol) * (0.5 - 0.5 * Math.cos(ip * Math.PI));
        paw = Math.max(0, peep - 2.3 * sinI + (Number(v.ps || 0) * 0.35 * sinI));
      } else if (isTriggered && ip < 0.08) {
        // Authentic Patient-Triggered Negative Deflection on Paw right before ventilator delivers breath!
        var trigFrac = ip / 0.08;
        var trigDip = Math.sin(trigFrac * Math.PI);
        paw = Math.max(0, peep - 2.2 * trigDip);
        flow = 5.5 * trigFrac;
        vol = trappedVol + (breathVte - trappedVol) * (0.02 * trigFrac);
      } else if (isConstFlow) {
        // Square-flow Volume Control (VCV / VC-CMV / SIMV-VC mandatory)
        var ipEff = isTriggered ? ((ip - 0.08) / 0.92) : ip;
        var resDrop = Math.max(1, breathPpeak - breathPplat);
        if (ipEff < 0.07) {
          var r0 = ipEff / 0.07;
          flow = v.flow * r0;
          vol = trappedVol + (breathVte - trappedVol) * (0.04 * r0 * r0);
          paw = totalPeep + resDrop * r0;
        } else if (ipEff < 0.84) {
          var fp = (ipEff - 0.07) / 0.77;
          flow = v.flow;
          vol = trappedVol + (breathVte - trappedVol) * (0.04 + 0.96 * fp);
          paw = totalPeep + resDrop + (breathPplat - totalPeep) * fp;
        } else {
          // End-inspiratory pause -> flow drops to 0, Paw steps cleanly to Pplat
          var pp = (ipEff - 0.84) / 0.16;
          var dec = Math.max(0, 1 - pp * 2.5);
          flow = v.flow * dec;
          vol = breathVte;
          paw = breathPplat + resDrop * dec;
        }
      } else {
        // Decelerating-flow Pressure Modes (PCV, PCV-VG, PRVC, SIMV-PC, SIMV-PCV-VG, PSV, PSVPro)
        var ipDec = isTriggered ? ((ip - 0.08) / 0.92) : ip;
        var peakFlow = Math.min(85, Math.max(4, (L.peakInspFlow || 42) * (isSimvSpont ? 0.78 : 1.0)));
        if (ipDec < 0.08) {
          var r1 = ipDec / 0.08;
          flow = peakFlow * r1;
          paw = totalPeep + (breathPpeak - totalPeep) * r1;
          vol = trappedVol + (breathVte - trappedVol) * (0.08 * r1);
        } else {
          var dp = (ipDec - 0.08) / 0.92;
          flow = peakFlow * Math.exp(-dp * 2.15);
          var expFill = (1 - Math.exp(-dp * 2.8)) / (1 - Math.exp(-2.8));
          vol = trappedVol + (breathVte - trappedVol) * (0.08 + 0.92 * expFill);
          paw = breathPpeak;
        }
      }
    } else {
      phaseType = 'exp';
      var ep = (respPhase - tiFrac) / Math.max(0.1, 1 - tiFrac);
      var tauNorm = Math.max(0.16, Math.min(0.75, (L.rawEff * (L.cstat / 1000)) / Math.max(0.22, L.teEff)));
      var peakExpFlow = Math.min(Math.max(6, (L.peakInspFlow || v.flow || 40) * 1.15), Math.max(5, ((Math.max(2, breathPplat - peep)) / Math.max(4, L.rawEff)) * 46));
      if (isManSpont) peakExpFlow = Math.max(6, (L.peakInspFlow || 28) * 0.9);

      if (ep < 0.07) {
        var er = ep / 0.07;
        flow = -peakExpFlow * er;
        vol = breathVte - (breathVte - trappedVol) * (0.06 * er);
        paw = isManSpont ? (peep + 1.5 * er) : (breathPplat - (breathPplat - peep) * Math.pow(er, 0.7) * 0.72);
      } else {
        var ep2 = (ep - 0.07) / 0.93;
        var decay = Math.exp(-ep2 / tauNorm);
        var ageM = E.getAgeModel ? E.getAgeModel(state.patientAgeYears || 45) : { raw: 8 };
        var obstructive = L.rawEff >= Math.max(18, ageM.raw * 2.0);
        var scoopPow = obstructive ? 1.55 : 1.0;

        var residualFlow = L.autoPeep > 0.2 ? Math.min(peakExpFlow * 0.35, L.autoPeep * (peakExpFlow / 14)) : 0;
        var normDecay = Math.max(0, (decay - Math.exp(-1 / tauNorm)) / Math.max(0.01, 1 - Math.exp(-1 / tauNorm)));
        flow = -(residualFlow + (peakExpFlow - residualFlow) * Math.pow(normDecay, scoopPow));
        vol = trappedVol + (breathVte - trappedVol) * (0.94 * normDecay);
        paw = isManSpont
          ? (peep + 1.5 * Math.exp(-ep2 * 3.0))
          : (peep + (breathPplat - peep) * 0.28 * Math.exp(-ep2 * 5.5));
      }

      // Synchronized Diaphragmatic Effort Notch on Paw & Flow at exact Curare Cleft phase (ep ~0.72)!
      if (L.capnoShape === 'curare' && ep > 0.62 && ep < 0.82) {
        var pull = Math.exp(-0.5 * Math.pow((ep - 0.72) / 0.032, 2));
        paw = Math.max(0, paw - 1.7 * pull);
        flow = flow + 7.5 * pull;
      }
    }

    return { paw: Math.max(0, paw), flow: flow, vol: Math.max(0, vol), phaseType: phaseType };
  }

  // ------------------------------------------------------------------------
  // Crisp No-Glow Sweeping Canvas Trace Class (Non-Destructive Resize)
  // ------------------------------------------------------------------------
  function SweepingTrace(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.color = opts.color;
    this.speedPxPerSec = opts.speedPxPerSec || 115;
    this.minY = opts.minY;
    this.maxY = opts.maxY;
    this.zeroLine = !!opts.zeroLine;
    this.fillBelow = !!opts.fillBelow;
    this.fillColor = opts.fillColor || 'rgba(255,255,255,0.06)';
    this.width = 300;
    this.height = 80;
    this.dpr = 1;
    this.x = 0;
    this.prevX = 0;
    this.prevY = null;
    this.resize();
  }

  SweepingTrace.prototype.resize = function (forceClear) {
    if (!this.canvas) return;
    var rect = this.canvas.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    var newDpr = Math.min(3, window.devicePixelRatio || 1);
    var newW = Math.floor(rect.width);
    var newH = Math.floor(rect.height);

    if (!forceClear && newW === this.width && newH === this.height && newDpr === this.dpr && this.canvas.width === Math.floor(newW * newDpr) && this.canvas.height === Math.floor(newH * newDpr)) {
      return;
    }

    var oldW = this.width;
    var oldH = this.height;
    var canPreserve = !forceClear && this.prevY !== null && this.canvas.width > 4 && this.canvas.height > 4 && oldW > 4 && oldH > 4;
    var snap = null;

    if (canPreserve) {
      try {
        snap = document.createElement('canvas');
        snap.width = this.canvas.width;
        snap.height = this.canvas.height;
        snap.getContext('2d').drawImage(this.canvas, 0, 0);
      } catch (e) {
        snap = null;
      }
    }

    this.dpr = newDpr;
    this.width = newW;
    this.height = newH;
    this.canvas.width = Math.floor(newW * newDpr);
    this.canvas.height = Math.floor(newH * newDpr);
    this.ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);

    if (snap) {
      this.ctx.clearRect(0, 0, newW, newH);
      this.ctx.drawImage(snap, 0, 0, snap.width, snap.height, 0, 0, newW, newH);
      var scaleX = newW / oldW;
      var scaleY = newH / oldH;
      this.x = Math.max(0, Math.min(newW - 1, this.x * scaleX));
      this.prevX = Math.max(0, Math.min(newW - 1, this.prevX * scaleX));
      this.prevY = Math.max(2, Math.min(newH - 2, this.prevY * scaleY));
    } else {
      this.clear();
    }
  };

  SweepingTrace.prototype.clear = function () {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.drawGrid();
    this.x = 0;
    this.prevX = 0;
    this.prevY = null;
  };

  SweepingTrace.prototype.drawGrid = function () {
    if (!this.zeroLine) return;
    var zy = this.valToY(0);
    this.ctx.save();
    this.ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(0, zy);
    this.ctx.lineTo(this.width, zy);
    this.ctx.stroke();
    this.ctx.restore();
  };

  SweepingTrace.prototype.valToY = function (v) {
    var pad = 6;
    var norm = (v - this.minY) / Math.max(0.0001, this.maxY - this.minY);
    norm = Math.max(0, Math.min(1, norm));
    return this.height - pad - norm * (this.height - pad * 2);
  };

  SweepingTrace.prototype.pushSample = function (val, dt) {
    if (this.width < 8 || this.height < 8) return;
    if (!isFinite(val) || !isFinite(dt) || dt <= 0) return;
    var nextX = this.x + this.speedPxPerSec * dt;
    var y = this.valToY(val);
    var c = this.ctx;
    var gap = 14;

    if (nextX >= this.width) {
      this.x = 0;
      this.prevX = 0;
      this.prevY = y;
      c.clearRect(0, 0, gap + 4, this.height);
      if (this.zeroLine) {
        var zy0 = this.valToY(0);
        c.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(0, zy0);
        c.lineTo(gap + 4, zy0);
        c.stroke();
      }
      return;
    }

    var eraseStart = Math.ceil(this.x);
    var eraseW = Math.ceil(nextX - this.x) + gap;
    c.clearRect(eraseStart, 0, eraseW, this.height);

    if (this.zeroLine) {
      var zy = this.valToY(0);
      c.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(eraseStart, zy);
      c.lineTo(eraseStart + eraseW, zy);
      c.stroke();
    }

    if (this.prevY !== null) {
      if (this.fillBelow) {
        var baseY = this.valToY(Math.max(this.minY, 0));
        c.fillStyle = this.fillColor;
        c.beginPath();
        c.moveTo(this.prevX, baseY);
        c.lineTo(this.prevX, this.prevY);
        c.lineTo(nextX, y);
        c.lineTo(nextX, baseY);
        c.closePath();
        c.fill();
      }

      c.shadowBlur = 0;
      c.shadowColor = 'transparent';
      c.strokeStyle = this.color;
      c.lineWidth = 1.85;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(this.prevX, this.prevY);
      c.lineTo(nextX, y);
      c.stroke();
    }

    this.prevX = nextX;
    this.prevY = y;
    this.x = nextX;
  };

  // ------------------------------------------------------------------------
  // Live Respiration-Synchronized P-V and F-V Loop Renderer
  // ------------------------------------------------------------------------
  function drawLiveLoops(pvCanvas, fvCanvas, state, curPts, prevPts, headPt) {
    if (!pvCanvas || !fvCanvas) return;
    var L = state.live;
    var sc = getAxisScales(state);
    var dpr = Math.min(2, window.devicePixelRatio || 1);

    function prep(cv) {
      var r = cv.getBoundingClientRect();
      if (r.width < 14 || r.height < 14) return null;
      var tw = Math.floor(r.width * dpr);
      var th = Math.floor(r.height * dpr);
      if (cv.width !== tw || cv.height !== th) {
        cv.width = tw;
        cv.height = th;
      }
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      return { ctx: ctx, w: r.width, h: r.height };
    }

    function drawPath(ctx, pts, mapX, mapY, color, width) {
      if (!pts || pts.length < 2) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(mapX(pts[0]), mapY(pts[0]));
      for (var i = 1; i < pts.length; i++) {
        ctx.lineTo(mapX(pts[i]), mapY(pts[i]));
      }
      ctx.stroke();
    }

    function drawSplitLimbs(ctx, pts, mapX, mapY, inspCol, expCol) {
      if (!pts || pts.length < 2) return;
      var seg = [pts[0]];
      var curType = pts[0].phaseType;
      for (var i = 1; i < pts.length; i++) {
        var pt = pts[i];
        seg.push(pt);
        if (pt.phaseType !== curType) {
          drawPath(ctx, seg, mapX, mapY, curType === 'insp' ? inspCol : expCol, 1.9);
          seg = [pt];
          curType = pt.phaseType;
        }
      }
      if (seg.length >= 2) {
        drawPath(ctx, seg, mapX, mapY, curType === 'insp' ? inspCol : expCol, 1.9);
      }
    }

    var pv = prep(pvCanvas);
    if (pv) {
      var c = pv.ctx, w = pv.w, h = pv.h;
      var padL = 26, padB = 18, padT = 18, padR = 10;
      var plotW = Math.max(20, w - padL - padR);
      var plotH = Math.max(20, h - padT - padB);

      c.strokeStyle = 'rgba(148,163,184,0.22)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(padL, h - padB); c.lineTo(w - padR, h - padB);
      c.moveTo(padL, h - padB); c.lineTo(padL, padT);
      c.stroke();

      c.fillStyle = 'rgba(148,163,184,0.65)';
      c.font = '9px ui-monospace, monospace';
      c.fillText(String(sc.maxVol), 2, padT + 6);
      c.fillText('0', padL - 8, h - padB + 3);
      c.fillText(String(sc.maxPaw), w - padR - 14, h - 4);

      var px = function (pVal) { return padL + (Math.max(0, Math.min(sc.maxPaw, pVal)) / sc.maxPaw) * plotW; };
      var vy = function (vVal) { return (h - padB) - (Math.max(0, Math.min(sc.maxVol, vVal)) / sc.maxVol) * plotH; };

      if (L.rrTot > 0 && L.vte > 0) {
        c.setLineDash([3, 3]);
        c.strokeStyle = 'rgba(96,165,250,0.35)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(px(L.totalPeep), vy(0));
        c.lineTo(px(L.pplat), vy(L.vte));
        c.stroke();
        c.setLineDash([]);
      }

      drawPath(c, prevPts, function (pt) { return px(pt.paw); }, function (pt) { return vy(pt.vol); }, 'rgba(148,163,184,0.24)', 1.2);
      drawSplitLimbs(c, curPts, function (pt) { return px(pt.paw); }, function (pt) { return vy(pt.vol); }, '#f59e0b', '#38bdf8');

      if (headPt) {
        var hx = px(headPt.paw), hy = vy(headPt.vol);
        c.fillStyle = headPt.phaseType === 'insp' ? '#fde68a' : '#bae6fd';
        c.beginPath(); c.arc(hx, hy, 3.2, 0, Math.PI * 2); c.fill();
      }
    }

    var fv = prep(fvCanvas);
    if (fv) {
      var c2 = fv.ctx, w2 = fv.w, h2 = fv.h;
      var padL2 = 24, padR2 = 10, padT2 = 16, padB2 = 14;
      var midY = padT2 + (h2 - padT2 - padB2) * 0.5;
      var plotW2 = Math.max(20, w2 - padL2 - padR2);
      var halfH2 = Math.max(12, (h2 - padT2 - padB2) * 0.48);

      c2.strokeStyle = 'rgba(148,163,184,0.22)';
      c2.lineWidth = 1;
      c2.beginPath();
      c2.moveTo(padL2, midY); c2.lineTo(w2 - padR2, midY);
      c2.moveTo(padL2, padT2); c2.lineTo(padL2, h2 - padB2);
      c2.stroke();

      c2.fillStyle = 'rgba(148,163,184,0.65)';
      c2.font = '9px ui-monospace, monospace';
      c2.fillText('+' + sc.maxFlow, 2, padT2 + 6);
      c2.fillText('-' + sc.maxFlow, 2, h2 - padB2);
      c2.fillText(String(sc.maxVol), w2 - padR2 - 18, midY - 3);

      var vx = function (vVal) { return padL2 + (Math.max(0, Math.min(sc.maxVol, vVal)) / sc.maxVol) * plotW2; };
      var fy = function (fVal) { return midY - (Math.max(-sc.maxFlow, Math.min(sc.maxFlow, fVal)) / sc.maxFlow) * halfH2; };

      drawPath(c2, prevPts, function (pt) { return vx(pt.vol); }, function (pt) { return fy(pt.flow); }, 'rgba(148,163,184,0.24)', 1.2);
      drawSplitLimbs(c2, curPts, function (pt) { return vx(pt.vol); }, function (pt) { return fy(pt.flow); }, '#2dd4bf', '#60a5fa');

      if (headPt) {
        var hx2 = vx(headPt.vol), hy2 = fy(headPt.flow);
        c2.fillStyle = headPt.phaseType === 'insp' ? '#99f6e4' : '#bfdbfe';
        c2.beginPath(); c2.arc(hx2, hy2, 3.2, 0, Math.PI * 2); c2.fill();
      }
    }
  }

  // ------------------------------------------------------------------------
  // Lobby Miniature Live Preview Canvas
  // ------------------------------------------------------------------------
  function LobbyPreview(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.x = 0;
    this.prev = [null, null, null, null];
    this.w = 400;
    this.h = 196;
    this.dpr = 1;
    this.resize();
  }

  LobbyPreview.prototype.resize = function () {
    if (!this.canvas || !this.ctx) return;
    var r = this.canvas.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    var ndpr = Math.min(2, window.devicePixelRatio || 1);
    var nw = Math.floor(r.width);
    var nh = Math.floor(r.height);
    if (nw === this.w && nh === this.h && ndpr === this.dpr && this.canvas.width === Math.floor(nw * ndpr)) return;
    this.dpr = ndpr;
    this.w = nw;
    this.h = nh;
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.x = 0;
    this.prev = [null, null, null, null];
  };

  LobbyPreview.prototype.step = function (tSec, dt) {
    if (!this.ctx || this.w < 10) return;
    var nextX = this.x + 105 * dt;
    var c = this.ctx;
    var laneH = this.h / 4;
    var hrPhase = (tSec * (78 / 60)) % 1;
    var respPhase = (tSec * (14 / 60)) % 1;

    var vals = [
      sampleECG(hrPhase, 'NSR', tSec) * 0.42 + 0.35,
      gaussian((hrPhase + 0.82) % 1, 0.25, 0.085, 0.65) + gaussian((hrPhase + 0.82) % 1, 0.5, 0.1, 0.25) + 0.12,
      gaussian((hrPhase + 0.86) % 1, 0.22, 0.06, 0.68) + gaussian((hrPhase + 0.86) % 1, 0.48, 0.11, 0.32) + 0.14,
      respPhase < 0.28 ? (0.18 + (respPhase / 0.28) * 0.65) : (0.18 + 0.4 * Math.exp(-(respPhase - 0.28) * 7))
    ];
    var colors = ['#22c55e', '#38bdf8', '#ef4444', '#f59e0b'];

    if (nextX >= this.w) {
      this.x = 0;
      this.prev = [null, null, null, null];
      c.clearRect(0, 0, 18, this.h);
      return;
    }

    c.clearRect(Math.ceil(this.x), 0, Math.ceil(nextX - this.x) + 14, this.h);

    for (var i = 0; i < 4; i++) {
      var y = (i + 1) * laneH - 6 - Math.max(0, Math.min(1, vals[i])) * (laneH - 12);
      if (this.prev[i] !== null) {
        c.shadowBlur = 0;
        c.strokeStyle = colors[i];
        c.lineWidth = 1.7;
        c.beginPath();
        c.moveTo(this.x, this.prev[i]);
        c.lineTo(nextX, y);
        c.stroke();
      }
      this.prev[i] = y;
    }
    this.x = nextX;
  };

  // ------------------------------------------------------------------------
  // Waveform Manager (Time-Aligned Monitor + Workstation + Live Loops)
  // ------------------------------------------------------------------------
  E.WaveformManager = {
    traces: {},
    lobbyPreview: null,
    cardiacPhase: 0,
    respPhase: 0,
    breathIndex: 0,
    currentBreathIsSpont: false,
    prevRespPhase: 0,
    prevCardiacPhase: 0,
    afibJitter: 1.0,
    loopsVisible: false,
    currentBreathLoop: [],
    prevBreathLoop: [],
    lastLoopScaleKey: '',

    getAxisScales: getAxisScales,
    getCardiacPhase: function () { return this.cardiacPhase || 0; },
    getRespPhase: function () { return this.respPhase || 0; },
    isTriggerFlashing: function (state) {
      var L = state && state.live ? state.live : {};
      return Boolean(L.patientTriggered && !L.psvProBackup && L.rrTot > 0 && this.respPhase < 0.24);
    },

    resetLoops: function () {
      this.currentBreathLoop = [];
      this.prevBreathLoop = [];
    },

    initLobby: function () {
      var cv = document.getElementById('lobby-preview-canvas');
      if (cv) this.lobbyPreview = new LobbyPreview(cv);
    },

    initWorkspace: function () {
      // EtCO2 and Workstation Scalars share identical 78 px/s sweep speed for exact visual time-alignment!
      this.traces = {
        ecg: new SweepingTrace(document.getElementById('canvas-ecg'), { color: '#22c55e', minY: -0.5, maxY: 1.25, speedPxPerSec: 122 }),
        spo2: new SweepingTrace(document.getElementById('canvas-spo2'), { color: '#38bdf8', minY: -0.05, maxY: 1.15, speedPxPerSec: 122 }),
        ibp: new SweepingTrace(document.getElementById('canvas-ibp'), { color: '#ef4444', minY: 0, maxY: 180, speedPxPerSec: 122 }),
        etco2: new SweepingTrace(document.getElementById('canvas-etco2'), { color: '#facc15', minY: 0, maxY: 65, speedPxPerSec: 78, fillBelow: true, fillColor: 'rgba(250, 204, 21, 0.10)' }),
        cvp: new SweepingTrace(document.getElementById('canvas-cvp'), { color: '#a78bfa', minY: 0, maxY: 22, speedPxPerSec: 96 }),
        paw: new SweepingTrace(document.getElementById('canvas-paw'), { color: '#f59e0b', minY: 0, maxY: 45, speedPxPerSec: 78, fillBelow: true, fillColor: 'rgba(245, 158, 11, 0.09)' }),
        flow: new SweepingTrace(document.getElementById('canvas-flow'), { color: '#2dd4bf', minY: -65, maxY: 65, speedPxPerSec: 78, zeroLine: true }),
        vol: new SweepingTrace(document.getElementById('canvas-vol'), { color: '#60a5fa', minY: 0, maxY: 750, speedPxPerSec: 78, fillBelow: true, fillColor: 'rgba(96, 165, 250, 0.10)' })
      };
      this.resetLoops();
    },

    resizeMonitor: function () {
      var self = this;
      ['ecg', 'spo2', 'ibp', 'etco2', 'cvp'].forEach(function (k) {
        if (self.traces[k]) self.traces[k].resize(false);
      });
    },

    resizeVent: function () {
      var self = this;
      ['paw', 'flow', 'vol'].forEach(function (k) {
        if (self.traces[k]) self.traces[k].resize(false);
      });
    },

    resizeAll: function () {
      this.resizeMonitor();
      this.resizeVent();
      if (this.lobbyPreview) this.lobbyPreview.resize();
    },

    stepWorkspace: function (state, dt, tSec, nowMs) {
      var L = state.live;
      var sc = getAxisScales(state);
      if (!isFinite(this.cardiacPhase)) this.cardiacPhase = 0;
      if (!isFinite(this.respPhase)) this.respPhase = 0;
      var hrBpm = Math.max(0, Number(L.hr) || 0);
      var effBpm = (L.rhythm === 'AFIB') ? hrBpm * this.afibJitter : hrBpm;

      this.prevCardiacPhase = this.cardiacPhase;
      if (effBpm > 0) {
        this.cardiacPhase += (effBpm / 60) * dt;
        if (this.cardiacPhase >= 1) {
          this.cardiacPhase = this.cardiacPhase % 1;
          if (L.rhythm === 'AFIB') {
            this.afibJitter = 0.72 + Math.random() * 0.58;
          }
        }
      }

      if (
        E.hasMechanicalPulse(L.rhythm) &&
        effBpm > 0 &&
        this.prevCardiacPhase < 0.285 &&
        this.cardiacPhase >= 0.285
      ) {
        E.AudioEngine.playPulseBeep(L.spo2, false);
      }

      // Respiratory cycle phase (synchronized across Scalars, EtCO2, IBP PPV, and Live Loops!)
      var holdActive = Boolean(state.ventHold && state.ventHold.type && nowMs < state.ventHold.untilMs);
      var rr = Math.max(0, L.rrTot);
      this.prevRespPhase = this.respPhase;
      var breathWrapped = false;

      if (rr > 0 && !holdActive) {
        var nextResp = this.respPhase + (rr / 60) * dt;
        if (nextResp >= 1) {
          breathWrapped = true;
          this.respPhase = nextResp % 1;
          this.breathIndex += 1;
          // Interleave spontaneous vs mandatory breaths cleanly in SIMV using accumulator pattern
          var sf = Number(L.simvSpontFrac || 0);
          if (sf > 0.02) {
            this.currentBreathIsSpont = Math.floor(this.breathIndex * sf) > Math.floor((this.breathIndex - 1) * sf);
          } else {
            this.currentBreathIsSpont = false;
          }
        } else {
          this.respPhase = nextResp;
        }
      }

      if (this.traces.ibp) this.traces.ibp.maxY = Number(state.ibpScale || 180);
      if (this.traces.etco2) this.traces.etco2.maxY = sc.maxEtco2;
      if (this.traces.cvp) this.traces.cvp.maxY = sc.maxCvp;
      if (this.traces.paw) this.traces.paw.maxY = sc.maxPaw;
      if (this.traces.flow) {
        this.traces.flow.minY = -sc.maxFlow;
        this.traces.flow.maxY = sc.maxFlow;
      }
      if (this.traces.vol) this.traces.vol.maxY = sc.maxVol;

      // Monitor traces (EtCO2 strictly coupled to workstation respPhase & breath type!)
      if (this.traces.ecg) {
        if (state.modules.ecg) this.traces.ecg.pushSample(sampleECG(this.cardiacPhase, L.rhythm, tSec), dt);
        else if (this.traces.ecg.prevY !== null) this.traces.ecg.clear();
      }
      if (this.traces.spo2) {
        if (state.modules.spo2) this.traces.spo2.pushSample(samplePleth(this.cardiacPhase, L), dt);
        else if (this.traces.spo2.prevY !== null) this.traces.spo2.clear();
      }
      if (this.traces.ibp) {
        if (state.modules.ibp) this.traces.ibp.pushSample(sampleIBP(this.cardiacPhase, L, this.respPhase, state, nowMs), dt);
        else if (this.traces.ibp.prevY !== null) this.traces.ibp.clear();
      }
      if (this.traces.etco2) {
        if (state.modules.etco2) this.traces.etco2.pushSample(sampleEtCO2(this.respPhase, state, nowMs, this.currentBreathIsSpont), dt);
        else if (this.traces.etco2.prevY !== null) this.traces.etco2.clear();
      }
      if (this.traces.cvp) {
        if (state.modules.cvp) this.traces.cvp.pushSample(sampleCVP(this.cardiacPhase, L), dt);
        else if (this.traces.cvp.prevY !== null) this.traces.cvp.clear();
      }

      // Workstation scalars
      var vs = sampleVentScalars(this.respPhase, state, nowMs, this.currentBreathIsSpont);
      if (this.traces.paw) this.traces.paw.pushSample(vs.paw, dt);
      if (this.traces.flow) this.traces.flow.pushSample(vs.flow, dt);
      if (this.traces.vol) this.traces.vol.pushSample(vs.vol, dt);

      // Update live respiration-synchronized P-V & F-V loop buffers
      var scaleKey = sc.maxPaw + ':' + sc.maxVol + ':' + sc.maxFlow;
      if (scaleKey !== this.lastLoopScaleKey) {
        this.lastLoopScaleKey = scaleKey;
        this.prevBreathLoop = [];
      }

      if (rr <= 0) {
        this.currentBreathLoop = [vs];
        this.prevBreathLoop = [];
      } else {
        if (breathWrapped) {
          if (this.currentBreathLoop.length > 8) {
            this.prevBreathLoop = this.currentBreathLoop.slice();
          }
          this.currentBreathLoop = [vs];
        } else if (!holdActive) {
          this.currentBreathLoop.push(vs);
          if (this.currentBreathLoop.length > 420) {
            this.currentBreathLoop.shift();
          }
        }
      }

      if (this.loopsVisible) {
        drawLiveLoops(
          document.getElementById('canvas-pv-loop'),
          document.getElementById('canvas-fv-loop'),
          state,
          this.currentBreathLoop,
          this.prevBreathLoop,
          vs
        );
      }
    }
  };
})(window.Enesthesia);
