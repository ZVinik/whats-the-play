"""Protocol stand-in for the Forge helper, so client tests need no JVM. argv[1] picks the behavior:
echo (answers like the real helper; names listed in argv[2:] count as missing), hang (reads, never
answers), die (exits at once), garbage, badid, nook and noerror (malformed replies), error (answers
every request with unknown_card), graph (answers with a two-node graph echoing the request,
root_options from argv[2] so two processes can disagree), spawn (echo-like, but starts a grandchild
as the javapath launcher starts its JVM, reports its pid, and on end of input waits for it) and
spawn-exit (the same, but exits at once on end of input and leaves the grandchild)."""

import json
import subprocess
import sys

mode = sys.argv[1]
if mode == "die":
    sys.exit(3)
child = None
if mode.startswith("spawn"):
    # DEVNULL so the grandchild doesn't hold the reader's stdout pipe open after the helper exits.
    child = subprocess.Popen(
        [sys.executable, "-I", "-c", "import time; time.sleep(120)"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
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
    if mode == "noerror":
        print(json.dumps({"id": req["id"], "ok": False}), flush=True)
        continue
    if mode == "error":
        reply = {"ok": False, "error": "unknown_card", "detail": "no such card"}
    elif mode == "graph":
        root = {"id": 0, "path": [], "kind": "priority", "options": [{"label": "pass", "child": 1}]}
        end = {"id": 1, "path": [0], "kind": "end", "options": []}
        asked = {k: v for k, v in req.items() if k not in ("id", "cmd")}
        reply = {"ok": True, "status": "complete", "reason": None, "root": 0, "request": asked}
        reply |= {"root_options": int(sys.argv[2]), "nodes": [root, end]}
    elif child:
        reply = {"ok": True, "child": child.pid}
    elif req["cmd"] == "check_cards":
        reply = {"ok": True, "missing": [n for n in req["names"] if n in sys.argv[2:]]}
    else:
        reply = {"ok": True, "forge": "fake"}
    print(json.dumps({"id": req["id"]} | reply), flush=True)
if child and mode == "spawn":
    child.wait()
