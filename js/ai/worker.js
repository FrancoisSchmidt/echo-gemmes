import { Brain } from './solver.js';

// Garde un cerveau par partie ; tout est recalculable depuis le journal.
let brain = null;
let key = null;

self.onmessage = ({ data }) => {
  const { id, game, ids, level, facts, mustSolve } = data;
  try {
    if (key !== game || brain.known > facts.length) {
      brain = new Brain(ids, level);
      key = game;
    }
    self.postMessage({ id, q: brain.decide(facts, mustSolve) });
  } catch (e) {
    brain = null;
    key = null;
    self.postMessage({ id, error: String(e) });
  }
};
