/** Saisie d'un nombre entier entre `min` et `max` ; null si on renonce. */
export function askNumber(title, text, { value, min, max }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form novalidate><h2></h2><p></p><input class="number" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${value}"><p class="warn" role="alert"></p>
      <div class="row"><button type="button" class="ghost">Annuler</button><button class="main">Valider</button></div></form>`;
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    const input = d.querySelector('input');
    input.setAttribute('aria-label', title);
    const done = (v) => { d.close(); d.remove(); resolve(v); };
    d.querySelector('.ghost').onclick = () => done(null);
    d.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const n = Number(input.value);
      if (input.value !== '' && Number.isInteger(n) && n >= min && n <= max) done(n);
      else { d.querySelector('.warn').textContent = `Entrez un nombre entier entre ${min} et ${max}.`; input.select(); }
    };
    d.oncancel = () => done(null);
    document.body.append(d);
    d.showModal();
    input.select();
  });
}

/** Question oui / non dans une fenêtre du jeu. */
export function ask(title, text, yes, no = 'Annuler') {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.innerHTML = '<h2></h2><p></p><div class="row"><button type="button" class="ghost"></button><button type="button" class="main"></button></div>';
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    const [cancel, ok] = d.querySelectorAll('button');
    cancel.textContent = no;
    ok.textContent = yes;
    const done = (v) => { d.close(); d.remove(); resolve(v); };
    cancel.onclick = () => done(false);
    ok.onclick = () => done(true);
    d.oncancel = () => done(false);
    document.body.append(d);
    d.showModal();
  });
}
