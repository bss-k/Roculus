# Build context: repo root (see docker-compose.yml).

FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci -w web
COPY web ./web
RUN npm run build -w web

# Static files served by nginx. The dashboard's read key (ROCULUS_DASHBOARD_KEY) is written into
# nginx's config at startup, so it stays on the server and never appears in the JS bundle.
FROM nginx:1.27-alpine
COPY --chmod=755 web/check-dashboard-key.sh /docker-entrypoint.d/05-check-dashboard-key.sh
COPY web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/web/dist /usr/share/nginx/html
