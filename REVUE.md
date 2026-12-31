# Revue du code fourni

Les deux routes accèdent aux mêmes notes de frais. Le serveur doit vérifier la session, l’entreprise et le rôle avant de lire ou de modifier une note.

## Route `PATCH`

### Critique — Modification d’une note hors du périmètre autorisé

J’ai remarqué que `findById(id)` et `updateOne({ _id: id }, body)` sélectionnent la note par son seul identifiant. La condition sur le rôle bloque seulement la tentative d’un salarié de passer une note à `approved`. Un salarié peut ainsi modifier la note non approuvée d’un collègue, et un dirigeant peut intervenir sur une note d’une autre entreprise.

Je déduirais l’entreprise et le rôle de la session vérifiée. Pour une correction, je limiterais la mise à jour aux notes du salarié dans son entreprise. Pour une approbation ou un refus, je vérifierais le rôle de dirigeant dans l’entreprise de la note. Je placerais ces contraintes dans le filtre de mise à jour et vérifierais que l’action est autorisée dans l’état courant.

### Élevée — Champs du corps transmis directement à MongoDB

J’ai constaté que le contenu de `req.json()` est transmis en entier à `updateOne`. Le client peut demander la modification de champs qui dépassent les droits de son rôle, comme le propriétaire, l’entreprise ou le statut.

Je définirais les champs et les valeurs autorisés pour chaque action. Je construirais ensuite un `$set` à partir des seules données validées. Le serveur fixerait lui-même les états issus d’une décision.

### Élevée — Note approuvée renvoyée sans contrôle d’accès

La branche `expense.status === "approved"` renvoie le document complet avant de vérifier les droits de lecture. Une note approuvée peut donc être divulguée à une personne qui ne fait pas partie de l’entreprise ou qui ne peut pas consulter cette note.

Je vérifierais l’entreprise et les droits avant toute réponse contenant la note. Si l’action est bloquée par son état, je renverrais `409 Conflict`. Pour une note hors du périmètre autorisé, je renverrais `404 Not Found`.

### Élevée — État ou montant modifié pendant la décision

La lecture de l’état et l’écriture sont séparées. Un salarié peut modifier le montant après que le dirigeant a ouvert la note. Une approbation fondée sur cet ancien affichage validerait alors un montant que le dirigeant n’a pas vu. Une écriture concurrente peut aussi changer l’état entre la vérification et la mise à jour.

Je transmettrais la révision affichée dans le formulaire. Chaque correction incrémenterait cette révision. Après validation du formulaire et des droits du dirigeant, l’approbation vérifierait l’entreprise, l’état et la révision dans l’opération qui écrit la décision. Si la note est toujours accessible et que le filtre ne correspond plus, je renverrais `409 Conflict` et ferais recharger la note pour une nouvelle décision. [Atomicité d’une écriture MongoDB](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

```ts
const result = await Expense.updateOne(
  { _id: id, organizationId, status: "submitted", revision: revisionAffichee },
  { $set: { status: "approved" }, $inc: { revision: 1 } },
);
```

### Moyenne — Session absente

`PATCH` utilise `session.role` sans vérifier que `getSession()` a renvoyé une session. Si elle est absente, l’accès au rôle déclenche une erreur. La recherche de la note a déjà été lancée à ce stade.

Je vérifierais la présence de la session juste après `getSession()` et renverrais `401 Unauthorized` avant de consulter ou de modifier une note.

### Moyenne — Réponse de succès avant le résultat de l’écriture

J’ai remarqué que le code renvoie `{ ok: true }` sans attendre `updateOne`. Le client peut recevoir une confirmation alors qu’aucune note n’a été modifiée.

J’attendrais le résultat avec `await` et vérifierais `matchedCount`. La réponse distinguerait la sauvegarde confirmée, la note inaccessible, le conflit d’état ou de révision et l’erreur de base de données.

### Moyenne — Note introuvable

`findById` peut ne trouver aucun document. Le code lit ensuite `expense.status`, ce qui déclenche une erreur lorsque la note est absente.

Je vérifierais le résultat d’une recherche limitée au périmètre autorisé. Si elle ne trouve rien, je renverrais `404 Not Found` avant de lire le statut.

### Faible — Identifiant ou JSON mal formé

Le code utilise directement l’identifiant et suppose que `req.json()` réussit. Une valeur au mauvais format peut faire échouer la recherche ou la lecture de la requête.

Je validerais le format de l’identifiant avant d’interroger MongoDB. Je traiterais aussi l’échec de lecture du JSON. Une requête mal formée recevrait `400 Bad Request`.

### Faible — Code HTTP de refus incorrect

Le bloc qui interdit l’approbation à un salarié renvoie HTTP `200`. Le client reçoit donc un succès au niveau HTTP pour une action refusée.

Je renverrais `403 Forbidden` lorsqu’une session valide n’autorise pas l’action. Je réserverais `401 Unauthorized` à une session absente ou invalide. [HTTP 403](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/403)

## Route `GET`

### Critique — Entreprise choisie par le client

`organizationId` est repris directement depuis l’URL. La session sert seulement à vérifier que l’utilisateur est connecté. La requête peut donc retourner les notes et le total d’une entreprise à laquelle il n’appartient pas.

Je résoudrais l’entreprise active côté serveur en vérifiant l’appartenance de l’utilisateur. Le même filtre d’entreprise s’appliquerait à la liste et au calcul du total.

### Élevée — Liste sans contrôle du rôle ni du propriétaire

La requête récupère toutes les notes de l’entreprise sélectionnée. Un salarié peut donc lire les notes de ses collègues dans sa propre entreprise.

J’ajouterais le propriétaire pour un salarié et appliquerais aux autres rôles le périmètre autorisé. Par exemple, la file de traitement du dirigeant afficherait les notes soumises et celle du comptable les notes approuvées de l’entreprise active. Une fois la session et le rôle salarié vérifiés, la requête pourrait prendre cette forme.

```ts
const expenses = await Expense.find({
  organizationId: session.membership.organizationId,
  ownerId: session.userId,
})
  .select("date amountInCents category status description")
  .sort({ date: -1, _id: -1 })
  .limit(20);
```

### Élevée — Expression régulière fournie par le client

`new RegExp(params.get("q") ?? "")` interprète la saisie comme une expression régulière. Une expression invalide déclenche une erreur. Une expression coûteuse peut occuper inutilement le serveur ou la base.

Je traiterais la recherche comme du texte, limiterais sa longueur et échapperais les caractères spéciaux avant de construire la requête. J’omettrais le filtre de description si la recherche est vide.

### Moyenne — Liste sans pagination

`Expense.find` charge toutes les notes qui correspondent au filtre et les renvoie dans la même réponse. Le volume de données en mémoire et le temps de réponse augmentent avec le nombre de notes.

J’appliquerais un tri stable et une taille de page maximale côté serveur. Si le total porte sur tous les résultats, une agrégation séparée utiliserait les mêmes contraintes d’accès et les mêmes filtres métier.

### Moyenne — Documents renvoyés sans sélection de champs

La réponse renvoie les documents complets. Elle peut donc transmettre des champs internes dont l’interface n’a pas besoin.

J’utiliserais une projection avec `.select()` pour limiter chaque note aux champs nécessaires à la liste, par exemple la date, le montant, la catégorie et le statut.

### Moyenne — Total calculé en mémoire et sans règle métier explicite

Le `reduce` additionne les montants de toutes les notes trouvées, quels que soient leurs statuts. Il charge les documents pour faire le calcul dans l’application. Avec des montants stockés en nombres décimaux JavaScript, l’addition peut aussi introduire des erreurs d’arrondi.

Je stockerais les montants en centimes entiers et utiliserais une agrégation MongoDB. Pour le tableau de bord du sujet, je filtrerais les notes approuvées, y compris celles comptabilisées après approbation, et calculerais les totaux par mois et par catégorie dans le périmètre de l’entreprise active.

### Faible — Session absente signalée comme un succès

La branche `Non connecté` renvoie HTTP `200`, ce qui donne au client un code de succès pour une lecture refusée. Je renverrais `401 Unauthorized` avant toute requête en base. [HTTP 401](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/401)
