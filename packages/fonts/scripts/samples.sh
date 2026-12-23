#!/bin/sh
# Makes src/samples.ts from the files in files/: needs Docker and a network, takes a minute.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
exec docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$here:/fonts" -w /tmp \
  python:3.14-slim sh -c 'python -m venv v && v/bin/pip install -q -r /fonts/scripts/requirements.txt && v/bin/python /fonts/scripts/samples.py'
