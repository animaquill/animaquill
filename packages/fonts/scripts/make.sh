#!/bin/sh
# Makes the files of the built-in fonts and the catalog of them, from the originals: needs Docker and
# a network, takes about half an hour of one core and 3 GB of memory. The result is in the repository,
# so nobody needs this to build or run the editor, only to add a font.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
exec docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$here:/fonts" -w /tmp \
  python:3.14-slim sh -c 'python -m venv v && v/bin/pip install -q -r /fonts/scripts/requirements.txt && v/bin/python /fonts/scripts/make.py'
