# syntax=docker/dockerfile:1
FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S tlapo && adduser -S tlapo -G tlapo

COPY --chown=tlapo:tlapo package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY --chown=tlapo:tlapo server.js ./
COPY --chown=tlapo:tlapo src ./src
COPY --chown=tlapo:tlapo scripts ./scripts
COPY --chown=tlapo:tlapo public ./public

USER tlapo
EXPOSE 3000
STOPSIGNAL SIGTERM

CMD ["node", "server.js"]
