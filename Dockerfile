FROM node:22-slim AS web
WORKDIR /srv/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

RUN useradd --system --uid 10001 goyo \
    && mkdir /data && chown goyo /data

WORKDIR /srv/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY db/ ../db/
COPY --from=web /srv/web/dist/ ../web/dist/

ENV GOYO_DB_PATH=/data/goyo.db
USER goyo
EXPOSE 8000

# 요청 제한·로그인 잠금이 프로세스 메모리에 있어 worker는 반드시 1개여야 한다.
CMD ["gunicorn", "--workers", "1", "--worker-class", "gthread", "--threads", "8", "--bind", "0.0.0.0:8000", "app:app"]
