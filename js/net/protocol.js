// Codes de salon, empreinte des mines et bornes des messages.

export const VERSION = 3;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans caractères ambigus
export const CODE_LENGTH = 6;

const randomText = (n, alphabet) => Array.from(
  crypto.getRandomValues(new Uint32Array(n)), (v) => alphabet[v % alphabet.length],
).join('');

export const newCode = () => randomText(CODE_LENGTH, ALPHABET);
export const newToken = () => randomText(20, ALPHABET);
export const newSalt = () => randomText(24, ALPHABET);

/** Nettoie un code saisi à la main ; null s'il est invalide. */
export function readCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export const joinLink = (code) => `${location.origin}${location.pathname}#j=${code}`;
/** Vrai si un autre appareil ne peut pas jouer depuis cette adresse (test sur PC). */
export const isLocalOnly = () => !window.isSecureContext || /^(localhost|127\.|\[::1\])/.test(location.hostname);
export const codeFromLink = () => readCode(new URLSearchParams(location.hash.slice(1)).get('j'));

/** Empreinte d'une mine : elle l'engage sans la dévoiler. */
export async function commitTo(layout, salt) {
  const text = salt + Object.keys(layout).sort().map((id) => `${id}:${layout[id].o},${layout[id].x},${layout[id].y}`).join(';');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
