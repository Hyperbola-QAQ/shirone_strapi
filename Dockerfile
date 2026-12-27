# Override NODE_IMAGE with the equivalent verified Node image in another registry.
ARG NODE_IMAGE=harbor.hyperbola.cc/ca-clean/node@sha256:4de898ca0d4e1f2169d9b846df3710f29f6787fd3131211e2e74a7898c0528cc
FROM ${NODE_IMAGE} AS frontend-base
# Node 26 needs libatomic on the pinned Debian 12 amd64 image. The digest is
# from the signed bookworm/main package index, matching the base's gcc-12-base.
ADD --checksum=sha256:fbd4e154a6b444229ea002cc209df099209c0adc09102e5fd21239a3d2b55e2d \
    https://mirrors.tuna.tsinghua.edu.cn/debian/pool/main/g/gcc-12/libatomic1_12.2.0-14+deb12u1_amd64.deb /tmp/libatomic1.deb
RUN dpkg -i /tmp/libatomic1.deb && rm /tmp/libatomic1.deb

FROM frontend-base AS build
WORKDIR /app
ENV NPM_CONFIG_REGISTRY=https://registry.npmmirror.com/ \
    PNPM_CONFIG_REGISTRY=https://registry.npmmirror.com/
COPY cms/scripts/install-pinned-pnpm.sh /tmp/install-pinned-pnpm.sh
RUN sh /tmp/install-pinned-pnpm.sh && rm /tmp/install-pinned-pnpm.sh
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches ./patches
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM frontend-base AS runtime
# Use the frontend runtime pinned by pnpm. Strapi keeps its Node 22 base.
ENV PATH="/app/node_modules/node/bin:${PATH}"
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build --chown=node:node /app/dist ./dist
# Album detail routes scan public/images/albums at request time.
RUN ln -s dist/client public
COPY --from=build --chown=node:node /app/shirones/config/FooterConfig.html ./shirones/config/FooterConfig.html
# pnpm's symlinked packages require the entire node_modules virtual store.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
