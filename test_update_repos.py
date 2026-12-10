"""The Central Deck's update check reads both of Motion Audio's GitHub accounts (10.8.3) - no network, a stand-in GitHub.
    python3 test_update_repos.py"""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.pop("CC_UPDATE_REPO", None)
import sources  # noqa: E402

answers, asked = {}, []


class GitHub(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        asked.append(self.path)
        a = answers.get(self.path.lower())
        if a is None or a == 500:
            self.send_response(404 if a is None else 500)
            self.end_headers()
            return
        body = json.dumps(a).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def rel(v, files=("central-control-source.zip", "SHA256SUMS")):
    return {"tag_name": "v" + v, "body": "notes " + v, "assets": [{"name": n, "browser_download_url": "https://example/%s/%s" % (v, n)} for n in files]}


srv = ThreadingHTTPServer(("127.0.0.1", 0), GitHub)
threading.Thread(target=srv.serve_forever, daemon=True).start()
API = "http://127.0.0.1:%d" % srv.server_address[1]
MA, WEB = "/repos/motionaudio/central-apps/releases/latest", "/repos/motionaudioorg-web/central-apps/releases/latest"
failures = 0


def check(label, cond, detail=None):
    global failures
    if cond:
        print("  ✓ " + label)
    else:
        failures += 1
        print("  ✗ %s: %s" % (label, detail))


def fresh(saved=None):
    d = tempfile.mkdtemp()
    if saved is not None:
        with open(os.path.join(d, "updates.json"), "w") as fh:
            json.dump(saved, fh)
    return sources.Updater(os.path.join(d, "updates.json"), "10.8.2", os.path.join(d, "dl"), api=API)


answers = {MA: rel("10.8.2"), WEB: rel("10.8.3")}
st = fresh().check()
check("both accounts read; the newest (10.8.3, on motionaudioorg-web) is found", st["available"] and st["latest"] == "10.8.3" and st["from"].lower().startswith("motionaudioorg-web") and len(st["repos"]) == 2, st)
answers = {MA: rel("10.9.0"), WEB: rel("10.8.3")}
st = fresh().check()
check("a newer one on MotionAudio/Central-Apps is found too", st["latest"] == "10.9.0" and st["from"] == "MotionAudio/Central-Apps", st)
answers = {MA: 500, WEB: rel("10.8.3")}
st = fresh().check()
check("one account not answering: the other is enough", st["latest"] == "10.8.3" and not st["error"], st)
answers = {WEB: rel("10.8.3")}
st = fresh().check()
check("one account without the repository (404): the other is enough", st["latest"] == "10.8.3" and not st["error"], st)
answers = {MA: 500, WEB: 500}
st = fresh().check()
check("neither answers: an error (it tries again in 10 minutes)", not st["latest"] and st["error"], st)
answers = {MA: rel("10.8.3", ("CentralControl-10.8.3-amd64.deb",)), WEB: rel("10.8.3")}
u = fresh()
st = u.check()
check("the same version on both: the copy with the Pi update in it", st["hasPi"] and u.latest["zip"] == "https://example/10.8.3/central-control-source.zip" and u.latest["sums"] == "https://example/10.8.3/SHA256SUMS", u.latest)
u = fresh({"repo": "motionaudioorg-web/central-apps", "auto": True})
check("10.8.1's saved address: the official releases, both accounts", u.cfg["repo"] == "MotionAudio/Central-Apps" and len(u.repos()) == 2, u.cfg)
check("typing either account's address: both accounts", len(fresh().save({"repo": "https://github.com/motionaudioorg-web/Central-Apps/"})["repos"]) == 2)
answers = {"/repos/church/cc/releases/latest": rel("10.9.9"), MA: rel("11.0.0")}
del asked[:]
u = fresh()
u.save({"repo": "church/cc"})
st = u.check()
check("a repo typed in by hand is the only one read", st["latest"] == "10.9.9" and asked == ["/repos/church/cc/releases/latest"], asked)
srv.shutdown()
print("\n%s" % ("%d UPDATE SOURCE CHECK(S) FAILED" % failures if failures else "ALL UPDATE SOURCE CHECKS PASSED"))
sys.exit(1 if failures else 0)
