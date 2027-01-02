# Écho-Gemmes

Jeu de déduction pour téléphone, contre l'IA, à deux, ou de 2 à 5 joueurs sur une grille commune. Chacun cache ses gemmes dans une mine ; on envoie des ondes, on lit leur point de sortie et leur couleur, et on reconstitue la mine adverse.

C'est une page web sans compilation ni serveur : HTML, CSS et JavaScript.

## Mettre en ligne sur GitHub Pages

1. Créez un dépôt sur GitHub et poussez-y ce dossier.
2. Sur GitHub, ouvrez **Settings › Pages**.
3. Dans **Build and deployment**, choisissez **Deploy from a branch**, puis votre branche et le dossier **/ (root)**.
4. Après une minute environ, le jeu est à l'adresse `https://<compte>.github.io/<depot>/`.

## Installer sur le téléphone

- **Android (Chrome)** : menu ⋮ › Ajouter à l'écran d'accueil.
- **iPhone (Safari)** : bouton Partager › Sur l'écran d'accueil.

Une fois installé, le mode contre l'IA fonctionne hors ligne.

## Jouer à deux

Un joueur touche **Inviter un joueur**. L'autre scanne le QR code avec son appareil photo, ouvre le lien reçu (bouton **Partager**) ou tape le code à six caractères.

L'écran reste allumé pendant la partie. À plusieurs téléphones, une vibration (Android), un petit son et le titre de l'onglet signalent votre tour ; le haut-parleur en haut de l'écran coupe le son.

Les téléphones communiquent directement (WebRTC), mis en relation par le service public gratuit de [PeerJS](https://peerjs.com). Si le réseau bloque cette liaison, le jeu passe au bout de quelques secondes par un relais public gratuit (MQTT : EMQX, puis HiveMQ). Les messages y sont chiffrés avec une clé tirée du code de la partie.

## Jouer à deux sur le même téléphone

**Jouer à tour de rôle** ne demande aucune connexion. Chacun cache ses gemmes, puis on se passe le téléphone ; un écran neutre s'affiche entre deux joueurs, et aussi quand on reprend une partie. À la fin, un bouton fait passer d'un joueur à l'autre : on voit ses notes à côté de la mine qu'il cherchait, et le nombre de gemmes bien placées.

## Grille commune, 2 à 5 joueurs

Un joueur touche **Ouvrir un salon**, les autres le rejoignent de la même façon, puis il lance la partie. Le jeu tire une mine au hasard et tous la cherchent, chacun son tour.

L'hôte choisit le mode dans le salon :

- **Normal** : chacun ne voit que ses propres réponses et propose une solution à son tour.
- **Blitz** : toutes les réponses sont communes et chacun peut proposer une solution à tout moment.

Il choisit aussi le nombre de vies (1, 2, 3 ou 5 ; 2 par défaut) : une proposition fausse en coûte une, et sans vie on est éliminé. À la fin, les propositions de chacun s'affichent, et toucher un nom montre ses notes, avec le nombre de gemmes bien placées. Sur un téléphone couché, un bouton passe des notes aux propositions.

Le téléphone de l'hôte garde la mine et arbitre : si l'hôte quitte, la partie s'arrête. S'il est seulement coupé, elle reprend à son retour.

## Temps par coup

Chaque coup est limité à 30 secondes ; le tour passe ensuite au joueur suivant. Le réglage se fait en préparant la partie (1v1 ou salon) : sans limite, 15 s, 30 s, 1 min, ou une durée au choix de 5 secondes à 10 minutes. Contre l'IA, le temps n'est pas compté. Sur un seul téléphone, il s'arrête quand on quitte la page. Un son prévient quand il reste 10 secondes. En 1v1, le dernier tour (après une proposition exacte de l'adversaire) dure deux fois le temps d'un coup.

## Lancer en local

```
python -m http.server 8123
```

Puis ouvrez `http://localhost:8123`. Cette adresse ne marche que sur ce PC : pour jouer avec un téléphone, ouvrez la version en ligne sur les deux appareils. Les tests des règles sont dans `http://localhost:8123/tests/`.

## Organisation

| Dossier | Contenu |
|---|---|
| `js/engine` | règles : gemmes, placement, ondes, couleurs, tours |
| `js/ai` | adversaire artificiel, qui ne voit que les réponses à ses questions |
| `js/net` | liaison entre deux téléphones |
| `js/ui` | écrans |
| `vendor` | PeerJS 1.5.5 et qrcode-generator 2.0.4 (licence MIT) |

Après une modification des fichiers listés dans `sw.js`, changez le numéro de `CACHE` pour nettoyer les anciennes copies.

Projet personnel aux graphismes et aux textes originaux, inspiré des jeux de société de déduction. Il n'est affilié à aucun éditeur.
