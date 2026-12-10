// Where Motion Audio keeps its releases on GitHub (10.8.3). There are two accounts now, MotionAudio and
// motionaudioorg-web, and each has the public repo (Central-Apps: every app, the sound libraries, Central Tracks) and the
// private one (central-native: the boards, the pedal's SD cards, the boxes' firmware). Everything on the website that
// reads releases - the download links, the current version, the releases list, the status page, Everything, the
// Central Burner - reads both accounts and takes the newest release either one has. An account that doesn't answer (or
// doesn't have the repo) is skipped; only when none answers is it an error.
//   CC_UPDATE_REPO / BURN_REPO: one repo, or several separated by commas, in place of the two accounts (tests, a fork).
//   CC_UPDATE_API: GitHub's API address (tests point it at a stand-in).
//   GITHUB_TOKEN (optional): sent along, so GitHub allows far more requests (two accounts means twice the asking); a
//   token GitHub turns down (401) is dropped and the public repos are read without it.
export const PUBLIC_REPOS = ["MotionAudio/Central-Apps", "motionaudioorg-web/Central-Apps"];
export const PRIVATE_REPOS = ["MotionAudio/central-native", "motionaudioorg-web/central-native"];

const clean = (r) => String(r || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/+$/, "");
function fromEnv(name, fallback) {
  const list = String(process.env[name] || "").split(",").map(clean).filter((r) => /^[^/\s]+\/[^/\s]+$/.test(r));
  return list.length ? list : fallback.slice();
}
export const publicRepos = () => fromEnv("CC_UPDATE_REPO", PUBLIC_REPOS);
export const privateRepos = () => fromEnv("BURN_REPO", PRIVATE_REPOS);
export const githubApi = () => (process.env.CC_UPDATE_API || "https://api.github.com").replace(/\/+$/, "");
export const sameRepo = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

export function versionTuple(v) { const n = String(v || "").replace(/^v/i, "").match(/\d+/g) || []; return [0, 1, 2].map((i) => Number(n[i] || 0)); }
export function compareVersions(a, b) { const x = versionTuple(a), y = versionTuple(b); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] - y[i]; } return 0; }

const HEADERS = { Accept: "application/vnd.github+json", "User-Agent": "motion-audio" };
const token = () => process.env.GITHUB_TOKEN || process.env.BURN_GITHUB_TOKEN || "";
// fetch with the website's token when there is one; a token GitHub refuses: again without it
export async function ghFetch(url, { headers = HEADERS, timeout = 8000 } = {}) {
  const t = token(), withToken = t && !headers.Authorization ? Object.assign({}, headers, { Authorization: "Bearer " + t }) : headers;
  const r = await fetch(url, { headers: withToken, signal: AbortSignal.timeout(timeout) });
  if (r.status === 401 && withToken !== headers) return fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  return r;
}

// The releases of every repo in `repos`, each marked with .repo, drafts left out, newest version first (the same
// version: the first repo's copy first; byVersion: false keeps each repo's own order, for lists of other tags).
// path: what to read after /repos/<repo> ("/releases/latest" gives one release, "/releases?…" a list). Throws only
// when no repo answered.
export async function releasesOf(repos, { path = "/releases?per_page=30", api = githubApi(), headers = HEADERS, timeout = 8000, byVersion = true } = {}) {
  const answers = await Promise.allSettled(repos.map(async (repo) => {
    const r = await ghFetch(api + "/repos/" + repo + path, { headers, timeout });
    if (!r.ok) throw new Error("GitHub answered " + r.status + " for " + repo);
    const j = await r.json();
    return (Array.isArray(j) ? j : [j]).filter((x) => x && typeof x === "object").map((x) => Object.assign({}, x, { repo }));
  }));
  if (!answers.some((a) => a.status === "fulfilled")) throw (answers[0] && answers[0].reason) || new Error("no repo to read");
  const all = [];
  answers.forEach((a) => { if (a.status === "fulfilled") all.push(...a.value); });
  const kept = all.filter((x) => !x.draft);
  return byVersion ? kept.map((x, i) => [x, i]).sort((p, q) => compareVersions(q[0].tag_name, p[0].tag_name) || p[1] - q[1]).map((p) => p[0]) : kept;
}

// The newest full release of the public repos (each account's /releases/latest), or throws when none answered.
export async function newestPublicRelease(opts = {}) {
  const list = await releasesOf(publicRepos(), Object.assign({ path: "/releases/latest" }, opts));
  const rel = list.find((x) => !x.prerelease && /\d/.test(String(x.tag_name || "")));
  if (!rel) throw new Error("no release yet");
  return rel;
}
