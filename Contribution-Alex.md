# TaskBoard · Alex (P2 — Docker)

## Fichiers livrés

| Fichier | Exigence | Rôle |
|---|---|---|
| `app/Dockerfile` | DOC-1, DOC-2, DOC-3 | Build multi-étapes `node:22.19.0-alpine`, `npm ci --omit=dev`, npm/yarn retirés de l'image finale, `USER node` (uid 1000), `HEALTHCHECK` sur `/healthz`, `CMD` en forme exec (SIGTERM reçu par Node) |
| `app/.dockerignore` | DOC-4 | Exclut `node_modules`, `.git`, `.env*`, `*.md`, clés et certificats |
| `compose.yaml` | DOC-6 | Base `postgres:16-alpine` + web, `db/init.sql` monté dans `/docker-entrypoint-initdb.d`, base non exposée, web en lecture seule sans capabilities |
| `.env.example` | SEC-1 | Modèle du `.env` (le vrai `.env` est ignoré par Git) |
| `.gitignore` | SEC-1 | Ignore `.env`, `node_modules`, clés et certificats |

## Vérifications faites le 13/12/2026 (Docker 29.9.2)

- `docker build -t taskboard-web:1.0.0 ./app` : OK.
- `docker run --rm --entrypoint id taskboard-web:1.0.0` → `uid=1000(node)` : non-root.
- `npm` absent de l'image finale ; `/app` ne contient que `node_modules`, `package.json`, `public`, `src`.
- `docker image inspect` : aucune variable `DB_PASSWORD` ; `docker history --no-trunc` : 0 occurrence de « password ».
- `docker run --rm taskboard-web:1.0.0` sans variables : arrêt avec « Variables d'environnement manquantes » (aucune valeur en dur).
- `docker compose up --build` : db et web `healthy`, 3 tâches d'exemple, création d'une tâche (201), page `/` en 200.
- Base arrêtée (`docker compose stop db`) : `/healthz` 200, `/readyz` 503, Node ne plante pas ; base relancée : `/readyz` 200.

## Pas-à-pas

### 1. Lancement local (compose)

```powershell
Copy-Item .env.example .env
notepad .env                       # remplacer CHANGE_ME
docker compose up --build          # http://localhost:3000
docker compose down -v             # arrêt + suppression du volume
```

### 2. Image 1.0.0 dans minikube (DOC-5)

```powershell
docker build -t taskboard-web:1.0.0 ./app
minikube image load taskboard-web:1.0.0
minikube image ls | Select-String taskboard
```

### 3. Image 1.1.0 pour T9

npm est lancé dans un conteneur, Node.js n'a pas besoin d'être installé :

```powershell
docker run --rm -v "${PWD}/app:/app" -w /app node:22.19.0-alpine npm version 1.1.0 --no-git-tag-version
docker build -t taskboard-web:1.1.0 ./app
minikube image load taskboard-web:1.1.0
git restore app/package.json app/package-lock.json   # revient à 1.0.0
```

### 4. T9 — Mise à jour progressive et retour arrière

Terminal A (boucle, URL donnée par `minikube service web -n taskboard --url`) :

```powershell
while ($true) {
  try { "{0}  {1}" -f (Get-Date -Format HH:mm:ss), ((Invoke-RestMethod "$URL/api/info") | ConvertTo-Json -Compress) }
  catch { "{0}  ERREUR {1}" -f (Get-Date -Format HH:mm:ss), $_.Exception.Message }
  Start-Sleep -Milliseconds 300
}
```

Terminal B :

```powershell
kubectl set image deployment/web web=taskboard-web:1.1.0 -n taskboard
kubectl rollout status deployment/web -n taskboard
kubectl rollout history deployment/web -n taskboard
kubectl rollout undo deployment/web -n taskboard
kubectl rollout status deployment/web -n taskboard
```

Attendu : aucune ligne `ERREUR`, `version` passe de `1.0.0` à `1.1.0`, puis revient à `1.0.0` après `undo`.

### 5. DOC-7 — Trivy (bonus)

```powershell
docker run --rm -v //var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.58.1 image --severity HIGH,CRITICAL taskboard-web:1.0.0
```

À commenter dans le rapport : nombre de CVE par sévérité, paquet en cause (Alpine ou npm), version corrigée disponible, effet de la suppression de npm/yarn.

## Pour le rapport (section 3, Image Docker)

- **Multi-étapes** : l'étape `deps` installe les dépendances ; l'image finale ne reçoit que `node_modules` de production et le code.
- **Non-root** : `USER node` dans l'image, renforcé par `runAsNonRoot` dans Kubernetes.
- **Pas de secret** : configuration 100 % par variables d'environnement, `.dockerignore` exclut `.env`, vérifié avec `docker history` et `docker image inspect`.
- **Taille** : environ 230 Mo affichés par `docker images` (image `node:22-alpine` + Express et pg).
