import { TRIES_CHOICES } from '../engine/game.js';
import { MIN_PLAYERS, MAX_PLAYERS, NAME_LENGTH, cleanName } from '../group.js';
import { joinLink, isLocalOnly } from '../net/protocol.js';

import { LIMITS, LIMIT, LIMIT_MIN, LIMIT_MAX } from '../session.js';
import { askNumber } from './dialog.js';
import { boardSVG } from './board-view.js';

// Écrans propres aux parties à grille commune, de 2 à 5 joueurs.

/** Les noms viennent des autres téléphones : jamais insérés tels quels. */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (session, i) => session.players[i]?.name || `Joueur ${i + 1}`;
export const playerName = (session, i) => esc(plain(session, i));

/** QR code, code court et boutons de partage. */
export function inviteHTML(code) {
  const qr = window.qrcode(0, 'M');
  qr.addData(joinLink(code));
  qr.make();
  return `
    ${isLocalOnly() ? '<p class="hint warn" role="alert">Le jeu est ouvert en local : un téléphone ne pourra pas ouvrir ce QR code. Ouvrez plutôt la version en ligne (GitHub Pages).</p>' : ''}
    <div class="qr">${qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>
    <div class="part"><p>Scannez ce code avec l’appareil photo de l’autre téléphone.</p>
    <p class="or">ou entrez ce code dans « Rejoindre »</p>
    <p class="code">${code}</p>
    <div class="row">${navigator.share ? '<button type="button" class="main" data-act="share">Partager</button>' : ''}<button type="button" class="ghost" data-act="copy">Copier le lien</button></div></div>`;
}

export async function inviteClick(button, code) {
  const link = joinLink(code);
  if (button?.dataset.act === 'copy') {
    try { await navigator.clipboard.writeText(link); button.textContent = 'Lien copié'; } catch { window.prompt('Lien à copier', link); }
  }
  if (button?.dataset.act === 'share') navigator.share({ title: 'Écho-Gemmes', text: `Rejoins ma partie (code ${code})`, url: link }).catch(() => {});
}

const limitName = (s) => (!s ? 'Sans' : s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`);
/** Choix du temps par coup, à l'accueil et dans le salon. Le dernier bouton laisse saisir une durée. */
export function limitSeg(limit) {
  const button = (data, text, on) => `<button type="button" role="radio" data-limit="${data}" aria-checked="${on}" class="${on ? 'on' : ''}">${text}</button>`;
  const other = !LIMITS.includes(limit);
  return `<div class="seg" role="radiogroup" aria-label="Temps par coup">${LIMITS.map((v) => button(v, limitName(v), v === limit)).join('')}${button('other', other ? limitName(limit) : 'Autre', other)}</div>`;
}
/** Durée voulue d'après le bouton touché ; null si on renonce à la saisie. */
const pickLimit = async (button, current) => (button.dataset.limit !== 'other' ? Number(button.dataset.limit)
  : askNumber('Temps par coup', `En secondes, de ${LIMIT_MIN} à ${LIMIT_MAX} (10 minutes).`, { value: current || LIMIT, min: LIMIT_MIN, max: LIMIT_MAX }));
/** Touche sur un choix de durée : applique la valeur, puis redessine les boutons. */
export async function changeLimit(button, current, apply) {
  const box = button.closest('.limit-box');
  const limit = await pickLimit(button, current);
  if (limit === null || !box.isConnected) return;
  apply(limit);
  box.innerHTML = limitSeg(limit);
  box.querySelector('.on').focus();
}
export const lives = (n) => (n > 1 ? `${n} vies` : 'une vie');

const MODES = [
  ['normal', 'Normal', 'Chacun ne voit que ses propres réponses. On propose une solution à son tour.'],
  ['blitz', 'Blitz', 'Tout le monde voit toutes les réponses. Chacun peut proposer une solution à tout moment.'],
];

/** Salon : on y attend les joueurs, l'hôte lance la partie. */
export function groupLobby(root, session, { home, banner, onName, onRules }) {
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Grille commune</h1></header>
    <div class="net"></div>
    <section class="lobby group">
      ${session.isHost ? `<div class="part">${inviteHTML(session.code)}</div>` : ''}
      <div class="part">
      <div class="roster"><h2></h2><ol></ol></div>
      <label class="name">Votre nom<input name="name" maxlength="${NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="${esc(`Joueur ${session.me + 1}`)}"></label>
      ${session.isHost ? '<button type="button" class="main wide last" data-act="start"></button>' : '<p class="hint last" role="status">L’hôte lancera la partie quand tout le monde sera là.</p>'}
      </div>
      <div class="part">
      <div class="mode"><h2>Mode de jeu</h2>
        ${session.isHost ? `<div class="seg" role="radiogroup" aria-label="Mode de jeu">${MODES.map(([id, name]) => `<button type="button" role="radio" data-play="${id}">${name}</button>`).join('')}</div>` : ''}
        <p class="hint" aria-live="polite"></p></div>
      ${session.isHost ? `<div class="mode"><h2>Vies par joueur</h2><div class="seg" role="radiogroup" aria-label="Vies par joueur">${TRIES_CHOICES.map((n) => `<button type="button" role="radio" data-tries="${n}">${n}</button>`).join('')}</div></div>
      <div class="mode"><h2>Temps par coup</h2><div class="limit-box"></div></div>` : '<p class="hint setup"></p>'}
      <p class="hint extras"></p>
      </div>
    </section>`;
  const $ = (s) => root.querySelector(s);
  $('.name input').value = session.players[session.me]?.name ?? '';
  const update = () => {
    const { players } = session;
    $('.net').innerHTML = banner(session);
    $('.roster h2').textContent = `Joueurs (${players.length} sur ${MAX_PLAYERS})`;
    $('.roster ol').innerHTML = players.map((p, i) => `<li class="${p.on ? '' : 'off'}"><b>${playerName(session, i)}</b>${[
      i === 0 ? 'hôte' : '', i === session.me ? 'vous' : '', p.on ? '' : 'déconnecté', p.score ? `${p.score} gagnée${p.score > 1 ? 's' : ''}` : '',
    ].filter(Boolean).map((t) => `<span>${t}</span>`).join('')}</li>`).join('');
    const [id, name, text] = MODES[session.blitz ? 1 : 0];
    for (const b of root.querySelectorAll('[data-play]')) {
      b.classList.toggle('on', b.dataset.play === id);
      b.setAttribute('aria-checked', b.dataset.play === id);
    }
    for (const b of root.querySelectorAll('[data-tries]')) {
      b.classList.toggle('on', Number(b.dataset.tries) === session.tries);
      b.setAttribute('aria-checked', Number(b.dataset.tries) === session.tries);
    }
    const box = $('.limit-box');
    if (box && box.dataset.value !== String(session.limit)) {
      const focused = box.contains(document.activeElement);
      box.dataset.value = session.limit;
      box.innerHTML = limitSeg(session.limit);
      if (focused) box.querySelector('.on').focus();
    }
    if (!session.isHost) $('.setup').textContent = `${session.tries > 1 ? `${session.tries} vies` : '1 vie'} par joueur, ${session.limit ? `${limitName(session.limit)} par coup` : 'sans limite de temps'}.`;
    $('.mode .hint').textContent = session.isHost ? text : `${name} : ${text[0].toLowerCase()}${text.slice(1)}`;
    const extras = [session.ext.clear && 'Cristal', session.ext.black && 'Obsidienne'].filter(Boolean);
    $('.extras').textContent = extras.length ? `Gemmes en option : ${extras.join(' et ')}.` : '';
    const start = $('[data-act=start]');
    if (start) {
      const missing = MIN_PLAYERS - players.filter((p) => p.on).length;
      start.disabled = !session.canStart;
      start.textContent = missing > 0 ? `Encore ${missing} joueur${missing > 1 ? 's' : ''} pour commencer` : 'Lancer la partie';
    }
  };
  root.onchange = (e) => {
    if (e.target.name !== 'name') return;
    const name = cleanName(e.target.value);
    e.target.value = name;
    onName(name);
    session.rename(name);
  };
  root.onsubmit = null;
  root.onclick = async (e) => {
    if (e.target.closest('.back')) { home(); return; }
    const play = e.target.closest('[data-play]')?.dataset.play;
    if (play) { session.setBlitz(play === 'blitz'); return; }
    const set = e.target.closest('[data-tries], [data-limit]');
    if (set) {
      const rules = set.dataset.tries ? { tries: Number(set.dataset.tries) } : { limit: await pickLimit(set, session.limit) };
      if (rules.limit === null) return;
      onRules(rules);
      session.setRules(rules);
      return;
    }
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'start') session.start();
    else inviteClick(b, session.code);
  };
  update();
  return update;
}

const HEART = '<svg viewBox="0 0 20 18" aria-hidden="true"><path d="M10 16.5C4 12 1.5 9 1.5 5.9A4.2 4.2 0 0 1 10 4.2a4.2 4.2 0 0 1 8.5 1.7C18.5 9 16 12 10 16.5z"/></svg>';
const hearts = (left, total) => `<span class="hearts" role="img" aria-label="${left} vie${left > 1 ? 's' : ''} sur ${total}">${Array.from({ length: total }, (_, i) => (i < left ? HEART : HEART.replace('<svg', '<svg class="lost"'))).join('')}</span>`;

/** Bandeau des joueurs : à qui le tour, vies, absents. En fin de partie, `seat` choisit les notes affichées. */
export function playersBar(session, seat) {
  const { turn, misses, out, winner } = session.state;
  return session.players.map((p, i) => {
    const note = winner === i ? 'gagnant' : out[i] ? (misses[i] >= session.tries ? 'éliminé' : 'parti')
      : !p.on ? 'déconnecté' : '';
    const inner = `<b>${playerName(session, i)}${i === session.me ? ' (vous)' : ''}</b>${hearts(Math.max(0, session.tries - misses[i]), session.tries)}${note ? `<span>${note}</span>` : ''}`;
    if (winner !== null) return `<li class="${p.on ? '' : 'off'}"><button type="button" data-seat="${i}" class="${i === seat ? 'on' : ''}" aria-pressed="${i === seat}">${inner}</button></li>`;
    return `<li class="${turn === i ? 'turn' : ''} ${out[i] ? 'out' : ''} ${p.on ? '' : 'off'}"${turn === i ? ' aria-current="true"' : ''}>${inner}</li>`;
  }).join('');
}

export function groupStatus(session) {
  const { turn, phase } = session.state;
  if (phase === 'over') return 'Partie terminée';
  return turn === session.me ? 'À vous de jouer' : `Au tour de ${plain(session, turn)}`;
}

export function groupResult(session) {
  const { winner } = session.state;
  const kind = winner === session.me ? 'win' : 'lose';
  const title = winner === 'none' ? 'Personne ne gagne' : kind === 'win' ? 'Gagné !' : `${playerName(session, winner)} gagne`;
  const text = winner === 'none' ? 'Plus aucun joueur n’est en course.'
    : kind === 'win' ? 'Vous avez localisé toutes les gemmes en premier.' : 'Toutes les gemmes ont été localisées.';
  return `<div class="card ${kind}"><h2>${title}</h2><p>${text}</p>${session.isHost ? '' : '<p class="fine">L’hôte peut ouvrir une nouvelle manche.</p>'}
    <div class="row"><button type="button" class="ghost" data-act="home">Accueil</button>
    ${session.isHost ? '<button type="button" class="main" data-act="again">Nouvelle manche</button>' : ''}</div></div>`;
}

/** Gemmes exactement à leur place. */
export const wellPlaced = (ids, gems, mine) => ids.filter((id) => gems[id] && ['o', 'x', 'y'].every((k) => gems[id][k] === mine[id][k]));

/** La même chose en mots, pour les notes d'un joueur. */
export function placedText(ids, gems, mine) {
  if (!Object.keys(gems).length) return 'aucune gemme notée';
  const n = wellPlaced(ids, gems, mine).length;
  return `${n ? `${n} bien placée${n > 1 ? 's' : ''}` : 'aucune bien placée'} sur ${ids.length}`;
}

/** Fin de partie : toutes les propositions, joueur par joueur, le gagnant d'abord. */
export function proposalsHTML(session) {
  const { ids, theirs, log, players } = session;
  const { winner } = session.state;
  if (!theirs) return '';
  const order = players.map((_, i) => i).sort((a, b) => (b === winner) - (a === winner));
  return `<h2 class="log-title">Propositions de chacun</h2>
    <p class="hint">En pointillés rouges : les gemmes mal placées.</p>
    ${order.map((by) => {
    const list = log.filter((e) => e.by === by && e.q.t === 'solve' && e.q.layout);
    const boards = list.map(({ q: { layout }, a }, n) => {
      const good = wellPlaced(ids, layout, theirs);
      const gems = ids.map((id) => ({ id, pos: layout[id], cls: good.includes(id) ? '' : 'bad' }));
      return `<figure><figcaption>${list.length > 1 ? `${n + 1}. ` : ''}${a.ok ? 'Exacte' : `${good.length} bien placée${good.length > 1 ? 's' : ''} sur ${ids.length}`}</figcaption>${boardSVG({ gems })}</figure>`;
    }).join('');
    return `<section><h3>${playerName(session, by)}${by === session.me ? ' (vous)' : ''}</h3>${boards ? `<div class="boards">${boards}</div>` : '<p class="hint">Aucune proposition.</p>'}</section>`;
  }).join('')}`;
}
