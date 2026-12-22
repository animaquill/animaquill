# The editor as a static site, served by Caddy: the editor on port 8080, the compositor on 8081, the
# scenes on 8082, for a proxy that ends TLS. Build from the root of the repository:
#
#   docker build -f packages/web/Dockerfile \
#     --build-arg AQ_SITE_EDITOR=https://animaquill.example.com \
#     --build-arg AQ_SITE_COMPOSITOR=https://animaquill-sandbox.example.net \
#     --build-arg AQ_SITE_SCENE='https://scene-{n}.example.net' .
#
# The compositor and the scenes (scene-0 to scene-7) run the code of projects: best on a domain
# other than the editor's.
FROM node:26.13.0-trixie-slim AS build

RUN npm install --global pnpm@12.16.1

WORKDIR /work
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile

ARG VERSION=dev
ARG AQ_SITE_EDITOR
ARG AQ_SITE_COMPOSITOR
ARG AQ_SITE_SCENE
RUN AQ_SITE_EDITOR="$AQ_SITE_EDITOR" AQ_SITE_COMPOSITOR="$AQ_SITE_COMPOSITOR" \
  AQ_SITE_SCENE="$AQ_SITE_SCENE" VITE_VERSION="$VERSION" pnpm --filter @animaquill/web build

# The maps from the built code back to the sources, which the site does not have: take them out with
# `--target maps --output <folder>`.
FROM scratch AS maps
COPY --from=build /work/packages/web/dist/maps /

FROM caddy:2.11.8-alpine

COPY --from=build /work/packages/web/dist/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /work/packages/web/dist/site /site
