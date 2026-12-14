# Saga in one container: the same `bun run library:serve` the always-on library runs (a local Convex backend
# plus the built client). Everything it keeps lives in /data: library/ (the Convex data), exports/ (backups)
# and cli/ (the Convex CLI cache, which keeps the downloaded backend binary across container rebuilds). The
# Convex CLI asks for the latest backend version on every start, so starting needs network access.
FROM docker.io/oven/bun:1.4.5

ENV SAGA_LIBRARY_HOME=/data \
    SAGA_WEB_HOST=0.0.0.0

RUN mkdir -p /app /data && chown bun:bun /app /data
USER bun
WORKDIR /app

COPY --chown=bun:bun package.json bun.lock ./
COPY --chown=bun:bun patches patches
RUN bun install --frozen-lockfile

COPY --chown=bun:bun . .
# The launcher keeps the Convex CLI's HOME in .saga-data/; point it into the volume.
RUN ln -s /data/cli .saga-data

VOLUME /data
EXPOSE 34390
CMD ["sh", "-c", "mkdir -p /data/cli && exec bun run library:serve"]
