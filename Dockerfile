# Production image for the NestJS API + worker. One image, two entrypoints:
#   API    → node apps/api/dist/main.js   (default)
#   worker → node apps/api/dist/worker.js (override CMD; set RUN_WORKER_INLINE=false)
# Source is kept so release-phase scripts (migrate, seed:all) run in-container.

FROM node:22.12.0-slim AS build
WORKDIR /app
COPY . .
RUN npm ci && npx nx build shared && npx nx build api

# ── web ──────────────────────────────────────────────────────────────────
# Next needs its own process (`next start`), so the web app is a second image
# rather than a second entrypoint on the first. It reuses the `build` stage, so
# `npm ci` and the shared lib are built once for both images.
#
# The API stage stays LAST on purpose: the last stage is what a bare
# `docker build .` produces, and docs/AWS-DEPLOYMENT.md Phase 4 builds the API
# that way. Build this one with `--target web`.
FROM build AS web-build
# next.config.js rewrites `/api/*` to API_URL, and `next build` resolves that
# into .next/routes-manifest.json — the value is frozen into the image. Setting
# API_URL at runtime does nothing: the server falls back to localhost:3001,
# nothing is listening there inside the container, and every /api call 500s
# while the page itself loads fine. Hence a build arg.
ARG API_URL=http://localhost:3001
ENV API_URL=$API_URL
RUN npx nx build web

FROM node:22.12.0-slim AS web
WORKDIR /app
ENV NODE_ENV=production
COPY --from=web-build /app/node_modules ./node_modules
COPY --from=web-build /app/apps/web ./apps/web
COPY --from=web-build /app/libs ./libs
COPY --from=web-build /app/package.json ./
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "apps/web", "--port", "3000"]

FROM node:22.12.0-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/libs ./libs
COPY --from=build /app/eval ./eval
COPY --from=build /app/corpus ./corpus
COPY --from=build /app/package.json /app/.swcrc ./
COPY --from=build /app/tsconfig.base.json /app/tsconfig.json ./
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]
