/* Règles du jeu d'échecs et adversaire. Ce fichier sert à la page et au travailleur (Worker).
   Échiquier 0x88 : case = rangée * 16 + colonne, a1 = 0, h8 = 119.
   Pièces : 1 pion, 2 cavalier, 3 fou, 4 tour, 5 dame, 6 roi ; positives pour les Blancs, négatives pour les Noirs. */
var Echecs = (function () {
  'use strict';
  const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
  const DEPART = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const FEN = { p: -P, n: -N, b: -B, r: -R, q: -Q, k: -K, P: P, N: N, B: B, R: R, Q: Q, K: K };
  const LETTRE = ['', '', 'C', 'F', 'T', 'D', 'R'];           // notation française
  const DN = [-33, -31, -18, -14, 14, 18, 31, 33], DB = [-17, -15, 15, 17], DR = [-16, -1, 1, 16], DQ = DB.concat(DR);
  const PAS = [null, null, DN, DB, DR, DQ, DQ];
  // Drapeaux d'un coup
  const DOUBLE = 1, EP = 2, ROQUE = 4;

  // Clés de Zobrist : deux entiers de 32 bits, générateur déterministe
  let graine = 0x9E3779B9;
  const alea = () => { graine ^= graine << 13; graine ^= graine >>> 17; graine ^= graine << 5; return graine | 0; };
  const Z1 = new Int32Array(13 * 128), Z2 = new Int32Array(13 * 128);
  for (let i = 0; i < Z1.length; i++) { Z1[i] = alea(); Z2[i] = alea(); }
  const ZT1 = alea(), ZT2 = alea(), ZR1 = [], ZR2 = [], ZE1 = [], ZE2 = [];
  for (let i = 0; i < 16; i++) { ZR1.push(alea()); ZR2.push(alea()); }
  for (let i = 0; i < 8; i++) { ZE1.push(alea()); ZE2.push(alea()); }

  const nom = c => 'abcdefgh'[c & 7] + ((c >> 4) + 1);
  const caseDe = s => (s.charCodeAt(1) - 49) * 16 + s.charCodeAt(0) - 97;

  class Position {
    constructor(fen) { this.t = new Int8Array(128); this.lire(fen || DEPART); }

    lire(fen) {
      const [pl, trait, roq, ep, cinq, num] = fen.trim().split(/\s+/);
      this.t.fill(0); this.rois = [0, 0];                       // rois[0] : Blancs, rois[1] : Noirs
      let r = 7, f = 0;
      for (const c of pl) {
        if (c === '/') { r--; f = 0; } else if (c >= '1' && c <= '8') f += +c;
        else { const p = FEN[c]; this.t[r * 16 + f] = p; if (p === K) this.rois[0] = r * 16 + f; if (p === -K) this.rois[1] = r * 16 + f; f++; }
      }
      this.trait = trait === 'b' ? -1 : 1;
      this.roq = 0; for (const c of roq || '-') this.roq |= { K: 1, Q: 2, k: 4, q: 8 }[c] || 0;
      this.ep = ep && ep !== '-' ? caseDe(ep) : -1;
      this.cinq = +cinq || 0; this.num = +num || 1;
      this.pile = [];
      this.h1 = this.h2 = 0;
      for (let c = 0; c < 128; c++) if (!(c & 0x88) && this.t[c]) this.xor(this.t[c], c);
      if (this.trait < 0) { this.h1 ^= ZT1; this.h2 ^= ZT2; }
      this.h1 ^= ZR1[this.roq]; this.h2 ^= ZR2[this.roq];
      if (this.epUtile()) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
      return this;
    }

    fen() {
      let s = '';
      for (let r = 7; r >= 0; r--) {
        let v = 0;
        for (let f = 0; f < 8; f++) {
          const p = this.t[r * 16 + f];
          if (!p) { v++; continue; }
          if (v) { s += v; v = 0; }
          const l = ' pnbrqk'[Math.abs(p)]; s += p > 0 ? l.toUpperCase() : l;
        }
        if (v) s += v;
        if (r) s += '/';
      }
      const q = (this.roq & 1 ? 'K' : '') + (this.roq & 2 ? 'Q' : '') + (this.roq & 4 ? 'k' : '') + (this.roq & 8 ? 'q' : '');
      return s + (this.trait > 0 ? ' w ' : ' b ') + (q || '-') + ' ' + (this.ep >= 0 ? nom(this.ep) : '-') + ' ' + this.cinq + ' ' + this.num;
    }

    xor(p, c) { const i = (p + 6) * 128 + c; this.h1 ^= Z1[i]; this.h2 ^= Z2[i]; }

    // La case en passant ne distingue deux positions que si un pion peut réellement s'en servir.
    epUtile() {
      if (this.ep < 0) return false;
      const t = this.trait, a = this.ep - 16 * t;
      return (!((a - 1) & 0x88) && this.t[a - 1] === P * t) || (!((a + 1) & 0x88) && this.t[a + 1] === P * t);
    }

    attaquee(c, par) {                                          // la case c est-elle attaquée par le camp « par » ?
      const t = this.t;
      let a = c - 15 * par; if (!(a & 0x88) && t[a] === P * par) return true;
      a = c - 17 * par; if (!(a & 0x88) && t[a] === P * par) return true;
      for (const d of DN) { a = c + d; if (!(a & 0x88) && t[a] === N * par) return true; }
      for (let i = 0; i < 8; i++) {
        const d = DQ[i], diag = i < 4;
        a = c + d; if (a & 0x88) continue;
        if (t[a] === K * par) return true;
        for (; !(a & 0x88); a += d) {
          const p = t[a] * par;
          if (!p) continue;
          if (p === Q || p === (diag ? B : R)) return true;
          break;
        }
      }
      return false;
    }

    enEchec(camp = this.trait) { return this.attaquee(this.rois[camp > 0 ? 0 : 1], -camp); }

    // Coups pseudo-légaux codés sur un entier : départ | arrivée << 7 | promotion << 14 | drapeaux << 17
    pseudo(prises) {
      const t = this.t, s = this.trait, L = [];
      const pion = (d, a, f) => {
        if ((a >> 4) === (s > 0 ? 7 : 0)) for (const p of [Q, N, R, B]) L.push(d | a << 7 | p << 14);
        else L.push(d | a << 7 | f << 17);
      };
      for (let d = 0; d < 120; d++) {
        if (d & 0x88) { d += 7; continue; }
        const p = t[d] * s;
        if (p <= 0) continue;
        if (p === P) {
          const a = d + 16 * s;
          if (!t[a] && (!prises || (a >> 4) === (s > 0 ? 7 : 0))) {
            pion(d, a, 0);
            if (!prises && (d >> 4) === (s > 0 ? 1 : 6) && !t[a + 16 * s]) pion(d, a + 16 * s, DOUBLE);
          }
          for (const x of [a - 1, a + 1]) {
            if (x & 0x88) continue;
            if (t[x] * s < 0) pion(d, x, 0); else if (x === this.ep) pion(d, x, EP);
          }
          continue;
        }
        for (const v of PAS[p]) {
          for (let a = d + v; !(a & 0x88); a += v) {
            const c = t[a] * s;
            if (c > 0) break;
            if (c < 0 || !prises) L.push(d | a << 7);
            if (c < 0 || p === N || p === K) break;
          }
        }
        if (p === K && !prises) {
          const g = s > 0 ? 1 : 4;
          if ((this.roq & g) && !t[d + 1] && !t[d + 2] && !this.attaquee(d, -s) && !this.attaquee(d + 1, -s)) L.push(d | (d + 2) << 7 | ROQUE << 17);
          if ((this.roq & g << 1) && !t[d - 1] && !t[d - 2] && !t[d - 3] && !this.attaquee(d, -s) && !this.attaquee(d - 1, -s)) L.push(d | (d - 2) << 7 | ROQUE << 17);
        }
      }
      return L;
    }

    jouer(m) {                                                  // renvoie false (et annule) si le roi reste en prise
      const t = this.t, s = this.trait, d = m & 127, a = m >> 7 & 127, pr = m >> 14 & 7, f = m >> 17;
      const p = t[d], c = f & EP ? -P * s : t[a];
      this.pile.push(m, c, this.roq, this.ep, this.cinq, this.h1, this.h2);
      if (this.epUtile()) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
      this.h1 ^= ZR1[this.roq]; this.h2 ^= ZR2[this.roq];
      if (c) { const x = f & EP ? a - 16 * s : a; this.xor(c, x); t[x] = 0; }
      this.xor(p, d); t[d] = 0;
      const n = pr ? pr * s : p; t[a] = n; this.xor(n, a);
      if (p === K * s) {
        this.rois[s > 0 ? 0 : 1] = a; this.roq &= s > 0 ? 12 : 3;
        if (f & ROQUE) { const td = a > d ? a + 1 : a - 2, ta = a > d ? a - 1 : a + 1; t[ta] = t[td]; t[td] = 0; this.xor(R * s, td); this.xor(R * s, ta); }
      }
      if (this.roq) for (const x of [d, a]) this.roq &= ~(x === 7 ? 1 : x === 0 ? 2 : x === 119 ? 4 : x === 112 ? 8 : 0);
      this.ep = f & DOUBLE ? a - 16 * s : -1;
      this.cinq = p === P * s || c ? 0 : this.cinq + 1;
      if (s < 0) this.num++;
      this.trait = -s;
      this.h1 ^= ZT1 ^ ZR1[this.roq]; this.h2 ^= ZT2 ^ ZR2[this.roq];
      if (this.epUtile()) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
      if (this.attaquee(this.rois[s > 0 ? 0 : 1], -s)) { this.annuler(); return false; }
      return true;
    }

    annuler() {
      const t = this.t, q = this.pile;
      this.h2 = q.pop(); this.h1 = q.pop(); this.cinq = q.pop(); this.ep = q.pop(); this.roq = q.pop();
      const c = q.pop(), m = q.pop(), d = m & 127, a = m >> 7 & 127, f = m >> 17, s = this.trait = -this.trait;
      if (s < 0) this.num--;
      t[d] = m >> 14 & 7 ? P * s : t[a]; t[a] = 0;
      if (c) t[f & EP ? a - 16 * s : a] = c;
      if (t[d] === K * s) {
        this.rois[s > 0 ? 0 : 1] = d;
        if (f & ROQUE) { const td = a > d ? a + 1 : a - 2, ta = a > d ? a - 1 : a + 1; t[td] = t[ta]; t[ta] = 0; }
      }
    }

    // Coup nul, pour la recherche seulement
    passer() {
      this.pile.push(this.ep, this.h1, this.h2);
      if (this.epUtile()) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
      this.ep = -1; this.trait = -this.trait; this.h1 ^= ZT1; this.h2 ^= ZT2;
    }
    depasser() { this.h2 = this.pile.pop(); this.h1 = this.pile.pop(); this.ep = this.pile.pop(); this.trait = -this.trait; }

    legaux() { return this.pseudo(false).filter(m => this.jouer(m) && (this.annuler(), true)); }

    materielInsuffisant() {
      const r = []; let clair = 0, fonce = 0, cav = 0;
      for (let c = 0; c < 120; c++) {
        if (c & 0x88) { c += 7; continue; }
        const p = Math.abs(this.t[c]);
        if (!p || p === K) continue;
        if (p === P || p === R || p === Q) return false;
        r.push(p); if (p === N) cav++; else if (((c >> 4) + c) & 1) clair++; else fonce++;
      }
      return r.length < 2 || (!cav && (!clair || !fonce));
    }
  }

  const coup = m => ({ de: nom(m & 127), vers: nom(m >> 7 & 127), promo: m >> 14 & 7, prise: !!(m >> 17 & EP), roque: !!(m >> 17 & ROQUE) });

  // Notation algébrique française d'un coup légal, avant qu'il soit joué
  function notation(pos, m, legaux) {
    const d = m & 127, a = m >> 7 & 127, pr = m >> 14 & 7, f = m >> 17, p = Math.abs(pos.t[d]);
    let s;
    if (f & ROQUE) s = a > d ? 'O-O' : 'O-O-O';
    else {
      const prise = pos.t[a] || f & EP;
      s = LETTRE[p];
      if (p === P) { if (prise) s = nom(d)[0]; }
      else {
        const autres = (legaux || pos.legaux()).filter(x => (x >> 7 & 127) === a && (x & 127) !== d && Math.abs(pos.t[x & 127]) === p).map(x => x & 127);
        if (autres.length) {
          if (!autres.some(x => (x & 7) === (d & 7))) s += nom(d)[0];
          else if (!autres.some(x => x >> 4 === d >> 4)) s += nom(d)[1];
          else s += nom(d);
        }
      }
      s += (prise ? 'x' : '') + nom(a) + (pr ? '=' + LETTRE[pr] : '');
    }
    pos.jouer(m);
    if (pos.enEchec()) s += pos.legaux().length ? '+' : '#';
    pos.annuler();
    return s;
  }

  /* ---------- Adversaire ---------- */
  const VAL = [0, 100, 320, 335, 500, 950, 0], MAT = 30000;
  // Valeur des cases, vue des Blancs, de la 8e rangée à la 1re
  const CASES = [null,
    [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 12, 14, 22, 32, 32, 22, 14, 12, 6, 6, 12, 26, 26, 12, 6, 6, 0, 0, 6, 24, 24, 4, 0, 0, 4, -3, -6, 4, 4, -8, -3, 4, 4, 8, 8, -22, -22, 10, 8, 4, 0, 0, 0, 0, 0, 0, 0, 0],
    [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 2, 2, 0, -20, -40, -30, 2, 12, 16, 16, 12, 2, -30, -30, 5, 16, 22, 22, 16, 5, -30, -30, 2, 15, 20, 20, 15, 2, -30, -30, 5, 11, 14, 14, 11, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -36, -30, -30, -30, -30, -36, -50],
    [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 6, 6, 10, 10, 6, 6, -10, -10, 2, 12, 12, 12, 12, 2, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 8, 0, 2, 2, 0, 8, -10, -20, -10, -14, -10, -10, -14, -10, -20],
    [0, 0, 0, 0, 0, 0, 0, 0, 8, 12, 12, 12, 12, 12, 12, 8, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -2, 0, 4, 8, 8, 5, 0, -2],
    [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 4, 5, 5, 5, 5, 0, -10, -10, 0, 4, 0, 0, 0, 0, -10, -20, -10, -10, -3, -5, -10, -10, -20],
    [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 16, 16, -4, -8, -8, -4, 16, 16, 18, 30, 14, -4, 0, 8, 32, 20]];
  const ROI_FIN = [-50, -38, -28, -20, -20, -28, -38, -50, -30, -16, -8, 2, 2, -8, -16, -30, -26, -6, 22, 30, 30, 22, -6, -26, -26, -6, 30, 40, 40, 30, -6, -26, -26, -6, 30, 40, 40, 30, -6, -26, -26, -8, 20, 28, 28, 20, -8, -26, -32, -26, 0, 2, 2, 0, -26, -32, -50, -32, -28, -26, -26, -28, -32, -50];
  const PASSE = [0, 6, 10, 20, 38, 66, 110, 0];

  function evaluer(pos) {                                       // en centipions, du point de vue du camp au trait
    const t = pos.t; let s = 0, phase = 0, fb = 0, fn = 0;
    const pb = new Int8Array(10).fill(9), pn = new Int8Array(10).fill(-1), nb = new Int8Array(10), nn = new Int8Array(10);
    for (let c = 0; c < 120; c++) {
      if (c & 0x88) { c += 7; continue; }
      const f = (c & 7) + 1, r = c >> 4;
      if (t[c] === P) { if (r < pb[f]) pb[f] = r; nb[f]++; } else if (t[c] === -P) { if (r > pn[f]) pn[f] = r; nn[f]++; }
      else if (t[c]) phase += [0, 0, 1, 1, 2, 4, 0][Math.abs(t[c])];
    }
    const fin = 1 - Math.min(phase, 24) / 24;
    for (let c = 0; c < 120; c++) {
      if (c & 0x88) { c += 7; continue; }
      const q = t[c]; if (!q) continue;
      const b = q > 0, p = b ? q : -q, r = c >> 4, f = (c & 7) + 1, i = b ? (7 - r) * 8 + f - 1 : r * 8 + f - 1;
      let v = VAL[p] + (p === K ? CASES[K][i] * (1 - fin) + ROI_FIN[i] * fin : CASES[p][i]);
      if (p === P) {
        const mien = b ? nb : nn;
        if (mien[f] > 1) v -= 9;
        if (!mien[f - 1] && !mien[f + 1]) v -= 12;
        const passe = b ? Math.max(pn[f - 1], pn[f], pn[f + 1]) <= r : Math.min(pb[f - 1], pb[f], pb[f + 1]) >= r;
        if (passe) v += PASSE[b ? r : 7 - r] * (0.5 + fin * 0.8);
      } else if (p === R) {
        const mien = b ? nb : nn, sien = b ? nn : nb;
        if (!mien[f]) v += sien[f] ? 10 : 20;
      } else if (p === B) { if (b) fb++; else fn++; }
      else if (p === K && fin < 0.7) {                          // abri du roi
        const mien = b ? nb : nn;
        for (let x = Math.max(1, f - 1); x <= Math.min(8, f + 1); x++) if (!mien[x]) v -= 16 * (1 - fin);
      }
      if (p === N || p === B || p === R || p === Q) {            // mobilité
        let n = 0;
        for (const d of PAS[p]) for (let a = c + d; !(a & 0x88); a += d) { if (t[a] * q > 0) break; n++; if (t[a] || p === N) break; }
        v += n * [0, 0, 4, 4, 2, 1][p];
      }
      s += b ? v : -v;
    }
    if (fb > 1) s += 32; if (fn > 1) s -= 32;
    return Math.round(s * pos.trait) + 8;
  }

  function chercher(fen, historique, { temps = 1000, profondeur = 40, large = 0, complet = false, limite = 1e9, aveugle = 0 } = {}) {
    const pos = new Position(fen), fini = Date.now() + temps;
    const vues = new Map(); for (const h of historique || []) vues.set(h, (vues.get(h) || 0) + 1);
    const TT = new Map(), tueurs = [], histo = new Int32Array(13 * 128), chemin = [];
    let noeuds = 0, stop = false;
    const cle = () => pos.h1 + ':' + pos.h2;
    const ordre = (L, mt, pli) => {
      const t = pos.t, k = tueurs[pli] || [];
      const n = L.map(m => {
        if (m === mt) return 1e9;
        const c = Math.abs(t[m >> 7 & 127]), p = Math.abs(t[m & 127]), pr = m >> 14 & 7;
        if (c || pr) return 1e7 + VAL[c] * 16 - VAL[p] + VAL[pr] * 8;
        return m === k[0] ? 9e6 : m === k[1] ? 8e6 : histo[(t[m & 127] + 6) * 128 + (m >> 7 & 127)];
      });
      return L.map((m, i) => i).sort((a, b) => n[b] - n[a]).map(i => L[i]);
    };
    const calme = (alpha, beta) => {
      if ((++noeuds & 1023) === 0 && (noeuds > limite || Date.now() > fini)) stop = true;
      if (stop) return 0;
      const e = evaluer(pos);
      if (e >= beta) return e;
      if (e > alpha) alpha = e;
      let mieux = e;
      for (const m of ordre(pos.pseudo(true), 0, 99)) {
        if (e + VAL[Math.abs(pos.t[m >> 7 & 127])] + VAL[m >> 14 & 7] + 180 < alpha) continue;
        if (!pos.jouer(m)) continue;
        const v = -calme(-beta, -alpha); pos.annuler();
        if (stop) return 0;
        if (v > mieux) mieux = v;
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      return mieux;
    };
    const nega = (prof, alpha, beta, pli, nul) => {
      if ((++noeuds & 1023) === 0 && (noeuds > limite || Date.now() > fini)) stop = true;
      if (stop) return 0;
      const h = cle();
      if (pli && (pos.cinq >= 100 || vues.has(h) || chemin.includes(h) || pos.materielInsuffisant())) return 0;
      const echec = pos.enEchec();
      if (echec) prof++;
      if (prof <= 0) return calme(alpha, beta);
      const e = TT.get(h), pv = beta - alpha > 1;
      if (e && pli && e.p >= prof && !pv) {
        const v = e.v > MAT - 200 ? e.v - pli : e.v < 200 - MAT ? e.v + pli : e.v;
        if (e.b === 0 || (e.b === 1 && v >= beta) || (e.b === -1 && v <= alpha)) return v;
      }
      if (nul && !echec && !pv && prof >= 3 && pos.t.some(p => p * pos.trait > P && p * pos.trait < K) && evaluer(pos) >= beta) {
        pos.passer(); const v = -nega(prof - 3, -beta, -beta + 1, pli + 1, false); pos.depasser();
        if (stop) return 0;
        if (v >= beta) return v > MAT - 200 ? beta : v;
      }
      let mieux = -MAT, mm = 0, n = 0; const a0 = alpha;
      chemin.push(h);
      for (const m of ordre(pos.pseudo(false), e ? e.m : 0, pli)) {
        const muet = !pos.t[m >> 7 & 127] && !(m >> 14 & 7);
        if (!pos.jouer(m)) continue;
        n++;
        let v;
        if (n === 1) v = -nega(prof - 1, -beta, -alpha, pli + 1, true);
        else {
          const red = muet && prof >= 3 && n > 4 && !echec ? (n > 12 ? 2 : 1) : 0;
          v = -nega(prof - 1 - red, -alpha - 1, -alpha, pli + 1, true);
          if (v > alpha && (red || v < beta)) v = -nega(prof - 1, -beta, -alpha, pli + 1, true);
        }
        pos.annuler();
        if (stop) { chemin.pop(); return 0; }
        if (v > mieux) { mieux = v; mm = m; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) {
          if (muet) {
            const k = tueurs[pli] || (tueurs[pli] = [0, 0]); if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
            histo[(pos.t[m & 127] + 6) * 128 + (m >> 7 & 127)] += prof * prof;
          }
          break;
        }
      }
      chemin.pop();
      if (!n) return echec ? pli - MAT : 0;
      if (TT.size > 250000) TT.clear();
      TT.set(h, { p: prof, m: mm, b: mieux <= a0 ? -1 : mieux >= beta ? 1 : 0, v: mieux > MAT - 200 ? mieux + pli : mieux < 200 - MAT ? mieux - pli : mieux });
      return mieux;
    };

    let racine = pos.legaux().map(m => ({ m, v: 0 }));
    if (!racine.length) return null;
    if (aveugle && Math.random() < aveugle) {                     // débutant : il regarde ce que le coup lui rapporte, pas la réponse
      let m = racine[0].m, haut = -1e9;
      for (const c of racine) { pos.jouer(c.m); const v = -evaluer(pos) + 130 * (Math.random() + Math.random() + Math.random() - 1.5); pos.annuler(); if (v > haut) { haut = v; m = c.m; } }
      return { m, note: 0, profondeur: 0, noeuds: racine.length };
    }
    let choix = racine[0].m, note = 0, atteinte = 0;
    for (let prof = 1; prof <= profondeur && !stop; prof++) {
      let alpha = -MAT; const tour = []; chemin.length = 0; chemin.push(cle());
      for (const c of racine) {
        pos.jouer(c.m);
        // Avec « large », chaque coup reçoit une note exacte afin de pouvoir varier le choix
        let v = alpha === -MAT || large ? -nega(prof - 1, -MAT, large ? MAT : -alpha, 1, true) : -nega(prof - 1, -alpha - 1, -alpha, 1, true);
        if (!stop && !large && v > alpha && alpha !== -MAT) v = -nega(prof - 1, -MAT, -alpha, 1, true);
        pos.annuler();
        if (stop) break;
        tour.push({ m: c.m, v }); if (v > alpha) { alpha = v; choix = c.m; note = v; }
      }
      if (!stop) { racine = tour.sort((a, b) => b.v - a.v); atteinte = prof; choix = racine[0].m; note = racine[0].v; }
      if ((racine.length === 1 && !complet) || Math.abs(note) > MAT - 100) break;   // complet : l'analyse veut une vraie note, même pour un coup forcé
      if (Date.now() > fini - temps * 0.45 || noeuds > limite * 0.5) break;
    }
    if (large && atteinte) {                                     // niveaux doux : choisir parmi les coups voisins du meilleur
      const L = racine.filter(c => c.v >= racine[0].v - large && racine[0].v < MAT - 100);
      if (L.length > 1) {
        const w = L.map(c => Math.exp(-(racine[0].v - c.v) / (large / 2.2))); let x = Math.random() * w.reduce((a, b) => a + b, 0);
        for (let i = 0; i < L.length; i++) if ((x -= w[i]) <= 0) { choix = L[i].m; note = L[i].v; break; }
      }
    }
    return { m: choix, note, profondeur: atteinte, noeuds };
  }

  return { Position, DEPART, notation, coup, chercher, evaluer, nom, caseDe, P, N, B, R, Q, K };
})();

// Dans un Worker, répondre aux demandes de coup
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = e => self.postMessage({ id: e.data.id, r: Echecs.chercher(e.data.fen, e.data.vues, e.data.opt) });
