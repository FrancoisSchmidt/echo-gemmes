import { GroupHost } from '../js/group.js';
import { NetSession, readNotes } from '../js/session.js';
import { LocalSession } from '../js/local.js';
import { PIECES, pieceSet, BASE_SET, RED, BLUE, YELLOW, WHITE, CELLS } from '../js/engine/pieces.js';
import { checkLayout, randomLayout, buildGrid, sameLayout, isLayout, cellName } from '../js/engine/board.js';
import { sendWave, PORTS, portName, askCell } from '../js/engine/wave.js';
import { WAVE } from '../js/engine/colors.js';
import { groupState, gameState, canPlay, answer, validQuestion, validAnswer } from '../js/engine/game.js';
import { Brain } from '../js/ai/solver.js';
import { placedText } from '../js/ui/group.js';

const results = [];
const out = document.getElementById('out');
function test(name, fn) {
  const div = document.createElement('div');
  try {
    fn();
    div.className = 'ok';
    div.textContent = name;
    results.push({ name, ok: true });
  } catch (e) {
    div.className = 'ko';
    div.textContent = `${name} : ${e.message}`;
    results.push({ name, ok: false, error: e.message });
  }
  out.append(div);
}
const eq = (a, b, msg = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} attendu ${JSON.stringify(b)}, obtenu ${JSON.stringify(a)}`);
};
const port = (name) => { for (let p = 0; p < PORTS; p++) if (portName(p) === name) return p; throw new Error(name); };
/** Orientation d'une gemme décrite par son dessin : / \ demi-cases par coin plein, # pleine. */
const orient = (id, rows) => {
  const K = { '.': 0, '#': 1, a: 2, b: 3, c: 4, d: 5 }; // a=NO b=NE c=SE d=SO
  const want = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (K[ch]) want.push([x, y, K[ch]].join()); }));
  const i = PIECES[id].orients.findIndex((o) => o.cells.map((c) => c.join()).sort().join('|') === want.sort().join('|'));
  if (i < 0) throw new Error(`orientation inconnue pour ${id}`);
  return i;
};
const RED_R = orient('red', ['c#a']);
const DOWN = ['b##a', '.ba.'];
const UP = ['.cd.', 'c##d'];

test('Repères : 1-10 en haut, 11-18 à droite, A-H à gauche, I-R en bas', () => {
  eq([0, 9, 10, 17, 18, 25, 26, 35].map(portName), ['1', '10', '11', '18', 'A', 'H', 'I', 'R']);
  eq([cellName(0), cellName(43), cellName(79)], ['A1', 'E4', 'H10']);
});

test('Nombre d’orientations de chaque gemme', () => {
  eq(Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p.orients.length])),
    { red: 4, yellow: 4, blue: 4, whiteL: 4, whiteS: 1, clear: 4, black: 2 });
  for (const p of Object.values(PIECES)) for (const o of p.orients) {
    if (!(p.orients[o.rot] && p.orients[o.flip])) throw new Error(`table incomplète ${p.id}`);
  }
});

const sample = {
  red: { o: RED_R, x: 0, y: 1 },
  whiteS: { o: 0, x: 1, y: 4 },
  blue: { o: orient('blue', ['.c', 'c#', 'b#', '.b']), x: 7, y: 0 },
  yellow: { o: orient('yellow', ['b#', '.b']), x: 3, y: 6 },
  whiteL: { o: orient('whiteL', DOWN), x: 6, y: 6 },
};

test('Exemple de référence 1 : I ressort en I, rouge', () => {
  eq(sendWave(buildGrid(sample), port('I')), { exit: port('I'), mask: RED });
});

test('Exemple de référence 2 : 15 rencontre blanc, rouge puis bleu (violet clair)', () => {
  const r = sendWave(buildGrid(sample), port('15'));
  eq(WAVE[r.mask].name, 'violet clair');
  eq(portName(r.exit), '8');
});

test('Onde sans obstacle : sort en face, incolore', () => {
  const g = buildGrid({});
  eq(sendWave(g, port('1')), { exit: port('I'), mask: 0 });
  eq(sendWave(g, port('A')), { exit: port('11'), mask: 0 });
});

test('Faces droites : demi-tour ; faces obliques : virage', () => {
  const g = buildGrid({ yellow: { o: orient('yellow', ['d.', '#d']), x: 0, y: 6 } });
  eq(sendWave(g, port('I')).exit, port('I'));
  eq(sendWave(g, port('H')).exit, port('H'));
  eq(sendWave(g, port('1')).exit, port('17'));
  eq(sendWave(g, port('18')).exit, port('2'));
});

test('Corps noir : absorbe ; cristal : dévie sans colorer', () => {
  const black = buildGrid({ black: { o: orient('black', ['##']), x: 3, y: 3 } });
  eq(sendWave(black, port('4')), { absorbed: true });
  eq(sendWave(black, port('D')), { absorbed: true });
  const clear = buildGrid({ clear: { o: orient('clear', ['cd']), x: 3, y: 3 } });
  eq(sendWave(clear, port('4')), { exit: port('D'), mask: 0 });
});

test('Table des couleurs', () => {
  const names = [[RED | BLUE, 'violet'], [BLUE | YELLOW, 'vert'], [RED | YELLOW, 'orange'], [RED | WHITE, 'rose'],
    [BLUE | WHITE, 'bleu clair'], [YELLOW | WHITE, 'jaune clair'], [RED | BLUE | YELLOW, 'noir'],
    [RED | BLUE | WHITE, 'violet clair'], [BLUE | YELLOW | WHITE, 'vert clair'],
    [RED | YELLOW | WHITE, 'orange clair'], [15, 'gris'], [RED, 'rouge'], [BLUE, 'bleu'], [YELLOW, 'jaune'], [WHITE, 'blanc'], [0, 'incolore']];
  names.forEach(([m, n]) => eq(WAVE[m].name, n));
  eq(names.length, 16);
});

test('Contacts : coin permis, segment de côté interdit', () => {
  const ids = ['blue', 'whiteL'];
  const at = (x, y, rows) => ({ blue: { o: orient('blue', UP), x: 0, y: 0 }, whiteL: { o: orient('whiteL', rows), x, y } });
  eq([...checkLayout(at(0, 2, DOWN), ids).reasons], ['touch'], 'base contre base');
  eq(checkLayout(at(0, 2, UP), ids).ok, true, 'pointe contre base');
  eq(checkLayout(at(4, 0, UP), ids).ok, true, 'coin contre coin');
  eq([...checkLayout(at(2, 0, DOWN), ids).reasons], ['touch'], 'faces obliques collées');
  eq(checkLayout(at(1, 0, UP), ids).reasons.has('overlap'), true, 'chevauchement');
  eq([...checkLayout(at(8, 0, UP), ids).reasons], ['outside'], 'dépassement');
  eq([...checkLayout({ blue: { o: 0, x: 0, y: 0 } }, ids).reasons], ['missing']);
});

test('Contrôle par la géométrie : contacts identiques à un calcul par polygones', () => {
  // Référence indépendante : deux contours partagent-ils un segment, ou leurs intérieurs se croisent-ils ?
  const poly = (id, p) => PIECES[id].orients[p.o].outline.map(([x, y]) => [x + p.x, y + p.y]);
  const inPoly = (pt, pg) => {
    let r = false;
    for (let i = 0, j = pg.length - 1; i < pg.length; j = i++) {
      const [xi, yi] = pg[i]; const [xj, yj] = pg[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) r = !r;
    }
    return r;
  };
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const conflict = (A, B) => {
    for (let x = 0; x < 10; x++) for (let y = 0; y < 8; y++) {
      for (const [dx, dy] of [[0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5]]) {
        const pt = [x + dx, y + dy + 1e-6];
        if (inPoly(pt, A) && inPoly(pt, B)) return true;
      }
    }
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
      const a = A[i]; const b = A[(i + 1) % A.length]; const c = B[j]; const d = B[(j + 1) % B.length];
      if (cross(a, b, c) || cross(a, b, d)) continue;
      const ax = a[0] === b[0] ? 1 : 0;
      const lo = Math.max(Math.min(a[ax], b[ax]), Math.min(c[ax], d[ax]));
      const hi = Math.min(Math.max(a[ax], b[ax]), Math.max(c[ax], d[ax]));
      if (hi - lo > 1e-9) return true;
    }
    return false;
  };
  const all = Object.keys(PIECES);
  const rnd = (n) => Math.floor(Math.random() * n);
  for (let n = 0; n < 6000; n++) {
    const a = all[rnd(all.length)]; let b = a; while (b === a) b = all[rnd(all.length)];
    const pa = PIECES[a].placements[rnd(PIECES[a].placements.length)];
    const pb = PIECES[b].placements[rnd(PIECES[b].placements.length)];
    const { reasons } = checkLayout({ [a]: pa, [b]: pb }, [a, b]);
    const bad = reasons.has('touch') || reasons.has('overlap');
    if (bad !== conflict(poly(a, pa), poly(b, pb))) throw new Error(`${a} ${JSON.stringify([pa.o, pa.x, pa.y])} / ${b} ${JSON.stringify([pb.o, pb.x, pb.y])}`);
  }
});

test('Visibilité : une gemme masquée depuis les quatre bords est refusée', () => {
  const l = {
    clear: { o: orient('clear', ['cd']), x: 4, y: 3 },
    blue: { o: orient('blue', UP), x: 3, y: 0 },
    whiteL: { o: orient('whiteL', DOWN), x: 3, y: 5 },
    yellow: { o: orient('yellow', ['d.', '#d']), x: 1, y: 2 },
  };
  eq(checkLayout(l, Object.keys(l)).ok, true, 'encore visible par la droite');
  l.black = { o: orient('black', ['##']), x: 7, y: 3 };
  const r = checkLayout(l, Object.keys(l));
  eq([[...r.reasons], [...r.bad]], [['hidden'], ['clear']], 'masquée partout');
});

test('5 000 mines au hasard : toute onde sort ou est absorbée, trajet réversible', () => {
  for (let n = 0; n < 5000; n++) {
    const ids = pieceSet({ clear: n % 2 === 0, black: n % 3 === 0 });
    const layout = randomLayout(ids);
    if (!isLayout(layout, ids)) throw new Error('mine illégale');
    const g = buildGrid(layout);
    for (let p = 0; p < PORTS; p++) {
      const r = sendWave(g, p);
      if (r.absorbed) { if (!ids.includes('black')) throw new Error('absorption sans corps noir'); continue; }
      eq(sendWave(g, r.exit), { exit: p, mask: r.mask });
    }
  }
});

test('Question sur une case', () => {
  const g = buildGrid(sample);
  eq(askCell(g, 10), RED, 'case à moitié couverte');
  eq(askCell(g, 11), RED);
  eq(askCell(g, 0), null);
});

test('Fins de partie', () => {
  const W = { t: 'wave', p: 0 };
  const S = { t: 'solve' };
  const wave = (by) => ({ by, q: W, a: { exit: 1, mask: 0 } });
  const sol = (by, ok) => ({ by, q: S, a: { ok } });
  eq(gameState([], 1).turn, 1);
  eq(gameState([wave(0)], 0).turn, 1);
  eq(gameState([sol(0, false)], 0).winner, 1, 'le premier se trompe');
  eq(gameState([wave(0), sol(1, false)], 0).winner, 0, 'le second se trompe');
  eq(gameState([wave(0), sol(1, true)], 0).winner, 1, 'le second trouve');
  const last = gameState([sol(0, true)], 0);
  eq([last.phase, last.turn], ['last', 1], 'dernier tour');
  eq([canPlay(last, 1, W), canPlay(last, 1, S), canPlay(last, 1, { t: 'pass' })], [false, true, true]);
  eq(gameState([sol(0, true), sol(1, true)], 0).winner, 'draw');
  eq(gameState([sol(0, true), sol(1, false)], 0).winner, 0);
  eq(gameState([sol(0, true), { by: 1, q: { t: 'pass' }, a: {} }], 0).winner, 0);
  eq(canPlay(gameState([], 0), 0, { t: 'pass' }), false);
  eq(gameState([{ by: 0, q: { t: 'skip' }, a: {} }], 0).turn, 1, 'temps écoulé : le tour passe');
  eq(canPlay(last, 1, { t: 'skip' }), false, 'pas au dernier tour');
});

test('À plusieurs : tours, deux essais, départs, fin', () => {
  const wave = (by) => ({ by, q: { t: 'wave', p: 0 }, a: { exit: 1, mask: 0 } });
  const sol = (by, ok) => ({ by, q: { t: 'solve' }, a: { ok } });
  const ev = (by, t) => ({ by, q: { t }, a: {} });
  const st = (log, first = 0, n = 3) => { const s = groupState(log, first, n); return [s.turn, s.phase, s.winner]; };
  eq(st([], 2), [2, 'play', null]);
  eq(st([wave(2), wave(0)], 2), [1, 'play', null], 'chacun son tour');
  eq(st([wave(0), sol(1, true)]), [null, 'over', 1], 'le premier qui trouve gagne aussitôt');
  eq(st([sol(0, true)]), [null, 'over', 0], 'pas de dernier tour à plusieurs');
  const one = [sol(0, false), wave(1), wave(2)];
  eq(st(one), [0, 'play', null], 'une erreur ne suffit pas');
  const two = [...one, sol(0, false), wave(1), wave(2)];
  eq(st(two), [1, 'play', null], 'deux erreurs : éliminé, son tour saute');
  eq(groupState(two, 0, 3).out, [true, false, false]);
  eq(st([ev(1, 'quit'), wave(0)]), [2, 'play', null], 'départ hors de son tour');
  eq(st([ev(0, 'quit')]), [1, 'play', null], 'départ pendant son tour');
  eq(st([ev(0, 'skip')]), [1, 'play', null]);
  eq(st([wave(0), wave(1)], 0, 2), [0, 'play', null], 'à deux, chacun son tour');
  eq(st([sol(0, false), wave(1), sol(0, false), wave(1)], 0, 2), [1, 'play', null], 'à deux, l’autre continue seul');
  eq(st([sol(0, false), sol(1, false), sol(0, false), sol(1, false)], 0, 2), [null, 'over', 'none']);
  eq(st([ev(0, 'quit'), ev(1, 'quit'), wave(2), sol(2, true)]), [null, 'over', 2], 'dernier présent');
  const all = [0, 1, 2, 0, 1, 2].map((i) => sol(i, false));
  eq(st(all), [null, 'over', 'none'], 'tous éliminés');
  eq(groupState([sol(0, false)], 0, 2, false, 1).out, [true, false], 'une seule vie');
  eq(groupState([0, 1, 0, 1].map((i) => sol(i, false)), 0, 2, false, 3).out, [false, false], 'trois vies');
  let bad = 0;
  for (const log of [[wave(1)], [sol(0, true), wave(1)], [ev(1, 'quit'), ev(1, 'quit')]]) try { groupState(log, 0, 3); } catch { bad++; }
  eq(bad, 3, 'journaux incohérents refusés');
});
test('Blitz : proposer hors de son tour', () => {
  const wave = (by) => ({ by, q: { t: 'wave', p: 0 }, a: { exit: 1, mask: 0 } });
  const sol = (by, ok) => ({ by, q: { t: 'solve' }, a: { ok } });
  const st = (log) => { const s = groupState(log, 0, 3, true); return [s.turn, s.phase, s.winner]; };
  eq(st([sol(2, true)]), [null, 'over', 2], 'gagner hors de son tour');
  eq(st([sol(2, false)]), [0, 'play', null], 'le tour ne bouge pas');
  eq(st([sol(0, false)]), [0, 'play', null], 'une erreur ne consomme pas le tour');
  eq(st([sol(0, false), sol(0, false)]), [1, 'play', null], 'éliminé pendant son tour');
  eq(st([sol(1, false), sol(1, false), wave(0)]), [2, 'play', null], 'éliminé hors de son tour');
  eq(st([0, 1, 2, 0, 1, 2].map((i) => sol(i, false))), [null, 'over', 'none']);
  let bad = 0;
  for (const log of [[wave(1)], [sol(1, false), sol(1, false), sol(1, true)]]) try { st(log); } catch { bad++; }
  eq(bad, 2, 'question hors de son tour ou après élimination');
});
test('Arbitre : réponses privées en normal, communes en Blitz', () => {
  const setup = (blitz) => {
    const sent = {};
    const room = { sendTo: (token, m) => { sent[token] = m; }, broadcast() {}, close() {} };
    const host = new GroupHost({ code: 'X', token: 'a', ext: {}, blitz, players: ['a', 'b', 'c'].map((token) => ({ token, name: token, score: 0 })) }, room);
    host.changed = () => {}; // n'écrase pas la partie enregistrée
    for (const p of host.players) p.on = true;
    host.start();
    host.first = 0;
    return { host, sent };
  };
  const wave = { t: 'wave', p: 3 };
  let bad = randomLayout(BASE_SET);
  for (const blitz of [false, true]) {
    const { host, sent } = setup(blitz);
    while (sameLayout(bad, host.theirs)) bad = randomLayout(BASE_SET);
    host.ask(wave);
    eq(sent.b.log[0].q.t, blitz ? 'wave' : 'hidden');
    eq(JSON.stringify(sent.b).includes('exit'), blitz, 'réponse transmise ?');
    eq(sent.b.theirs, null, 'mine jamais envoyée en cours de partie');
    eq(JSON.stringify(sent.b).includes('notes'), false, 'ni les notes');
    host.receive('b', { t: 'ask', g: host.gameNo, n: 0, q: wave });
    eq(sent.b.log[1].q.t, 'wave', 'on reçoit toujours ses réponses');
    // Tour de c : b propose, et sa demande arrive deux fois.
    const ask = { t: 'ask', g: host.gameNo, n: 1, q: { t: 'solve', layout: bad } };
    host.receive('b', ask);
    host.receive('b', ask);
    eq(host.state.misses, [0, blitz ? 1 : 0, 0], 'comptée une fois en Blitz, refusée en normal');
    eq(host.state.turn, 2);
    eq([JSON.stringify(sent.b), JSON.stringify(sent.c)].some((m) => m.includes('layout')), false, 'proposition secrète en cours de partie');
    if (blitz) {
      host.receive('b', { ...ask, n: 2, q: { t: 'solve', layout: structuredClone(host.theirs) } });
      eq([host.state.winner, sent.c.theirs !== null], [1, true]);
      const gems = { red: { o: 0, x: 2, y: 3 } };
      host.receive('b', { t: 'notes', g: host.gameNo, notes: { gems: { ...gems, yellow: { o: 9, x: 0, y: 0 }, '<b>': {} }, marks: { 5: 'x', '<i>': 'x', 99: 'o' }, rays: [[[-1, 0], [0, 0]], [['<', 0], [1, 1]]], faces: { 'd:1,2': '/', 'd:1,3': '"' } } });
      eq(sent.c.players[1].notes, { gems, marks: { 5: 'x' }, rays: [[[-1, 0], [0, 0]]], faces: { 'd:1,2': '/' } }, 'notes transmises à la fin, nettoyées');
      eq(readNotes(BASE_SET, 'x'), null);
      eq(sent.c.log.filter((e) => e.q.layout).length, 2, 'propositions révélées à la fin');
    }
  }
});
test('En ligne : dernier tour deux fois plus long, puis renoncement', () => {
  const save = localStorage.getItem('echo-gemmes.partie');
  const sent = [];
  const s = new NetSession({ me: 1, first: 0, limit: 60, ext: {} }, { send: (m) => sent.push(m), close() {} });
  try {
    Object.assign(s, { mine: randomLayout(BASE_SET), stage: 'playing' });
    s.changed();
    eq(s.turnLimit, 60);
    s.receive({ t: 'ask', g: 1, n: 0, q: { t: 'solve', layout: structuredClone(s.mine) } });
    eq([s.state.phase, s.turnLimit, Math.round(s.timeLeft / 1000)], ['last', 120, 120]);
    s.expire();
    eq(sent.at(-1).q, { t: 'pass' });
    s.receive({ t: 'ans', g: 1, n: 1, a: {} });
    eq([s.state.winner, sent.at(-1).t, sent.at(-1).notes], [0, 'reveal', s.notes]);
  } finally {
    s.leave();
    if (save === null) localStorage.removeItem('echo-gemmes.partie'); else localStorage.setItem('echo-gemmes.partie', save);
  }
});

test('Sur un téléphone : dernier tour chronométré, après le passage', () => {
  const save = localStorage.getItem('echo-gemmes.partie');
  const s = new LocalSession({ first: 0, limit: 60, ext: {} });
  try {
    Object.assign(s, { mines: [randomLayout(BASE_SET), randomLayout(BASE_SET)], done: [true, true], stage: 'playing' });
    s.changed();
    s.ask({ t: 'solve', layout: structuredClone(s.theirs) });
    eq([s.state.phase, s.timeLeft], ['last', null]);
    s.pass();
    eq([s.stage, s.timeLeft], ['curtain', null], 'rien ne court pendant le passage');
    s.reveal();
    eq(Math.round((document.hidden ? s.clock.left : s.timeLeft) / 1000), 120);
    s.expire();
    eq([s.state.phase, s.state.winner], ['over', 0]);
  } finally {
    s.leave();
    if (save === null) localStorage.removeItem('echo-gemmes.partie'); else localStorage.setItem('echo-gemmes.partie', save);
  }
});

test('Proposition : une seule erreur suffit à la rendre fausse', () => {
  const l = randomLayout(BASE_SET);
  eq(answer(l, { t: 'solve', layout: structuredClone(l) }).ok, true);
  let other = randomLayout(BASE_SET);
  while (sameLayout(l, other)) other = randomLayout(BASE_SET);
  eq(answer(l, { t: 'solve', layout: other }).ok, false);
});

test('Messages réseau malformés refusés', () => {
  for (const q of [null, {}, { t: 'wave', p: 36 }, { t: 'wave', p: '1' }, { t: 'cell', c: -1 }, { t: 'solve', layout: {} }, { t: 'x' }]) {
    eq(validQuestion(q, BASE_SET), false, JSON.stringify(q));
  }
  eq(validAnswer({ t: 'wave', p: 1 }, { exit: 3, mask: 99 }), false);
  eq(validAnswer({ t: 'wave', p: 1 }, { exit: 3, mask: 9 }), true);
  eq(validAnswer({ t: 'cell', c: 1 }, { gem: null }), true);
});

test('IA : trouve la mine sans jamais se tromper (3 parties rapides)', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const r = playSolo(level, {}, 400);
    if (!r.ok) throw new Error(`niveau ${level} : proposition fausse après ${r.turns} questions`);
  }
});

/** Partie simulée : l'IA seule face à une mine. */
export function playSolo(level, ext = {}, thinkMs = 1200) {
  const ids = pieceSet(ext);
  const layout = randomLayout(ids);
  const brain = new Brain(ids, level, { thinkMs });
  const facts = [];
  let slowest = 0;
  for (;;) {
    const t = performance.now();
    const q = brain.decide(facts);
    slowest = Math.max(slowest, performance.now() - t);
    const a = answer(layout, q);
    if (q.t === 'solve') {
      const fits = facts.every((f) => JSON.stringify(answer(q.layout, f.q)) === JSON.stringify(f.a));
      return { ok: a.ok, fits, turns: facts.length, slowest: Math.round(slowest), pool: brain.pool.length, layout, guess: q.layout };
    }
    facts.push({ q, a });
    if (facts.length > PORTS + CELLS) throw new Error('trop de questions');
  }
}
window.playSolo = playSolo;

/** Part des mines ayant une jumelle donnant exactement les mêmes 116 réponses. */
export function twins(n, ext = {}) {
  const ids = pieceSet(ext);
  let found = 0;
  const examples = [];
  for (let i = 0; i < n; i++) {
    const layout = randomLayout(ids);
    const qs = [...Array.from({ length: PORTS }, (_, p) => ({ t: 'wave', p })), ...Array.from({ length: CELLS }, (_, c) => ({ t: 'cell', c }))];
    const brain = new Brain(ids, 'hard', { thinkMs: 2000 });
    brain.learn(qs.map((q) => ({ q, a: answer(layout, q) })));
    if (!brain.exact) throw new Error('recherche incomplète');
    const others = brain.pool.filter((s) => !sameLayout(s.layout, layout));
    if (others.length) { found++; if (examples.length < 3) examples.push([layout, others[0].layout]); }
  }
  return { n, found, examples };
}
window.twins = twins;

test('bilan : nombre de gemmes bien placées dans les notes', () => {
  const mine = randomLayout(BASE_SET);
  const [first, second] = BASE_SET;
  const same = (a, b) => { if (a !== b) throw new Error(`« ${a} » au lieu de « ${b} »`); };
  same(placedText(BASE_SET, {}, mine), 'aucune gemme notée');
  same(placedText(BASE_SET, { [first]: { ...mine[first], x: mine[first].x + 1 } }, mine), 'aucune bien placée sur 5');
  same(placedText(BASE_SET, { [first]: mine[first] }, mine), '1 bien placée sur 5');
  same(placedText(BASE_SET, { [first]: mine[first], [second]: mine[second] }, mine), '2 bien placées sur 5');
});

const ko = results.filter((r) => !r.ok).length;
document.getElementById('sum').textContent = ko ? `${ko} test(s) en échec sur ${results.length}` : `${results.length} tests réussis`;
window.testResults = results;
