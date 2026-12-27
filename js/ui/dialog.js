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
