# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN npm run build \
    && mkdir -p public \
    && ./node_modules/.bin/esbuild src/jobs/moderationRecovery.ts \
        --bundle \
        --platform=node \
        --target=node24 \
        --format=cjs \
        --external:mongoose \
        --external:pino \
        --outfile=dist/moderationRecovery.cjs

FROM node:24-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

COPY --from=build /app/.next/standalone/ ./
COPY --from=build /app/.next/static/ ./.next/static/
COPY --from=build /app/public/ ./public/
COPY --from=build /app/storage/blacklist.txt ./storage/blacklist.txt
COPY --from=build /app/dist/moderationRecovery.cjs ./jobs/moderationRecovery.cjs

USER node
EXPOSE 3000

CMD ["node", "server.js"]
