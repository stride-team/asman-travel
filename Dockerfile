FROM node:24-bookworm-slim AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
ARG SITE_URL
ARG PREVIEW_MODE=true
ENV SITE_URL=$SITE_URL PREVIEW_MODE=$PREVIEW_MODE
RUN npm run build

FROM golang:1.27-bookworm AS backend
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/asman .

FROM debian:bookworm-slim
ARG PREVIEW_MODE=true
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=backend /out/asman /app/asman
COPY --from=web /src/web/dist /app/web/dist
ENV PORT=3000 WEB_ROOT=/app/web/dist PREVIEW_MODE=$PREVIEW_MODE
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD ["/app/asman", "-healthcheck"]
ENTRYPOINT ["/app/asman"]
