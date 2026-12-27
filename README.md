# Écho-Gemmes

Jeu de déduction pour téléphone, contre l'IA ou à deux. Chacun cache ses gemmes dans une mine ; on envoie des ondes, on lit leur point de sortie et leur couleur, et on reconstitue la mine adverse.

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

Un joueur touche **Inviter un joueur**. L'autre scanne le QR code avec son appareil photo, ouvre le lien reçu ou tape le code à six caractères.

Les téléphones communiquent directement (WebRTC). Le service public gratuit de [PeerJS](https://peerjs.com) sert à les mettre en relation : s'il est indisponible, le jeu en ligne l'est aussi. Certains réseaux mobiles ou d'entreprise bloquent ces liaisons ; dans ce cas, essayez le même Wi-Fi.

## Lancer en local

```
python -m http.server 8123
```

Puis ouvrez `http://localhost:8123`. Les tests des règles sont dans `http://localhost:8123/tests/`.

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
