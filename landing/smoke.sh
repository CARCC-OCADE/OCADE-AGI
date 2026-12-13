#!/usr/bin/env bash
# One smoke pass against production; prints PASS/FAIL per check. Exit non-zero on any failure.
B=${1:-https://ocade.in}; f=0
K=$(grep -o 'sb_publishable_[A-Za-z0-9_]*' "$(dirname "$0")/worker.mjs" | head -1)
chk(){ if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 got=$2 want=$3"; f=1; fi; }
chk home "$(curl -s -o /dev/null -w %{http_code} $B/home)" 200
chk root "$(curl -s -o /dev/null -w %{http_code} $B/)" 200
chk enter "$(curl -s -o /dev/null -w %{http_code} $B/enter)" 302
chk security "$(curl -s -o /dev/null -w %{http_code} $B/.well-known/security.txt)" 200
chk privacy "$(curl -s -o /dev/null -w %{http_code} $B/privacy)" 200
chk terms "$(curl -s -o /dev/null -w %{http_code} $B/terms)" 200
chk badmail "$(curl -s -o /dev/null -w %{http_code} -X POST -H 'content-type: application/json' -d '{"email":"x"}' $B/api/investor-interest)" 400
chk leads-noindex "$(curl -sI $B/investor-leads | grep -ci 'x-robots-tag: noindex')" 1
chk no-AI-term "$(curl -s $B/home | sed 's/<[^>]*>/ /g' | grep -cw 'AI')" 0
chk anon-read-denied "$(curl -s -o /dev/null -w %{http_code} 'https://sazhgaisyhkdbrooycdv.supabase.co/rest/v1/investor_leads?select=email' -H "apikey: $K")" 401
chk http-redirect "$(curl -s -o /dev/null -w %{http_code} http://ocade.in/)" 301
exit $f
