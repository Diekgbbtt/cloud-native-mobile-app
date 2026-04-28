FROM python:3.11

WORKDIR /app

COPY event/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY _shared /app/_shared
COPY event /app

RUN useradd -r -s /bin/false localUser && chown -R localUser /app
USER localUser

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${SERVICE_PORT:-8000}"]
