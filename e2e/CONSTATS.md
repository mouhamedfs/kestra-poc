# Constats sur l'application

Défauts de Kestra trouvés en écrivant les tests de cette suite. Chaque constat a son test du **bon** comportement,
marqué `test.fail` tant que le défaut est là. Rien n'a été envoyé à Kestra : ce sont des notes internes à la suite.

## Constat n° 1 — un flow désactivé est refusé en 500 au lieu du 409 documenté

Trouvé le 22/12/2026 en écrivant le parcours « Désactiver un flow pour l'empêcher de tourner ».
Test : `flow-disable.spec.ts`, « By the API, running a disabled flow is refused with the documented 409 » (`test.fail`).

**Attendu.** Demander l'exécution d'un flow désactivé est refusé avec le code **409**, comme le déclare l'API :
`@ApiResponse(responseCode = "409", description = "if the flow is disabled")` sur `createExecution`
(`webserver/src/main/java/io/kestra/webserver/controllers/api/ExecutionController.java:1061`) et sur
`validateNewExecutionInputs` (même fichier, ligne 1020).

**Observé** (instance `kestra/kestra:develop-slim`, `localhost:9011`). Le refus a bien lieu (aucune exécution n'est
créée), mais avec le code **500** et un corps générique qui ne nomme pas la cause :

```
POST /api/v1/executions/company.team/<flow désactivé>   (multipart, INPUT_A=test)
HTTP 500  content-type: application/problem+json
{"type":"https://kestra.io/docs/api-reference/problems/internal-error","title":"Internal server error","status":500,
 "detail":"An unexpected error occurred. Contact your administrator to review the logs associated to the trace ID.",
 "instance":"/api/v1/executions/company.team/<flow désactivé>","traceId":"1I3h7aztSFYY47yMo7JTV4"}
```

Le journal du serveur pour la même trace : `-> 500 internal-error: Requested Flow is disabled.`,
`java.lang.IllegalStateException: Requested Flow is disabled.` levée par
`FlowService.getFlowIfExecutableOrThrow(FlowService.java:1266)`.

À l'écran, ouvrir le dialogue « Execute » d'un flow désactivé (depuis la page du flow ou depuis sa ligne dans la liste)
appelle `POST /api/v1/main/executions/company.team/<flow>/validate`, qui répond aussi **500** avec le même corps
générique. Un toast « Internal server error » (avec « Fix with AI » et un « Trace ID ») s'affiche alors à côté de
l'alerte « This flow is disabled » du dialogue. Le bouton « Execute » du dialogue reste bien désactivé.

**Cause, lue dans le code** (dépôt au commit `d992d871ac`) :

- `core/src/main/java/io/kestra/core/services/FlowService.java:1265-1266` : un flow désactivé lève
  `IllegalStateException("Requested Flow is disabled.")` ;
- `webserver/src/main/java/io/kestra/webserver/errors/KestraProblemMappings.java:64-67` : `IllegalStateException` est
  volontairement absente de la table des erreurs ; un vrai conflit doit lever `ConflictException`, le reste répond
  une erreur serveur. D'où le 500.

**Reproduire.**

1. Créer un flow (par exemple `fixtures/flows/hello.yaml`), puis le désactiver :
   `POST /api/v1/flows/disable/by-ids` avec `[{"namespace":"company.team","id":"<flow>"}]`.
2. `POST /api/v1/executions/company.team/<flow>` (multipart, `INPUT_A=test`) : réponse 500 ci-dessus.
3. Ou, à l'écran : liste des flows → « Execute » sur la ligne du flow : toast « Internal server error ».
