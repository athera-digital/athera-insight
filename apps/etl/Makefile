# ETL contract (called from the root Makefile). Everything runs in containers.
.PHONY: setup dev lint test build

IMAGE ?= ghcr.io/athera-digital/athera-insight-etl
TAG ?= dev
UV := docker run --rm -u "$$(id -u):$$(id -g)" -e HOME=/tmp -e UV_CACHE_DIR=/tmp/uv -e UV_PROJECT_ENVIRONMENT=/tmp/venv \
	-v "$(CURDIR)":/app -w /app \
	ghcr.io/astral-sh/uv:0.13.13-python3.12-trixie-slim@sha256:0a3b18a4117230da642cf79ce47ce594e8e1f3e281b8f1fdd2222b8bc827c649

setup:
	$(UV) uv sync --frozen

dev:
	$(UV) uv run --frozen etl

lint:
	$(UV) sh -c 'uv run --frozen ruff check . && uv run --frozen ruff format --check .'

test:
	$(UV) uv run --frozen pytest -q

build:
	docker build -t $(IMAGE):$(TAG) .
