// Both Motion Audio GitHub accounts (10.8.3): the website's download links and current version come from the newest
// release either account has; an account that doesn't answer is skipped. No database, a stand-in GitHub.
//   node test/repos.mjs
import http from "node:http";
let fails = 0;
const ok = (c, m, d) => { console.log((c ? "  ✓ " : "  ✗ ") + m + (c || d === undefined ? "" : "   -- " + JSON.stringify(d).slice(0, 400))); if (!c) fails++; };
let answers = {}, asked = [];
const gh = http.createServer((req, res) => {
  const p = req.url.split("?")[0].toLowerCase(); asked.push({ p, auth: req.headers.authorization || "" });
  const a = answers[p];
  if (a === 401 && req.headers.authorization) { res.writeHead(401); return res.end("{}"); }
  if (a === undefined || a === 500 || a === 401) { res.writeHead(a === 500 ? 500 : 404); return res.end("{}"); }
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(a));
});
await new Promise((r) => gh.listen(0, "127.0.0.1", r));
process.env.CC_UPDATE_API = "http://127.0.0.1:" + gh.address().port;
delete process.env.CC_UPDATE_REPO; delete process.env.BURN_REPO; delete process.env.GITHUB_TOKEN; delete process.env.BURN_GITHUB_TOKEN;
const R = await import("../src/repos.js");
const rel = (v, files) => ({ tag_name: "v" + v, assets: files.map((n) => ({ name: n, browser_download_url: "https://example/" + v + "/" + n, size: 10 })) });
const MA = "/repos/motionaudio/central-apps/releases/latest", WEB = "/repos/motionaudioorg-web/central-apps/releases/latest";
try {
  ok(R.publicRepos().join() === "MotionAudio/Central-Apps,motionaudioorg-web/Central-Apps" && R.privateRepos().join() === "MotionAudio/central-native,motionaudioorg-web/central-native", "both accounts by default (public and private repos)");
  process.env.CC_UPDATE_REPO = "church/one, https://github.com/church/two/"; ok(R.publicRepos().join() === "church/one,church/two", "CC_UPDATE_REPO: a list in their place"); delete process.env.CC_UPDATE_REPO;
  answers = { [MA]: rel("10.8.2", ["CentralUsage-10.8.2-amd64.deb"]), [WEB]: rel("10.8.3", ["CentralUsage-10.8.3-amd64.deb"]) };
  let r = await R.newestPublicRelease(); ok(r.tag_name === "v10.8.3" && r.repo === "motionaudioorg-web/Central-Apps", "the newest of both (10.8.3, motionaudioorg-web)", r);
  answers = { [MA]: rel("10.10.0", ["x"]), [WEB]: rel("10.9.0", ["x"]) };
  r = await R.newestPublicRelease(); ok(r.tag_name === "v10.10.0" && r.repo === "MotionAudio/Central-Apps", "10.10.0 is newer than 10.9.0 (numbers, not letters)", r);
  answers = { [MA]: 500, [WEB]: rel("10.8.3", ["x"]) };
  r = await R.newestPublicRelease(); ok(r.tag_name === "v10.8.3", "one account not answering: the other is enough");
  answers = { [MA]: 500, [WEB]: 500 };
  ok(await R.newestPublicRelease().then(() => false, () => true), "neither answers: an error (the site keeps its last list)");
  answers = { [MA]: rel("10.8.3", ["a"]), [WEB]: rel("10.8.3", ["b"]) };
  r = await R.newestPublicRelease(); ok(r.repo === "MotionAudio/Central-Apps", "the same version on both: the first account's copy");
  process.env.GITHUB_TOKEN = "ghp_bad"; answers = { [MA]: 401, [WEB]: rel("10.8.3", ["x"]) }; asked = [];
  r = await R.newestPublicRelease(); ok(r.tag_name === "v10.8.3" && asked.some((a) => a.auth === "Bearer ghp_bad"), "the website's token is sent along");
  answers = { [MA]: 401, [WEB]: 401 }; asked = [];
  ok(await R.newestPublicRelease().then(() => false, () => true) && asked.some((a) => !a.auth), "a token GitHub turns down: asked again without it");
  delete process.env.GITHUB_TOKEN;
  // the download links (getfile.js): the newest release's file, from whichever account has it
  process.env.PUBLIC_URL = "https://motion.test";
  answers = { [MA]: rel("10.8.2", ["CentralUsage-10.8.2-amd64.deb"]), [WEB]: rel("10.8.3", ["CentralUsage-10.8.3-amd64.deb", "CentralUsage-10.8.3-win-x64.exe"]) };
  const G = await import("../src/getfile.js");
  const f = await G.resolveApp("usage", "linux-deb");
  ok(f && f.version === "10.8.3" && f.url === "https://example/10.8.3/CentralUsage-10.8.3-amd64.deb", "/download/usage/linux-deb: the file of 10.8.3 (motionaudioorg-web)", f);
  const av = await G.available(); ok(av.version === "10.8.3" && av.apps.usage.includes("windows"), "the Downloads page: 10.8.3 and its platforms", av);
} catch (e) { ok(false, "threw: " + (e && e.stack || e)); }
gh.close();
console.log(fails ? "\n" + fails + " failed" : "\nall passed");
process.exit(fails ? 1 : 0);
