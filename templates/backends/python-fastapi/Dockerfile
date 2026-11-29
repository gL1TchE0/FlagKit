# FlagKit Python (FastAPI) backend.
# Build context = the project folder (workspace/<project>), so the image can
# include the project's flags.schema.json next to the code.
FROM python:3.12-slim
WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY flags.schema.json ./
COPY backend/ ./

ENV PYTHONUNBUFFERED=1
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
# main.py is the Minimal or Showcase entry, activated by start.sh
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4000"]
