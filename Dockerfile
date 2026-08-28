# Production image for the NestJS API + worker. One image, two entrypoints:
#   API    → node apps/api/dist/main.js   (default)
#   worker → node apps/api/dist/worker.js (override CMD; set RUN_WORKER_INLINE=false)
# Source is kept so release-phase scripts (migrate, seed:all) run in-container.

FROM node:22.12.0-slim AS build
WORKDIR /app
COPY . .
RUN npm ci && npx nx build shared && npx nx build api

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
