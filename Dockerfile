FROM scratch
ARG TARGETARCH
WORKDIR /app
COPY --chmod=0555 .stride-preview/asman-linux-${TARGETARCH} /app/asman
COPY .stride-preview/public/ /app/web/dist/
ENV PORT=3000 WEB_ROOT=/app/web/dist PREVIEW_MODE=true
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD ["/app/asman", "-healthcheck"]
ENTRYPOINT ["/app/asman"]
