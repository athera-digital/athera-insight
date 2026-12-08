FROM ghcr.io/astral-sh/uv:0.13.13-python3.12-trixie-slim@sha256:0a3b18a4117230da642cf79ce47ce594e8e1f3e281b8f1fdd2222b8bc827c649 AS build
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.15.2-slim-trixie@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS runtime
RUN useradd --system --uid 10001 --no-create-home etl
COPY --from=build /app/.venv /app/.venv
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1
USER etl
CMD ["etl"]
