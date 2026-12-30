import { TRIES } from '../engine/game.js';
import { MIN_PLAYERS, MAX_PLAYERS, NAME_LENGTH, cleanName } from '../group.js';
import { joinLink, isLocalOnly } from '../net/protocol.js';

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
    <div class="row"><button type="button" class="ghost" data-act="copy">Copier le lien</button>${navigator.share ? '<button type="button" class="ghost" data-act="share">Envoyer le lien</button>' : ''}</div></div>`;
}

export async function inviteClick(button, code) {
  const link = joinLink(code);
  if (button?.dataset.act === 'copy') {
    try { await navigator.clipboard.writeText(link); button.textContent = 'Lien copié'; } catch { window.prompt('Lien à copier', link); }
  }
  if (button?.dataset.act === 'share') navigator.share({ title: 'Écho-Gemmes', text: `Rejoins ma partie (code ${code})`, url: link }).catch(() => {});
}

const MODES = [
  ['normal', 'Normal', 'Chacun ne voit que ses propres réponses. On propose une solution à son tour.'],
  ['blitz', 'Blitz', 'Tout le monde voit toutes les réponses. Chacun peut proposer une solution à tout moment.'],
];

/** Salon : on y attend les joueurs, l'hôte lance la partie. */
export function groupLobby(root, session, { home, banner, onName }) {
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Grille commune</h1></header>
    <div class="net"></div>
    <section class="lobby group">
      ${session.isHost ? `<div class="part">${inviteHTML(session.code)}</div>` : ''}
      <div class="roster"><h2></h2><ol></ol></div>
      <div class="part">
      <div class="mode"><h2>Mode de jeu</h2>
        ${session.isHost ? `<div class="seg" role="radiogroup" aria-label="Mode de jeu">${MODES.map(([id, name]) => `<button type="button" role="radio" data-play="${id}">${name}</button>`).join('')}</div>` : ''}
        <p class="hint" aria-live="polite"></p></div>
      <label class="name">Votre nom<input name="name" maxlength="${NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="${esc(`Joueur ${session.me + 1}`)}"></label>
      <p class="hint extras"></p>
      ${session.isHost ? '<button type="button" class="main wide" data-act="start"></button>' : '<p class="hint" role="status">L’hôte lancera la partie quand tout le monde sera là.</p>'}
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
  root.onclick = (e) => {
    if (e.target.closest('.back')) { home(); return; }
    const play = e.target.closest('[data-play]')?.dataset.play;
    if (play) { session.setBlitz(play === 'blitz'); return; }
    const b = e.target.closest('[data-act]');
    if (b?.dataset.act === 'start') session.start();
    else inviteClick(b, session.code);
  };
  update();
  return update;
}

/** Bandeau des joueurs : à qui le tour, essais restants, absents. */
export function playersBar(session) {
  const { turn, misses, out, winner } = session.state;
  return session.players.map((p, i) => {
    const note = winner === i ? 'gagnant' : out[i] ? (misses[i] >= TRIES ? 'éliminé' : 'parti')
      : !p.on ? 'déconnecté' : misses[i] ? 'dernier essai' : '';
    return `<li class="${turn === i ? 'turn' : ''} ${out[i] ? 'out' : ''} ${p.on ? '' : 'off'}"${turn === i ? ' aria-current="true"' : ''}><b>${playerName(session, i)}${i === session.me ? ' (vous)' : ''}</b>${note ? `<span>${note}</span>` : ''}</li>`;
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
  const text = winner === 'none' ? 'Tous les joueurs ont épuisé leurs deux propositions.'
    : kind === 'win' ? 'Vous avez localisé toutes les gemmes en premier.' : 'Toutes les gemmes ont été localisées.';
  return `<div class="card ${kind}"><h2>${title}</h2><p>${text}</p>${session.isHost ? '' : '<p class="fine">L’hôte peut ouvrir une nouvelle manche.</p>'}
    <div class="row"><button type="button" class="ghost" data-act="home">Accueil</button>
    ${session.isHost ? '<button type="button" class="main" data-act="again">Nouvelle manche</button>' : ''}</div></div>`;
}
