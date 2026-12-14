#!/bin/sh
# `next start` can't serve output:"standalone" builds. Mirror the Dockerfile:
# server.js must sit next to public/, .next/static/, and the .env files —
# standalone loads env from its own dir, not the project root.
set -e
cd "$(dirname "$0")/.."

if [ ! -f .next/standalone/server.js ]; then
	echo "No standalone build found. Run: pnpm build" >&2
	exit 1
fi

mkdir -p .next/standalone/.next
cp -R public .next/standalone/
cp -R .next/static .next/standalone/.next/
for f in .env .env.local .env.production .env.production.local; do
	[ -f "$f" ] && cp "$f" .next/standalone/
done

exec node .next/standalone/server.js
