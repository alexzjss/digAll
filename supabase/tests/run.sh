#!/usr/bin/env bash
# Testa as migrações num Postgres local (precisa de pgvector), com um Supabase simulado.
#   supabase/tests/run.sh            # banco "digall_test", recriado do zero
# Rode como um superusuário do Postgres (ex.: sudo -u postgres supabase/tests/run.sh).
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-digall_test}
P() { psql -q -X -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
dropdb --if-exists "$DB"
createdb "$DB"
P -f mock_supabase.sql
for f in 0001_init 0002_images 0003_reels 0004_keywords; do P -f "../migrations/$f.sql" > /dev/null 2>&1; done
P -f seed_users.sql
P -f ../migrations/0005_social.sql 2>/dev/null
P -f ../migrations/0005_social.sql 2>/dev/null   # de novo: a migração precisa poder rodar duas vezes
P -f social.sql 2>&1 | grep -E "^(psql:.*)?(NOTICE:  (ok|FALHOU)|ERROR)|PASSARAM" | sed -E 's/^psql:[^ ]+ //'
dropdb "$DB"
