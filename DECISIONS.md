# Décisions techniques

## Isolation des contacts par entreprise

J’ai choisi de déterminer l’entreprise active à partir de la session et de vérifier l’appartenance de l’utilisateur côté serveur. Une autre approche serait de passer l’entreprise dans l’URL et de vérifier l’appartenance avant chaque lecture. La session permet de garder une URL commune pour la liste des contacts. Le contrôle centralisé pourra servir dans les modules suivants. Les tests vérifient qu’un salarié voit uniquement les contacts de son entreprise et que sa tentative de changer d’entreprise est refusée.

## Rôle attribué par entreprise

J’ai associé le rôle à chaque appartenance à une entreprise. Un rôle global aurait été plus simple à stocker, mais j’aurais quand même dû gérer séparément la liste des entreprises accessibles au comptable. Avec les appartenances, je peux vérifier ensemble l’entreprise et le rôle. Le test du comptable confirme qu’il peut passer de A à B dans la même session.

## Session stockée dans MongoDB

J’ai stocké la session dans MongoDB sous l’empreinte SHA-256 de son jeton. Le navigateur reçoit le jeton dans un cookie `HttpOnly`. J’aurais aussi pu utiliser un jeton autonome avec une date d’expiration. Le stockage côté serveur ajoute une lecture en base et me permet d’invalider la session immédiatement à la déconnexion. Un test confirme que l’ancien cookie ne donne plus accès à la page après la déconnexion.

## Unicité de l’e-mail par entreprise

L’e-mail est facultatif. Lors d’un essai avec l’index unique initial, MongoDB a accepté un premier contact sans e-mail, puis a refusé le second dans la même entreprise avec l’erreur `E11000`. Pour l’index, les deux documents sans e-mail avaient la même clé `(entreprise-a, null)`.

```js
await contacts.createIndex({ organizationId: 1, email: 1 }, { unique: true })
```

J’ai choisi un index unique partiel sur les mêmes champs. Le formulaire omet le champ `email` s’il est vide. Le filtre de l’index inclut uniquement les contacts dont l’e-mail est une chaîne. Pour ces contacts, l’unicité porte sur le couple entreprise et e-mail.

```js
await contacts.createIndex(
  { organizationId: 1, email: 1 },
  {
    name: 'unique_contact_email_per_organization',
    unique: true,
    partialFilterExpression: { email: { $type: 'string' } },
  },
)
```

Un index global sur l’e-mail empêcherait deux entreprises d’enregistrer la même adresse. Une vérification dans l’application avant l’insertion laisserait deux requêtes simultanées passer la vérification. L’index confie la vérification à MongoDB au moment de l’écriture. Le script de données installe le nouvel index avant de supprimer l’ancien. [Code de la migration](lib/contact-indexes.mjs)

Le test HTTP confirme que deux contacts sans e-mail peuvent être créés dans la même entreprise, qu’un doublon avec e-mail y est refusé même si sa casse change, et que la même adresse est acceptée dans une autre entreprise. [Test de création](tests/contacts-page.test.mjs)

## Validation d’une note de frais modifiée pendant l’examen

Le salarié peut corriger une note soumise pendant que le dirigeant l’examine. Si le dirigeant laisse la page ouverte, le montant peut changer avant qu’il clique sur **Approuver**. Une approche aurait été de verrouiller la note à l’ouverture de la page. Il aurait alors fallu gérer l’expiration du verrou si le dirigeant partait sans prendre de décision.

J’ai choisi un contrôle de concurrence optimiste pour laisser le salarié corriger la note pendant l’examen. Chaque modification incrémente `revision`. Le formulaire du dirigeant transmet la révision affichée, et MongoDB vérifie l’entreprise, le statut `soumise` et cette révision dans la même opération atomique qui enregistre la décision. Si la révision a changé, le dirigeant revoit les données à jour avant de décider. [Code de la validation](lib/expenses.ts#L172)

Le test HTTP ouvre une note à 10,00 MAD, la modifie à 19,99 MAD avec le compte salarié, puis tente de l’approuver depuis le premier formulaire. La note reste soumise. Le test relit le nouveau montant et confirme que la décision est acceptée après cette nouvelle lecture. [Test de concurrence](tests/expenses-page.test.mjs#L247)

## Attribution des références de notes de frais

J’ai choisi un compteur par entreprise. MongoDB l’incrémente avec `$inc` et renvoie le numéro réservé dans la même opération atomique. Lire le dernier numéro puis calculer le suivant pourrait donner la même référence à deux créations simultanées. Un index unique sur `(organizationId, reference)` protège aussi l’écriture.

Si l’insertion échoue après la réservation, la séquence peut avoir un trou. J’ai accepté ce compromis pour garantir l’unicité sans transaction entre le compteur et la note. Le test HTTP a créé 50 notes en parallèle dans une entreprise et vérifié leurs 50 références distinctes. Une seconde entreprise a obtenu sa propre référence `NDF-0001`. [Code de l’attribution](lib/expense-references.mjs) · [Tests](tests/expenses-page.test.mjs)

## Lecture des noms contenant une virgule

J’ai comparé un découpage avec `split(',')` et un parseur sur la ligne `"Tazi, Nadia"` du fichier fourni. Le découpage a donné six champs au lieu de cinq et a séparé le nom en deux valeurs. J’ai choisi `csv-parse` pour gérer les champs entre guillemets. Le test d’import vérifie que le nom complet `Tazi, Nadia` est enregistré dans un seul champ. [Code](lib/contact-csv.ts#L26) · [Test](tests/contact-csv.test.mjs#L68)

## Réimportation des contacts sans e-mail

Pour un contact avec e-mail, je m’appuie sur l’index unique par entreprise. Pour les contacts sans e-mail, j’ai choisi de calculer une empreinte à partir du nom, du téléphone, de la source et de l’événement après nettoyage. Cette règle permet d’importer des contacts différents sans e-mail et d’ignorer une ligne identique lors d’un nouvel import.

Une recherche avant l’insertion laisserait deux imports simultanés conclure que la ligne est absente. J’ai donc utilisé un index unique sur l’entreprise et l’empreinte. Le test lance deux imports en parallèle et confirme que chacun des deux contacts sans e-mail est enregistré une seule fois. [Code](lib/contact-csv.ts#L89) · [Test](tests/contact-csv.test.mjs#L108)

## Changement d’entreprise entre deux onglets

Lors des dernières vérifications avant le rendu, j’ai découvert un cas que mes premiers tests ne couvraient pas. Le comptable ouvrait le formulaire de création d’un contact pour l’entreprise A, puis passait à B dans un autre onglet. Comme les deux onglets partageaient la même session, le contact était enregistré chez B. J’ai retrouvé le même problème avec l’import CSV.

J’aurais pu conserver l’entreprise de départ et y enregistrer les données automatiquement. Mais après un changement d’entreprise, je ne peux pas savoir laquelle le comptable vise. J’ai donc choisi de lui demander de vérifier son choix. Le formulaire transmet l’identifiant de l’entreprise affichée à son ouverture. Le serveur le compare à celui de la session et refuse l’opération avant toute écriture si l’identifiant manque ou diffère (`409 Conflict`). Seule la session vérifiée détermine l’entreprise où les données sont enregistrées.

Les [deux tests de régression](tests/contacts-page.test.mjs) reproduisent le changement d’onglet pour la création et l’import. Ils vérifient qu’aucun contact n’est créé dans les deux entreprises après le refus et que l’envoi réussit avec l’entreprise active.
