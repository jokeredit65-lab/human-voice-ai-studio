FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y \
    git \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PORT=8081

EXPOSE 8081

CMD ["python", "mithi_server.py", "--serve", "--host", "0.0.0.0", "--port", "8081"]
