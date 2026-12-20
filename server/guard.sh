#!/bin/sh
# Install with guard.sql beside it. SSH forced command accepts no paths or SQL.
set -eu
set -f
cd "$(dirname "$0")"
set -- ${SSH_ORIGINAL_COMMAND:-}
[ "$#" = 4 ] || exit 2
case "$1" in check|clean) ;; *) exit 2;; esac
case "$2$3" in ''|*[!0-9]*) exit 2;; esac
[ "$2" = "${SIM_PLACE_ID:?}" ] && [ "$3" = "${SIM_ITEM_ID:?}" ] || exit 2
printf '%s\n' "$4" | grep -Eq '^[a-f0-9]{32}$' || exit 2
docker exec -i "${SIM_DB_CONTAINER:?}" sh -ec 'exec psql -XqAt -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v action="$1" -v place="$2" -v item="$3" -v run="$4"' sh "$@" < guard.sql
