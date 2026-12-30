# Tag de version explicite (sans tag flottant) ; digest sha256 à épingler lors
# du prochain build OCI (non résolu hors ligne dans cet environnement).
FROM alpine:3.21 AS base

ARG BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
ENV BUN_RUNTIME_TRANSPILER_CACHE_PATH=${BUN_RUNTIME_TRANSPILER_CACHE_PATH}
RUN apk add --no-cache libgcc libstdc++

FROM base AS build-amd64
COPY dist/cli-linux-x64-baseline-musl/bin/mai /usr/local/bin/mai

FROM base AS build-arm64
COPY dist/cli-linux-arm64-musl/bin/mai /usr/local/bin/mai

ARG TARGETARCH
FROM build-${TARGETARCH}
RUN mai --version
ENTRYPOINT ["mai"]
