# TaskBoard · David (P1)

## Application et base de données

TaskBoard utilise Node.js 22, Express et PostgreSQL 16. L’API monte ses routes sous `/api/tasks`. Elle liste et lit les tâches avec `GET`, les crée avec `POST`, les remplace ou les modifie avec `PUT` et `PATCH`, et les efface avec `DELETE`. Elle valide le titre et l’état avant d’exécuter des requêtes SQL paramétrées. La page d’accueil affiche les tâches, permet de les créer, de les terminer et de les supprimer, et indique le nom du Pod servi par `/api/info`. Kubernetes peut injecter `POD_NAME` via la Downward API. L’application utilise sinon le nom d’hôte.

Le script `db/init.sql` crée la table `tasks` avec un identifiant généré, un titre, l’état de la tâche et sa date de création. Il ajoute trois exemples pour la recette. P3 peut reprendre le fichier dans la ConfigMap d’initialisation et P2 peut le monter dans le répertoire d’initialisation de PostgreSQL.

## Sondes et arrêt

`GET /healthz` renvoie HTTP 200 sans ouvrir de connexion à PostgreSQL. Kubernetes peut l’utiliser comme sonde de liveness. `GET /readyz` exécute `SELECT 1` avec un délai maximal applicatif de 2 secondes. Il renvoie HTTP 200 si PostgreSQL répond et HTTP 503 en cas d’échec. Lors d’une panne de PostgreSQL, la readiness permet de retirer les Pods web du Service pendant que leurs processus restent actifs. Ils peuvent se reconnecter à la base après son redémarrage. À réception de SIGTERM, l’application ferme le serveur HTTP puis le pool PostgreSQL.

## Contrat avec P2, P3 et P4

- Le contexte Docker est `app/`. Le lockfile permet d’utiliser `npm ci --omit=dev`. Le point d’entrée est `node src/server.js`.
- Fournir `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` et `APP_PORT`. Les six valeurs sont obligatoires. Pour Kubernetes, fournir le mot de passe via le Secret.
- Configurer la liveness sur `/healthz` et la readiness sur `/readyz` au port `APP_PORT`.
- La version dans les fichiers npm est 1.0.0. Pour préparer l’image 1.1.0 de T9, exécuter `npm.cmd version 1.1.0 --no-git-tag-version` dans `app/` avant le second build. Cette commande met à jour le manifeste et le lockfile.

## Recette sur le déploiement d’équipe

**T3.** Dans un terminal PowerShell, rediriger le Service avec `kubectl -n taskboard port-forward svc/web 3000:3000`. Dans un deuxième terminal, exécuter ces commandes et vérifier que les trois nouvelles tâches figurent dans la réponse finale.

```powershell
$base = 'http://localhost:3000'
foreach ($titre in 'T3 David A', 'T3 David B', 'T3 David C') {
    Invoke-RestMethod -Uri "$base/api/tasks" -Method Post -ContentType 'application/json' `
        -Body (@{ titre = $titre } | ConvertTo-Json)
}
Invoke-RestMethod -Uri "$base/api/tasks"
```

**T6.** Sur le cluster de démo, avant la coupure, relever le niveau de disponibilité et les compteurs `RESTARTS` avec `kubectl get pods -n taskboard`. Garder une fenêtre ouverte sur `kubectl get pods -n taskboard -w`. Dans une deuxième fenêtre, lancer `kubectl scale sts db --replicas=0 -n taskboard`. Capturer la transition des Pods web à `0/1` et vérifier que les compteurs restent identiques. Remettre ensuite la base à un réplica avec `kubectl scale sts db --replicas=1 -n taskboard`, puis capturer le retour des Pods web à `1/1`.

## Démo de David · 3 minutes

1. Créer trois tâches avec T3 et les retrouver dans la page. Cocher une tâche et montrer le nom du Pod.
2. Pendant T6, montrer que les Pods web deviennent indisponibles pour le trafic du Service et que leurs compteurs de redémarrage restent stables. Expliquer le rôle de chaque sonde.
3. Remettre PostgreSQL en service, attendre le retour des Pods à l’état prêt et vérifier que les tâches sont toujours présentes.

## Résultat de la recette locale du 3 décembre 2026

La recette a utilisé PostgreSQL 16.16 natif sous Windows, car Docker Desktop n’a pas démarré dans la session. Le journal `Recette-locale.txt` montre les trois créations de T3, leur lecture, les opérations CRUD et la coupure de la base. Pendant la coupure, la liveness a répondu 200 et la readiness 503. Après redémarrage de PostgreSQL, la readiness est revenue à 200 et les données ont été relues avec le même processus Node.

La recette Kubernetes sur le déploiement d’équipe, les captures des Pods et la recette sur cluster vierge restent à faire avec le dépôt et les manifestes de l’équipe.

## Relancer la recette avec Docker Desktop

Depuis la racine du dossier, dans un PowerShell où `docker info` affiche le moteur Linux :

```powershell
Push-Location app
npm.cmd ci
Pop-Location
node .\Recette-Docker.mjs
```

Le script démarre `postgres:16-alpine` dans un conteneur temporaire, exécute les vérifications HTTP, arrête puis redémarre la base et nettoie le conteneur de recette. Le port PostgreSQL est choisi par Docker. Le port HTTP 55301 doit être libre. Le moteur Docker a été vu actif dans Docker Desktop, mais le terminal de la session Codex reçoit `Access is denied` sur son canal Windows.
