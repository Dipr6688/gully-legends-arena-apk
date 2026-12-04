const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const websiteRoot = path.resolve(process.env.DOME_WEBSITE_ROOT || path.join(root, "../../gully-legends-prague-indoor-xp"));
const html = readFileSync(path.join(root, "app/src/main/assets/index.html"), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const startup = script.indexOf("\nload();");
assert(startup > 0);

// Load the website's real TypeScript calculator and contract in memory. Do not
// run a website build, use stale generated output, or write to that worktree.
function loadWebsite() {
  const ts = require(path.join(websiteRoot, "node_modules/typescript"));
  const originalResolve = Module._resolveFilename;
  const originalTS = Module._extensions[".ts"];
  Module._resolveFilename = function (request, parent, ...args) {
    if (parent?.filename.startsWith(websiteRoot + path.sep) && request.startsWith("@/")) {
      request = path.join(websiteRoot, request.slice(2));
    }
    return originalResolve.call(this, request, parent, ...args);
  };
  Module._extensions[".ts"] = (module, filename) => {
    const source = readFileSync(filename, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    });
    module._compile(outputText, filename);
  };
  try {
    return {
      ...require(path.join(websiteRoot, "lib/app-sync/assemble-pending-import.ts")),
      ...require(path.join(websiteRoot, "lib/indoor-xp.ts"))
    };
  } finally {
    Module._resolveFilename = originalResolve;
    if (originalTS) Module._extensions[".ts"] = originalTS;
    else delete Module._extensions[".ts"];
  }
}
const website = loadWebsite();
const date = "2026-12-03T14:00:00.000Z";
const A = ["dipanjan", "aninda", "chaitanya-2", "amrit"];
const B = ["rohit", "arunabha", "dheeraj", "gaurav"];
const plain = (value) => JSON.parse(JSON.stringify(value));
const run = (r = 0, extras = {}) => ({ t: "run", r, ...extras });
const bowler = (id) => ({ t: "bowler", id });
const drop = (fielderId) => [{ type: "dropped_catch", fielderId }];

function app(storage = new Map()) {
  const elements = new Map();
  const alerts = [];
  function el(id) {
    if (!elements.has(id)) {
      const classes = new Set(), attrs = new Map();
      elements.set(id, {
        value: "", innerHTML: "", textContent: "", style: {}, children: [{}, {}],
        setAttribute: (name, value) => attrs.set(name, value),
        getAttribute: (name) => attrs.get(name),
        classList: {
          add: (value) => classes.add(value),
          remove: (value) => classes.delete(value),
          contains: (value) => classes.has(value),
        },
      });
    }
    return elements.get(id);
  }
  const ctx = vm.createContext({
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    document: { getElementById: el, querySelectorAll: () => [] },
    location: { protocol: "https:", host: "www.gullylegends.eu" },
    scrollTo() {}, alert: (message) => alerts.push(message),
  });
  ctx.window = ctx;
  vm.runInContext(script.slice(0, startup), ctx, { filename: "index.html" });
  ctx.load();
  return { ctx, el, alerts, storage };
}

function match({
  a = A, b = B, shared = null, helpers = [], two = false, overs = 1, potm = null,
  batA = a[0], batB = b[0],
  first = [bowler(b[0]), run(6), ...Array.from({ length: 5 }, () => run())],
  second = [bowler(a[1]), ...Array.from({ length: 6 }, () => run())],
} = {}) {
  return {
    id: 1, offlineMatchId: "apk-dome-test", syncVersion: 1,
    startedAt: date, date, completedAt: date, matchDate: date.slice(0, 10), matchName: "Dome parity",
    venue: "The Dome", venueId: "indoor-dome", indoorScoringVersion: 1,
    isDemo: false, finished: true, stage: "done", current: 1, potm,
    overs, battingMode: two ? "two_batter" : "single_batter", rules: { wide: true, nb: true },
    teamA: { name: "Team A", ids: shared ? [...a, shared] : [...a] },
    teamB: { name: "Team B", ids: shared ? [...b, shared] : [...b] },
    shared, helpers,
    innings: [
      { batting: "A", openers: { s: batA, ns: two ? a[1] : null }, events: first },
      ...(second ? [{ batting: "B", openers: { s: batB, ns: two ? b[1] : null }, events: second }] : []),
    ],
  };
}

function assertParity(ctx, m) {
  const converted = plain(ctx.convertMatch(m));
  assert(website.isAppSyncMatchPayload(converted));
  const assembled = website.assemblePendingImportMatch({
    payload: converted, indoorEnabled: true, playerOfMatchId: m.potm ?? null
  });
  assert(assembled.ok, JSON.stringify(assembled.validationResult.errors));
  const preview = ctx.computeXP(m);
  assert.equal(preview.recommended, assembled.pomRecommendation.recommendedPlayerId);
  for (const { playerId, xpBreakdown: xp } of assembled.derivedMatch.finalisedPlayerRecords) {
    const actual = preview.players[playerId];
    assert(actual, playerId);
    for (const [siteKey, apkKey] of [
      ["battingRunsXP","runsXP"], ["battingMilestoneXP","milestone"], ["duckPenaltyXP","duck"],
      ["battingBoundaryXP","boundaryXP"], ["battingStrikeRateXP","strikeRateXP"],
      ["rawBattingPoints","rawBattingPoints"], ["wicketXP","wicketXP"], ["hatTrickXP","hatTrickXP"],
      ["rawBowlingPoints","rawBowlingPoints"], ["overQualityXP","overQualityXP"],
      ["rawPositiveOverQualityPoints","rawPositiveOverQualityPoints"],
      ["rawNegativeOverQualityPoints","rawNegativeOverQualityPoints"],
      ["rawFieldingPoints","rawFieldingPoints"], ["fieldingXP","fieldXP"], ["droppedCatchXP","droppedCatchXP"],
      ["participationXP","participation"], ["winBonusXP","win"], ["playerOfMatchXP","potm"], ["awardedXP","total"],
    ]) {
      // JSON represents the website's -0 for zero drops as ordinary 0.
      assert.equal((actual[apkKey] ?? 0) + 0, (xp[siteKey] ?? 0) + 0, `${playerId} ${siteKey}`);
    }
  }
  for (const [index, innings] of [assembled.derivedMatch.innings.first, assembled.derivedMatch.innings.second].entries()) {
    const local = ctx.getView(m, index);
    assert.deepEqual([local.score, local.wickets, local.extras, local.balls], [
      innings.runs, innings.wicketsLost, innings.extras, Math.round(innings.completedOvers * 6),
    ]);
  }
  assert(!("xpBreakdown" in converted) && !("xpRuleVersion" in converted));
  return { converted, preview, assembled };
}

function allOvers(count, bowl, score = () => run()) {
  return Array.from({ length: count }, (_, n) => [
    bowler(bowl[n % bowl.length]),
    ...Array.from({ length: 6 }, (_, index) => score(n, index)),
  ]).flat();
}

function live(a, opts = {}) {
  a.ctx.active = match({ first: [bowler(B[0])], second: null, ...opts });
  Object.assign(a.ctx.active, { stage: "live", current: 0, finished: false });
  a.ctx.navStack = ["home", "score"];
  a.ctx.sync();
}

test("venue setup defaults to The Dome, persists it through reload and completion, and never rewrites legacy venues", () => {
  const a = app();
  const { ctx } = a;
  ctx.prepareMatchSetup(null);
  assert.equal(a.el("venueInput").value, "indoor-dome");
  assert.match(html, /<option value="indoor-dome" selected>The Dome<\/option>/);
  a.el("oversInput").value = "1";
  ctx.pickState = Object.fromEntries([...A.map((id) => [id, "A"]), ...B.map((id) => [id, "B"])]);
  ctx.setMode("single_batter");
  ctx.setupDone();
  assert.deepEqual(a.alerts, []);
  const restored = app(a.storage);
  assert.equal(restored.ctx.active.venueId, "indoor-dome");
  assert.equal(restored.ctx.active.indoorScoringVersion, 1);
  assert.equal(restored.ctx.active.syncState, "legacy_local");
  assert.equal(restored.ctx.active.stage, "toss");
  restored.ctx.beginInnings("A", 1);
  restored.ctx.openSel = { s: A[0], ns: null, bw: B[0] };
  restored.ctx.openersDone();
  restored.ctx.addRun(6);
  for (let i=0;i<5;i++) restored.ctx.addRun(0);
  restored.ctx.startSecondInnings();
  restored.ctx.openSel = { s: B[0], ns: null, bw: A[1] };
  restored.ctx.openersDone();
  for (let i=0;i<6;i++) restored.ctx.addRun(0);
  restored.ctx.finishMatch(null);
  const loaded = app(a.storage);
  const saved = loaded.ctx.matches[0];
  assert.equal(saved.venueId, "indoor-dome");
  assert.equal(assertParity(loaded.ctx, saved).converted.indoorScoringVersion, 1);
  assert.equal(saved.syncState, "legacy_local");
  assert.match(loaded.ctx.matchSummaryHTML(saved, false), /onclick="requestDomeSync\(\d+\)">Review &amp; sync this Dome match/);
  assert.equal(loaded.ctx.pendingMatches().length, 0);
  loaded.ctx.prepareMatchSetup(loaded.ctx.previousSetupTemplate());
  assert.equal(loaded.el("venueInput").value, "indoor-dome");
  const legacy = { ...plain(saved), venue: "The Dome" };
  delete legacy.venueId;
  delete legacy.indoorScoringVersion;
  assert.equal(loaded.ctx.computeXP(legacy).ruleVersion, "v2");
  assert.equal(loaded.ctx.convertMatch(legacy).venueId, undefined);
  assert.equal(loaded.ctx.convertMatch(legacy).indoorScoringVersion, undefined);
  assert.equal(legacy.venue, "The Dome");
});

test("explicit Open Field is retained on resume, but Previous Teams starts at The Dome", () => {
  const a = app();
  a.ctx.prepareMatchSetup(null);
  a.el("venueInput").value = "open-field";
  a.ctx.pickState = Object.fromEntries([...A.map((id) => [id, "A"]), ...B.map((id) => [id, "B"])]);
  a.ctx.setupDone();
  const restored = app(a.storage);
  assert.equal(restored.ctx.active.venueId, "open-field");
  assert.equal(restored.ctx.resumeMatch(), undefined);
  assert.equal(restored.ctx.active.venueId, "open-field");
  restored.ctx.matches = [{ ...restored.ctx.active, finished: true }];
  const template = restored.ctx.previousSetupTemplate();
  assert.ok(template);
  restored.ctx.prepareMatchSetup(template);
  assert.equal(restored.el("venueInput").value, "indoor-dome");
  assert.equal(restored.ctx.matches[0].venueId, "open-field");
});

test("saved Dome matches never re-enter the queue on reload or editing", async () => {
  const saved = { ...match(), syncState: "pending_sync", lastUploadedSyncVersion: 3 };
  const storage = new Map([["gla_matches", JSON.stringify([saved])]]);
  const { ctx } = app(storage);
  const local = ctx.matches[0];
  assert.equal(local.syncState, "pending_sync");
  ctx.editingMatchId = local.id;
  ctx.setPotm("chaitanya-2");
  assert.equal(ctx.matches[0].syncState, "pending_sync");
  assert.equal(ctx.matches[0].syncVersion, saved.lastUploadedSyncVersion + 1);
  assert.deepEqual(plain(ctx.matches[0].innings), saved.innings);
  assert.equal(await ctx.syncMatch(local), false);
  assert.equal(ctx.pendingMatches().length, 0);
});

test("incomplete and unsupported Dome contracts stay local instead of uploading as Open Field", async () => {
  const { ctx } = app();
  ctx.fetch = () => assert.fail("Dome data reached fetch");
  for (const payload of [
    { venueId: "indoor-dome" }, { venue: "The Dome" }, { indoorScoringVersion: 1 },
    { venueId: "indoor-dome", indoorScoringVersion: 2 },
  ]) {
    const response = await ctx.api("/api/app-sync/match", payload, "test-only");
    assert.equal(response.j.code, "unsupported_dome_scoring");
    assert.equal(ctx.canConfirmDomeSync({ ...payload, finished: true, syncState: "legacy_local" }), false);
  }
});

function installReviewFixture(ctx) {
  const rows = new Map(), attempts = [];
  let loseNextResponse = false;
  ctx.settings.accessToken = "fixture-user-token";
  ctx.fetch = async (url, opts) => {
    assert.equal(url, "/api/app-sync/match");
    assert.equal(opts.method, "POST");
    assert.equal(opts.headers.Authorization, "Bearer fixture-user-token");
    const body = JSON.parse(opts.body);
    attempts.push(body);
    assert(website.isAppSyncMatchPayload(body));
    const assembly = website.assemblePendingImportMatch({ payload: body, indoorEnabled: true });
    assert(assembly.ok, JSON.stringify(assembly.validationResult.errors));
    assert(!["xp", "xpBreakdown", "xpRuleVersion", "awardedXP", "playerOfMatchId", "finalisedPlayerRecords"].some(key => key in body));
    const existing = rows.get(body.offlineMatchId);
    const row = {
      ok: true, importId: existing?.importId ?? "local-import-" + (rows.size+1),
      reviewStatus: existing?.reviewStatus === "finalised" ? "correction_pending" : "pending_review",
      syncVersion: body.syncVersion,
    };
    const result = existing && existing.syncVersion >= body.syncVersion ? existing : row;
    rows.set(body.offlineMatchId, result);
    if (loseNextResponse) { loseNextResponse = false; throw new Error("local test: response lost after server receipt"); }
    return { status: 200, json: async () => result };
  };
  return { rows, attempts, loseResponse() { loseNextResponse = true; } };
}

test("an explicit confirmation sends one saved Dome match to Pending Review with unchanged delivery evidence", async () => {
  const old = { ...match({ first: [
    bowler(B[0]), run(4, { boundary:"four" }),
    run(6, { boundary:"six", fieldingEvents:drop(B[1]) }),
    ...Array.from({ length:4 }, () => run()),
  ] }), syncState:"legacy_local", result:"Team A won" };
  const second = { ...match(), id:2, offlineMatchId:"apk-dome-other", syncState:"pending_sync" };
  const saved = new Map([["gla_matches", JSON.stringify([old,second])]]);
  const a = app(saved), { ctx } = a;
  const fixture = installReviewFixture(ctx);
  ctx.viewMatch(1);
  assert.match(a.el("matchViewBody").innerHTML,/requestDomeSync\(1\)/);
  ctx.requestDomeSync(1);
  assert.match(a.el("modal").innerHTML,/Only this match will upload/);
  assert.match(a.el("modal").innerHTML,/confirmDomeSync\(1,1\)/);
  ctx.closeModal();
  assert.equal(fixture.attempts.length,0);
  assert.equal(ctx.pendingMatches().length,0);
  assert.equal(await ctx.syncMatch(ctx.matches[0]),false);
  assert.equal(ctx.confirmDomeSync(1,0),undefined);
  const upload = ctx.confirmDomeSync(1,1);
  assert.equal(ctx.confirmDomeSync(1,1),undefined);
  assert.equal(await upload,true);
  assert.equal(fixture.attempts.length,1);
  const body = fixture.attempts[0];
  assert.deepEqual([body.offlineMatchId,body.syncVersion,body.venueId,body.indoorScoringVersion],
    [old.offlineMatchId,old.syncVersion,"indoor-dome",1]);
  assert.deepEqual(body.inningsAEvents.slice(0,2).map(event=>event.boundary),["four","six"]);
  assert.deepEqual(body.inningsAEvents[1].fieldingEvents,drop(B[1]));
  assert.deepEqual(plain(ctx.matches[0].innings),old.innings);
  assert.equal(fixture.rows.size,1);
  assert.equal(ctx.matches[0].syncState,"pending_review");
  assert.equal(ctx.matches[1].syncState,"pending_sync");
  assert.match(a.el("matchViewBody").innerHTML,/Waiting for Admin review/);
  assert.doesNotMatch(a.el("matchViewBody").innerHTML,/requestDomeSync\(1\)/);
  const reopened = app(saved).ctx;
  assert.equal(reopened.matches[0].syncState,"pending_review");
  assert.equal(reopened.matches[0].importId,fixture.rows.get(old.offlineMatchId).importId);
  assert.equal(reopened.pendingMatches().length,0);
});

test("a lost response retries the same Dome ID and version; later edits send a new revision", async () => {
  const a = app(), { ctx } = a;
  const m = { ...match(), syncState:"legacy_local" };
  ctx.matches = [m];
  const fixture = installReviewFixture(ctx);
  fixture.loseResponse();
  assert.equal(await ctx.confirmDomeSync(1,1),false);
  assert.equal(m.syncState,"sync_failed");
  assert.equal(m.lastAttemptedSyncVersion,1);
  assert.equal(await ctx.confirmDomeSync(1,1),true);
  assert.deepEqual(fixture.attempts[0],fixture.attempts[1]);
  assert.equal(fixture.rows.size,1);
  const before = m.importId;
  fixture.rows.get(m.offlineMatchId).reviewStatus="finalised";
  ctx.markMatchChangedForSync(m);
  assert.equal(m.syncVersion,2);
  assert.equal(ctx.pendingMatches().length,0);
  assert.equal(await ctx.confirmDomeSync(1,2),true);
  assert.equal(m.syncState,"correction_pending");
  assert.equal(fixture.rows.size,1);
  assert.equal(m.importId,before);
});

test("editing after an interrupted Dome upload advances the version on reload without automatic sync", () => {
  const m = { ...match(), syncState:"uploading", lastAttemptedSyncVersion:1 };
  const old = { ...match(), id:2, syncState:"legacy_local", venue:"The Dome" };
  delete old.venueId;
  delete old.indoorScoringVersion;
  const { ctx } = app(new Map([["gla_matches",JSON.stringify([m,old])]]));
  assert.equal(ctx.matches[0].syncState,"sync_failed");
  assert.deepEqual(plain(ctx.matches[0].innings),m.innings);
  ctx.markMatchChangedForSync(ctx.matches[0]);
  assert.equal(ctx.matches[0].syncVersion,2);
  assert.equal(ctx.matches[1].venue,"The Dome");
  assert.equal(ctx.canConfirmDomeSync(ctx.matches[1]),false);
  assert.equal(ctx.pendingMatches().length,0);
});

test("manual sync uploads only Open Field and leaves a Dome record out of the queue", async () => {
  const { ctx } = app();
  const dome = { ...match(), syncState: "sync_failed" };
  const outdoor = { ...match(), offlineMatchId: "apk-outdoor-test", venueId: "open-field",
    venue: "Open Field", syncState: "pending_sync" };
  delete outdoor.indoorScoringVersion;
  ctx.matches = [dome, outdoor];
  ctx.settings.accessToken = "test-only";
  const requests = [];
  ctx.fetch = async (url, opts) => {
    requests.push({ url, opts });
    return { status: 200, json: async () => ({ ok: true, importId: "fixture-import" }) };
  };
  assert.deepEqual(Array.from(ctx.pendingMatches()), [outdoor]);
  ctx.syncAll(true);
  await new Promise(setImmediate);
  assert.equal(ctx.syncing, false);
  assert.deepEqual(requests.map(({ url }) => url), ["/api/app-sync/match", "/api/app-sync/roster"]);
  const payload = JSON.parse(requests[0].opts.body);
  assert.equal(payload.offlineMatchId, outdoor.offlineMatchId);
  assert.equal(payload.venueId, "open-field");
  assert.equal(outdoor.syncState, "pending_review");
  assert.equal(dome.syncState, "sync_failed");
});

test("Dome pads attach automatic boundary evidence and optional drops without adding deliveries", () => {
  const a = app();
  const { ctx } = a;
  live(a, { overs: 3 });
  assert.doesNotMatch(html, /Confirm boundary|toggleDomeBoundary/);
  assert.equal(a.el("domeDropBtn").style.display, "block");
  assert.equal(a.el("domeDropBtn").disabled, false);
  assert.equal(a.el("domeDropBtn").getAttribute("aria-pressed"), "false");
  ctx.openDomeDropPicker();
  assert.match(a.el("modal").innerHTML, /Arunabha/);
  assert.doesNotMatch(a.el("modal").innerHTML, /Dipanjan/);
  ctx.selectDomeDrop(B[1]);
  ctx.addRun(4);
  assert.equal(ctx.curInn().events.at(-1).boundary, "four");
  for (const runs of [4, 6]) {
    ctx.selectDomeDrop(B[1]);
    ctx.addRun(runs);
    assert.equal(a.el("domeDropBtn").getAttribute("aria-pressed"), "false");
  }
  ctx.selectDomeDrop(B[1]); ctx.addRun(0);
  ctx.selectDomeDrop(B[1]); ctx.addRun(1);
  ctx.selectDomeDrop(B[1]); ctx.pushEv({ t: "nb", r: 4 });
  ctx.addWide();
  const scored = ctx.curState();
  assert.deepEqual([scored.score, scored.balls, scored.extras, scored.fielding[B[1]].drops], [21, 5, 2, 6]);
  assert.deepEqual([scored.batsmen[A[0]].fours, scored.batsmen[A[0]].sixes, scored.batsmen[A[0]].balls], [3, 1, 6]);
  const shipped = plain(ctx.convertMatch(ctx.active));
  assert.equal(shipped.inningsAEvents.length, 7);
  assert.deepEqual(shipped.inningsAEvents.map((e) => e.boundary), ["four", "four", "six", undefined, undefined, "four", undefined]);
  assert.equal(shipped.inningsAEvents.at(-2).extraType, "no_ball");
  assert.equal(shipped.inningsAEvents.at(-2).legalDelivery, false);
  assert.equal(shipped.inningsAEvents.at(-1).fieldingEvents, undefined);
  ctx.pushEv({ t: "nb", r: 0 });
  assert.deepEqual(plain(ctx.convertMatch(ctx.active).inningsAEvents.at(-1)).batterRuns, 0);
  assert.equal(ctx.convertMatch(ctx.active).inningsAEvents.at(-1).boundary, undefined);
  ctx.undo();
  ctx.undo();
  ctx.undo();
  const reloaded = app(a.storage);
  assert.equal(reloaded.ctx.active.venueId, "indoor-dome");
  assert.equal(reloaded.ctx.curState().fielding[B[1]].drops, 5);
  assert.deepEqual(plain(reloaded.ctx.curInn().events.at(-1).fieldingEvents), drop(B[1]));
});

test("automatic Dome four and six yield 5 and 8 batting XP; Undo removes only the last boundary", () => {
  const a = app();
  const { ctx } = a;
  live(a, { overs: 3 });
  ctx.addRun(4);
  assert.equal(ctx.computeXP(ctx.active).players[A[0]].bat, 5);
  ctx.addRun(6);
  let batter = ctx.computeXP(ctx.active).players[A[0]];
  assert.deepEqual([batter.bat, batter.rawBattingPoints, batter.boundaryXP], [13, 13, 3]);
  ctx.undo();
  batter = ctx.computeXP(ctx.active).players[A[0]];
  assert.deepEqual([batter.bat, batter.boundaryXP], [5, 1]);
  assert.deepEqual(Array.from(ctx.convertMatch(ctx.active).inningsAEvents, (e) => e.boundary), ["four"]);
});

test("old Dome deliveries without boundary flags are not reclassified on reload or replay", () => {
  const historical = match();
  const storage = new Map([["gla_matches", JSON.stringify([historical])]]);
  const { ctx } = app(storage);
  const saved = ctx.matches[0];
  assert.equal(saved.innings[0].events[1].boundary, undefined);
  assert.equal(ctx.convertMatch(saved).inningsAEvents[0].boundary, undefined);
  assert.equal(ctx.computeXP(saved).players[A[0]].boundaryXP, 0);
});

for (const [two, who, dropFielder] of [[true, "striker", B[1]], [true, "nonstriker", B[2]], [false, "striker", B[1]]]) {
  test(`drop plus ${who} run-out in ${two ? "two" : "single"} batter mode with ${dropFielder === B[2] ? "same" : "different"} fielders`, () => {
    const a = app();
    const { ctx } = a;
    live(a, { two });
    ctx.selectDomeDrop(dropFielder);
    ctx.startRunOut(who);
    ctx.runOutSetRuns(1);
    ctx.runOutSetFielder(B[2]);
    assert.match(a.el("modal").innerHTML, /Chaitanya2/);
    ctx.runOutSetNewBatter(A[2]);
    if (two) {
      const survivor = who === "striker" ? A[1] : A[0];
      ctx.runOutSetNextStriker(survivor);
      assert.equal(ctx.curState().striker, survivor);
      assert.equal(ctx.curState().nonStriker, A[2]);
    } else {
      assert.equal(ctx.curState().striker, A[2]);
      assert.equal(ctx.curState().nonStriker, null);
    }
    const local = ctx.curState();
    assert.deepEqual([local.score, local.wickets, local.balls, local.bowlers[B[0]].wickets], [1, 1, 1, 0]);
    for (let i = 0; i < 5; i++) ctx.addRun(0);
    ctx.startSecondInnings();
    ctx.openSel = { s: B[0], ns: two ? B[1] : null, bw: A[1] };
    ctx.openersDone();
    ctx.addRun(2);
    const result = assertParity(ctx, ctx.active);
    const delivery = result.converted.inningsAEvents[0];
    assert.deepEqual(delivery.fieldingEvents, drop(dropFielder));
    assert.deepEqual([delivery.wicket.fielderId, delivery.wicket.dismissedPlayerId, delivery.wicket.newBatterId, delivery.wicket.completedRuns],
      [B[2], who === "striker" ? A[0] : A[1], A[2], 1]);
    assert.equal(result.preview.players[B[2]].rawFieldingPoints, dropFielder === B[2] ? 5 : 8);
    assert.deepEqual(a.alerts, []);
  });
}

test("Dome batting thresholds, milestones, duck stacks and career cap match the committed website", () => {
  const { ctx } = app();
  for (let runs = 0; runs <= 160; runs++) {
    assert.equal(ctx.domeMilestoneXP(runs), website.INDOOR_XP_RULES.milestones.reduce((sum, [limit, xp]) => sum + (runs >= limit ? xp : 0), 0));
  }
  for (const balls of [1, 3, 4, 5, 6, 10, 10000]) {
    for (const runs of [0, 1, 2, 5, 7, 12, 15, 4999, 5000, 6999, 7000, 11999, 12000, 14999, 15000]) {
      assert.equal(ctx.domeStrikeRateXP(runs, balls), website.getIndoorStrikeRateXP(runs, balls));
    }
  }
  for (const index of [0, 2, 3, 4, 5]) {
    const m = match({ first: [bowler(B[0]), ...Array.from({ length: 6 }, (_, i) =>
      i === index ? { t: "wicket", who: "striker", kind: "bowled", next: A[1] } : run()
    )] });
    const { preview } = assertParity(ctx, m);
    assert.equal(preview.players[A[0]].rawBattingPoints, index < 4 ? -3 : -7);
  }
  assert.equal(assertParity(ctx, match({ first: [bowler(B[0]), ...Array.from({ length: 6 }, () => run())] }))
    .preview.players[A[0]].rawBattingPoints, -4);
  const m = match({
    overs: 4, potm: A[0],
    first: allOvers(4, B, (o, i) => o * 6 + i < 13 ? run(6, { boundary: "six" }) : run()),
    second: allOvers(4, [A[1], A[2]]),
  });
  const xp = assertParity(ctx, m).preview.players[A[0]];
  assert.deepEqual([xp.runsXP, xp.milestone, xp.boundaryXP, xp.strikeRateXP, xp.rawBattingPoints, xp.total], [75, 30, 26, 5, 139, 160]);
});

test("every Dome over bracket, incomplete-over quality, wicket, hat-trick, catch and stumping match the website", () => {
  const { ctx } = app();
  for (let runs = 0; runs <= 38; runs++) assert.equal(ctx.domeOverQualityPoints(runs), website.getIndoorOverQualityXP(runs));
  const m = match({ first: [
    bowler(B[0]), run(1),
    { t: "wicket", who: "striker", kind: "caught", fielder: B[1], next: A[1] },
    { t: "wicket", who: "striker", kind: "stumped", fielder: B[1], next: A[2] },
    { t: "wicket", who: "striker", kind: "bowled", next: A[3] },
    { t: "wicket", who: "striker", kind: "bowled" },
  ] });
  const { preview } = assertParity(ctx, m);
  assert.deepEqual([preview.players[B[0]].wicketXP, preview.players[B[0]].hatTrickXP, preview.players[B[0]].overQualityXP], [40, 15, 0]);
  assert.equal(preview.players[B[1]].rawFieldingPoints, 14);
});

test("Dome bowling quality caps and fielding deductions are separate; the match floor and ceiling match the website", () => {
  const { ctx } = app();
  const m = match({
    overs: 20,
    first: allOvers(20, B.slice(0, 2), (o) => o >= 14 && o % 2 === 0 ? run(5) : run()),
    second: allOvers(20, A.slice(1, 3), (o, i) => o * 6 + i < 20 ? run(0, { fieldingEvents: drop(A[3]) }) : run()),
  });
  const { preview } = assertParity(ctx, m);
  assert.deepEqual([
    preview.players[B[0]].rawPositiveOverQualityPoints, preview.players[B[0]].rawNegativeOverQualityPoints,
    preview.players[B[0]].overQualityXP, preview.players[A[3]].fieldXP, preview.players[A[3]].total,
  ], [35, -45, 10, -60, -15]);
});

test("positive fielding is capped before drops and the Dome POM preview preserves ties", () => {
  const { ctx } = app();
  const a = [...A, "dipayan", "dileep", "saurav", "utpal"];
  const b = [...B, "debraj", "soman", "madhab", "badhan"];
  const caught = (next) => ({ t: "wicket", who: "striker", kind: "caught", fielder: b[1], next });
  const m = match({
    a, b, overs: 2,
    first: [
      bowler(b[0]), run(6, { fieldingEvents: drop(b[1]) }), ...a.slice(1, 6).map(caught),
      bowler(b[1]), caught(a[6]), caught(a[7]), run(0, { fieldingEvents: drop(b[1]) }), run(), run(), run(),
    ],
    second: allOvers(2, a.slice(1, 3)),
  });
  const { preview } = assertParity(ctx, m);
  assert.deepEqual([preview.players[b[1]].rawFieldingPoints, preview.players[b[1]].fieldXP], [36, 34]);
  const tied = assertParity(ctx, match({
    batB: B[1], first: allOvers(1, [B[0]]), second: allOvers(1, [A[1]]),
  }));
  assert.equal(tied.preview.tie, true);
  assert.equal(tied.converted.pomRecommendationPlayerId, null);
});

test("Dome Shared Player gets separate innings bonuses, no win bonus and one award; Fielding Helper can drop or catch", () => {
  const { ctx } = app();
  const shared = "biplab";
  const m = match({
    shared, helpers: [A[3]], batA: shared, batB: shared,
    first: [
      bowler(B[0]), run(6, { boundary: "six", fieldingEvents: drop(A[3]) }),
      { t: "wicket", who: "striker", kind: "caught", fielder: A[3], next: A[0] },
      ...Array.from({ length: 4 }, () => run()),
    ],
    second: [bowler(A[1]), run(4, { boundary: "four" }), run(), run(), run(), run(4, { boundary: "four" })],
  });
  const { preview, assembled } = assertParity(ctx, m);
  assert.deepEqual([preview.players[shared].boundaryXP, preview.players[shared].rawBattingPoints, preview.players[shared].win], [4, 23, 0]);
  assert.equal(assembled.derivedMatch.finalisedPlayerRecords.filter((row) => row.playerId === shared).length, 1);
  assert.equal(preview.players[A[3]].rawFieldingPoints, 3);
});

test("late-player Dome eligibility survives multiple illegal events after the over boundary and matches website replay", () => {
  const a = app();
  const { ctx } = a;
  live(a, { overs: 2 });
  assert.ok(!ctx.fielderChoices(ctx.curState(), "drop").some(({ id }) => id === "biplab"));
  ctx.addRun(6);
  for (let i = 0; i < 5; i++) ctx.addRun(0);
  ctx.pushEv(bowler(B[1]));
  ctx.addWide();
  ctx.pushEv({ t: "nb", r: 0 });
  ctx.openLatePlayers();
  ctx.toggleLatePlayer("biplab");
  ctx.continueLatePlayers();
  ctx.applyLatePlayers();
  const transition = plain(ctx.active.rosterTransitions.at(-1));
  assert.deepEqual([transition.eventIndex, transition.sharedPlayerId], [10, "biplab"]);
  ctx.selectDomeDrop("biplab");
  ctx.addRun(0);
  for (let i = 0; i < 5; i++) ctx.addRun(0);
  ctx.startSecondInnings();
  ctx.openSel = { s: B[0], ns: null, bw: A[1] };
  ctx.openersDone();
  ctx.addRun(6);
  ctx.addRun(3);
  const { converted, preview } = assertParity(ctx, ctx.active);
  assert.equal(converted.rosterTransitions.at(-1).eventIndex, 8);
  assert.deepEqual(converted.inningsAEvents[8].fieldingEvents, drop("biplab"));
  assert.equal(preview.players.biplab.droppedCatchXP, -3);
  assert.deepEqual(plain(ctx.active.rosterTransitions.at(-1)), transition, "sync did not rewrite stored boundary");
});

test("Dome corrections replace boundary evidence, retain eligible drops, and keep inserts separate", () => {
  const a = app();
  const { ctx } = a;
  const m = match({ first: [bowler(B[0]), run(4, { ts: date, boundary: "four", fieldingEvents: drop(B[1]) }), ...Array.from({ length: 5 }, () => run())] });
  Object.assign(m, { syncState: "pending_review", lastUploadedSyncVersion: 1 });
  ctx.matches = [m];
  ctx.editingMatchId = m.id;
  ctx.editBall(0, 1);
  assert.doesNotMatch(a.el("modal").innerHTML, /Confirm genuine|Clear confirmed/);
  ctx.edApply(run(6));
  const corrected = m.innings[0].events[1];
  assert.deepEqual(plain(corrected), { t: "run", r: 6, ts: date, boundary: "six", fieldingEvents: drop(B[1]) });
  assert.equal(assertParity(ctx, m).preview.players[B[1]].rawFieldingPoints, -3);
  ctx.editBall(0, 1);
  ctx.edOpenDomeDrop();
  ctx.edSelectDomeDrop(B[2]);
  assert.deepEqual(plain(corrected.fieldingEvents), drop(B[2]));
  ctx.editBall(0, 1);
  ctx.edInsertBefore();
  ctx.edApply(run(4));
  assert.equal(m.innings[0].events[1].fieldingEvents, undefined);
  assert.equal(m.innings[0].events[1].boundary, "four");
  assert.equal(m.innings[0].events[2].boundary, "six");
  ctx.editBall(0, 1);
  ctx.edApply(run(1));
  assert.equal(m.innings[0].events[1].boundary, undefined);
  ctx.editBall(0, 2);
  ctx.edApply(run(0));
  assert.equal(m.innings[0].events[2].boundary, undefined);
  ctx.editBall(0, 2);
  ctx.edDelete();
  assert.equal(m.innings[0].events.some((e) => e.fieldingEvents || e.boundary), false);
  assert.equal(m.offlineMatchId, "apk-dome-test");
  assert.equal(m.syncVersion, 2);
});

test("Dome can change a tentative bowler, locks on an annotated wide, and Undo removes that delivery and drop together", () => {
  const a = app();
  const { ctx } = a;
  live(a, { overs: 2 });
  ctx.changeCurrentBowler(B[2]);
  assert.equal(ctx.curState().bowler, B[2]);
  assert.deepEqual(plain(ctx.curInn().events), [bowler(B[2])]);
  ctx.selectDomeDrop(B[1]);
  ctx.addWide();
  assert.equal(ctx.canChangeCurrentBowler(ctx.curState()), false);
  const [delivery] = ctx.convertMatch(ctx.active).inningsAEvents;
  assert.deepEqual([delivery.bowlerId, delivery.batterRuns, delivery.boundary, delivery.legalDelivery], [B[2], 0, undefined, false]);
  assert.deepEqual(plain(delivery.fieldingEvents), drop(B[1]));
  ctx.undo();
  assert.equal(ctx.canChangeCurrentBowler(ctx.curState()), true);
  assert.deepEqual([ctx.curState().score, ctx.curState().balls, ctx.curState().extras], [0, 0, 0]);
  assert.deepEqual(plain(ctx.curState().fielding), {});
  assert.equal(ctx.convertMatch(ctx.active).inningsAEvents.length, 0);
});

test("explicit Open Field and legacy use the same Outdoor preview, and a disabled website never returns indoor XP", () => {
  const { ctx } = app();
  const m = match({ first: [bowler(B[0]), run(6, { boundary: "six" }), ...Array.from({ length: 5 }, () => run())] });
  const indoor = plain(ctx.convertMatch(m));
  const disabled = website.assemblePendingImportMatch({ payload: indoor, indoorEnabled: false });
  assert(disabled.ok);
  assert(disabled.derivedMatch.finalisedPlayerRecords.every(({ xpBreakdown }) => xpBreakdown.xpPolicy === undefined));
  const outdoor = { ...m, venueId: "open-field", indoorScoringVersion: undefined };
  const legacy = { ...outdoor, venueId: undefined };
  assert.deepEqual(plain(ctx.computeXP(outdoor)), plain(ctx.computeXP(legacy)));
  const { converted, preview } = assertParity(ctx, outdoor);
  assert.equal(converted.venueId, "open-field");
  assert.equal(converted.indoorScoringVersion, undefined);
  assert.equal(converted.inningsAEvents[0].boundary, undefined);
  assert.equal(preview.players[A[0]].rawBattingPoints, 3);
});
