// Authentic WRC Rally Co-Driver Pace-Note Generator
// Supports 1–6 corners, Square (SQ), Hairpin (HP), +/- grades, Tightens (>), Opens (<),
// Jumps (JMP), Dips (DIP), Bridges (BRG), Narrows (><), Water Splashes (~~~),
// Adverse Camber (⟋), Deceptive (DEC), Unseen (BLD), Cut (✓), Don't Cut (✕), Into (→).

export function generatePaceNotes(points, totalDistance, featureSpans = []) {
  const notes = [];
  const n = points.length;

  function findSpanAt(startD, endD) {
    const mid = (startD + endD) * 0.5;
    return featureSpans.find((sp) => mid >= sp.startDist - 6 && mid <= sp.endDist + 6) || null;
  }

  // 1. Detect all corners from actual spline curvature
  const TURN_START = 0.0042;
  const TURN_END = 0.0026;
  let i = 10;

  while (i < n - 18) {
    const c = points[i].curvature;
    if (Math.abs(c) >= TURN_START) {
      const dir = c > 0 ? 'R' : 'L';
      const startIdx = i;
      let maxCurv = Math.abs(c);
      let firstHalfMax = 0;
      let secondHalfMax = 0;
      let totalAngle = 0;
      let hasCrest = false;

      while (i < n - 12) {
        const ci = points[i].curvature;
        const sameDir = dir === 'R' ? ci > TURN_END : ci < -TURN_END;
        if (!sameDir) break;
        const absC = Math.abs(ci);
        if (absC > maxCurv) maxCurv = absC;
        totalAngle += absC * (points[i].dist - points[i - 1].dist);
        i++;
      }

      const endIdx = i;
      const midIdx = Math.floor((startIdx + endIdx) / 2);
      for (let k = startIdx; k < endIdx; k++) {
        const absC = Math.abs(points[k].curvature);
        if (k < midIdx) firstHalfMax = Math.max(firstHalfMax, absC);
        else secondHalfMax = Math.max(secondHalfMax, absC);

        if (k > 2 && k < n - 2) {
          if (points[k - 2].slope > 0.045 && points[k + 2].slope < 0.01) {
            hasCrest = true;
          }
        }
      }

      const startDist = points[startIdx].dist;
      const endDist = points[endIdx].dist;
      const length = endDist - startDist;

      if (totalAngle < 0.16 && length < 16) {
        i++;
        continue;
      }

      const span = findSpanAt(startDist, endDist);

      // Grade corner severity on authentic WRC 1–6 scale + Square (SQ) + Hairpin (HP)
      let severity = 6;
      let isHairpin = false;
      let isSquare = false;
      let fineMod = ''; // '+' or '-'

      // Grade corner severity on authentic WRC 1–6 scale matched directly to Gear 1–6 physics speeds:
      // 6: R>95m (flat), 5: 62–95m, 4: 38–62m, 3: 23–38m (3rd gear!), 2: 14.5–23m (2nd gear!), 1: 10–14.5m, HP: ~8m
      if ((span?.kind === 'hairpin' && totalAngle >= 2.2) || (maxCurv >= 0.090 && totalAngle >= 2.35)) {
        severity = 1;
        isHairpin = true;
      } else if (span?.kind === 'grade1' || (maxCurv >= 0.068 && span?.kind !== 'square')) {
        severity = 1;
        if (maxCurv >= 0.080) fineMod = '-';
      } else if (span?.kind === 'square') {
        severity = 2;
        isSquare = true;
      } else if (maxCurv >= 0.043 || totalAngle >= 1.55) {
        severity = 2;
        if (maxCurv >= 0.056) fineMod = '-';
      } else if (maxCurv >= 0.0265) {
        severity = 3;
        if (maxCurv >= 0.036) fineMod = '-';
        else if (maxCurv <= 0.0295) fineMod = '+';
      } else if (maxCurv >= 0.016) {
        severity = 4;
        if (maxCurv >= 0.022) fineMod = '-';
        else if (maxCurv <= 0.0185) fineMod = '+';
      } else if (maxCurv >= 0.0102) {
        severity = 5;
      } else {
        severity = 6;
      }

      const modifiers = [];
      const symbols = [];
      const inkTokens = []; // Authentic handwritten black/red pen shorthand tokens for the notebook!

      if (length > 74 && severity >= 3) {
        modifiers.push('long');
        symbols.push({ sym: '━', label: 'Long' });
        inkTokens.push({ text: 'long', red: false });
      }
      if (span?.kind === 'tightens' || (secondHalfMax > firstHalfMax * 1.28 && severity <= 5)) {
        const tightenTo = Math.max(1, severity - 1);
        if (severity >= 3 && secondHalfMax > firstHalfMax * 1.42) {
          modifiers.push(`tightens ${tightenTo}`);
          symbols.push({ sym: `>${tightenTo}`, label: `Tightens to ${tightenTo}` });
          inkTokens.push({ text: `>${tightenTo}`, red: true });
        } else {
          modifiers.push('tightens');
          symbols.push({ sym: '>', label: 'Tightens' });
          inkTokens.push({ text: '>', red: true });
        }
      } else if (firstHalfMax > secondHalfMax * 1.38 && severity <= 4) {
        modifiers.push('opens');
        symbols.push({ sym: '<', label: 'Opens' });
        inkTokens.push({ text: '<', red: false });
      }

      if (hasCrest) {
        modifiers.push('over crest');
        symbols.push({ sym: '⌒', label: 'Over Crest' });
        inkTokens.push({ text: '/Cr', red: false });
        if (severity <= 3) {
          modifiers.push('unseen');
          symbols.push({ sym: 'BLD', label: 'Unseen / Blind' });
          inkTokens.push({ text: 'BLD', red: true });
        }
      }

      const turnSign = dir === 'R' ? 1 : -1;
      if (span && span.camber && Math.sign(span.camber) === -turnSign) {
        modifiers.push('adverse camber');
        symbols.push({ sym: '⟋', label: 'Adverse Camber' });
        inkTokens.push({ text: 'AC', red: true });
      }

      if (span?.kind === 'tightens' && severity <= 3) {
        modifiers.push('deceptive');
        symbols.push({ sym: 'DEC', label: 'Deceptive' });
        inkTokens.push({ text: 'DEC', red: true });
      }

      if (span?.dontCut || severity <= 2) {
        modifiers.push("don't cut");
        symbols.push({ sym: '✕', label: "Don't Cut" });
        inkTokens.push({ text: 'DC', red: true });
      } else if (span?.cuttable && severity >= 3 && severity <= 5) {
        modifiers.push('cut');
        symbols.push({ sym: '✓', label: 'Cut Inside' });
        inkTokens.push({ text: 'cut', red: false });
      }

      // Cautions are assigned sparingly at the end (strict max 2 per stage!)
      const caution = false;

      notes.push({
        type: 'turn',
        dir,
        severity,
        fineMod,
        isHairpin,
        isSquare,
        caution,
        hasCrest,
        isTightenTrap: span?.kind === 'tightens' && severity <= 2,
        modifiers,
        symbols,
        inkTokens,
        startDist,
        endDist,
        length,
      });
    } else {
      i++;
    }
  }

  // 2. Add explicit physical road feature notes (Jumps, Bridges, Water Splashes, Dips, Narrows, Crests, Surface Changes!)
  for (const sp of featureSpans) {
    if (!['jump', 'bridge', 'splash', 'dip', 'narrows', 'crest', 'surface'].includes(sp.kind)) continue;
    const mid = (sp.startDist + sp.endDist) * 0.5;
    if (sp.kind === 'crest' && notes.some((nt) => mid >= nt.startDist - 16 && mid <= nt.endDist + 16)) {
      continue;
    }

    if (sp.kind === 'surface') {
      notes.push({
        type: 'surface',
        surfaceId: sp.surfaceId,
        dir: 'S',
        severity: 0,
        caution: false,
        modifiers: [],
        symbols: [{ sym: sp.surfaceId.slice(0, 3).toUpperCase(), label: `Onto ${sp.surfaceId}` }],
        startDist: sp.startDist,
        endDist: sp.endDist,
        length: 24,
      });
    } else if (sp.kind === 'jump') {
      notes.push({
        type: 'jump',
        dir: 'J',
        severity: 3,
        caution: false,
        modifiers: ['keep middle'],
        symbols: [{ sym: 'JMP', label: 'Jump' }, { sym: '∥', label: 'Keep Mid' }],
        startDist: sp.startDist + 12,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    } else if (sp.kind === 'bridge') {
      notes.push({
        type: 'bridge',
        dir: 'B',
        severity: 2,
        caution: false,
        modifiers: ['narrows', 'keep middle'],
        symbols: [{ sym: '][', label: 'Bridge' }, { sym: '><', label: 'Narrows' }],
        startDist: sp.startDist + 4,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    } else if (sp.kind === 'splash') {
      notes.push({
        type: 'splash',
        dir: 'W',
        severity: 4,
        caution: false,
        modifiers: ['keep middle'],
        symbols: [{ sym: '~~~', label: 'Water Splash' }, { sym: '∥', label: 'Keep Mid' }],
        startDist: sp.startDist + 6,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    } else if (sp.kind === 'dip') {
      notes.push({
        type: 'dip',
        dir: 'D',
        severity: 4,
        caution: false,
        modifiers: ['compression'],
        symbols: [{ sym: 'DIP', label: 'Dip / Compression' }],
        startDist: sp.startDist + 8,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    } else if (sp.kind === 'narrows') {
      notes.push({
        type: 'narrows',
        dir: 'N',
        severity: 3,
        caution: false,
        modifiers: ['over crest'],
        symbols: [{ sym: '><', label: 'Narrows' }, { sym: '⌒', label: 'Crest' }],
        startDist: sp.startDist + 4,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    } else if (sp.kind === 'crest') {
      notes.push({
        type: 'crest',
        dir: 'C',
        severity: 0,
        caution: false,
        modifiers: ['keep middle'],
        symbols: [{ sym: '⌒', label: 'Blind Crest' }, { sym: '∥', label: 'Keep Mid' }],
        startDist: sp.startDist + 10,
        endDist: sp.endDist,
        length: sp.endDist - sp.startDist,
      });
    }
  }

  // Sort chronologically along the stage and append Finish Arch
  notes.sort((a, b) => a.startDist - b.startDist);
  notes.push({
    type: 'finish',
    dir: 'F',
    severity: 0,
    caution: false,
    modifiers: ['flat out'],
    symbols: [{ sym: '🏁', label: 'Finish' }],
    startDist: Math.max(0, totalDistance - 35),
    endDist: totalDistance,
    length: 35,
  });

  // First pass: compute exact lead distances & gaps between notes
  for (let idx = 0; idx < notes.length; idx++) {
    const note = notes[idx];
    note.id = idx;
    const prev = idx > 0 ? notes[idx - 1] : null;
    const next = notes[idx + 1];
    const leadMetersRaw = prev ? note.startDist - prev.endDist : note.startDist;
    note.leadDist = Math.max(0, Math.round(leadMetersRaw / 10) * 10);
    note.isInto = !!prev && note.leadDist <= 35;
    note.gapToNext = next ? Math.max(0, Math.round((next.startDist - note.endDist) / 10) * 10) : 0;
    note.leadToken = note.isInto ? '→' : note.leadDist >= 30 ? String(note.leadDist) : '';
  }

  // Strictly cap Caution (!!) to at most 2 highest-danger moments per entire stage!
  const cautionCandidates = [];
  for (const n of notes) {
    let score = 0;
    if (n.type === 'bridge') score = 100;
    else if (n.type === 'turn' && (n.isHairpin || n.isSquare) && n.leadDist >= 120) score = 90 + n.leadDist * 0.05;
    else if (n.type === 'turn' && n.isTightenTrap) score = 75;
    else if (n.type === 'turn' && n.severity <= 2 && n.hasCrest) score = 70;
    if (score > 0) cautionCandidates.push({ note: n, score });
  }
  cautionCandidates.sort((a, b) => b.score - a.score);
  for (const picked of cautionCandidates.slice(0, 2)) {
    picked.note.caution = true;
    picked.note.symbols.unshift({ sym: '!!', label: 'Caution', warn: true });
  }

  // Second pass: build final WRC labels, spoken phrases, and newbie subtitles
  for (let idx = 0; idx < notes.length; idx++) {
    const note = notes[idx];
    const leadSpoken = note.isInto ? 'Into ' : note.leadDist >= 40 ? `${note.leadDist}m — ` : '';

    if (note.type === 'finish') {
      note.code = 'FIN';
      note.wrcGlyph = 'FIN';
      note.title = 'FINISH';
      note.spokenCore = 'finish ahead, flat out';
      note.subtitle = 'Finish ahead — flat out through the line!';
    } else if (note.type === 'jump') {
      note.code = 'JMP';
      note.wrcGlyph = 'JMP';
      note.title = 'Jump';
      note.spokenCore = 'jump, keep middle';
      note.subtitle = `${leadSpoken}Jump, keep middle`;
    } else if (note.type === 'bridge') {
      note.code = 'BRG';
      note.wrcGlyph = '][';
      note.title = note.caution ? 'Caution Narrow Bridge' : 'Narrow Bridge';
      note.spokenCore = `${note.caution ? 'caution, ' : ''}narrow bridge, keep middle`;
      note.subtitle = `${leadSpoken}${note.caution ? 'Caution, ' : ''}narrow bridge — line it up!`;
    } else if (note.type === 'splash') {
      note.code = '~~~';
      note.wrcGlyph = '~~~';
      note.title = 'Water Splash';
      note.spokenCore = 'water splash, keep middle';
      note.subtitle = `${leadSpoken}Water splash — watch windshield!`;
    } else if (note.type === 'dip') {
      note.code = 'DIP';
      note.wrcGlyph = 'DIP';
      note.title = 'Dip';
      note.spokenCore = 'dip, compression';
      note.subtitle = `${leadSpoken}Dip, heavy compression`;
    } else if (note.type === 'narrows') {
      note.code = '><';
      note.wrcGlyph = '><';
      note.title = 'Narrows';
      note.spokenCore = 'road narrows over crest';
      note.subtitle = `${leadSpoken}Road narrows over crest`;
    } else if (note.type === 'surface') {
      const sNames = { asphalt: 'Tarmac', gravel: 'Gravel', mud: 'Mud', dirt: 'Dirt', sand: 'Sand', snow: 'Snow', ice: 'Ice' };
      const label = sNames[note.surfaceId] || 'Gravel';
      note.code = label.slice(0, 3).toUpperCase();
      note.wrcGlyph = label.slice(0, 3).toUpperCase();
      note.title = `Onto ${label}`;
      note.spokenCore = `onto ${label.toLowerCase()}`;
      note.subtitle = `${leadSpoken}Surface change — onto ${label}`;
    } else if (note.type === 'crest') {
      note.code = '⌒';
      note.wrcGlyph = '⌒';
      note.title = 'Over Crest';
      note.spokenCore = 'over crest, keep middle';
      note.subtitle = `${leadSpoken}Blind crest, keep middle`;
    } else {
      const dirWord = note.dir === 'L' ? 'Left' : 'Right';
      if (note.isHairpin) {
        note.code = `${note.dir} HP`;
        note.wrcGlyph = 'HP';
      } else if (note.isSquare) {
        note.code = `SQ ${note.dir}`;
        note.wrcGlyph = 'SQ';
      } else {
        note.code = `${note.dir}${note.severity}${note.fineMod || ''}`;
        note.wrcGlyph = `${note.severity}${note.fineMod || ''}`;
      }

      const turnLabel = note.isHairpin
        ? `${dirWord} Hairpin`
        : note.isSquare
          ? `Square ${dirWord}`
          : `${dirWord} ${note.severity}${note.fineMod === '-' ? ' minus' : note.fineMod === '+' ? ' plus' : ''}`;

      const turnVisual = note.isHairpin
        ? `${dirWord} Hairpin`
        : note.isSquare
          ? `Square ${dirWord}`
          : `${dirWord} ${note.severity}${note.fineMod || ''}`;

      const modsSpoken = note.modifiers.length ? `, ${note.modifiers.join(', ')}` : '';
      const cautionPrefix = note.caution ? 'caution, ' : '';
      note.title = `${note.caution ? 'Caution ' : ''}${turnVisual}`;
      // Pure comma-delimited spoken phrase (ZERO exclamation marks -> fixes macOS Web Speech cutoff!)
      note.spokenCore = `${cautionPrefix}${turnLabel}${modsSpoken}`;
      note.subtitle = `${leadSpoken}${note.caution ? 'Caution, ' : ''}${turnVisual}${modsSpoken}`;
    }
  }

  return notes;
}

/**
 * Generates unmistakable WRC-style SVG icons for turns AND physical road features.
 */
export function paceNoteSvg(note, size = 34) {
  if (!note || note.type === 'finish') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 40V10"/><path d="M12 10h24l-5 8 5 8H12"/></svg>`;
  }
  if (note.type === 'crest') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round"><path d="M6 34 Q24 8 42 34"/><circle cx="24" cy="14" r="2.8" fill="currentColor"/></svg>`;
  }
  if (note.type === 'jump') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 36 L26 20 L26 36"/><path d="M22 14 L38 10 L35 24"/></svg>`;
  }
  if (note.type === 'dip') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round"><path d="M6 16 Q24 42 42 16"/><path d="M24 8 V24"/><path d="M18 19 L24 25 L30 19"/></svg>`;
  }
  if (note.type === 'bridge') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.4" stroke-linecap="round"><path d="M10 10 L16 18 V30 L10 38"/><path d="M38 10 L32 18 V30 L38 38"/><path d="M24 12 V36" stroke-dasharray="5 5"/></svg>`;
  }
  if (note.type === 'splash') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"><path d="M6 20 Q12 13 18 20 T30 20 T42 20"/><path d="M6 32 Q12 25 18 32 T30 32 T42 32"/></svg>`;
  }
  if (note.type === 'surface') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M8 38 L18 10"/><path d="M40 38 L30 10"/><path d="M12 24 H36" stroke-dasharray="4 4"/><path d="M24 14 V34"/></svg>`;
  }
  if (note.type === 'narrows') {
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.4" stroke-linecap="round"><path d="M10 40 L18 24 V8"/><path d="M38 40 L30 24 V8"/></svg>`;
  }

  const flip = note.dir === 'L' ? ' transform="scale(-1,1) translate(-48,0)"' : '';
  let path = '';
  if (note.isHairpin) {
    path = `<path d="M14 40 V18 C14 7 34 7 34 18 V33"/><path d="M27 27 L34 35 L41 27"/>`;
  } else if (note.isSquare) {
    // Crisp 90-degree square corner!
    path = `<path d="M14 40 V14 H37"/><path d="M30 7 L38 14 L30 21"/>`;
  } else if (note.severity === 1) {
    // Sharp acute Grade 1 corner (~120–135°, tighter than 2, distinct from 180° hairpin)
    path = `<path d="M15 40 V18 Q15 9 24 14 L36 28"/><path d="M37 19 L37 29 L27 28"/>`;
  } else if (note.severity >= 5) {
    path = `<path d="M22 40 V26 Q22 16 32 10"/><path d="M24 9 L34 9 L32 19"/>`;
  } else if (note.severity === 4) {
    path = `<path d="M18 40 V25 Q18 16 34 14"/><path d="M27 8 L36 14 L28 21"/>`;
  } else if (note.severity === 3) {
    path = `<path d="M16 40 V22 Q16 14 26 14 H36"/><path d="M29 8 L37 14 L29 20"/>`;
  } else {
    path = `<path d="M16 40 V18 Q16 10 25 14 L36 22"/><path d="M34 13 L37 23 L27 23"/>`;
  }

  return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"><g${flip}>${path}</g></svg>`;
}
