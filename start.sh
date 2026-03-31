#!/bin/bash
set -e

cd "$(dirname "$0")"

# Create venv if it doesn't exist
if [ ! -d "backend/.venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv backend/.venv
fi

# Activate and install deps
source backend/.venv/bin/activate
pip install -q -r backend/requirements.txt

PORT=${PORT:-8050}
echo "Starting Hermes Dashboard on http://localhost:$PORT"
cd backend
uvicorn main:app --host 0.0.0.0 --port "$PORT" --reload
