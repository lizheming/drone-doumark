ARG TARGETARCH

# Select the executable already built for the target, not for the runner.
FROM alpine:3.23 AS runtime-binary
ARG TARGETARCH
COPY dist/doumark-${TARGETARCH} /bin/doumark
ENTRYPOINT ["/bin/doumark"]

FROM runtime-binary AS runtime-amd64
FROM runtime-binary AS runtime-arm64

# pkg-fetch does not ship a patched Node 22 Alpine ARMv7 binary.
FROM node:22-alpine AS runtime-arm
WORKDIR /opt/doumark
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
RUN chmod +x src/index.js && ln -s /opt/doumark/src/index.js /bin/doumark
WORKDIR /
ENTRYPOINT ["/bin/doumark"]

FROM runtime-${TARGETARCH} AS runtime
