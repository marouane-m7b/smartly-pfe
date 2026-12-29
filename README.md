# Smartly PFE

Application de gestion des contacts et des notes de frais.

## Lancement local

```sh
npm ci
npm run dev -- --hostname 127.0.0.1 --port 3210
```

Ouvrir [la liste des contacts](http://127.0.0.1:3210/contacts).

## Vérification

Avec le serveur de développement lancé, exécuter dans un autre terminal :

```sh
node --test tests/contacts-page.test.mjs
```

Exécuter `npm run build` pour vérifier la compilation de production.
