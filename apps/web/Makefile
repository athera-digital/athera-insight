# Web contract (called from the root Makefile). Everything runs in containers.
.PHONY: setup dev lint test build

IMAGE ?= ghcr.io/athera-digital/athera-insight
TAG ?= dev
NODE_IMAGE := node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
NODE := docker run --rm -u "$$(id -u):$$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/.npm -e NEXT_TELEMETRY_DISABLED=1 \
	-v "$(CURDIR)":/app -w /app $(NODE_IMAGE)

setup:
	$(NODE) npm ci

dev: setup   ## next dev on http://127.0.0.1:3000
	docker run --rm -it -u "$$(id -u):$$(id -g)" -e HOME=/tmp -p 127.0.0.1:3000:3000 -v "$(CURDIR)":/app -w /app \
		$(NODE_IMAGE) npx next dev -H 0.0.0.0

lint: setup   ## eslint + typecheck
	$(NODE) sh -c 'npm run lint && npx next typegen && npx tsc --noEmit'

test: build   ## lib unit tests (node --test), then smoke test: the image becomes healthy and / answers 200
	$(NODE) sh -c "node --test src/lib/*.test.ts"
	@set -e; id=$$(docker run -d --rm $(IMAGE):$(TAG)); trap 'docker stop $$id >/dev/null' EXIT; \
	for i in $$(seq 30); do [ "$$(docker inspect -f '{{.State.Health.Status}}' $$id)" = healthy ] && break; sleep 2; done; \
	code=$$(docker exec $$id node -e "fetch('http://127.0.0.1:3000/').then(r=>console.log(r.status))"); \
	echo "/ $$code"; [ "$$code" = 200 ]

build:
	docker build -t $(IMAGE):$(TAG) .
