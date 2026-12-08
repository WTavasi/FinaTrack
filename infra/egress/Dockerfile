# ADR-0009: Stripe Smokescreen, built from a pinned release.
FROM golang:1-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS build
ENV CGO_ENABLED=0 GOFLAGS=-trimpath
RUN go install github.com/stripe/smokescreen@v1.0.1

FROM alpine:3@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc
RUN addgroup -S smokescreen && adduser -S -G smokescreen smokescreen
COPY --from=build /go/bin/smokescreen /usr/local/bin/smokescreen
USER smokescreen
ENTRYPOINT ["/usr/local/bin/smokescreen"]
