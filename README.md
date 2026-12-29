# FollowSports

PWA iPhone de suivi du poids et du sport. Aucune dépendance ni compilation : ce sont des fichiers statiques.

- Lancer en local : `python -m http.server 5173`, puis ouvrir http://localhost:5173
- Mettre en ligne : relier ce dépôt à un projet Vercel (préréglage « Other », aucune commande de build).
- Tester : `npm test`
- Installer : ouvrir l'URL dans Safari sur l'iPhone, puis Partager > « Sur l'écran d'accueil ».
- Publier une mise à jour : changer `VERSION` dans `sw.js`, sinon l'iPhone garde l'ancienne version en cache.
- Régénérer les icônes : `node tools/make-icons.mjs`

Le service worker est désactivé sur localhost, sauf avec `?sw=1`.
Les données restent dans l'IndexedDB de l'appareil.

## Garmin

`api/garmin.js` lit les activités avec l'API personnelle Garmin et les transmet à l'app sans les stocker. Dans Vercel > Settings > Environment Variables :

- `GARMIN_PERSONAL_API_KEY` : clé créée sur https://connect.garmin.com/app/settings/personalApiToken
- `APP_CODE` : code de 12 caractères ou plus, à saisir dans l'app (Réglages > Montre Garmin)

Ne jamais écrire ces valeurs dans le dépôt. Redéployer après chaque changement.

## Calories

Le calcul et le tableau par sport sont dans [docs/CALORIES.md](docs/CALORIES.md).
