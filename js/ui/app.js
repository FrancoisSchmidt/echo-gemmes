import { AiSession, NetSession, loadSave, clearSave, readLimit, LIMIT } from '../session.js';
import { LocalSession } from '../local.js';
import { GroupHost, GroupGuest } from '../group.js';
import { Room } from '../net/room.js';
import { GroupRoom } from '../net/group-room.js';
import { newCode, newToken, readCode, codeFromLink, CODE_LENGTH } from '../net/protocol.js';
import { placementScreen, playScreen, netText, netBanner } from './play.js';
import { localSetup, curtainScreen } from './local.js';
import { TRIES } from '../engine/game.js';
import { groupLobby, inviteHTML, inviteClick, limitSeg, changeLimit } from './group.js';
import { rulesScreen } from './rules.js';
import { gemSVG } from './board-view.js';
import { ask } from './dialog.js';
import { follow, keepAwake, stopFollowing } from './alerts.js';

const root = document.getElementById('app');
const PREFS = 'echo-gemmes.options';
const prefs = { level: 'medium', clear: false, black: false, name: '', names: ['', ''], limit: LIMIT, tries: TRIES, ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') };
const saveLimit = (limit) => { prefs.limit = limit; savePrefs(); };
const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify(prefs));

let session = null;
let room = null;

function screen(name) {
  root.className = `screen-${name}`;
  root.onclick = null;
  root.oninput = null;
  root.onsubmit = null;
  root.onchange = null;
  window.scrollTo(0, 0);
}

/** Affiche l'écran qui correspond à l'étape de la partie. */
function openSession() {
  let shown = null;
  let refresh = null;
  session.onchange = () => {
    const stage = { playing: 'playing', lobby: 'lobby', curtain: 'curtain' }[session.stage] ?? 'placing';
    const key = [stage, session.gameNo, session.mode === 'local' ? session.me : ''].join();
    if (key !== shown) {
      shown = key;
      screen(stage);
      const show = { playing: playScreen, lobby: groupLobby, curtain: curtainScreen, placing: placementScreen }[stage];
      refresh = show(root, session, { home: quit, banner: netBanner, onName: (name) => { prefs.name = name; savePrefs(); }, onRules: (rules) => { Object.assign(prefs, rules); savePrefs(); } });
    } else refresh();
    follow(session);
  };
  session.onchange();
}

async function quit() {
  const over = session.stage === 'playing' && session.state.phase === 'over';
  if (session.mode === 'group') {
    const alone = session.isHost ? session.players.length < 2 : session.stage === 'lobby' || session.out;
    if (!over && !alone && session.room.status !== 'left' && !await ask('Quitter la partie ?', session.isHost
      ? 'Votre téléphone garde la mine : la partie s’arrêtera pour tout le monde.' : 'Les autres joueurs continueront sans vous.', 'Quitter', 'Rester')) return;
    clearSave();
  } else if (session.mode === 'net') {
    if (!over && session.room.status !== 'left'
      && !await ask('Quitter la partie ?', 'La partie en ligne sera abandonnée pour les deux joueurs.', 'Quitter', 'Rester')) return;
    clearSave();
  } else if (over || !(session.stage === 'playing' || session.placed)) clearSave();
  session.leave();
  session = null;
  room = null;
  home();
}

function startAi(saved) {
  session = new AiSession({ ...(saved ?? { level: prefs.level, ext: { clear: prefs.clear, black: prefs.black } }), limit: 0 }); // jamais chronométré
  openSession();
  session.resume();
}

function startLocal(saved, names) {
  session = new LocalSession(saved ?? { names, limit: prefs.limit, ext: { clear: prefs.clear, black: prefs.black } });
  openSession();
  session.resume();
}

// --- Partie en ligne -------------------------------------------------------

function host(saved) {
  const code = saved?.code ?? newCode();
  const token = saved?.token ?? newToken();
  room = new Room({ role: 'host', code, token });
  if (saved?.guest) room.guest = saved.guest;
  session = new NetSession(saved ?? { me: 0, code, token, first: Math.random() < 0.5 ? 0 : 1, limit: prefs.limit, ext: { clear: prefs.clear, black: prefs.black } }, room);
  const mine = session;
  room.onopen = (hello) => {
    if (session !== mine) return;
    // L'invité a perdu sa partie (données effacées) : on repart de zéro.
    if (hello.g !== undefined && hello.g === mine.gameNo && mine.theirCommit && hello.commit !== mine.theirCommit) {
      mine.gameNo++;
      mine.reset(mine.first);
    } else if (hello.g === undefined && mine.theirCommit) {
      mine.gameNo++;
      mine.reset(mine.first);
    }
    mine.send('welcome', { ext: mine.ext, first: mine.first, limit: mine.limit });
    if (mine.onchange === lobby.refresh) openSession();
    mine.changed();
    mine.resume();
  };
  if (saved) openSession();
  else lobby(code);
}

function hostGroup(saved) {
  const code = saved?.code ?? newCode();
  const token = saved?.token ?? newToken();
  room = new GroupRoom({ code, token });
  session = new GroupHost(saved ?? { code, token, limit: prefs.limit, tries: prefs.tries, ext: { clear: prefs.clear, black: prefs.black }, players: [{ name: prefs.name, token, score: 0 }] }, room);
  openSession();
  session.resume();
}

function lobby(code) {
  const mine = session;
  screen('lobby');
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Inviter un joueur</h1></header>
    <section class="lobby">
      ${inviteHTML(code)}
      <div class="mode"><h2>Temps par coup</h2><div class="limit-box">${limitSeg(session.limit)}</div></div>
      <p class="hint" role="status"></p>
    </section>`;
  lobby.refresh = () => {
    const el = root.querySelector('.hint[role=status]');
    if (el) el.textContent = netText[room.status] ?? '';
  };
  session.onchange = lobby.refresh;
  lobby.refresh();
  keepAwake(true); // l'hôte doit rester joignable pendant qu'il invite
  root.onclick = (e) => {
    if (e.target.closest('.back')) { session.leave(); session = null; clearSave(); home(); return; }
    const pick = e.target.closest('[data-limit]');
    if (pick) {
      changeLimit(pick, mine.limit, (limit) => {
        if (session !== mine || mine.onchange !== lobby.refresh) return; // l'autre joueur est arrivé entre-temps
        mine.limit = limit;
        saveLimit(limit);
      });
      return;
    }
    inviteClick(e.target.closest('[data-act]'), code);
  };
}

function join(code, saved) {
  const token = saved?.token ?? newToken();
  room = new Room({ role: 'guest', code, token });
  const mineRoom = room;
  session = null;
  if (saved) {
    session = saved.mode === 'group' ? new GroupGuest(saved, room) : new NetSession(saved, room);
    openSession();
  } else {
    keepAwake(true);
    screen('lobby');
    root.innerHTML = `
      <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Rejoindre ${code}</h1></header>
      <section class="lobby"><div class="sonar" aria-hidden="true"><i></i><i></i><i></i></div><p class="hint" role="status">Connexion…</p></section>`;
    const text = {
      connecting: 'Connexion…', open: 'Connecté.', offline: netText.offline, full: 'Cette partie est complète ou déjà commencée.',
      notfound: 'Aucune partie avec ce code pour l’instant. L’hôte doit garder son écran d’invitation ouvert.',
      blocked: 'La liaison ne passe pas sur ce réseau, nouvelle tentative…',
    };
    room.onstatus = (s) => { root.querySelector('.hint').textContent = text[s] ?? ''; };
    root.onclick = (e) => { if (e.target.closest('.back')) { mineRoom.close(); home(); } };
  }
  room.onhello = () => ({ name: prefs.name, ...(session?.mode === 'net' ? { g: session.gameNo, commit: session.commit } : {}) });
  room.onopen = (m) => {
    if (room !== mineRoom) return;
    if (m.mode === 'group') {
      if (session && session.mode !== 'group') return;
      const guest = session ?? new GroupGuest({ code, token }, room);
      if (!guest.apply(m)) return;
      if (!session) { session = guest; openSession(); }
      guest.resume();
      return;
    }
    if (session?.mode === 'group' || !Number.isInteger(m.g) || (m.first !== 0 && m.first !== 1)) return;
    const ext = { clear: m.ext?.clear === true, black: m.ext?.black === true };
    if (!session) {
      session = new NetSession({ me: 1, code, token, gameNo: m.g, first: m.first, limit: readLimit(m.limit), ext }, room);
      openSession();
      session.changed();
    } else if (session.gameNo !== m.g) {
      session.ext = ext;
      session.limit = readLimit(m.limit);
      session.restart(m.g, m.first);
    }
    session.resume();
  };
}

// --- Accueil ---------------------------------------------------------------

const logo = () => `
  <svg class="logo" viewBox="0 0 200 128" aria-hidden="true">
    <g class="rings"><circle cx="100" cy="64" r="18"/><circle cx="100" cy="64" r="33"/><circle cx="100" cy="64" r="48"/><circle cx="100" cy="64" r="63"/></g>
    <g transform="translate(80 52)">${gemSVG('blue', { o: 0, x: 0, y: 0 })}</g>
    <g transform="translate(90 26)">${gemSVG('whiteS', { o: 0, x: 0, y: 0 })}</g>
    <g transform="translate(62 72)">${gemSVG('red', { o: 0, x: 0, y: 0 })}</g>
    <g transform="translate(112 74)">${gemSVG('yellow', { o: 0, x: 0, y: 0 })}</g>
  </svg>`;

function home() {
  stopFollowing();
  screen('home');
  const saved = loadSave();
  root.innerHTML = `
    ${logo()}
    <h1 class="title">Écho-Gemmes</h1>
    <p class="tag">Sondez la mine adverse, écoutez l’écho, trouvez les gemmes.</p>
    <div class="menu">
      ${saved ? `<button type="button" class="main wide" data-act="resume">Reprendre la partie ${{ ai: 'contre l’IA', local: 'sur ce téléphone' }[saved.mode] ?? 'en ligne'}</button>` : ''}
      <fieldset><legend>Gemmes en option</legend>
        <label class="check"><input type="checkbox" name="clear" ${prefs.clear ? 'checked' : ''}><span>Cristal<small>dévie sans colorer</small></span></label>
        <label class="check"><input type="checkbox" name="black" ${prefs.black ? 'checked' : ''}><span>Obsidienne<small>absorbe l’onde</small></span></label>
      </fieldset>
      <section class="block"><h2>Contre l’IA</h2>
        <div class="seg" role="radiogroup" aria-label="Niveau">${[['easy', 'Facile'], ['medium', 'Moyen'], ['hard', 'Difficile']]
    .map(([v, t]) => `<button type="button" role="radio" aria-checked="${prefs.level === v}" class="${prefs.level === v ? 'on' : ''}" data-level="${v}">${t}</button>`).join('')}</div>
        <button type="button" class="${saved ? 'ghost' : 'main'} wide" data-act="ai">Jouer</button>
      </section>
      <section class="block"><h2>À deux, sur ce téléphone</h2>
        <button type="button" class="ghost wide" data-act="local">Jouer à tour de rôle</button>
      </section>
      <section class="block"><h2>À deux téléphones</h2>
        <button type="button" class="ghost wide" data-act="host">Inviter un joueur</button>
      </section>
      <section class="block"><h2>Grille commune, 2 à 5 joueurs</h2>
        <p class="hint">Le jeu cache les gemmes au hasard. Le premier joueur qui les trouve gagne.</p>
        <button type="button" class="ghost wide" data-act="group">Ouvrir un salon</button>
      </section>
      <section class="block"><h2>Rejoindre une partie</h2>
        <form class="join"><input name="code" maxlength="${CODE_LENGTH + 2}" placeholder="Code reçu" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Code de la partie"><button class="ghost">Rejoindre</button></form>
        <p class="hint warn" role="alert"></p>
      </section>
      <button type="button" class="link" data-act="rules">Lire les règles</button>
    </div>`;
  const fresh = async () => !loadSave() || ask('Abandonner la partie en cours ?', 'Elle sera remplacée par la nouvelle.', 'Nouvelle partie');
  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.level) {
      prefs.level = b.dataset.level;
      savePrefs();
      for (const x of root.querySelectorAll('[data-level]')) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', x === b);
      }
    }
    const { act } = b.dataset;
    if (act === 'resume') resume(loadSave());
    if (act === 'ai' && await fresh()) { clearSave(); startAi(); }
    if (act === 'host' && await fresh()) { clearSave(); host(); }
    if (act === 'local' && await fresh()) {
      screen('lobby');
      localSetup(root, prefs.names, { home, limit: prefs.limit, onLimit: saveLimit, start: (names) => { prefs.names = names; savePrefs(); clearSave(); startLocal(null, names); } });
    }
    if (act === 'group' && await fresh()) { clearSave(); hostGroup(); }
    if (act === 'rules') { screen('rules'); rulesScreen(root, { home }); }
  };
  root.oninput = (e) => {
    if (e.target.type === 'checkbox') { prefs[e.target.name] = e.target.checked; savePrefs(); }
  };
  root.onsubmit = async (e) => {
    e.preventDefault();
    const code = readCode(e.target.code.value);
    if (!code) { root.querySelector('[role=alert]').textContent = `Le code comporte ${CODE_LENGTH} lettres et chiffres.`; return; }
    if (await fresh()) { clearSave(); join(code); }
  };
}

function resume(saved) {
  try {
    if (saved.mode === 'ai') startAi(saved);
    else if (saved.mode === 'local') startLocal(saved);
    else if (saved.mode === 'group' && saved.isHost) hostGroup(saved);
    else if (saved.mode === 'net' && saved.me === 0) host(saved);
    else join(saved.code, saved);
  } catch (e) {
    console.error(e);
    clearSave();
    session = null;
    home();
  }
}

// Lien d'invitation : on rejoint directement, ou on reprend si c'est la même partie.
async function openLink() {
  const code = codeFromLink();
  if (!code) return false;
  history.replaceState(null, '', location.pathname + location.search);
  const saved = loadSave();
  if (saved && saved.mode !== 'ai' && saved.code === code) { resume(saved); return true; }
  if (saved && !await ask('Rejoindre cette partie ?', 'Votre partie en cours sera abandonnée.', 'Rejoindre')) return false;
  if (session) { session.leave(); session = null; }
  clearSave();
  join(code);
  return true;
}

window.addEventListener('hashchange', openLink);
document.addEventListener('visibilitychange', () => session?.away(document.hidden));
home();
openLink();

if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
