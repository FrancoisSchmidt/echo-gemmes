import { RED, BLUE, YELLOW, WHITE, CLEAR, BLACK } from './pieces.js';

// Teinte de l'onde selon l'ensemble des couleurs touchées.
export const WAVE = {
  0: { name: 'incolore', hex: '#b9d3cb' },
  [RED]: { name: 'rouge', hex: '#e5484d' },
  [BLUE]: { name: 'bleu', hex: '#3b78e7' },
  [YELLOW]: { name: 'jaune', hex: '#f4c62f' },
  [WHITE]: { name: 'blanc', hex: '#ffffff' },
  [RED | BLUE]: { name: 'violet', hex: '#8a3fc4' },
  [BLUE | YELLOW]: { name: 'vert', hex: '#2f9e4f' },
  [RED | YELLOW]: { name: 'orange', hex: '#f07f1f' },
  [RED | WHITE]: { name: 'rose', hex: '#ff9fc0' },
  [BLUE | WHITE]: { name: 'bleu clair', hex: '#8fd0ff' },
  [YELLOW | WHITE]: { name: 'jaune clair', hex: '#fbeea0' },
  [RED | BLUE | YELLOW]: { name: 'noir', hex: '#15130f' },
  [RED | BLUE | WHITE]: { name: 'violet clair', hex: '#cba6f2' },
  [BLUE | YELLOW | WHITE]: { name: 'vert clair', hex: '#a5e6a0' },
  [RED | YELLOW | WHITE]: { name: 'orange clair', hex: '#ffc48a' },
  [RED | BLUE | YELLOW | WHITE]: { name: 'gris', hex: '#8b8f8d' },
};

// Réponse à « qu'y a-t-il dans cette case ? »
export const GEM_COLOR = {
  [RED]: { name: 'gemme rouge', hex: '#e5484d' },
  [BLUE]: { name: 'gemme bleue', hex: '#3b78e7' },
  [YELLOW]: { name: 'gemme jaune', hex: '#f4c62f' },
  [WHITE]: { name: 'gemme blanche', hex: '#ffffff' },
  [CLEAR]: { name: 'gemme transparente', hex: '#b9d3cb' },
  [BLACK]: { name: 'signal absorbé', hex: '#15130f' },
};

/** Texte lisible (clair ou foncé) sur un fond donné. */
export function inkOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 140 ? '#10201c' : '#ffffff';
}
