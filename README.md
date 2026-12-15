# TaskBoard — Conteneurisation Docker et déploiement Kubernetes

**TaskBoard** est une application web de gestion de tâches (Node.js 22 / Express + PostgreSQL 16) conteneurisée avec Docker et déployée sur un cluster Kubernetes local (**Minikube**) de manière reproductible, persistante et sécurisée.  
L'application web est exposée vers l'extérieur via un Service `NodePort` (2 réplicas minimum), tandis que la base de données reste strictement isolée à l'intérieur du cluster (`ClusterIP`) avec un volume persistant.  
Aucun mot de passe n'est stocké en clair dans le dépôt Git ni dans l'image Docker.

![Architecture cible TaskBoard](docs/architecture.png)

---

## 1. Prérequis et versions testées

Les commandes ci-dessous sont prévues pour **Windows PowerShell** (avec Docker Desktop en mode conteneurs Linux).

| Outil | Version testée | Commande de vérification |
|---|---|---|
| **Git** | `2.51.0.windows.1` | `git --version` |
| **Docker / Docker Desktop** | Engine `28.4.0` / Desktop `4.46.0` | `docker version` |
| **Minikube** | `v1.39.0` | `minikube version` |
| **kubectl** | Client `v1.32.2` (Kustomize `v5.5.0`) | `kubectl version` |
| **Node.js** | `v22.19.0` | `node -v` |

---

## 2. Démarrer le cluster Minikube

Assurez-vous que **Docker Desktop** est démarré, puis lancez le cluster avec le plugin réseau **Calico** (nécessaire pour les NetworkPolicies) et activez les addons utiles :

```powershell
minikube start --driver=docker --cni=calico --kubernetes-version=v1.34.0 --cpus=2 --memory=4096
minikube addons enable metrics-server
minikube addons enable ingress
```

> **Cluster déjà existant :** si un cluster Minikube d'une autre version de Kubernetes est déjà présent sur le poste, le supprimer d'abord avec `minikube delete` (cela efface son contenu).
>
> **Version de kubectl :** le client doit avoir au plus une version mineure d'écart avec le cluster (`v1.33` à `v1.35` pour un cluster `v1.34`). Si `kubectl version` affiche un avertissement, installer une version compatible, ou utiliser le client fourni par Minikube : `minikube kubectl -- get pods -n taskboard`.

---

## 3. Lancement local avec Docker Compose (facultatif)

Pour tester rapidement l'application en local sans Kubernetes :

```powershell
Copy-Item .env.example .env
notepad .env                       # Remplacer CHANGE_ME par un mot de passe local
docker compose up --build          # Ouvrir ensuite http://localhost:3000
```

Pour arrêter et supprimer le volume local :

```powershell
docker compose down -v
```

---

## 4. Construire et charger l'image Docker dans Minikube

Construisez l'image versionnée `1.0.0` (build multi-étapes, utilisateur non-root `node`) puis chargez-la dans le cluster Minikube :

```powershell
docker build -t taskboard-web:1.0.0 ./app
minikube image load taskboard-web:1.0.0
minikube image ls | Select-String taskboard
```

---

## 5. Créer le namespace et le Secret (hors dépôt Git)

Le mot de passe de PostgreSQL est généré aléatoirement en mémoire et injecté directement dans Kubernetes sans jamais être écrit dans un fichier :

```powershell
kubectl create namespace taskboard
$motDePasse = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
kubectl create secret generic db-credentials -n taskboard --from-literal=DB_PASSWORD=$motDePasse
Remove-Variable motDePasse
```

> **Important :** PostgreSQL fixe le mot de passe du compte administrateur lors de sa toute première initialisation sur le volume persistant. Modifier le Secret ultérieurement ne met pas à jour le mot de passe dans une base déjà initialisée. Pour repartir de zéro, supprimez d'abord le namespace (`kubectl delete namespace taskboard`) avant de recréer le Secret.

---

## 6. Déployer l'application sur Kubernetes

Utilisez **Kustomize** (`-k`) pour déployer l'ensemble des ressources en une seule commande :

```powershell
kubectl apply -k k8s/
kubectl wait --for=condition=Ready pod --all -n taskboard --timeout=120s
```

> **Attention :** Ne pas utiliser `kubectl apply -f k8s/`, car cela appliquerait aussi le fichier modèle `11-secret.example.yaml` (qui contient le faux mot de passe `CHANGE_ME`) et écraserait le vrai Secret.

---

## 7. Accéder à l'application

Ouvrez l'application dans votre navigateur via Minikube (**laissez ce terminal ouvert** tant que vous utilisez le tunnel) :

```powershell
minikube service web -n taskboard
```

Pour récupérer uniquement l'URL (utile pour les tests PowerShell) :

```powershell
minikube service web -n taskboard --url
```

---

## 8. Recette — Scénarios de validation (T1 à T9)

### T1 — Déploiement complet
Vérifier que tous les Pods (`db-0` et les 2 Pods `web-...`) sont `Running` et `Ready` :

```powershell
kubectl get all,pvc -n taskboard
```

### T2 — Accès externe
Exécuter `minikube service web -n taskboard` : la page d'accueil TaskBoard s'ouvre dans le navigateur, affiche les 3 tâches d'exemple initialisées par `db/init.sql` ainsi que le nom du Pod ayant répondu.

### T3 — Écriture et lecture (CRUD)
Dans un premier terminal, rediriger le port du Service `web` :

```powershell
kubectl -n taskboard port-forward svc/web 3000:3000
```

Dans un second terminal, créer 3 tâches via l'API REST puis lister l'ensemble des tâches :

```powershell
$base = 'http://localhost:3000'
foreach ($titre in 'T3 Tache A', 'T3 Tache B', 'T3 Tache C') {
    Invoke-RestMethod -Uri "$base/api/tasks" -Method Post -ContentType 'application/json' `
        -Body (@{ titre = $titre } | ConvertTo-Json)
}
Invoke-RestMethod -Uri "$base/api/tasks"
```

*Résultat attendu :* les 3 nouvelles tâches apparaissent dans la réponse JSON et restent visibles après rafraîchissement du navigateur.

### T4 — Persistance des données
Supprimer le Pod de la base de données puis vérifier qu'il est recréé et que les tâches sont conservées :

```powershell
kubectl delete pod db-0 -n taskboard
kubectl wait --for=condition=Ready pod/db-0 -n taskboard --timeout=120s
Start-Sleep -Seconds 10          # laisser les Pods web redevenir prêts
kubectl wait --for=condition=Ready pod -l tier=web -n taskboard --timeout=60s
Invoke-RestMethod -Uri "http://localhost:3000/api/tasks"
```

*Résultat attendu :* le StatefulSet recrée `db-0` rattaché au même PVC (`db-data-db-0`) ; aucune tâche n'est perdue.

### T5 — Auto-réparation (Haute disponibilité)
Supprimer l'un des deux Pods `web` :

```powershell
$podWeb = kubectl get pods -n taskboard -l tier=web -o jsonpath='{.items[0].metadata.name}'
kubectl delete pod $podWeb -n taskboard
kubectl get pods -n taskboard -l tier=web
```

*Résultat attendu :* le Deployment recrée immédiatement un nouveau Pod pendant que le second réplica continue de servir l'application sans coupure.

### T6 — Sonde de disponibilité (`readinessProbe`)
Dans un premier terminal, observer l'état des Pods en direct :

```powershell
kubectl get pods -n taskboard -w
```

Dans un second terminal, arrêter temporairement la base puis la relancer :

```powershell
kubectl scale statefulset db --replicas=0 -n taskboard
# Observer : les Pods web passent à 0/1 (non prêts) mais RESTARTS reste inchangé (pas de CrashLoopBackOff)
kubectl scale statefulset db --replicas=1 -n taskboard
# Observer : dès que db-0 revient Ready, les Pods web repassent automatiquement à 1/1
```

### T7 — Isolation de la base de données
Vérifier les types de Services exposés :

```powershell
kubectl get svc -n taskboard
```

*Résultat attendu :* `db` est de type `ClusterIP` (port `5432`, aucune exposition externe), seul `web` est exposé (`NodePort` `30080`).

### T8 — Vérification des Secrets (aucun mot de passe en clair)
Vérifier l'absence de mot de passe réel dans le dépôt Git, l'historique Git et l'image Docker :

```powershell
git grep -n -i -E "password|passwd|pwd" -- . ":(exclude)*.md"
git log -p --all | Select-String -Pattern "DB_PASSWORD\s*[:=]\s*\S+" | Select-Object -First 20
docker history --no-trunc taskboard-web:1.0.0 | Select-String -Pattern "password"
docker image inspect taskboard-web:1.0.0 --format '{{json .Config.Env}}'
kubectl get secret db-credentials -n taskboard -o jsonpath='{.data.DB_PASSWORD}'
```

*Résultat attendu :* uniquement des noms de variables, la valeur factice `CHANGE_ME` ou des références `secretKeyRef`. La dernière commande montre que Kubernetes encode le Secret en base64 (d'où la nécessité de ne jamais versionner le vrai Secret).

### T9 — Mise à jour progressive (`rolling update`) et retour arrière (`undo`)
1. Passer la version à `1.1.0` (npm est lancé dans un conteneur : Node.js n'a pas besoin d'être installé), construire et charger l'image, puis remettre les fichiers en `1.0.0` :

```powershell
docker run --rm -v "${PWD}/app:/app" -w /app node:22.19.0-alpine npm version 1.1.0 --no-git-tag-version
docker build -t taskboard-web:1.1.0 ./app
minikube image load taskboard-web:1.1.0
git restore app/package.json app/package-lock.json
```

2. Dans un **Terminal A**, lancer une boucle de requêtes (en remplaçant `$URL` par l'URL obtenue avec `minikube service web -n taskboard --url`) :

```powershell
$URL = "http://127.0.0.1:<PORT>"
while ($true) {
  try { "{0}  {1}" -f (Get-Date -Format HH:mm:ss), ((Invoke-RestMethod "$URL/api/info") | ConvertTo-Json -Compress) }
  catch { "{0}  ERREUR {1}" -f (Get-Date -Format HH:mm:ss), $_.Exception.Message }
  Start-Sleep -Milliseconds 300
}
```

3. Dans un **Terminal B**, déclencher la mise à jour puis le retour arrière :

```powershell
kubectl set image deployment/web web=taskboard-web:1.1.0 -n taskboard
kubectl rollout status deployment/web -n taskboard
kubectl rollout history deployment/web -n taskboard
kubectl rollout undo deployment/web -n taskboard
kubectl rollout status deployment/web -n taskboard
```

*Résultat attendu :* aucune ligne `ERREUR` dans le Terminal A ; le champ `version` passe progressivement de `1.0.0` à `1.1.0` (la page affiche aussi `v1.1.0` après rafraîchissement), puis les Pods reviennent à `1.0.0` après `rollout undo`.

---

## 9. Fonctionnalités bonus

Les manifestes bonus sont commentés par défaut dans `k8s/kustomization.yaml`. Pour les activer, décommentez les lignes correspondantes puis relancez `kubectl apply -k k8s/`.

- **NetworkPolicy (`SEC-3` — `k8s/60-db-networkpolicy.yaml`)** : restreint l'accès au port TCP `5432` des Pods `tier: db` aux seuls Pods `tier: web` (actif grâce au CNI Calico).
- **HPA (`K8S-9` — `k8s/50-web-hpa.yaml`)** : mise à l'échelle automatique du Deployment `web` en fonction de la charge CPU (nécessite l'addon `metrics-server`).
- **Ingress TLS (`K8S-8` — `k8s/40-ingress.yaml`)** : expose l'application sur `https://taskboard.local` via NGINX Ingress. Créer au préalable un certificat auto-signé et son Secret TLS (sans jamais commiter `.key`/`.crt`) :
  ```powershell
  openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout tls.key -out tls.crt -subj "/CN=taskboard.local"
  kubectl create secret tls taskboard-tls -n taskboard --key tls.key --cert tls.crt
  Remove-Item tls.key, tls.crt
  ```
- **Analyse de vulnérabilités Trivy (`DOC-7`)** :
  ```powershell
  docker run --rm -v //var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.58.1 image --severity HIGH,CRITICAL taskboard-web:1.0.0
  ```

---

## 10. Nettoyage complet

```powershell
kubectl delete namespace taskboard
docker compose down -v
minikube delete
```

---

## 11. Structure du dépôt et équipe

```text
taskboard/
├── app/                          # Code source Node.js / Express, Dockerfile, .dockerignore
├── db/                           # Script SQL d'initialisation (init.sql)
├── k8s/                          # Manifestes Kubernetes et kustomization.yaml
│   ├── 00-namespace.yaml
│   ├── 10-configmap.yaml
│   ├── 11-secret.example.yaml    # Modèle de Secret (non appliqué par Kustomize)
│   ├── 12-db-init-configmap.yaml
│   ├── 20-db-statefulset.yaml
│   ├── 21-db-service.yaml
│   ├── 30-web-deployment.yaml
│   ├── 31-web-service.yaml
│   ├── 40-ingress.yaml           # Bonus K8S-8
│   ├── 50-web-hpa.yaml           # Bonus K8S-9
│   ├── 60-db-networkpolicy.yaml  # Bonus SEC-3
│   └── kustomization.yaml
├── docs/
│   ├── architecture.png          # Schéma d'architecture cible
│   └── rapport.pdf               # Rapport de projet (6 à 10 pages)
├── compose.yaml                  # Lancement local Docker Compose
├── .env.example                  # Modèle de variables d'environnement locales
└── README.md                     # Ce guide de déploiement et de recette
```

### Répartition du travail

| Membre | Rôle et livrables |
|---|---|
| **David** | Application web Node.js/Express (`app/`), script SQL (`db/init.sql`) et déploiement Kubernetes de la base de données PostgreSQL *(reprise de la partie de Gaulthier suite à son départ du groupe)*. |
| **Alex** | Conteneurisation Docker (`Dockerfile` multi-étapes, `.dockerignore`, `compose.yaml`, `.env.example`, `.gitignore`) et analyse Trivy. |
| **Benji** | Déploiement Kubernetes de l'application web (`00-namespace`, `10-configmap`, `30-web-deployment`, `31-web-service`, `50-web-hpa`, `kustomization.yaml`). |
| **Ayman** | Sécurité (`11-secret.example.yaml`, test T8, bonus NetworkPolicy et Ingress), documentation principale (`README.md`), schéma d'architecture (`docs/architecture.png`) et assemblage du rapport (`docs/rapport.pdf`). |