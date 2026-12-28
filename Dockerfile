FROM node:22-bookworm-slim AS builder
WORKDIR /app/code

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG GIT_SHA
ARG BUILD_ID
ENV GIT_SHA=$GIT_SHA BUILD_ID=$BUILD_ID
RUN npm run build && npm prune --omit=dev

FROM cloudron/base:6.0.1
ARG GIT_SHA
ARG BUILD_ID
ENV GIT_SHA=$GIT_SHA BUILD_ID=$BUILD_ID
WORKDIR /app/code
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /app/code /app/code

# Verify the runtime and production dependencies without fetching a model.
RUN mkdir -p /app/data && chmod +x /app/code/start.sh && \
    gosu cloudron:cloudron node --input-type=module -e "await import('pg'); await import('@huggingface/transformers'); await import('./build/handler.js');"

EXPOSE 3000
CMD ["/app/code/start.sh"]
