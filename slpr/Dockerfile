FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

RUN python manage.py collectstatic --noinput \
    && useradd --create-home --uid 10001 app \
    && chown -R app:app /app
USER app

EXPOSE 8000

# Each replica: WEB_CONCURRENCY processes x GUNICORN_THREADS threads.
# Workers are recycled after ~1000 requests to contain memory leaks; slow/hung requests time out.
# RUN_MIGRATIONS=1 keeps single-container deploys (e.g. Render) working; docker-compose runs
# migrations once in a dedicated service instead, so replicas never race each other.
CMD ["sh", "-c", "if [ \"${RUN_MIGRATIONS:-1}\" = \"1\" ]; then python manage.py migrate --noinput; fi && exec gunicorn slpr.wsgi:application --bind 0.0.0.0:8000 --workers ${WEB_CONCURRENCY:-3} --threads ${GUNICORN_THREADS:-4} --timeout ${GUNICORN_TIMEOUT:-120} --graceful-timeout 30 --keep-alive 5 --max-requests 1000 --max-requests-jitter 100 --access-logfile -"]
