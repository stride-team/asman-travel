FROM public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:b8ef318092bacd1c39b6c63bd42e4b517f26858d5103f88c9f91bd05a5c7745a AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
ARG SITE_URL
ARG PREVIEW_MODE=true
ENV SITE_URL=$SITE_URL PREVIEW_MODE=$PREVIEW_MODE
RUN npm run build

FROM public.ecr.aws/docker/library/golang:1.27-bookworm@sha256:d1bc0f00c05a24cd683dedbfc646002be4721ad993f09ea3f3188e55c2bfe319 AS backend
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/asman .

FROM public.ecr.aws/docker/library/debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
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
