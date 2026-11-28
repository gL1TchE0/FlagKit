# FlagKit Python (FastAPI). Built from ./workspace/python (start.sh copies it there).
# BUILD CONTEXT = REPO ROOT (needs shared/flags.schema.json for offline defaults).
FROM python:3.12-slim
WORKDIR /app

COPY shared ./shared
COPY workspace/python/requirements.txt ./workspace/python/
RUN pip install --no-cache-dir -r workspace/python/requirements.txt
COPY workspace/python ./workspace/python

WORKDIR /app/workspace/python
ENV PYTHONUNBUFFERED=1
EXPOSE 4000
# main.py is the Minimal or Showcase entry, activated by start.sh
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4000"]
