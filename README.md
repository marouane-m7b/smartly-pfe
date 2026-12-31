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
**Importer un CSV** accepte un fichier UTF-8 séparé par des virgules (256 Kio et 2 000 contacts au maximum). Le bilan indique le résultat et le motif de chaque ligne. Le fichier [d’exemple du sujet](tests/fixtures/contacts-imparfaits.csv) donne 3 créations, 2 lignes ignorées et 5 rejetées dans une entreprise sans contacts correspondants. Un second import donne 0 création, 5 lignes ignorées et 5 rejetées. Relancer le script d’initialisation après la mise à jour pour créer l’index de l’import.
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

## Mesure des performances sur 50 000 notes

Lancer MongoDB, compiler l’application, puis exécuter le script de mesure.

```sh
npm run build
node --env-file=.env.local scripts/benchmark-expenses.mjs
```

Le script génère 25 000 notes fictives dans chacune de deux entreprises, démarre Next.js en production sur une adresse locale et mesure les réponses HTTP complètes après connexion. Il effectue une requête de préchauffage, puis cinq mesures par page et par phase, avant et après les deux index. La base temporaire est supprimée à la fin. Le script vérifie aussi que les résultats et les totaux au centime sont identiques avant et après indexation.

Mesure sur Windows, AMD Ryzen 7 5700X, 31,9 Gio de RAM, Node.js 24.20.0 et MongoDB 8.0.40 sous Docker. Pour la liste du dirigeant de l’entreprise A, le filtre `Approuvée` + `Transport` + juillet 2026 a trouvé 84 notes, dont 20 affichées. Le tableau de bord regroupait 15 000 notes approuvées ou comptabilisées de l’entreprise A.

| Page | Avant, médiane / maximum (ms) | Après, médiane / maximum (ms) |
| --- | ---: | ---: |
| Liste filtrée | 58,3 / 61,2 | 14,6 / 15,7 |
| Tableau de bord | 62,3 / 63,3 | 47,4 / 48,2 |

### Plans MongoDB avec `explain("executionStats")`

| Requête | Plan avant → après | Documents examinés avant → après | Clés examinées avant → après | Temps MongoDB avant → après (ms) |
| --- | --- | ---: | ---: | ---: |
| Liste filtrée | `COLLSCAN + SORT` → `IXSCAN + FETCH + LIMIT` | 50 000 → 20 | 0 → 20 | 16 → 2 |
| Nombre de résultats | `COLLSCAN + GROUP` → `COUNT_SCAN + GROUP` | 50 000 → 0 | 0 → 84 | 12 → 1 |
| Tableau de bord | `COLLSCAN + PROJECTION_SIMPLE` → `IXSCAN + PROJECTION_COVERED` | 50 000 → 0 | 0 → 15 002 | 36 → 25 |

L’index de la liste commence par l’entreprise, le statut et la catégorie, puis suit l’ordre de tri par date et identifiant. L’index du tableau de bord contient les champs lus pour le filtre, le regroupement et l’addition. MongoDB peut ainsi lire les clés de l’index sans ouvrir les documents. Les deux maxima HTTP observés après indexation sont inférieurs à 500 ms.

## Périmètre et limites

La configuration fournie cible une exécution locale avec Docker Compose et des comptes de démonstration. Un déploiement en production demanderait une configuration MongoDB dédiée et la mise en place de comptes réels. La séquence des références peut comporter un trou si l’enregistrement d’une note échoue après la réservation de son numéro.

## Utilisation des assistants IA

Après avoir compris les exigences du sujet, j’ai découpé le projet en étapes et confié l’écriture du code à Codex. Pour chaque étape, je précisais ce que je voulais obtenir, par exemple une barre de navigation, un formulaire ou la connexion à MongoDB. Je relisais d’abord le code pour comprendre comment la fonctionnalité s’intégrait à l’architecture du projet et poursuivre le développement dans la même structure. Je testais ensuite la fonctionnalité dans l’interface graphique.

Comme j’ai encore peu d’expérience avec les tests automatisés, j’ai demandé à Codex d’écrire les tests pour les scénarios que je voulais vérifier. Je les lançais et examinais les résultats. Lorsqu’un test échouait ou qu’un scénario manquait, j’indiquais à Codex le cas à revoir, puis je relançais les tests.

Pour le `README.md`, j’ai indiqué à Codex les informations à inclure, en commençant par les étapes de lancement de l’application. Pour `DECISIONS.md`, j’ai choisi les solutions retenues et expliqué mes raisons à Codex, qui les a mises par écrit. J’ai également utilisé Codex pour reformuler les textes en français, y compris cette section.

Pour `REVUE.md`, j’ai lu le code fourni et expliqué à Codex les problèmes que j’avais repérés. Codex a reformulé mes observations et rédigé le fichier. Dans chaque route, les constats sont présentés du plus grave au moins grave. J’ai classé les problèmes de gravité critique ou élevée. Codex a classé les autres.

| Route | Point de la revue | Aide reçue |
| --- | --- | --- |
| `PATCH` | Approbation d’une note modifiée pendant l’examen | J’ai décrit le cas d’un salarié qui modifie le montant alors que le dirigeant a déjà ouvert la note. Codex m’a expliqué comment comparer la révision attendue dans la même écriture MongoDB et reproduire ce scénario dans un test. |
| `GET` | Documents renvoyés avec tous leurs champs | Codex m’a signalé ce point et m’a expliqué que `.select()` permet de choisir les champs de chaque note affichée. |
| `GET` | Statuts pris en compte dans le total | Après un indice de Codex, j’ai repéré que le calcul devait filtrer les notes par statut. Codex m’a précisé que le total demandé porte sur les notes approuvées, y compris celles qui ont ensuite été comptabilisées. |
