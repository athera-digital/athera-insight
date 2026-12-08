# Standard contract — CI and Claude only ever call these targets. Everything runs in containers.
.PHONY: setup dev lint test build up down logs

APPS := apps/web apps/etl infra/clickhouse
COMPOSE ?= docker compose

setup:   ## install deps per app, copy .env
	@test -f .env || cp .env.example .env
	@for d in $(APPS); do $(MAKE) -C $$d setup || exit 1; done

dev:     ## web with hot reload on http://127.0.0.1:3000
	$(MAKE) -C apps/web dev

lint:    ## eslint + tsc (web), ruff (etl)
	@for d in $(APPS); do $(MAKE) -C $$d lint || exit 1; done

test:    ## web image smoke test, etl pytest
	@for d in $(APPS); do $(MAKE) -C $$d test || exit 1; done

build:   ## build both images
	@for d in $(APPS); do $(MAKE) -C $$d build || exit 1; done

up:
	@test -f .env || cp .env.example .env
	$(COMPOSE) up -d

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=100
