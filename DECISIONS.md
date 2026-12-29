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
