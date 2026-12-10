#!/usr/bin/env bash
# Points maia.city (apex) at GitHub Pages, www.maia.city at it too (GitHub redirects www → apex),
# next.maia.city at the staging Pages site, and api.maia.city at live's API (a Neon custom domain).
# Usage: HETZNER_API_KEY=… scripts/hetzner-dns.sh [--apply]   (without --apply: show only)
# Works with the Hetzner Cloud DNS API and falls back to the legacy dns.hetzner.com API.
# Touches only: maia.city A/AAAA, www and next.maia.city A/AAAA/CNAME, api.maia.city CNAME.
# MX, TXT, others stay.
set -euo pipefail
ZONE=maia.city
APPLY=${1:-}
A=(185.199.108.153 185.199.109.153 185.199.110.153 185.199.111.153)
AAAA=(2606:50c0:8000::153 2606:50c0:8001::153 2606:50c0:8002::153 2606:50c0:8003::153)
NEXT_CNAME=maiacitycoop.github.io.
# Live's API function on Neon: its custom domain's target (register_functions_custom_domain).
API_CNAME=fn-custom-domains.eu-central-1.aws.neon.tech.

cloud() { curl -fsS -H "Authorization: Bearer $HETZNER_API_KEY" -H 'content-type: application/json' "$@"; }
legacy() { curl -fsS -H "Auth-API-Token: $HETZNER_API_KEY" -H 'content-type: application/json' "$@"; }

if ZID=$(cloud "https://api.hetzner.cloud/v1/zones?name=$ZONE" 2>/dev/null | jq -er '.zones[0].id'); then
  API=cloud; BASE="https://api.hetzner.cloud/v1/zones/$ZID"
  echo "Hetzner Cloud DNS, zone $ZONE ($ZID). Current records:"
  cloud "$BASE/rrsets?per_page=100" | jq -r '.rrsets[] | "  \(.name) \(.type) \([.records[].value] | join(", "))"'
elif ZID=$(legacy "https://dns.hetzner.com/api/v1/zones?name=$ZONE" | jq -er '.zones[0].id'); then
  API=legacy
  echo "Hetzner DNS (legacy), zone $ZONE ($ZID). Current records:"
  legacy "https://dns.hetzner.com/api/v1/records?zone_id=$ZID" | jq -r '.records[] | "  \(.name) \(.type) \(.value)"'
else
  echo "Zone $ZONE not found with this key" >&2; exit 1
fi

echo; echo "Target: @ A ${A[*]}; @ AAAA ${AAAA[*]}; www + next CNAME $NEXT_CNAME; api CNAME $API_CNAME"
[ "$APPLY" = --apply ] || { echo "(show only; pass --apply to change)"; exit 0; }

values() { jq -cn '$ARGS.positional | map({value: .})' --args "$@"; }

if [ "$API" = cloud ]; then
  set_rrset() { # name type values...
    local name=$1 type=$2; shift 2
    if cloud "$BASE/rrsets/$name/$type" >/dev/null 2>&1; then
      cloud -X POST "$BASE/rrsets/$name/$type/actions/set_records" -d "{\"records\": $(values "$@")}" >/dev/null
    else
      cloud -X POST "$BASE/rrsets" -d "{\"name\":\"$name\",\"type\":\"$type\",\"ttl\":300,\"records\": $(values "$@")}" >/dev/null
    fi
    echo "set $name $type"
  }
  del_rrset() { cloud -X DELETE "$BASE/rrsets/$1/$2" >/dev/null 2>&1 && echo "deleted $1 $2" || true; }
  set_rrset @ A "${A[@]}"
  set_rrset @ AAAA "${AAAA[@]}"
  for h in next www; do
    del_rrset $h A; del_rrset $h AAAA
    set_rrset $h CNAME "$NEXT_CNAME"
  done
  del_rrset api A; del_rrset api AAAA
  set_rrset api CNAME "$API_CNAME"
else
  RECS=$(legacy "https://dns.hetzner.com/api/v1/records?zone_id=$ZID")
  del() { for id in $(jq -r --arg n "$1" --arg t "$2" '.records[] | select(.name==$n and .type==$t) | .id' <<<"$RECS"); do
    legacy -X DELETE "https://dns.hetzner.com/api/v1/records/$id" >/dev/null; echo "deleted $1 $2 ($id)"; done; }
  add() { legacy -X POST https://dns.hetzner.com/api/v1/records \
    -d "{\"zone_id\":\"$ZID\",\"type\":\"$2\",\"name\":\"$1\",\"value\":\"$3\",\"ttl\":300}" >/dev/null; echo "added $1 $2 $3"; }
  del @ A; del @ AAAA
  for h in next www; do del $h A; del $h AAAA; del $h CNAME; done
  for ip in "${A[@]}"; do add @ A "$ip"; done
  for ip in "${AAAA[@]}"; do add @ AAAA "$ip"; done
  add next CNAME "$NEXT_CNAME"
  add www CNAME "$NEXT_CNAME"
  del api A; del api AAAA; del api CNAME
  add api CNAME "$API_CNAME"
fi
echo "done"
