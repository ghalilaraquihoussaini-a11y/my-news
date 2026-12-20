# My news

Mon fil d'actualité perso, façon Discover, installable sur Android.

- `index.html` : l'appli (fil de cartes, onglets par sujet, tirer pour actualiser, réglages)
- `topics.json` : mes sujets (modifiables depuis l'appli ⚙️)
- `scripts/fetch-news.mjs` : le robot qui récupère les news (Bing News + Google News)
- `.github/workflows/update-news.yml` : lance le robot toutes les 15 min et publie `news.json` sur la branche `data`

## Mise en place (une seule fois)

1. Dépôt **public** `my-news` sur GitHub contenant ces fichiers (branche `main`).
2. **Settings → Pages** : Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. **Actions** → « Mise à jour des news » → **Run workflow** (premier remplissage).
4. Sur le téléphone, ouvrir `https://<pseudo>.github.io/my-news/` dans Chrome → **Installer l'application**.
5. (Pour modifier les sujets depuis l'appli) créer une clé *Fine-grained token* limitée au dépôt `my-news`,
   permission **Contents : Read and write**, puis la coller dans ⚙️ → Connexion GitHub.

Si GitHub met en pause le robot après une longue période sans activité, aller dans **Actions** et cliquer sur **Enable workflow**.
