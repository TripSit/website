# The production and UAT servers build this file with Docker's classic builder
# (DOCKER_BUILDKIT=0) and name no target. So:
#   - BuildKit-only syntax (`RUN --mount`, `COPY --link`, heredocs) passes CI but fails the deploy.
#   - `production` must stay the last stage, because the last stage is what gets deployed.

# The one place the Node version is set. The major version must match .nvmrc, which CI uses, so
# production runs the version the checks ran on.
# Pinned by digest because the classic builder never re-pulls a tag it already has: with a
# floating tag the servers would stay on whichever Node release they pulled first. Dependabot
# bumps it.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /usr/src/app

###################
# DEPENDENCIES
###################
# Every package, including dev ones: `next build` type-checks, so it needs @types/*.
FROM base AS dependencies
# Let the node user install packages and write Next.js output.
RUN chown node:node .
USER node
# Copied before the source, so a code change doesn't reinstall packages.
COPY --chown=node:node package.json package-lock.json .npmrc .puppeteerrc.json ./
# npm's download cache is ~180 MB that nothing after this step reads.
RUN npm ci && rm -rf ~/.npm

###################
# LOCAL DEVELOPMENT (docker-compose.website.yml and .devcontainer build this target)
###################
FROM dependencies AS development
ENV NODE_ENV=development
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]

###################
# BUILD FOR PRODUCTION
###################
# Starts from the dependencies stage instead of copying its node_modules: that copy is ~1 GB.
FROM dependencies AS build
ENV NODE_ENV=production
COPY --chown=node:node . .

# Next.js writes `process.env.NEXT_PUBLIC_*` into the browser bundle as literal
# values during `next build`, so they must be set here, at build time. Setting
# them on the running container has no effect on client code. Pass them with
# `docker build --build-arg` or `build.args` in compose. An unset arg becomes an
# empty string, and the code then uses its fallback (see src/utils/keycloak.ts).
ARG NEXT_PUBLIC_DNS_DOMAIN
ARG NEXT_PUBLIC_KEYCLOAK_URL
ARG NEXT_PUBLIC_KEYCLOAK_CLIENT_ID
ENV NEXT_PUBLIC_DNS_DOMAIN=$NEXT_PUBLIC_DNS_DOMAIN \
    NEXT_PUBLIC_KEYCLOAK_URL=$NEXT_PUBLIC_KEYCLOAK_URL \
    NEXT_PUBLIC_KEYCLOAK_CLIENT_ID=$NEXT_PUBLIC_KEYCLOAK_CLIENT_ID

# .next/cache only speeds up a later build in the same directory, which never happens here.
RUN npx next build && rm -rf .next/cache

###################
# PRODUCTION
###################
# `output: "standalone"` (next.config.js) produces a minimal server.js plus only the node_modules
# files each page needs. It leaves out public/ and .next/static, so those are copied separately.
FROM base AS production
# Docker sets HOSTNAME to the container ID, and server.js listens only on the address HOSTNAME
# names. 0.0.0.0 makes it listen on every network the container joins, and on localhost.
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0

COPY --chown=node:node --from=build /usr/src/app/public ./public
COPY --chown=node:node --from=build /usr/src/app/.next/standalone ./
COPY --chown=node:node --from=build /usr/src/app/.next/static ./.next/static

USER node

CMD ["node", "server.js"]
