import { PIECES } from '../engine/pieces.js';
import { buildGrid } from '../engine/board.js';
import { sendWave } from '../engine/wave.js';
import { WAVE } from '../engine/colors.js';
import { boardSVG, gemIcon } from './board-view.js';

const GEMS = [
  ['red', 'rouge'], ['yellow', 'jaune'], ['blue', 'bleue'], ['whiteL', 'blanche'], ['whiteS', 'blanche'],
  ['clear', 'transparent, en option'], ['black', 'noire, en option'],
];

/** Petit plateau d'exemple avec le trajet d'une onde. */
function example(layout, port) {
  const path = [];
  const r = sendWave(buildGrid(layout), port, path);
  const ports = { [port]: { a: r, to: r.exit }, [r.exit]: { a: r, to: port } };
  return boardSVG({ gems: Object.entries(layout).map(([id, pos]) => ({ id, pos })), ports, path, pathHex: WAVE[r.mask].hex });
}

const parts = (mask) => [[1, 'rouge'], [2, 'bleu'], [4, 'jaune'], [8, 'blanc']].filter(([b]) => mask & b).map(([, n]) => n).join(' + ');

function colors() {
  const mixes = Object.keys(WAVE).map(Number).filter((m) => (m & (m - 1)) !== 0)
    .sort((a, b) => parts(a).split('+').length - parts(b).split('+').length);
  return `<h2>Les couleurs</h2>
    <p>L’onde part incolore et se teinte de chaque couleur touchée. Toucher deux fois la même couleur ne change rien.</p>
    <ul class="mixes">${mixes.map((m) => `<li><i style="background:${WAVE[m].hex}"></i><span><b>${WAVE[m].name}</b> ${parts(m)}</span></li>`).join('')}</ul>`;
}

/** Texte des règles. En cours de partie, les couleurs viennent en premier : c'est ce qu'on y cherche. */
const rulesHTML = (inGame) => `
  <article class="rules">
    ${inGame ? colors() : ''}
    ${inGame ? '<h2>But du jeu</h2>' : ''}
    <p>Chaque joueur cache ses gemmes dans une mine de 10 colonnes sur 8 lignes. Le premier à reconstituer exactement la mine de l’autre l’emporte.</p>

    <h2>Cacher ses gemmes</h2>
    <ul class="gems">${GEMS.map(([id, c]) => `<li>${gemIcon(id)}<span><b>${PIECES[id].name}</b> ${c}</span></li>`).join('')}</ul>
    <ul>
      <li>On peut tourner et retourner les gemmes, mais elles suivent toujours la grille et ne dépassent pas.</li>
      <li>Elles peuvent toucher le bord de la mine.</li>
      <li>Deux gemmes peuvent se toucher par un coin, jamais le long d’un côté.</li>
      <li>Chaque gemme doit rester visible, en ligne droite, depuis au moins un bord.</li>
    </ul>

    <h2>Jouer son tour</h2>
    <p>Les joueurs alternent. À chaque tour, on fait une seule chose :</p>
    <ul>
      <li><b>Envoyer une onde</b> depuis un repère du bord. On apprend par où elle ressort et de quelle couleur.</li>
      <li><b>Sonder une case.</b> On apprend la couleur de la gemme qui l’occupe, même en partie, ou qu’il n’y a rien.</li>
      <li><b>Proposer une solution</b> complète.</li>
    </ul>
    <p>Vos réponses restent affichées toute la partie.</p>

    <h2>Le trajet de l’onde</h2>
    <p>L’onde avance tout droit. Une face oblique la fait tourner à angle droit. Une face droite la renvoie d’où elle vient : elle peut donc ressortir par son point de départ.</p>
    <div class="board-box">${example({ yellow: { o: 0, x: 1, y: 4 }, blue: { o: 0, x: 5, y: 4 }, whiteS: { o: 0, x: 8, y: 1 } }, 1)}</div>
    <p>Ici l’onde partie de 2 touche le jaune puis le bleu : elle ressort verte, en 7.</p>

    ${inGame ? '' : colors()}

    <h2>Finir la partie</h2>
    <ul>
      <li>Une proposition fausse fait perdre aussitôt.</li>
      <li>Si le joueur qui a joué en second trouve, il gagne aussitôt.</li>
      <li>Si celui qui a commencé trouve en premier, l’autre a un dernier tour pour proposer. S’il trouve aussi, il y a égalité et on rejoue.</li>
    </ul>

    <h2>Temps par coup</h2>
    <p>Entre joueurs, chaque coup est limité à 30 secondes. La durée se règle en préparant la partie. Contre l’IA, le temps n’est pas compté. Le temps écoulé, le tour passe au joueur suivant. Un son prévient quand il reste 10 secondes. À deux téléphones, celui qui doit répondre à une proposition exacte a deux fois ce temps pour faire la sienne. Sur un seul téléphone, ce dernier tour n’est pas chronométré. En Blitz, on peut toujours proposer hors de son tour.</p>

    <h2>À deux sur un téléphone</h2>
    <p>Les règles sont les mêmes. Après chaque tour, lisez la réponse, complétez vos notes, puis passez le téléphone : un écran neutre cache les deux mines pendant l’échange.</p>

    <h2>Grille commune, 2 à 5 joueurs</h2>
    <p>Personne ne cache de gemmes : le jeu tire une seule mine au hasard, et tous la cherchent.</p>
    <ul>
      <li>Chacun joue à son tour : une onde ou une case.</li>
      <li>Le premier qui propose la solution exacte gagne aussitôt.</li>
      <li>Une proposition fausse coûte une vie. Sans vie, on est éliminé. L’hôte choisit le nombre de vies dans le salon : 1, 2, 3 ou 5.</li>
      <li>Les propositions restent secrètes pendant la partie et s’affichent toutes à la fin. Touchez alors un nom pour voir les notes de ce joueur.</li>
      <li>Si tous les joueurs sont éliminés, personne ne gagne.</li>
    </ul>
    <p>L’hôte choisit le mode dans le salon :</p>
    <ul>
      <li><b>Normal</b> : chacun ne voit que ses propres réponses. Proposer une solution se fait à son tour, à la place d’une question.</li>
      <li><b>Blitz</b> : tout le monde voit toutes les réponses. Chacun peut proposer une solution à tout moment, même hors de son tour, et une erreur ne fait pas perdre son tour.</li>
    </ul>

    <h2>Gemmes en option</h2>
    <ul>
      <li><b>Cristal</b> : il dévie l’onde comme les autres gemmes, sans la teinter.</li>
      <li><b>Obsidienne</b> : elle absorbe l’onde, qui ne ressort pas. Sonder sa case donne la même réponse.</li>
    </ul>
    <p class="fine">Écho-Gemmes est un projet personnel aux graphismes et aux textes originaux, inspiré des jeux de société de déduction. Il n’est affilié à aucun éditeur.</p>
  </article>`;

export function rulesScreen(root, { home }) {
  root.innerHTML = `<header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Règles</h1></header>${rulesHTML(false)}`;
  root.onclick = (e) => { if (e.target.closest('.back')) home(); };
}

/** Règles par-dessus la partie, qui continue sans être quittée. */
export function rulesDialog() {
  const d = document.createElement('dialog');
  d.className = 'rules-box';
  d.setAttribute('aria-label', 'Règles');
  d.innerHTML = `<header class="bar"><h1>Règles</h1><button type="button" class="ghost" autofocus>Fermer</button></header>${rulesHTML(true)}`;
  d.querySelector('button').onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); }; // touché à côté de la fenêtre
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}
