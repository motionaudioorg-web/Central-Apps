#!/usr/bin/env node
/**
 * Central Pedal Control -> Central Swell (the pads-only pedal), and Central Swell -> Central Usage.
 * Runs the real Central Swell program (no screen, no sound card, its own ports) and the Pedal Control page with no
 * driver (the way the iPad app runs). Pedal Control sees it's a Central Swell, sends only songs with a key (with
 * their pad, cues and chord chart) and the pad sound one song uses; then a Central Usage connection gets the song,
 * its chart and the cue, and the cue moves when it's stepped.
 *   SWELL_BIN=/path/to/central-swell SWELL_SHARE=/path/to/share node test-swell-transfer.mjs
 */
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const here = path.dirname(fileURLToPath(import.meta.url));
const BIN = process.env.SWELL_BIN, SHARE = process.env.SWELL_SHARE;
if (!BIN || !SHARE) { console.log("Set SWELL_BIN and SWELL_SHARE (a share folder with fonts and pads)."); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swell-transfer-"));
let failures = 0;
async function check(label, fn) { try { await fn(); console.log("  ✓ " + label); } catch (e) { failures++; console.error("  ✗ " + label + "\n      " + String(e && e.message ? e.message.split("\n").slice(0, 8).join("\n      ") : e)); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000, every = 100) { const t0 = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch (_) { } if (Date.now() - t0 > ms) throw new Error("timed out waiting"); await wait(every); } }
function wav(seconds, rate, freq) {
  const n = Math.floor(seconds * rate), buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(0.3 * Math.sin(2 * Math.PI * freq * i / rate) * 20000), 44 + i * 2);
  return buf;
}

// Central Swell, with pairing PIN 4321
fs.mkdirSync(path.join(tmp, "home"), { recursive: true });
fs.writeFileSync(path.join(tmp, "home", "settings.json"), JSON.stringify({ pin: "4321", firstStartDone: true, screenConfirmed: true, deviceName: "Test Swell" }));
const swell = spawn(BIN, ["--share", SHARE], { env: Object.assign({}, process.env, { QT_QPA_PLATFORM: "offscreen", CENTRAL_SWELL_HOME: path.join(tmp, "home"), CENTRAL_SWELL_PORTS: "18080,18081,18094" }), stdio: ["ignore", "pipe", "pipe"] });
let slog = ""; swell.stdout.on("data", (d) => { slog += d; }); swell.stderr.on("data", (d) => { slog += d; });
await until(async () => (await fetch("http://127.0.0.1:18080/api/whoami")).ok, 15000);

const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.route(/127\.0\.0\.1:876[56]\//, (r) => r.abort());
await ctx.addInitScript(() => {
  window.CP_CONTROL = true;
  const WS = window.WebSocket;
  window.WebSocket = function (url, p) { if (/127\.0\.0\.1:876[56]/.test(url)) return new WS("ws://127.0.0.1:9/"); return new WS(url, p); };
  window.WebSocket.prototype = WS.prototype; window.WebSocket.OPEN = 1; window.WebSocket.CLOSED = 3;
});
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("file://" + path.join(here, "index.html"));
await page.waitForFunction(() => window.PPTransfer && window.PPTracks && window.PP && window.PPSheets);
const E = (fn, a) => page.evaluate(fn, a);

console.log("Central Pedal Control → Central Swell:");
await check("a set in Pedal Control: a song with sections, a chart and an imported pad sound; one in E; one with no key", async () => {
  await E(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), blob = new Blob([bytes], { type: "audio/wav" }), p = PP.project();
    p.songs = []; p.name = "Sunday";
    p.library = (p.library || []).concat([{ id: "smpcello", name: "Cello Bed.wav" }]); await PP.storeBlob("smpcello", blob);
    const pad = p.pads[PP.selected()]; pad.sampleId = "smpcello"; pad.rootKey = "D"; pad.name = "Cello Bed";
    const a = PPTracks.newSong("Goodness of God"); a.key = "Ab"; a.bpm = 63;
    const t = PPTracks.data(a); t.sections = [{ id: "x1", name: "Verse 1", bar: 1, pad: -1, page: 1 }, { id: "x2", name: "Chorus", bar: 17, pad: -1, page: 2 }, { id: "x3", name: "Bridge", bar: 33, pad: -1, page: 2 }];
    t.chartText = "{title: Goodness of God}\n[Verse 1]\n[Ab]I love Your [Db]presence\n[Chorus]\n[Ab]All my [Eb]life";
    const b = PPTracks.newSong("Way Maker"); b.key = "E"; b.bpm = 68;
    const own = JSON.parse(JSON.stringify(p.pads)); own[PP.selected()] = Object.assign(own[PP.selected()], { voice: "Shimmer Pad", sampleId: null, name: "Shimmer Pad" });
    b.padSet = { enabled: true, normalized: true, pads: own };   // this song has its own pads: a stock sound
    const c = PPTracks.newSong("New One"); c.key = "";
    PP.persistNow();
  }, wav(2, 22050, 146.8).toString("base64"));
  assert.equal(await E(() => PP.project().songs.length), 3);
});
await check("the Upload dialog sees it's a Central Swell and says what goes", async () => {
  await E(() => PPTransfer.open("up"));
  await page.fill("[data-cp=host]", "127.0.0.1:18080");
  await page.dispatchEvent("[data-cp=host]", "change");
  await page.waitForSelector("[data-cp=swellNote]:not(.hidden)", { timeout: 5000 });
  const note = await page.textContent("[data-cp=swellNote]");
  assert.match(note, /Central Swell/); assert.match(note, /2 of the 3 songs/); assert.match(note, /New One/);
  assert.ok(await E(() => document.querySelector(".cp-parts").classList.contains("hidden")), "the parts list is hidden");
});
await check("a wrong PIN is refused", async () => {
  await page.fill("[data-cp=pin]", "1111"); await page.click("[data-cp=go]");
  await until(async () => /PIN/.test(await page.textContent("[data-cp=msg]")), 5000);
});
await check("Upload: 2 songs and the pad sound arrive", async () => {
  await page.fill("[data-cp=pin]", "4321"); await page.click("[data-cp=go]");
  const msg = await until(async () => { const t = await page.textContent("[data-cp=msg]"); return /✓|Error|didn't/.test(t) ? t : null; }, 15000);
  assert.match(msg, /✓ 2 songs are on Test Swell with 1 pad sound/); assert.match(msg, /New One/);
  const who = await (await fetch("http://127.0.0.1:18080/api/whoami")).json();
  assert.equal(who.songs, 2);
});
await check("...kept on Central Swell: keys, cues, chart, its own pad recorded in D, the other song on a built-in pad", async () => {
  const s = await until(() => { const j = JSON.parse(fs.readFileSync(path.join(tmp, "home", "settings.json"), "utf8")); return j.songs && j.songs.length === 2 ? j : null; }, 5000);
  assert.deepEqual(s.songs.map((x) => x.name), ["Goodness of God", "Way Maker"]);
  assert.equal(s.songs[0].key, 8); assert.equal(s.songs[1].key, 4);
  assert.deepEqual(s.songs[0].cues.map((c) => c.name), ["Verse 1", "Chorus", "Bridge"]);
  assert.match(s.songs[0].sheet.chartText, /presence/);
  assert.match(s.songs[0].pad, /^u:Cello Bed \(D\)\.wav$/); assert.match(s.songs[1].pad, /^b:.*Shimmer/, "a stock sound -> the nearest built-in pad");
  assert.ok(fs.existsSync(path.join(tmp, "home", "pads", "Cello Bed (D).wav")));
  assert.equal(s.lastFrom.length > 0, true);
});
await check("Download from a Central Swell says there's nothing to bring back", async () => {
  await E(() => { document.querySelector("#cpTransferDialog").close(); return PPTransfer.open("down"); });
  await page.fill("[data-cp=host]", "127.0.0.1:18080"); await page.fill("[data-cp=pin]", "4321"); await page.click("[data-cp=go]");
  await until(async () => /nothing to bring back/.test(await page.textContent("[data-cp=msg]")), 5000);
});

console.log("\nCentral Swell → Central Usage:");
await check("a Central Usage connection gets the song, its chart and the first cue; stepping the cue moves it", async () => {
  const ws = new WebSocket("ws://127.0.0.1:18081"); const got = [];
  ws.onmessage = (e) => got.push(JSON.parse(e.data));
  await until(() => got.some((m) => m.type === "display"), 5000);
  assert.equal(got[0].type, "hello"); assert.equal(got[0].device, "swell");
  const d = got.find((m) => m.type === "display");
  assert.equal(d.song.name, "Goodness of God"); assert.equal(d.song.key, "Ab"); assert.equal(d.section.name, "Verse 1");
  assert.ok(d.sheet && /presence/.test(d.sheet.chartText), "the chart came with it");
  assert.deepEqual(d.sections.map((x) => x.name), ["Verse 1", "Chorus", "Bridge"]);
  ws.send(JSON.stringify({ type: "action", name: "lyricsNext", code: "4321" }));
  const d2 = await until(() => got.filter((m) => m.type === "display").find((m) => m.section && m.section.name === "Chorus"), 5000);
  assert.equal(d2.section.index, 1); assert.equal(d2.next.name, "Bridge"); assert.ok(!("sheet" in d2), "the chart isn't sent again for the same song");
  ws.send(JSON.stringify({ type: "action", name: "lyricsNext", code: "0000" }));
  await wait(400); assert.ok(!got.some((m) => m.type === "display" && m.section && m.section.name === "Bridge"), "a wrong PIN can't move it");
  ws.close();
});
await check("Pedal Control's list of pedals marks it as a Central Swell (the network beacon)", async () => {
  const dgram = await import("node:dgram"); const sock = dgram.createSocket({ type: "udp4", reuseAddr: true }); let beacon = null;
  sock.on("message", (m) => { try { const j = JSON.parse(m); if (j.kind === "swell") beacon = j; } catch (_) { } });
  await new Promise((r) => sock.bind(18094, r));
  await until(() => beacon, 6000); sock.close();
  assert.equal(beacon.cc, "central-control"); assert.equal(beacon.name, "Test Swell"); assert.equal(beacon.port, 18080);
});
await check("no page errors", () => assert.deepEqual(errors, []));

await browser.close();
swell.kill();
if (failures) console.log("\n--- Central Swell log ---\n" + slog.split("\n").slice(-25).join("\n"));
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CENTRAL SWELL TRANSFER CHECKS PASSED");
process.exit(failures ? 1 : 0);
