// Écran gardé allumé pendant la partie, et signal quand vient le tour du joueur.

const TITLE = document.title;
const SOUND = 'echo-gemmes.son';

// --- Écran allumé ----------------------------------------------------------

let wanted = false;
let lock = null;
let asking = false;

async function hold() {
  if (!wanted || lock || asking || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  asking = true;
  try {
    const got = await navigator.wakeLock.request('screen');
    got.addEventListener('release', () => { if (lock === got) lock = null; });
    if (!got.released) lock = got;
  } catch { /* refusé, par exemple en économie d'énergie : on réessaiera au prochain toucher */ }
  asking = false;
  if (!wanted) release();
}

function release() {
  lock?.release().catch(() => {});
  lock = null;
}

export function keepAwake(on) {
  wanted = on;
  if (on) hold(); else release();
}

// Le navigateur lève le verrou dès que la page passe en arrière-plan.
document.addEventListener('visibilitychange', hold);

// --- Son -------------------------------------------------------------------

let audio = null;
export const soundOn = () => localStorage.getItem(SOUND) !== 'non';

/** Les navigateurs n'autorisent le son qu'après un toucher, et le coupent après une veille. */
async function unlock() {
  hold();
  if (!soundOn()) return;
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  audio ??= new Audio();
  if (audio.state !== 'running') await audio.resume().catch(() => {});
}
for (const type of ['pointerup', 'keydown']) document.addEventListener(type, unlock, true);

function chime() {
  if (!soundOn() || audio?.state !== 'running') return;
  [[659, 0], [988, 0.13]].forEach(([freq, delay]) => {
    const at = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = 'triangle';
    tone.frequency.value = freq;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.42);
  });
}

export function toggleSound() {
  localStorage.setItem(SOUND, soundOn() ? 'non' : 'oui');
  unlock().then(chime); // fait entendre ce qu'on vient d'activer
}

export function soundButton() {
  const on = soundOn();
  return `<button type="button" class="link sound" data-act="sound" aria-label="Son quand vient votre tour" aria-pressed="${on}" title="${on ? 'Couper le son' : 'Activer le son'}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7.5v5h3l4 3.5V4L6 7.5z"/><path d="${on ? 'M13 7.3a4 4 0 0 1 0 5.4M15.4 5a7.2 7.2 0 0 1 0 10' : 'm13 7.8 4.4 4.4m0-4.4L13 12.2'}"/></svg></button>`;
}

// --- Suivi de la partie ----------------------------------------------------

let myTurn = false;

/** À appeler à chaque changement de la partie. */
export function follow(session) {
  const over = session.stage === 'playing' && session.state.phase === 'over';
  const left = session.room?.status === 'left';
  keepAwake(!over && !left);
  // Contre l'IA ou sur un seul téléphone, on sait déjà que c'est à soi.
  const now = Boolean(session.room) && !left && session.stage === 'playing' && session.state.turn === session.me;
  if (now && !myTurn) {
    navigator.vibrate?.([90, 70, 90]);
    chime();
  }
  myTurn = now;
  document.title = now ? `À toi ! – ${TITLE}` : TITLE;
}

export function stopFollowing() {
  myTurn = false;
  document.title = TITLE;
  keepAwake(false);
}
