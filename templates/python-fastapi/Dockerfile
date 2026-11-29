# FlagKit Python (FastAPI).
# Build context is the project folder inside workspace/ (e.g. workspace/<project-name>).
FROM python:3.12-slim
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . ./

ENV PYTHONUNBUFFERED=1
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
# main.py is the Minimal or Showcase entry, activated by start.sh
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4000"]
