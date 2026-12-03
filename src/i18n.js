/**
 * Authentic English (EN) & Spanish (ES) WRC Rally Localization
 * Covers spoken rally pace notes, handwritten co-driver notebook shorthand,
 * HUD alerts, Co-Driver Deck buttons, and lobby labels.
 */

let currentLang = 'en'; // 'en' | 'es'
const listeners = new Set();

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  const next = lang === 'es' ? 'es' : 'en';
  if (next === currentLang) return;
  currentLang = next;
  for (const fn of listeners) fn(currentLang);
}

export function toggleLang() {
  setLang(currentLang === 'en' ? 'es' : 'en');
  return currentLang;
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const UI_TEXT = {
  en: {
    subtitle: 'One drives blind. One reads the road & runs the cockpit.',
    seatLabel: '1. Choose Your Seat',
    stageLabel: '2. Stage, Weather & Time',
    groupBLabel: '🔥 Group B Mode — Dense crowds lining the stage edge (+ night flares!)',
    randomAllBtn: '🎲 Random All',
    watchReplayBtn: '🎬 Watch TV Replay',
    connectLabel: '3. Connect With Partner',
    nbModeLabel: 'Co-Driver Notebook Format',
    roleDriver: 'Driver',
    roleDriverDesc: 'Behind the wheel — drive with a partner or solo with voice pace notes.',
    roleNav: 'Navigator',
    roleNavDesc: 'Read live pace notes & run cockpit switches — co-op or with AI driver.',
    nbNewbie: '📝 Newbie (Symbols + Subtitles)',
    nbHardcore: '🔥 Hardcore (WRC Symbols Only)',
    nbNewbieShort: '📝 Newbie',
    nbHardcoreShort: '🔥 Hardcore',
    btnEnterCar: 'Enter Car',
    btnRideShotgun: 'Ride Shotgun',
    btnJoinInvited: 'Join Room & Ride Shotgun',
    waitingCodeLabel: 'ROOM CODE',
    waitingCopyLink: '🔗 Copy Link',
    waitingJoinRoom: 'Join Room',
    waitingForNav: 'Waiting for Navigator to join…',
    waitingNavPrompt: 'Enter Driver room code to pair, or ride solo with AI.',
    waitingConnecting: 'Connecting to Driver room',
    waitingConnected: 'Connected! Syncing rally stage…',
    waitingDisconnected: 'Partner disconnected from room',
    waitingBadCode: 'Enter a valid room code from the Driver screen.',
    btnStartSoloDriver: '🧭 Start Solo (Voice Notes)',
    btnStartSoloNav: '🤖 Start Solo (AI Driver)',
    waitingVoiceLabel: '🎙️ Live Voice Chat when partner joins',
    invitedToRoom: 'Invited to room',
    goWord: 'GO!',
    nowWord: 'NOW',
    flipPrev: '◀ Prev',
    flipNext: 'Flip Page ↷',
    pageWord: 'PAGE',
    cdWipers: 'Wipers',
    cdLights: 'Lights',
    cdCaution: 'Caution!',
    cdBrake: 'Brake!',
    cdFlatout: 'Flat Out!',
    cdReset: 'Tow Car',
    alerts: {
      caution: { icon: '⚠️', label: 'CAUTION!', cls: 'type-caution' },
      brake: { icon: '🛑', label: 'BRAKE NOW!', cls: 'type-brake' },
      flatout: { icon: '🔥', label: 'FLAT OUT!', cls: 'type-flatout' },
    },
    legendHtml: `
      <span><strong>6→1</strong> Fast to Tight (+/-)</span>
      <span><strong>Sq</strong> Square 90°</span>
      <span><strong>HP</strong> Hairpin</span>
      <span><strong>→</strong> Into</span>
      <span><strong>&gt;</strong> Tightens</span>
      <span><strong>&lt;</strong> Opens</span>
      <span><strong>/Cr</strong> Over Crest</span>
      <span><strong>JMP</strong> Jump</span>
      <span><strong>DIP</strong> Dip</span>
      <span><strong>BRG</strong> Narrow Bridge</span>
      <span><strong>&gt;&lt;</strong> Narrows</span>
      <span><strong>SPL</strong> Water Splash</span>
      <span><strong>AC</strong> Adverse Camber</span>
      <span><strong>DEC</strong> Deceptive</span>
      <span><strong>BLD</strong> Unseen</span>
      <span><strong>DC</strong> Don't Cut</span>
      <span><strong>cut</strong> Cut Inside</span>
      <span><strong>!!</strong> Caution (Red)</span>
    `,
  },
  es: {
    subtitle: 'Uno maneja a ciegas. El copiloto canta las notas y controla la cabina.',
    seatLabel: '1. Elige tu Asiento',
    stageLabel: '2. Tramo, Clima y Hora',
    groupBLabel: '🔥 Modo Grupo B — Público denso pegado al camino (+ bengalas nocturnas)',
    randomAllBtn: '🎲 Todo Aleatorio',
    watchReplayBtn: '🎬 Ver Repetición TV',
    connectLabel: '3. Conectar con tu Pareja',
    nbModeLabel: 'Formato de Libreta del Copiloto',
    roleDriver: 'Piloto',
    roleDriverDesc: 'Al volante — maneja en pareja o solo con notas de voz.',
    roleNav: 'Copiloto',
    roleNavDesc: 'Canta notas y controla la cabina — en pareja o con piloto IA.',
    nbNewbie: '📝 Novato (Símbolos + Subtítulos)',
    nbHardcore: '🔥 Experto (Solo Simbología WRC)',
    nbNewbieShort: '📝 Novato',
    nbHardcoreShort: '🔥 Experto',
    btnEnterCar: 'Subir al Auto',
    btnRideShotgun: 'Subir de Copiloto',
    btnJoinInvited: 'Unirse a Sala de Copiloto',
    waitingCodeLabel: 'CÓDIGO DE SALA',
    waitingCopyLink: '🔗 Copiar Enlace',
    waitingJoinRoom: 'Unirse',
    waitingForNav: 'Esperando a que se una tu copiloto…',
    waitingNavPrompt: 'Ingresa el código del piloto o inicia solo con piloto IA.',
    waitingConnecting: 'Conectando a la sala',
    waitingConnected: '¡Conectado! Sincronizando tramo…',
    waitingDisconnected: 'Tu pareja se desconectó de la sala',
    waitingBadCode: 'Ingresa un código válido de la pantalla del piloto.',
    btnStartSoloDriver: '🧭 Iniciar Solo (Notas de Voz)',
    btnStartSoloNav: '🤖 Iniciar Solo (Piloto IA)',
    waitingVoiceLabel: '🎙️ Chat de voz al conectar pareja',
    invitedToRoom: 'Invitación a la sala',
    goWord: '¡YA!',
    nowWord: '¡YA!',
    flipPrev: '◀ Ant.',
    flipNext: 'Pasar Pág. ↷',
    pageWord: 'PÁG.',
    cdWipers: 'Limpiadores',
    cdLights: 'Luces',
    cdCaution: '¡Ojo!',
    cdBrake: '¡Frena!',
    cdFlatout: '¡A Fondo!',
    cdReset: 'Grúa',
    alerts: {
      caution: { icon: '⚠️', label: '¡OJO!', cls: 'type-caution' },
      brake: { icon: '🛑', label: '¡FRENA!', cls: 'type-brake' },
      flatout: { icon: '🔥', label: '¡A FONDO!', cls: 'type-flatout' },
    },
    legendHtml: `
      <span><strong>D / I</strong> Derecha / Izquierda</span>
      <span><strong>6→1</strong> Rápida a Cerrada (+/-)</span>
      <span><strong>AF</strong> A fondo</span>
      <span><strong>Esc</strong> Escuadra (90°)</span>
      <span><strong>Hq</strong> Horquilla</span>
      <span><strong>→</strong> Y (enlazada)</span>
      <span><strong>&gt;</strong> Se cierra</span>
      <span><strong>&lt;</strong> Se abre</span>
      <span><strong>Lomo</strong> Lomo / Cresta</span>
      <span><strong>Brinco</strong> Brinco (por centro)</span>
      <span><strong>Vado</strong> Vado / Depresión</span>
      <span><strong>Agua</strong> Vado con agua</span>
      <span><strong>Pte</strong> Puente angosto</span>
      <span><strong>&gt;&lt;</strong> Se angosta</span>
      <span><strong>MP</strong> Mal peralte</span>
      <span><strong>Eng</strong> Engañosa</span>
      <span><strong>Cieg</strong> Ciega</span>
      <span><strong>NC</strong> No cortar / No morder</span>
      <span><strong>Corta</strong> Cortar interior</span>
      <span><strong>!!</strong> ¡Ojo! (Rojo)</span>
    `,
  },
};

export function t(key) {
  return UI_TEXT[currentLang]?.[key] ?? UI_TEXT.en[key] ?? key;
}

/**
 * Formats a pace note for the active language ('en' or 'es'):
 * Returns { mainCall, glyph, inkExtras, spokenCore, subtitle, intoWord }.
 */
export function localizeNote(note, lang = currentLang) {
  if (lang !== 'es') {
    let mainCall = note.wrcGlyph;
    let inkExtras = note.inkTokens || [];
    if (note.type === 'turn') {
      mainCall = note.isHairpin
        ? `HP ${note.dir}`
        : note.isSquare
          ? `Sq ${note.dir}`
          : `${note.severity}${note.fineMod || ''}${note.dir}`;
    } else if (note.type === 'jump') {
      mainCall = 'JMP';
      inkExtras = [{ text: 'mid', red: false }];
    } else if (note.type === 'bridge') {
      mainCall = 'BRG';
      inkExtras = [{ text: '><', red: true }, { text: 'mid', red: false }];
    } else if (note.type === 'splash') {
      mainCall = 'SPL';
      inkExtras = [{ text: '~~~', red: false }, { text: 'mid', red: false }];
    } else if (note.type === 'dip') {
      mainCall = 'DIP';
      inkExtras = [{ text: 'comp', red: false }];
    } else if (note.type === 'narrows') {
      mainCall = '><';
      inkExtras = [{ text: '/Cr', red: false }];
    } else if (note.type === 'surface') {
      const enMap = { asphalt: 'TARMAC', gravel: 'GRAVEL', mud: 'MUD', dirt: 'DIRT', sand: 'SAND', snow: 'SNOW', ice: 'ICE' };
      mainCall = enMap[note.surfaceId] || 'GRAVEL';
      inkExtras = [{ text: 'surf', red: note.surfaceId === 'ice' || note.surfaceId === 'mud' }];
    } else if (note.type === 'crest') {
      mainCall = '/Cr';
      inkExtras = [{ text: 'mid', red: false }];
    } else if (note.type === 'finish') {
      mainCall = 'FINISH';
      inkExtras = [{ text: 'FLAT', red: true }];
    }
    return {
      mainCall,
      glyph: note.wrcGlyph,
      inkExtras,
      spokenCore: note.spokenCore,
      subtitle: note.subtitle,
      intoWord: 'into',
    };
  }

  // Authentic Mexican Rally co-driver notation (CNRM / Rally Guanajuato México — Benito Guerra / Triviño style):
  // Lomo, Brinco, Vado, Vado con agua, Se angosta, Puente angosto, Escuadra, Horquilla, No cortar / No morder!
  const leadSpoken = note.isInto ? 'Y ' : note.leadDist >= 40 ? `${note.leadDist}m — ` : '';
  const ojoPrefix = note.caution ? 'ojo, ' : '';
  const ojoSub = note.caution ? '¡Ojo! ' : '';

  if (note.type === 'finish') {
    return {
      mainCall: 'META',
      glyph: 'META',
      inkExtras: [{ text: 'AF', red: true }],
      spokenCore: 'meta, a fondo',
      subtitle: 'Meta — ¡a fondo hasta cruzar!',
      intoWord: 'y',
    };
  }
  if (note.type === 'jump') {
    return {
      mainCall: 'Brinco',
      glyph: 'BRC',
      inkExtras: [{ text: 'centro', red: false }],
      spokenCore: `${ojoPrefix}brinco, por centro`,
      subtitle: `${leadSpoken}${ojoSub}Brinco por centro`,
      intoWord: 'y',
    };
  }
  if (note.type === 'bridge') {
    return {
      mainCall: 'Pte',
      glyph: '][',
      inkExtras: [{ text: '><', red: true }, { text: 'centro', red: false }],
      spokenCore: `${ojoPrefix}puente angosto, por centro`,
      subtitle: `${leadSpoken}${ojoSub}Puente angosto por centro`,
      intoWord: 'y',
    };
  }
  if (note.type === 'splash') {
    return {
      mainCall: 'Agua',
      glyph: '~~~',
      inkExtras: [{ text: 'vado', red: false }, { text: 'centro', red: false }],
      spokenCore: 'vado con agua, por centro',
      subtitle: `${leadSpoken}Vado con agua por centro`,
      intoWord: 'y',
    };
  }
  if (note.type === 'dip') {
    return {
      mainCall: 'Vado',
      glyph: 'VAD',
      inkExtras: [{ text: 'comp', red: false }],
      spokenCore: 'vado, comprime',
      subtitle: `${leadSpoken}Vado, comprime suspensión`,
      intoWord: 'y',
    };
  }
  if (note.type === 'narrows') {
    return {
      mainCall: '><',
      glyph: '><',
      inkExtras: [{ text: 'Lomo', red: false }],
      spokenCore: 'se angosta en lomo',
      subtitle: `${leadSpoken}Se angosta en lomo`,
      intoWord: 'y',
    };
  }
  if (note.type === 'surface') {
    const mxNames = {
      asphalt: { call: 'Asfalto', spoken: 'a asfalto', sub: 'Cambio a asfalto' },
      gravel:  { call: 'Terrac.', spoken: 'a terracería', sub: 'Cambio a terracería' },
      mud:     { call: 'Lodo',    spoken: 'a lodo', sub: 'Cambio a lodo — resbaloso' },
      dirt:    { call: 'Tierra',  spoken: 'a tierra', sub: 'Cambio a tierra' },
      sand:    { call: 'Arena',   spoken: 'a arena', sub: 'Cambio a arena suelta' },
      snow:    { call: 'Nieve',   spoken: 'a nieve', sub: 'Cambio a nieve' },
      ice:     { call: 'Hielo',   spoken: 'a hielo', sub: 'Cambio a hielo — ¡cuidado!' },
    };
    const info = mxNames[note.surfaceId] || mxNames.gravel;
    return {
      mainCall: info.call,
      glyph: info.call.slice(0, 3).toUpperCase(),
      inkExtras: [{ text: 'piso', red: note.surfaceId === 'ice' || note.surfaceId === 'mud' }],
      spokenCore: info.spoken,
      subtitle: `${leadSpoken}${info.sub}`,
      intoWord: 'y',
    };
  }
  if (note.type === 'crest') {
    return {
      mainCall: 'Lomo',
      glyph: '⌒',
      inkExtras: [{ text: 'centro', red: false }],
      spokenCore: 'lomo por centro',
      subtitle: `${leadSpoken}Lomo ciego por centro`,
      intoWord: 'y',
    };
  }

  // Turn note in Mexican rally format: Direction FIRST (D3, I4+, D6 AF, D. Esc, Hq I)
  const dirCode = note.dir === 'L' ? 'I' : 'D';
  const dirWord = note.dir === 'L' ? 'Izquierda' : 'Derecha';

  const mainCall = note.isHairpin
    ? `Hq ${dirCode}`
    : note.isSquare
      ? `${dirCode}. Esc`
      : `${dirCode}${note.severity}${note.fineMod || ''}`;

  const glyph = note.isHairpin ? 'HQ' : note.isSquare ? 'ESC' : `${note.severity}${note.fineMod || ''}`;

  const turnSpoken = note.isHairpin
    ? `horquilla ${dirWord.toLowerCase()}`
    : note.isSquare
      ? `${dirWord} escuadra`
      : `${dirWord} ${note.severity}${note.fineMod === '-' ? ' menos' : note.fineMod === '+' ? ' más' : ''}${note.severity === 6 ? ' a fondo' : ''}`;

  const turnVisual = note.isHairpin
    ? `Horquilla ${dirWord}`
    : note.isSquare
      ? `${dirWord} escuadra`
      : `${dirWord} ${note.severity}${note.fineMod || ''}${note.severity === 6 ? ' a fondo' : ''}`;

  const esMods = [];
  const esInk = [];
  if (note.severity === 6) {
    esInk.push({ text: 'AF', red: false });
  }
  for (const m of note.modifiers || []) {
    if (m === 'long') {
      esMods.push('larga');
      esInk.push({ text: 'larga', red: false });
    } else if (m.startsWith('tightens ')) {
      const toNum = m.split(' ')[1];
      esMods.push(`se cierra a ${toNum}`);
      esInk.push({ text: `>${toNum}`, red: true });
    } else if (m === 'tightens') {
      esMods.push('se cierra');
      esInk.push({ text: '>', red: true });
    } else if (m === 'opens') {
      esMods.push('se abre');
      esInk.push({ text: '<', red: false });
    } else if (m === 'over crest') {
      esMods.push('en lomo');
      esInk.push({ text: 'Lomo', red: false });
    } else if (m === 'unseen') {
      esMods.push('ciega');
      esInk.push({ text: 'Cieg', red: true });
    } else if (m === 'adverse camber') {
      esMods.push('mal peralte');
      esInk.push({ text: 'MP', red: true });
    } else if (m === 'deceptive') {
      esMods.push('engañosa');
      esInk.push({ text: 'Eng', red: true });
    } else if (m === "don't cut") {
      esMods.push('no cortar');
      esInk.push({ text: 'NC', red: true });
    } else if (m === 'cut') {
      esMods.push('corta');
      esInk.push({ text: 'corta', red: false });
    }
  }

  const modsStr = esMods.length ? `, ${esMods.join(', ')}` : '';
  return {
    mainCall,
    glyph,
    inkExtras: esInk,
    spokenCore: `${ojoPrefix}${turnSpoken}${modsStr}`,
    subtitle: `${leadSpoken}${ojoSub}${turnVisual}${modsStr}`,
    intoWord: 'y',
  };
}
