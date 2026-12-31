# syntax=docker/dockerfile:1

########################
# base: node + yarn
########################
FROM node:26-slim AS base
WORKDIR /usr/src/app
RUN npm install --global @yarnpkg/cli-dist@4.19.0

########################
# deps: install once, cacheable
########################
FROM base AS deps

COPY package.json yarn.lock .yarnrc.yml ./

# Use BuildKit cache for Yarn's global cache
RUN --mount=type=cache,id=yarn-cache,target=/root/.yarn/berry/cache \
    yarn install --immutable

########################
# builder: compile app
########################
FROM deps AS builder
COPY src/ ./src/
COPY tsconfig.json tsconfig.build.json ./

RUN yarn build

########################
# prod-deps: prune to production only
########################
FROM deps AS prod-deps
RUN --mount=type=cache,id=yarn-cache,target=/root/.yarn/berry/cache \
    yarn workspaces focus --all --production

########################
# runtime: production
########################
FROM node:26-slim AS runtime
WORKDIR /usr/src/app
ENV NODE_ENV=production

# Only what's needed to run
COPY --chown=node:node --from=prod-deps /usr/src/app/node_modules ./node_modules
COPY --chown=node:node --from=builder   /usr/src/app/dist         ./dist
COPY --chown=node:node package.json LICENSE ./
COPY --chown=node:node fonts/ ./fonts/
COPY --chown=node:node drizzle/ ./drizzle/
RUN mkdir logs backups && chown node:node /usr/src/app logs backups && chmod 700 backups
USER node

# Prefer running Node directly so Yarn isn't needed at runtime.
CMD ["node", "--enable-source-maps", "dist/index.js"]
