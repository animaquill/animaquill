# The server of a team in Docker (see README.md here): the `animaquill` package (packages/local)
# built from this repository, which serves the editor's sites and runs the API, and in a container
# of its own the worker (compose.yaml), as a user that is not root. Built from the root of the
# repository:
#   docker build --file deploy/Dockerfile --tag animaquill-server .
# The stage `build` has the whole workspace, installed and built, for the tests of the server.

FROM node:26.13.0-trixie-slim AS build
RUN npm install --global pnpm@12.16.1
WORKDIR /src
COPY . .
# The version the editor and the server say, as a release names it.
ARG VERSION=0.0.0
RUN pnpm install --frozen-lockfile --reporter=silent \
 && cd packages/local \
 && npm pkg set version="$VERSION" \
 && pnpm build
# The package as it is published, without the PostgreSQL it brings for a computer of people's own:
# here the database is a container of its own.
RUN pnpm --filter animaquill deploy --prod --no-optional --legacy /app \
 && cp LICENSE /app/LICENSE

FROM node:26.13.0-trixie-slim
COPY --from=build /app /app
# The data folder, the server's alone (see the data folder of packages/local): its repositories,
# files of assets, master key and logs. The volume of compose.yaml takes this owner and mode.
RUN mkdir -m 700 /data && chown node:node /data
USER node
ENV NODE_ENV=production AQ_DATA_DIR=/data
WORKDIR /app
ENTRYPOINT ["node", "/app/dist/cli.js"]
CMD ["--help"]
