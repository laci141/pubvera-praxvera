FROM golang:1.27.5-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS web-builder
WORKDIR /build
COPY go.mod go.sum ./
RUN go mod download
COPY main.go mcp.go version.go csp.go csp_report.go index.html ./
# The CalVer version from the release workflow; "dev" for any other build.
# -X names the variable main.appVersion: for package main the linker uses
# "main", not the module path. The target is the package (.), not ./main.go:
# a single-file build would leave out version.go.
ARG APP_VERSION=dev
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-X main.appVersion=${APP_VERSION}" -o /out/server .

# The stage has a name because CI rebuilds it on every run (no-cache-filters:
# runtime in .github/workflows/deploy.yml). A cached apk layer keeps the package
# versions of the build that wrote the cache: on 2026-12-22 it still held
# busybox 1.37.0-r32 while the fixes were in 1.37.0-r33 to r35.
FROM alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc AS runtime
# zlib is upgraded by name for CVE-2026-4738 (1.3.2-r1 -> 1.4-r0, Grype
# --only-fixed); a bare apk upgrade would pull in every package.
# OpenSSL CVEs fixed in 3.5.9-r1: libcrypto3 and libssl3 are upgraded by
# name as well, never a bare apk upgrade.
# busybox CVE-2026-140044 (fixed in 1.37.0-r32), measured with grype 0.122.1
# on 2026-12-02 for pubvera-bibliovera: busybox, busybox-binsh and ssl_client
# are upgraded by name; a bare apk upgrade is still avoided.
RUN apk add --no-cache ca-certificates && apk upgrade --no-cache zlib libcrypto3 libssl3 busybox busybox-binsh ssl_client
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app
WORKDIR /app
COPY --from=web-builder /out/server ./server
COPY index.html ./index.html
RUN chmod +x ./server
# The CalVer version the server reports on /version.
ARG APP_VERSION=dev
LABEL org.opencontainers.image.version=${APP_VERSION}
USER app
EXPOSE 8096
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 CMD wget -q -O- http://localhost:8096/healthz || exit 1
CMD ["./server"]
