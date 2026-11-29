#!/bin/sh
# Caddy for the sites of compose.yaml: the editor's, the compositor's and the eight scenes' (the
# address of AQ_SITE_SCENE with {n} from 0 to 7), as AQ_CADDY_SITES of the Caddyfile.
set -eu
sites="$AQ_SITE_EDITOR, $AQ_SITE_COMPOSITOR"
for n in 0 1 2 3 4 5 6 7; do
  sites="$sites, $(printf '%s' "$AQ_SITE_SCENE" | sed "s/{n}/$n/")"
done
export AQ_CADDY_SITES="$sites"
# The address Let's Encrypt writes to about the certificates, where one is given.
export AQ_CADDY_GLOBAL=""
[ -z "${AQ_CADDY_EMAIL:-}" ] || export AQ_CADDY_GLOBAL="email $AQ_CADDY_EMAIL"
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
