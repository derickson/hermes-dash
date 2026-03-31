#!/bin/bash
set -e

cd "$(dirname "$0")"

VENV_DIR="$HOME/.venvs/hermes-dash"

# Create venv if it doesn't exist
if [ ! -d "$VENV_DIR" ]; then
    echo "Creating virtual environment in $VENV_DIR..."
    python3 -m venv "$VENV_DIR"
fi

# Create local .venv symlink for uv/IDE discovery
if [ ! -L ".venv" ]; then
    ln -sfn "$VENV_DIR" .venv
fi

# Activate and install deps
source "$VENV_DIR/bin/activate"
pip install -q -r backend/requirements.txt

PORT=${PORT:-8050}
echo "Starting Hermes Dashboard on http://localhost:$PORT"
cd backend
uvicorn main:app --host 0.0.0.0 --port "$PORT" --reload
