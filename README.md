# Smartly PFE

Application de gestion des contacts et des notes de frais.

## Lancement local

Utiliser Node.js 24 et npm.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1 --port 3210
```

Ouvrir [la liste des contacts](http://127.0.0.1:3210/contacts).

## MongoDB en local

Avec Docker Desktop démarré, exécuter dans Git Bash :

```sh
test -f .env.local || cp .env.example .env.local
docker compose up -d --wait mongo
node --env-file=.env.local scripts/seed.mjs
```

La configuration Compose est réservée au développement local. Elle publie MongoDB
uniquement sur `127.0.0.1` et le script utilise des données fictives.
La page `/contacts` affiche sa propre liste de démonstration jusqu’au raccordement à la session.

## Vérification

Avec le serveur de développement lancé, exécuter dans un autre terminal :

```sh
node --test tests/contacts-page.test.mjs
```

Avec MongoDB démarré, vérifier la lecture des contacts par entreprise :

```sh
node --env-file=.env.local --test tests/contacts-store.test.mjs
```

Exécuter `npm run build` pour vérifier la compilation de production.
