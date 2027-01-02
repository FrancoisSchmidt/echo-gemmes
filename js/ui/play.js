import { buildGrid } from '../engine/board.js';
import { sendWave, portName } from '../engine/wave.js';

import { questionText, answerText, answerHex } from '../engine/game.js';
import { cellName } from '../engine/board.js';
import { boardSVG } from './board-view.js';
import { GemEditor, reasonText, hasMouse } from './placement.js';
import { RayPen, portAt } from './rays.js';
import { FacePen, faceEnds, eraseNote } from './faces.js';
import { playersBar, playerName, groupStatus, groupResult, proposalsHTML, placedText, lives } from './group.js';
import { localName, localStatus, localResult, localCompare } from './local.js';
import { ask } from './dialog.js';
import { rulesDialog } from './rules.js';
import { soundButton, toggleSound, hurry } from './alerts.js';

const TOOLS = `
  <button type="button" data-tool="rot">Tourner</button>
  <button type="button" data-tool="flip">Retourner</button>
  <button type="button" data-tool="remove">Retirer</button>`;

const NO_NOTES = { gems: {}, marks: {}, rays: [], faces: {} };

const netText = {
  lost: 'Connexion perdue, nouvelle tentative…', offline: 'Service de connexion injoignable, nouvelle tentative…',
  notfound: 'Adversaire introuvable, nouvelle tentative…', blocked: 'Liaison bloquée par le réseau, nouvelle tentative…',
  connecting: 'Connexion…', waiting: 'En attente de l’adversaire…', left: 'L’adversaire a quitté la partie.',
  full: 'Cette partie est déjà complète.',
};
const netBanner = (session) => {
  const s = session.room?.status;
  const text = s === 'left' && session.mode === 'group' ? 'L’hôte a quitté la partie.' : netText[s];
  return text ? `<p class="banner" role="status">${text}</p>` : '';
};

/** Écran de placement de sa propre mine. */
export function placementScreen(root, session, { home }) {
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>${session.mode === 'local' ? `${localName(session, session.me)}, cachez vos gemmes` : 'Cachez vos gemmes'}</h1><button type="button" class="link" data-act="rules">Règles</button></header>
    <div class="net"></div>
    <div class="board-box"></div>
    <section class="panel">
      <div class="tools">${TOOLS}</div>
      <div class="tray"></div>
      <p class="hint" role="status"></p>
      <div class="row">
        <button type="button" class="ghost" data-act="random">Au hasard</button>
        <button type="button" class="main" data-act="ok">Valider ma mine</button>
      </div>
    </section>`;
  const $ = (s) => root.querySelector(s);
  const update = () => {
    const waiting = session.stage === 'waiting';
    const { check } = editor;
    const left = session.ids.length - Object.keys(session.mine).length;
    $('.net').innerHTML = netBanner(session);
    $('[data-act=ok]').disabled = !check.ok || waiting;
    $('[data-act=random]').disabled = waiting;
    $('.hint').textContent = waiting ? 'Mine validée. L’adversaire termine la sienne…'
      : reasonText(check) || (left ? `Glissez chaque gemme sur la grille. Touchez une gemme choisie pour la tourner.${hasMouse() ? ' Clic droit pour la retirer.' : ''}` : 'Placement valable.');
    $('.hint').classList.toggle('warn', Boolean(reasonText(check)));
  };
  const editor = new GemEditor({
    board: $('.board-box'), tray: $('.tray'), tools: $('.tools'), ids: session.ids, layout: session.mine,
    canEdit: () => session.stage === 'placing', onChange: () => session.changed(),
  });
  root.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'rules') rulesDialog();
    if (act === 'random') editor.tool('random');
    if (act === 'ok' && editor.check.ok && session.stage === 'placing') session.ready(session.mine);
    if (e.target.closest('.back')) home();
  };
  update();
  return () => { editor.render(); update(); };
}

const PEN_HINT = {
  ray: 'Partez d’un repère et suivez le trajet. Touchez un rayon pour l’effacer.',
  face: 'Touchez une case pour une arête en biais, un bord de case pour une arête droite. Touchez encore pour changer ou effacer.',
};

const OUTCOME = {
  win: { solved: 'Vous avez localisé toutes les gemmes.', wrong: 'L’adversaire s’est trompé dans sa proposition.', lastWrong: 'Votre proposition était exacte, et l’adversaire a manqué son dernier tour.' },
  lose: { solved: 'L’adversaire a localisé toutes vos gemmes.', wrong: 'Votre proposition contenait une erreur.', lastWrong: 'L’adversaire avait trouvé, et votre dernière proposition était fausse.' },
};

/**
 * Écran de jeu, puis de fin de partie. Deux grilles de la mine adverse : l'une
 * pour sonder, l'autre pour noter et proposer. Côte à côte sur grand écran,
 * l'une ou l'autre sur téléphone.
 */
export function playScreen(root, session, { home }) {
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1 class="status" role="status"></h1>${session.room || session.limit ? soundButton() : ''}<button type="button" class="link" data-act="rules">Règles</button><span class="side"><span class="score"></span><span class="clock" role="timer"></span></span><i class="clockbar"></i></header>
    <div class="net"></div>
    ${session.mode === 'group' ? '<ol class="players" aria-label="Joueurs"></ol>' : ''}
    <nav class="tabs" ${session.mode === 'group' ? 'hidden' : ''}><button type="button" data-view="foe">Mine adverse</button><button type="button" data-view="mine">Ma mine</button></nav>
    <div class="handoff"></div>
    <div class="play">
      <h2 class="col-title" data-title="probe"></h2>
      <h2 class="col-title" data-title="notes"></h2>
      <div class="board-box" data-for="probe"></div>
      <div class="board-box" data-for="notes"></div>
      <div class="board-box" data-for="mine"></div>
      <div class="result"></div>
      ${['local', 'net'].includes(session.mode) ? '<div class="compare"></div>' : ''}
      <div class="seg"></div>
      <p class="close" hidden></p>
      <div class="action"></div>
      <div class="notes">
        <div class="tools">${TOOLS}<button type="button" data-tool="clear">Effacer</button></div>
        <div class="tray-row"><div class="tray"></div><button type="button" class="chip pen" data-pen="ray"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17V6h13"/><path d="M12.5 2.5 16 6l-3.5 3.5"/></svg>Rayon</button><button type="button" class="chip pen" data-pen="face"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17 17 3" stroke-width="3"/><path d="M3 9V3h6M17 11v6h-6" stroke-width="1.3"/></svg>Arête</button></div>
        <p class="hint"></p>
        <button type="button" class="main wide" data-act="solve">Proposer cette solution</button>
      </div>
      ${session.mode === 'group' ? '<section class="proposals"></section>' : ''}
      <section class="log-box"><h2 class="log-title"></h2><ol class="log"></ol></section>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const group = session.mode === 'group'; // une seule mine pour tous
  const shared = group && session.blitz; // réponses communes à tous
  const local = session.mode === 'local'; // un seul téléphone pour deux
  const duo = local || session.mode === 'net'; // fin de partie : notes de l'un ou de l'autre face à la mine cherchée
  let view = 'foe';
  let seat = local ? 0 : session.me; // joueur dont on regarde les notes, en fin de partie
  let mode = 'probe'; // probe | notes : grille affichée sur téléphone
  let panel = 'notes'; // notes | proposals : fin d'une grille commune, téléphone couché
  const wide = window.matchMedia('(min-width: 900px) and (min-height: 521px)');
  const lying = window.matchMedia('(orientation: landscape) and (max-height: 520px)'); // téléphone couché
  let sel = null;
  let shown = null; // entrée du journal dont on affiche le trajet
  let seen = session.log.length;
  let flash = null;

  let drawing = null; // outil choisi : ray | face
  let pen = null;
  let facePen = null;
  session.notes.rays ??= []; // partie enregistrée avant l'ajout de ces outils
  session.notes.faces ??= {};

  const isOver = () => session.state.phase === 'over';
  /** Les deux grilles sont-elles visibles ensemble ? Sur téléphone couché, en fin de partie. */
  const both = () => wide.matches || (lying.matches && isOver());
  /** Téléphone couché, fin d'une grille commune : les notes ou les propositions occupent la droite. */
  const choosing = () => group && isOver() && both() && !wide.matches;
  const truth = () => isOver() && session.theirs;

  const who = () => (group && isOver() ? seat : session.me);
  const shownNotes = () => (who() === session.me ? session.notes : session.notesOf(seat) ?? NO_NOTES);

  const knowledge = (by) => {
    const ports = {};
    const cells = {};
    for (const e of session.log) {
      if (!shared && e.by !== by) continue;
      if (e.q.t === 'wave') {
        ports[e.q.p] = { a: e.a, to: e.a.exit };
        if (!e.a.absorbed) ports[e.a.exit] = { a: e.a, to: e.q.p };
      }
      if (e.q.t === 'cell') cells[e.q.c] = e.a.gem;
    }
    return { ports, cells };
  };
  /** Un rayon prend la couleur de la réponse connue à l'un de ses bouts. */
  const rays = (ports, lists) => lists.map((list) => {
    const known = ports[portAt(list[0])] ?? ports[portAt(list.at(-1))];
    return { pts: list, hex: known && !known.a.absorbed ? answerHex({ t: 'wave' }, known.a) : '#ffa262' };
  });
  const drawn = (ports) => {
    const notes = shownNotes();
    const own = notes === session.notes; // seules nos notes peuvent avoir un tracé en cours
    return {
      marks: notes.marks, rays: rays(ports, (own && pen?.all()) || notes.rays),
      faces: (own && facePen?.all()) || Object.entries(notes.faces).map(([key, v]) => faceEnds(key, v)),
    };
  };
  const gemList = (layout) => Object.entries(layout).map(([id, pos]) => ({ id, pos }));
  const pathOf = (layout) => {
    if (!shown || shown.q.t !== 'wave') return {};
    const path = [];
    sendWave(buildGrid(layout), shown.q.p, path);
    return { path, pathHex: answerHex(shown.q, shown.a) };
  };

  const probe = new GemEditor({
    board: $('[data-for=probe]'), tray: document.createElement('div'), tools: document.createElement('div'),
    ids: session.ids, layout: session.notes.gems, canEdit: () => false,
    decor: () => {
      const k = knowledge(who());
      if (truth()) {
        return { ...k, cells: {}, gems: gemList(session.theirs), ...pathOf(session.theirs) };
      }
      // Sur téléphone, les hypothèses restent visibles ; à côté de l'autre grille, elles feraient doublon.
      return { ...k, ...(wide.matches ? { gems: [] } : drawn(k.ports)), sel, flash };
    },
    onPoint: (t) => {
      if (isOver()) return;
      sel = t;
      probe.render();
      action();
    },
  });

  const editor = new GemEditor({
    board: $('[data-for=notes]'), tray: $('.tray'), tools: $('.tools'), ids: session.ids, layout: session.notes.gems,
    canEdit: () => !isOver(),
    decor: () => {
      const k = knowledge(who());
      return { ...k, ...drawn(k.ports), flash };
    },
    onErase: (at) => eraseNote(session.notes, at),
    onTap: (t) => {
      if (isOver() || t?.cell === undefined) return;
      const { marks } = session.notes;
      const next = { undefined: 'x', x: 'o', o: undefined }[marks[t.cell]];
      if (next) marks[t.cell] = next; else delete marks[t.cell];
      session.changed();
    },
    onChange: () => session.changed(),
  });

  pen = new RayPen({
    board: $('[data-for=notes]'), units: (e) => editor.units(e), rays: session.notes.rays,
    active: () => drawing === 'ray' && !isOver(),
    onChange: () => { if (pen.current) editor.render(); else session.changed(); },
  });
  facePen = new FacePen({
    board: $('[data-for=notes]'), units: (e) => editor.units(e), faces: session.notes.faces,
    active: () => drawing === 'face' && !isOver(),
    onChange: () => { if (facePen.current) editor.render(); else session.changed(); },
  });
  // Prendre une gemme quitte l'outil ; « Effacer » ne vise que ce que l'outil choisi dessine.
  $('.tray').addEventListener('pointerdown', (e) => { if (e.target.closest('[data-gem]')) drawing = null; }, true);
  $('.tools').addEventListener('click', (e) => {
    if (!e.target.closest('[data-tool=clear]')) return;
    e.stopPropagation();
    clear();
  }, true);

  async function clear() {
    const { notes } = session;
    const [target, title] = drawing === 'ray' ? [notes.rays, 'Effacer tous les rayons ?']
      : drawing === 'face' ? [notes.faces, 'Effacer toutes les arêtes ?'] : [notes.gems, 'Retirer toutes les gemmes posées ?'];
    if (!Object.keys(target).length || !await ask(title, 'Le reste de vos notes est conservé.', 'Effacer')) return;
    if (notes !== session.notes || isOver()) return; // la partie a avancé pendant la question
    if (target === notes.gems) editor.tool('clear');
    else {
      if (Array.isArray(target)) target.length = 0; else for (const key of Object.keys(target)) delete target[key];
      session.changed();
    }
  }

  let before = null; // temps restant à notre tour, au dernier affichage

  function drawClock() {
    const left = session.timeLeft;
    const mine = session.state.turn === session.me;
    if (mine && before > 10000 && left > 0 && left <= 10000) hurry();
    before = mine ? left : null;
    const s = left === null ? null : Math.ceil(left / 1000);
    $('.clock').textContent = s === null ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('.bar').classList.toggle('late', mine && s !== null && s <= 5);
    $('.bar').classList.toggle('timed-me', mine);
    $('.clockbar').style.width = left === null ? '0' : `${Math.min(100, left / session.turnLimit / 10)}%`;
  }

  function action() {
    const box = $('.action');
    const { turn, phase } = session.state;
    const mineTurn = turn === session.me && !session.pending;
    if (phase === 'last' && turn === session.me) {
      box.innerHTML = `<p>L’adversaire a trouvé votre mine. C’est votre dernier tour : une proposition exacte arrache l’égalité.${session.timeLeft !== null ? ' Vous avez deux fois le temps d’un coup.' : ''}</p>
        <div class="row"><button type="button" class="ghost" data-act="pass">Renoncer</button>${wide.matches ? '' : '<button type="button" class="main" data-act="notes">Préparer ma solution</button>'}</div>`;
      return;
    }
    const q = !sel ? null : sel.port !== undefined ? { t: 'wave', p: sel.port } : { t: 'cell', c: sel.cell };
    const known = q && session.log.find((e) => (shared || e.by === session.me) && e.q.t === q.t && e.q.p === q.p && e.q.c === q.c);
    let last = '';
    const mineLog = session.log.filter((e) => (shared || e.by === session.me) && ['wave', 'cell'].includes(e.q.t));
    const shownEntry = known ?? (!sel && mineLog.at(-1));
    if (shownEntry) {
      const hex = answerHex(shownEntry.q, shownEntry.a);
      last = `<p class="answer"><i style="background:${hex ?? 'transparent'}"></i><span><b>${questionText(shownEntry.q)}</b> ${answerText(shownEntry.q, shownEntry.a)}</span></p>`;
    }
    const own = session.log.filter((e) => e.by === session.me).at(-1);
    if (own?.q.t === 'skip' && !sel) last = `<p class="hint warn">Temps écoulé : votre tour est passé.</p>${last}`;
    if (local && turn !== session.me) {
      box.innerHTML = phase === 'last' ? `<p>Votre proposition est exacte ! ${localName(session, session.foe)} a encore un dernier tour pour égaliser.</p>` : last;
      return;
    }
    const absent = group && session.isHost && turn !== null && !session.players[turn].on;
    const skip = absent ? `<button type="button" class="ghost wide" data-act="skip">Passer le tour de ${playerName(session, turn)} (déconnecté)</button>` : '';
    if (group && session.out) {
      box.innerHTML = `${last}<p class="hint">Vous n’avez plus de vie. Vous pouvez suivre la fin de la partie.</p>${skip}`;
      return;
    }
    const label = !q ? 'Choisissez un repère ou une case'
      : q.t === 'wave' ? `Envoyer l’onde depuis ${portName(q.p)}` : `Sonder la case ${cellName(q.c)}`;
    box.innerHTML = `${last}<button type="button" class="main wide" data-act="ask" ${q && mineTurn ? '' : 'disabled'}>${session.pending ? 'Réponse en cours…' : label}</button>${skip}`;
  }

  function log() {
    const by = view === 'foe' ? who() : session.foe;
    const list = session.log.map((e, i) => ({ e, i })).filter(({ e }) => shared || e.by === by).reverse();
    const canTrace = view === 'mine' || (truth() && (both() ? !choosing() || panel === 'notes' : mode === 'probe'));
    $('.log-box > .log-title').textContent = shared ? 'Toutes les réponses' : by !== session.me && group ? `Réponses de ${session.players[by].name || `Joueur ${by + 1}`}` : view === 'foe' ? 'Mes réponses' : 'Ce que l’adversaire sait';
    $('.log').innerHTML = list.map(({ e, i }) => {
      const hex = answerHex(e.q, e.a);
      const inner = `<i style="background:${hex ?? 'transparent'}"></i><b>${questionText(e.q)}</b><span>${answerText(e.q, e.a)}${shared ? `<small>${playerName(session, e.by)}</small>` : ''}</span>`;
      return `<li>${canTrace && e.q.t === 'wave'
        ? `<button type="button" data-log="${i}" class="${shown === e ? 'on' : ''}">${inner}<em>trajet</em></button>` : `<div>${inner}</div>`}</li>`;
    }).join('') || `<li class="none">${view === 'foe' ? 'Aucune question posée pour l’instant.' : 'L’adversaire n’a encore rien demandé.'}</li>`;
  }

  function result() {
    const { phase, winner, reason } = session.state;
    if (phase !== 'over') { $('.result').innerHTML = ''; return; }
    if (group || local) { $('.result').innerHTML = (group ? groupResult : localResult)(session); return; }
    const kind = winner === 'draw' ? 'draw' : winner === session.me ? 'win' : 'lose';
    const title = { win: 'Gagné !', lose: 'Perdu', draw: 'Égalité' }[kind];
    const text = kind === 'draw' ? 'Vous avez trouvé tous les deux. Rejouez pour vous départager.' : OUTCOME[kind][reason];
    let check = '';
    if (session.mode === 'net') {
      check = session.verdict === 'ok' ? '<p class="fine">Mine adverse vérifiée : elle n’a pas changé et toutes les réponses étaient justes.</p>'
        : session.verdict === 'bad' ? '<p class="fine warn">Attention : la mine révélée ne correspond pas aux réponses reçues.</p>'
          : '<p class="fine">En attente de la mine adverse…</p>';
    }
    const again = session.wantRematch ? 'En attente de l’adversaire…' : session.theyWantRematch ? 'Accepter la revanche' : 'Revanche';
    $('.result').innerHTML = `<div class="card ${kind}"><h2>${title}</h2><p>${text}</p>${check}
      <div class="row"><button type="button" class="ghost" data-act="home">Accueil</button>
      <button type="button" class="main" data-act="again" ${session.wantRematch ? 'disabled' : ''}>${again}</button></div></div>`;
  }

  /** Fin d'une partie à deux : les notes d'un joueur face à la mine qu'il cherchait. */
  function compare() {
    const box = $('.compare');
    const open = box.querySelector('details')?.open;
    if (!root.classList.contains('comparing')) {
      root.classList.add('comparing');
      window.scrollTo(0, 0);
    }
    const { ports, cells } = knowledge(seat);
    const notes = session.notesOf(seat) ?? NO_NOTES;
    const mine = session.mineOf(1 - seat) ?? {}; // vide tant que la mine adverse n'est pas arrivée
    box.innerHTML = localCompare(session, seat, {
      shown, open,
      notes: boardSVG({
        ports, cells, gems: gemList(notes.gems), marks: notes.marks, rays: rays(ports, notes.rays ?? []),
        faces: Object.entries(notes.faces ?? {}).map(([key, v]) => faceEnds(key, v)),
      }),
      answer: boardSVG({ ports, gems: gemList(mine), ...(Object.keys(mine).length ? pathOf(mine) : {}) }),
    });
    result();
  }

  function update() {
    if (session.log.length > seen) {
      const e = session.log.at(-1);
      // Plusieurs coups peuvent arriver d'un bloc après une coupure.
      const answered = session.log.slice(seen).some((x) => x.by === session.me);
      seen = session.log.length;
      if (answered) sel = null;
      if (shared || e.by === session.me) {
        flash = e.q.t === 'wave' ? [e.q.p, ...(e.a.absorbed ? [] : [e.a.exit])] : null;
        setTimeout(() => { flash = null; }, 1500);
        if (answered) navigator.vibrate?.(30);
      }
      if (isOver()) { mode = 'probe'; view = 'foe'; }
    }
    const { turn, phase } = session.state;
    const over = phase === 'over';
    $('.status').textContent = group ? groupStatus(session) : local ? localStatus(session) : over ? 'Partie terminée'
      : turn === session.me ? (phase === 'last' ? 'Votre dernier tour' : 'À vous de jouer')
        : phase === 'last' ? 'Dernier tour adverse…' : 'L’adversaire réfléchit…';
    $('.status').classList.toggle('mine', turn === session.me);
    if (group) {
      $('.players').innerHTML = playersBar(session, seat);
      $('.players').classList.toggle('pick', over);
    }
    if (!group) $('.score').textContent = `${session.score[session.me]} – ${session.score[session.foe]}`;
    if (!group) $('.score').setAttribute('aria-label', `Score : vous ${session.score[session.me]}, adversaire ${session.score[session.foe]}`);
    $('.net').innerHTML = netBanner(session);
    if (local) {
      $('.handoff').innerHTML = session.mustPass ? `<button type="button" class="main wide" data-act="handoff">Passer le téléphone à ${localName(session, session.foe)}</button>` : '';
    }
    if (duo && over) { compare(); drawClock(); return; }
    for (const b of root.querySelectorAll('[data-view]')) b.classList.toggle('on', b.dataset.view === view);
    const foe = view === 'foe';
    const pair = both();
    root.classList.toggle('both', pair && !wide.matches);
    const pick = choosing();
    const boards = foe && !(pick && panel === 'proposals');
    const showProbe = boards && (pair || mode === 'probe');
    const showNotes = boards && (pair || mode === 'notes');
    const titles = [['probe', over ? 'Solution' : 'Sonder'], ['notes', !over ? 'Noter et proposer' : who() === session.me ? 'Mes notes'
      : `Notes de ${playerName(session, seat)}${session.notesOf(seat) ? '' : ' (non reçues)'}`]];
    $('.play').classList.toggle('mine-view', !foe);
    $('[data-for=probe]').hidden = !showProbe;
    $('[data-for=notes]').hidden = !showNotes;
    $('[data-for=mine]').hidden = foe;
    $('.action').hidden = !showProbe || over;
    $('.notes').hidden = !showNotes || over;
    const placed = truth() && (who() === session.me || session.notesOf(seat)) ? placedText(session.ids, shownNotes().gems, session.theirs) : '';
    for (const [m, t] of titles) {
      const el = $(`[data-title=${m}]`);
      el.innerHTML = `<span>${t}</span>${m === 'notes' && placed ? `<small>${placed}</small>` : ''}`; // nom déjà échappé
      el.hidden = !boards || !pair;
    }
    $('.close').innerHTML = placed && `${titles[1][1]} : ${placed}`;
    $('.close').hidden = !placed || !foe || pair;
    $('.seg').hidden = !foe || (pair && !pick);
    $('.seg').innerHTML = pick
      ? [['notes', 'Notes'], ['proposals', 'Propositions']].map(([p, t]) => `<button type="button" data-panel="${p}" class="${panel === p ? 'on' : ''}" aria-pressed="${panel === p}">${t}</button>`).join('')
      : titles.map(([m, t]) => `<button type="button" data-mode="${m}" class="${mode === m ? 'on' : ''}">${t}</button>`).join('');
    probe.render();
    editor.layout = shownNotes().gems;
    editor.render();
    if (view === 'mine') {
      $('[data-for=mine]').innerHTML = boardSVG({
        ...knowledge(session.foe), cells: {}, gems: gemList(session.mine), ...pathOf(session.mine),
      });
    }
    const { check } = editor;
    const why = reasonText(check);
    const canSolve = session.canAsk({ t: 'solve' });
    for (const b of root.querySelectorAll('[data-pen]')) {
      b.classList.toggle('on', b.dataset.pen === drawing);
      b.setAttribute('aria-pressed', b.dataset.pen === drawing);
    }
    $('.hint').textContent = (PEN_HINT[drawing] ?? (why || (check.ok
      ? (group && session.out ? 'Vous n’avez plus de vie.'
        : session.pending?.t === 'solve' ? 'Vérification de votre proposition…'
          : canSolve ? `Solution complète. ${!group ? 'Une seule erreur fait perdre la partie.' : `Il vous reste ${lives(session.triesLeft)} : une erreur en coûte une.`}`
            : 'Solution complète. Attendez votre tour pour la proposer.')
      : 'Posez vos hypothèses. Touchez une case vide pour la marquer d’une croix ou d’un rond.'))) + (hasMouse() && (drawing || (!why && !check.ok)) ? ' Clic droit pour effacer.' : '');
    $('.hint').classList.toggle('warn', Boolean(why) && !drawing);
    $('[data-act=solve]').disabled = !check.ok || !canSolve;
    action();
    log();
    result();
    if (group) {
      $('.proposals').innerHTML = over ? proposalsHTML(session) : '';
      $('.proposals').hidden = pick && panel !== 'proposals';
    }
    drawClock();
  }

  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('.back')) { home(); return; }
    if (b.dataset.view) { view = b.dataset.view; shown = null; update(); }
    if (b.dataset.seat) { seat = Number(b.dataset.seat); shown = null; if (group) { mode = 'notes'; panel = 'notes'; } update(); $(`[data-seat="${seat}"]`).focus({ preventScroll: true }); }
    if (b.dataset.mode) { mode = b.dataset.mode; shown = null; sel = null; update(); }
    if (b.dataset.panel) { panel = b.dataset.panel; shown = null; update(); $(`[data-panel="${panel}"]`).focus({ preventScroll: true }); }
    if (b.dataset.log) {
      const entry = session.log[b.dataset.log];
      shown = shown === entry ? null : entry;
      update();
      if (shown) $(duo && isOver() ? '.pair' : '.board-box:not([hidden])').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    const { act } = b.dataset;
    if (act === 'ask' && sel) {
      flash = null;
      session.ask(sel.port !== undefined ? { t: 'wave', p: sel.port } : { t: 'cell', c: sel.cell });
    }
    if (b.dataset.pen) { drawing = drawing === b.dataset.pen ? null : b.dataset.pen; editor.selected = null; update(); }
    if (act === 'notes') { mode = 'notes'; update(); }
    if (act === 'pass' && await ask('Renoncer au dernier tour ?', 'L’adversaire gagnera la partie.', 'Renoncer')) session.ask({ t: 'pass' });
    const game = session.gameNo; // en Blitz, la partie peut finir pendant la question
    if (act === 'solve' && await ask('Proposer cette solution ?', !group ? 'Si une seule gemme est mal placée, vous perdez la partie.'
      : session.triesLeft > 1 ? `Si elle est fausse, il vous restera ${lives(session.triesLeft - 1)}.` : 'C’est votre dernière vie : si elle est fausse, la partie s’arrête pour vous.', 'Proposer') && game === session.gameNo) {
      session.ask({ t: 'solve', layout: structuredClone(session.notes.gems) });
    }
    if (act === 'rules') rulesDialog();
    if (act === 'sound') { toggleSound(); b.outerHTML = soundButton(); $('.sound').focus(); }
    if (act === 'handoff') session.pass();
    if (act === 'skip') session.skip();
    if (act === 'again') session.rematch();
    if (act === 'home') home();
  };
  const shownHere = $('.play');
  const resized = () => {
    if (shownHere.isConnected) update(); else for (const m of [wide, lying]) m.removeEventListener('change', resized);
  };
  for (const m of [wide, lying]) m.addEventListener('change', resized);
  const ticking = setInterval(() => { if (shownHere.isConnected) drawClock(); else clearInterval(ticking); }, 200);
  update();
  return update;
}

export { netText, netBanner };
