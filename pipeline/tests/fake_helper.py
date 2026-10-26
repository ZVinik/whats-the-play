"""Protocol stand-in for the Forge helper, so client tests need no JVM. argv[1] picks the behavior:
echo (answers like the real helper; names listed in argv[2:] count as missing), hang (reads, never
answers), die (exits at once), error (answers every request with unknown_card)."""

import json
import sys

mode = sys.argv[1]
if mode == "die":
    sys.exit(3)
for line in sys.stdin:
    req = json.loads(line)
    if mode == "hang":
        continue
    if mode == "garbage":
        print("not json", flush=True)
        continue
    if mode == "badid":
        print(json.dumps({"id": req["id"] + 1, "ok": True}), flush=True)
        continue
    if mode == "nook":
        print(json.dumps({"id": req["id"]}), flush=True)
        continue
    if mode == "error":
        reply = {"ok": False, "error": "unknown_card", "detail": "no such card"}
    elif req["cmd"] == "check_cards":
        reply = {"ok": True, "missing": [n for n in req["names"] if n in sys.argv[2:]]}
    else:
        reply = {"ok": True, "forge": "fake"}
    print(json.dumps({"id": req["id"]} | reply), flush=True)
