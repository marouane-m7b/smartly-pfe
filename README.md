# Smartly PFE

Application de gestion des contacts et des notes de frais.

## Lancement local

Utiliser Node.js 24 et npm.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1 --port 3210
```

Après avoir initialisé MongoDB, ouvrir [la page de connexion](http://127.0.0.1:3210/connexion).
Dans la liste des contacts, sélectionner **Ajouter un contact** ou **Modifier** pour ouvrir le formulaire correspondant.
Les filtres de la liste peuvent être combinés. La date de création correspond à la journée en UTC et la liste affiche dix contacts par page.
La barre de navigation permet à un salarié de passer de **Contacts** à **Mes notes de frais** et de se déconnecter depuis les deux sections. Dans le formulaire de brouillon, saisir le montant en dirhams avec une virgule ou un point comme séparateur décimal.
Cliquer sur **Soumettre** dans la liste des brouillons pour transmettre une note. Elle apparaît ensuite dans **Notes à traiter** pour le dirigeant de l’entreprise.
Le dirigeant peut examiner la note, l’approuver ou la refuser en indiquant un motif. Si le salarié a modifié la note depuis son ouverture, la page demande au dirigeant de relire les données à jour. Une note refusée redevient un brouillon lorsque le salarié la corrige.
Le comptable ouvre **Notes à comptabiliser**, choisit l’entreprise et clique sur **Comptabiliser** pour enregistrer une note approuvée.
Chaque note reçoit à sa création une référence telle que `NDF-0001`, propre à son entreprise. Relancer le script d’initialisation après la mise à jour pour attribuer une référence aux notes existantes.
La liste des notes se filtre par statut, catégorie et intervalle de dates (UTC) et affiche vingt notes par page. Le dirigeant et le comptable peuvent ouvrir le **Tableau de bord** de l’entreprise active. Les totaux sont groupés par mois de la note et par catégorie et incluent les notes approuvées déjà comptabilisées.

## MongoDB en local

Avec Docker Desktop démarré, préparer la configuration dans Git Bash.

```sh
test -f .env.local || cp .env.example .env.local
docker compose up -d --wait mongo
```

Choisir un mot de passe de démo d'au moins 12 caractères dans `DEMO_PASSWORD`
dans `.env.local`, puis initialiser les données.

```sh
node --env-file=.env.local scripts/seed.mjs
```

La configuration Compose est réservée au développement local. Elle publie MongoDB
uniquement sur `127.0.0.1` et le script utilise des données fictives.

## Comptes de démonstration

Les cinq comptes utilisent la valeur locale de `DEMO_PASSWORD`.

| Rôle | Adresse e-mail | Entreprise |
| --- | --- | --- |
| Dirigeant | `dirigeant-a@example.test` | A |
| Salarié | `salarie-a@example.test` | A |
| Dirigeant | `dirigeant-b@example.test` | B |
| Salarié | `salarie-b@example.test` | B |
| Comptable | `comptable@example.test` | A et B |

## Vérification

Une fois le serveur de développement lancé et les données initialisées,
exécuter les tests dans un autre terminal.

```sh
node --env-file=.env.local --test "tests/*.test.mjs"
```

Exécuter `npm run build` pour vérifier la compilation de production.
