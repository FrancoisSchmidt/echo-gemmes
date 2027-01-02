import { NAME_LENGTH, cleanName } from '../group.js';
import { questionText, answerText, answerHex } from '../engine/game.js';
import { esc, wellPlaced, limitSeg, changeLimit } from './group.js';

// Écrans propres à la partie à deux sur un seul téléphone.

export const localName = (session, i) => esc(session.name(i));

export function localSetup(root, names, { home, start, limit, onLimit }) {
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Sur ce téléphone</h1></header>
    <form class="lobby group">
      <p>Chacun cache ses gemmes, puis vous jouez à tour de rôle en vous passant le téléphone.</p>
      ${[0, 1].map((i) => `<label class="name">Joueur ${i + 1}<input name="p${i}" maxlength="${NAME_LENGTH}" autocomplete="off" spellcheck="false" placeholder="Joueur ${i + 1}" value="${esc(names[i] ?? '')}"></label>`).join('')}
      <div class="mode"><h2>Temps par coup</h2><div class="limit-box">${limitSeg(limit)}</div></div>
      <button class="main wide">Commencer</button>
    </form>`;
  root.onclick = (e) => {
    if (e.target.closest('.back')) { home(); return; }
    const pick = e.target.closest('[data-limit]');
    if (pick) changeLimit(pick, limit, (v) => { limit = v; onLimit(v); });
  };
  root.onsubmit = (e) => {
    e.preventDefault();
    start([0, 1].map((i) => cleanName(e.target[`p${i}`].value)));
  };
}

/** Écran neutre : aucune mine, aucune note. Seul le dernier coup, connu des deux, y figure. */
export function curtainScreen(root, session, { home }) {
  const me = localName(session, session.me);
  const foe = localName(session, session.foe);
  const placing = !session.done[session.me];
  const last = session.log.at(-1);
  const news = !last || last.by === session.me ? ''
    : last.q.t === 'solve' ? `<p>${foe} a trouvé votre mine. C’est votre dernier tour !</p>`
      : last.q.t === 'skip' ? `<p>${foe} a laissé passer son temps.</p>`
        : `<p class="answer"><i style="background:${answerHex(last.q, last.a) ?? 'transparent'}"></i><span>${foe} a joué : <b>${questionText(last.q)}</b> ${answerText(last.q, last.a)}</span></p>`;
  root.innerHTML = `
    <header class="bar"><button type="button" class="back" aria-label="Accueil">‹</button><h1>Changement de joueur</h1></header>
    <section class="lobby curtain">
      <p>Passez le téléphone à</p>
      <h2>${me}</h2>
      ${news}
      <p class="hint">${placing ? `${foe}, ne regardez pas : ${me} va cacher ses gemmes.` : `${foe}, ne regardez pas l’écran.`}</p>
      <button type="button" class="main wide" data-act="reveal">${placing ? 'Cacher mes gemmes' : 'Jouer mon tour'}</button>
    </section>`;
  root.onclick = (e) => {
    if (e.target.closest('.back')) home();
    else if (e.target.closest('[data-act=reveal]')) session.reveal();
  };
  return () => {};
}

export function localStatus(session) {
  const { turn, phase } = session.state;
  if (phase === 'over') return 'Partie terminée';
  if (turn !== session.me) return `${session.name(session.me)} : tour terminé`;
  return phase === 'last' ? `${session.name(session.me)} : dernier tour` : `À ${session.name(session.me)} de jouer`;
}

export function localResult(session) {
  const { winner, reason } = session.state;
  const draw = winner === 'draw';
  const [won, lost] = draw ? [] : [localName(session, winner), localName(session, 1 - winner)];
  const text = draw ? 'Vous avez trouvé tous les deux. Rejouez pour vous départager.' : {
    solved: `${won} a localisé toutes les gemmes de ${lost}.`,
    wrong: `La proposition de ${lost} contenait une erreur.`,
    lastWrong: `${won} avait trouvé, et ${lost} a manqué son dernier tour.`,
  }[reason];
  return `<div class="card ${draw ? 'draw' : 'win'}"><h2>${draw ? 'Égalité' : `${won} gagne !`}</h2><p>${text}</p>
    <div class="row"><button type="button" class="ghost" data-act="home">Accueil</button>
    <button type="button" class="main" data-act="again">Revanche</button></div></div>`;
}

/** Combien de gemmes notées sont exactement à leur place. */
function closeness(session, by) {
  const notes = session.notesOf(by);
  const mine = session.mineOf(1 - by);
  if (!notes) return 'Notes adverses non reçues';
  if (!mine) return 'En attente de la mine adverse…';
  const placed = Object.keys(notes.gems).length;
  const good = wellPlaced(session.ids, notes.gems, mine).length;
  if (!placed) return 'Aucune gemme notée';
  if (!good) return `Aucune gemme bien placée sur ${session.ids.length}`;
  return `${good} gemme${good > 1 ? 's' : ''} bien placée${good > 1 ? 's' : ''} sur ${session.ids.length}`;
}

/** Textes du bilan : par prénom sur un seul téléphone, « vous » et l'adversaire en ligne. */
function compareNames(session, by) {
  if (session.mode === 'local') {
    return { seats: [0, 1].map((i) => [i, localName(session, i)]), notes: `Notes de ${localName(session, by)}`, mine: `Mine de ${localName(session, 1 - by)}`, log: 'Ses réponses' };
  }
  const own = by === session.me;
  return {
    seats: [[session.me, 'Mes notes'], [session.foe, 'Notes adverses']],
    notes: own ? 'Mes notes' : 'Notes adverses', mine: own ? 'Mine adverse' : 'Ma mine', log: own ? 'Mes réponses' : 'Ses réponses',
  };
}

/** Bilan d'un joueur : ses notes, la mine qu'il cherchait, et ses réponses repliées. */
export function localCompare(session, by, { notes, answer, shown, open }) {
  const names = compareNames(session, by);
  const list = session.log.map((e, i) => ({ e, i })).filter(({ e }) => e.by === by && e.q.t !== 'pass').reverse();
  const rows = list.map(({ e, i }) => {
    const inner = `<i style="background:${answerHex(e.q, e.a) ?? 'transparent'}"></i><b>${questionText(e.q)}</b><span>${answerText(e.q, e.a)}</span>`;
    return `<li>${e.q.t === 'wave' ? `<button type="button" data-log="${i}" class="${shown === e ? 'on' : ''}">${inner}<em>trajet</em></button>` : `<div>${inner}</div>`}</li>`;
  }).join('');
  return `<div class="seg" role="group" aria-label="Joueur affiché">${names.seats.map(([i, name]) => `<button type="button" data-seat="${i}" class="${i === by ? 'on' : ''}" aria-pressed="${i === by}">${name}</button>`).join('')}</div>
  <section>
    <p class="close">${closeness(session, by)}</p>
    <div class="pair">
      <figure><figcaption>${names.notes}</figcaption>${notes}</figure>
      <figure><figcaption>${names.mine}</figcaption>${answer}</figure>
    </div>
    ${rows ? `<details ${open ? 'open' : ''}><summary>${names.log} (${list.length})</summary><ol class="log">${rows}</ol></details>` : ''}
  </section>`;
}
