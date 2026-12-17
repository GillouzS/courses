# Courses : liste de courses pour iPhone et iPad

Web app installable (écran d'accueil), hors connexion, données stockées uniquement sur l'appareil.

## Contenu
- `index.html` : page et styles
- `app.js` : fonctionnement de l'app
- `catalog.js` : catalogue intégré (326 produits courants, classés par rayon)
- `sw.js` : fonctionnement hors connexion
- `manifest.webmanifest`, `icon-*.png` : installation sur l'écran d'accueil

## Mise en ligne (GitHub Pages, gratuit)
1. Créez un dépôt public sur github.com (ex. `courses`).
2. Déposez tous les fichiers de ce dossier à la racine du dépôt (« Add file › Upload files »).
3. Settings › Pages › Source : « Deploy from a branch », branche `main`, dossier `/ (root)`.
4. Après 1 à 2 minutes, l'app est disponible à l'adresse `https://<votre-identifiant>.github.io/courses/`.

## Installation sur iPhone / iPad
Ouvrir l'adresse dans **Safari** › bouton Partager › « Sur l'écran d'accueil ».

## Mise à jour de l'app
Après modification des fichiers, incrémenter `VERSION` dans `sw.js` (ex. `courses-v2`) : les appareils prendront la nouvelle version à la réouverture suivante, avec du réseau.

## Format d'échange
Fichier `.courses.json` : `{format:"courses", v:1, kind:"list"|"backup", …}`. Les photos y sont incluses (JPEG compressé, 1280 px max.).
