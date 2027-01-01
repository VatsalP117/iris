# Build dashboard + embedded /t.js tracker script.
FROM node:22-alpine AS frontend-builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.5 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY dashboard/package.json ./dashboard/package.json
COPY web/package.json ./web/package.json
RUN pnpm install --frozen-lockfile --filter @iris/dashboard --filter iris-analytics

COPY dashboard ./dashboard
COPY web ./web
RUN pnpm --filter @iris/dashboard build && pnpm --filter iris-analytics build


# Build single-binary Go API server (embeds dashboard/dist + web/dist/script.global.js).
FROM golang:1.26-alpine AS backend-builder
WORKDIR /app

ENV CGO_ENABLED=1
RUN apk add --no-cache gcc musl-dev

COPY go.mod go.sum ./
RUN go mod download

COPY cmd ./cmd
COPY pkg ./pkg
COPY dashboard/embed_assets.go ./dashboard/embed_assets.go
COPY --from=frontend-builder /app/dashboard/dist ./dashboard/dist
COPY web/embed_assets.go ./web/embed_assets.go
COPY --from=frontend-builder /app/web/dist ./web/dist
ARG VERSION=dev
# Static, with its own timezone data, so the same file runs on any Linux distribution.
RUN go build -tags "embedassets timetzdata osusergo netgo" \
  -ldflags="-w -s -X main.version=${VERSION} -linkmode external -extldflags '-static'" \
  -o iris-server ./cmd/server


# Exports only the Linux binary for GitHub releases.
FROM scratch AS binary
COPY --from=backend-builder /app/iris-server /iris-server


# Minimal hardened runtime image (non-root + healthcheck).
FROM alpine:3.21
WORKDIR /app

RUN apk add --no-cache ca-certificates tzdata wget \
 && addgroup -S iris && adduser -S -G iris iris \
 && mkdir -p /app/data && chown -R iris:iris /app

COPY --from=backend-builder --chown=iris:iris /app/iris-server ./iris-server

USER iris

ENV PORT=8080
ENV DB_PATH=/app/data/iris.db

EXPOSE 8080
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1

CMD ["./iris-server"]
