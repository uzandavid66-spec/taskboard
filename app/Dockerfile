# syntax=docker/dockerfile:1
# Image de l'application web TaskBoard (P2 - Alex)
# Construction : docker build -t taskboard-web:1.0.0 ./app

# ---------- Étape 1 : dépendances de production ----------
# DOC-1 : image officielle légère, version précise (jamais "latest")
FROM node:22.19.0-alpine AS deps
WORKDIR /app
# On copie d'abord seulement les manifestes npm : tant qu'ils ne changent pas,
# Docker réutilise le cache et ne relance pas l'installation.
COPY package.json package-lock.json ./
# DOC-2 : installation reproductible depuis le lock, sans les dépendances de dev
RUN npm ci --omit=dev && npm cache clean --force

# ---------- Étape 2 : image finale d'exécution ----------
FROM node:22.19.0-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

# npm, npx et yarn ne servent pas à l'exécution : on les retire pour réduire
# la surface d'attaque et les CVE remontées par Trivy (DOC-7).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

# DOC-2 : seuls les fichiers utiles sont copiés. Ils restent la propriété de root :
# l'utilisateur node peut les lire mais pas les modifier.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

# DOC-3 : utilisateur non-root fourni par l'image officielle (uid 1000)
USER node

# Port documentaire : la vraie valeur vient de APP_PORT (APP-3)
EXPOSE 3000

# Healthcheck Docker sur /healthz (n'interroge pas la base) ; wget vient de busybox
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${APP_PORT:-3000}/healthz" > /dev/null || exit 1

# Forme exec : node est le PID 1 et reçoit directement SIGTERM (arrêt propre, T5/T9)
CMD ["node", "src/server.js"]
