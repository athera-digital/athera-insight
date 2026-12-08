# ClickHouse mart contract (called from the root Makefile).
.PHONY: setup dev lint test build

CLICKHOUSE_IMAGE := clickhouse/clickhouse-server:26.8.58.3@sha256:7688192a3311f664cc0ca0629a1f8e6b89ccfd37c13622e4e7cbd9a779155f82

setup dev lint build:
	@echo "n/a"

test:   ## throwaway ClickHouse with the prod limits: DDL twice + fixture + view assertions
	@set -e; id=$$(docker run -d --rm -e CLICKHOUSE_SKIP_USER_SETUP=1 \
		-v "$(CURDIR)/config.d/limits.xml:/etc/clickhouse-server/config.d/limits.xml:ro" \
		-v "$(CURDIR)/users.d/limits.xml:/etc/clickhouse-server/users.d/limits.xml:ro" \
		-v "$(CURDIR)/../../apps/etl/src/etl/schema:/init:ro" -v "$(CURDIR)/test:/test:ro" $(CLICKHOUSE_IMAGE)); \
	trap 'docker stop $$id >/dev/null' EXIT; \
	for i in $$(seq 60); do docker exec $$id clickhouse-client -q 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done; \
	docker exec $$id /test/run.sh
