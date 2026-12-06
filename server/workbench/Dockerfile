FROM python:3.12-slim
WORKDIR /app
COPY pyproject.toml /app/analytics/
COPY src/ /app/analytics/src/
RUN pip install --no-cache-dir /app/analytics \
    && useradd --create-home replay
USER replay
ENTRYPOINT ["python", "-m", "dota_inhouse.workbench"]
