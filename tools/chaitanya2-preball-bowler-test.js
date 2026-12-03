const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const html = readFileSync(path.join(__dirname, "../app/src/main/assets/index.html"), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const startup = script.indexOf("\nload();");
assert(startup > 0);

function app(storage = new Map()) {
  const elements = new Map();
  const alerts = [];
  function el(id) {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        value: "", innerHTML: "", textContent: "", style: {}, children: [{}, {}],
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

const old = "chaitanya";
const newcomer = "chaitanya-2";
const maverick = "player-slot-3";
const json = (value) => JSON.parse(JSON.stringify(value));

function startFirst(ctx, {
  a = [old, "aninda", "rohit", "dipanjan"],
  b = ["arunabha", "amrit", "biplab", maverick],
  shared = null, helpers = [], mode = "two_batter", overs = 3,
} = {}) {
  const date = "2026-12-03T14:00:00Z";
  ctx.active = {
    id: 1, offlineMatchId: "apk-local-test", syncVersion: 1, syncState: "pending_sync",
    date, startedAt: date, matchDate: "2026-12-03", matchName: "Regression match",
    isDemo: false, finished: false, overs, battingMode: mode, rules: { wide: true, nb: true },
    teamA: { name: "Team A", ids: shared ? [...a, shared] : a },
    teamB: { name: "Team B", ids: shared ? [...b, shared] : b }, shared, helpers,
  };
  ctx.beginInnings("A", 1);
  ctx.openSel = { s: a[0], ns: a[1], bw: b[0] };
  ctx.openersDone();
}

function buttonAction(app, panel, action) {
  assert(app.el(panel).innerHTML.includes(`onclick="${action}"`), `Missing ${action} in ${panel}`);
  vm.runInContext(action, app.ctx);
}

function modalHtml(app) { return app.el("modal").innerHTML; }
function changeButtonVisible(app) { return app.el("changeBowlerBtn").style.display !== "none"; }
function pickReplacement(app, id) {
  assert(changeButtonVisible(app));
  app.ctx.openChangeBowler();
  buttonAction(app, "modal", `changeCurrentBowler('${id}')`);
}

function playOver(ctx, first = 0) {
  ctx.addRun(first);
  for (let i = 1; i < 6; i++) ctx.addRun(0);
}

test("offline boot exposes exactly one of each identity, with no fabricated career data", () => {
  const a = app();
  assert.equal(a.ctx.roster.length, 26);
  for (const [id, name] of [[old, "Chaitanya"], [newcomer, "Chaitanya2"], [maverick, "MAVERICK"]]) {
    assert.equal(a.ctx.roster.filter((p) => p.id === id).length, 1);
    assert.equal(a.ctx.pname(id), name);
  }
  const p = a.ctx.player(newcomer);
  assert.equal(p.name, "Chaitanya");
  assert.equal(p.cardTitle, "TRIPLE THREAT");
  for (const key of ["xp", "level", "stats", "ratings"]) assert.equal(p[key], undefined);
  a.ctx.renderRoster();
  assert.match(a.el("rosterList").innerHTML, /Chaitanya2.*TRIPLE THREAT/);
  a.ctx.profile(newcomer);
  assert.match(modalHtml(a), /<h3>Chaitanya2<\/h3>.*Career data unavailable/);
});

test("25-player cache upgrades without losing metadata and restarts do not duplicate IDs", () => {
  const fallback = json(app().ctx.roster).filter((p) => p.id !== newcomer);
  fallback.find((p) => p.id === old).xp = 517;
  const store = new Map([["gla_roster", JSON.stringify(fallback)]]);
  const first = app(store);
  assert.equal(first.ctx.roster.length, 26);
  assert.deepEqual(json(first.ctx.roster).filter((p) => p.id !== newcomer), fallback);
  assert.equal(JSON.parse(store.get("gla_roster")).length, 25, "loading did not reset or rewrite cache");
  first.ctx.save();
  for (let i = 0; i < 3; i++) {
    const next = app(store);
    assert.equal(next.ctx.roster.filter((p) => p.id === newcomer).length, 1);
    assert.equal(next.ctx.player(old).xp, 517);
    next.ctx.save();
  }
});

test("official refresh keeps same-name players distinct and offline failure leaves cached metadata intact", async () => {
  const a = app();
  const canonical = { id: newcomer, name: "Chaitanya", slug: newcomer, cardTitle: "TRIPLE THREAT", role: "COMPLETE ALL-ROUNDER", isActive: true };
  const players = [json(a.ctx.player(old)), canonical, json(a.ctx.player(maverick))];
  a.ctx.fetch = async (url) => {
    assert.equal(url, "/api/app-sync/roster");
    return { status: 200, json: async () => ({ ok: true, players }) };
  };
  assert.equal(await a.ctx.fetchRoster(), true);
  assert.equal(a.ctx.pname(newcomer), "Chaitanya2");
  assert.equal(a.ctx.pname(old), "Chaitanya");
  assert.equal(a.ctx.roster.filter((p) => p.id === newcomer).length, 1);
  assert.deepEqual(json(a.ctx.player(newcomer)), canonical);
  assert.deepEqual(JSON.parse(a.storage.get("gla_roster")), players);
  a.ctx.fetch = async () => { throw new Error("offline"); };
  assert.equal(await a.ctx.fetchRoster(), false);
  assert.deepEqual(json(a.ctx.roster), players);
  assert.deepEqual(json(app(a.storage).ctx.player(newcomer)), canonical);
});

test("setup renders the alias and saves distinct IDs for Team A, Team B, Shared and Fielding Helper", () => {
  for (const role of ["A", "B", "S", "helper"]) {
    const a = app();
    const { ctx } = a;
    ctx.prepareMatchSetup(null);
    assert.match(a.el("teamPickList").innerHTML, /Chaitanya2.*setTeam\('chaitanya-2','P'\)/);
    ctx.setTeam(newcomer, "P");
    assert.ok(ctx.setupSelectedIds().includes(newcomer));
    ctx.setTeam(old, "A");
    ctx.setTeam(maverick, "B");
    ctx.setTeam(newcomer, role === "helper" ? "B" : role);
    if (role === "A") ctx.setTeam("rohit", "B");
    if (role === "B" || role === "helper") ctx.setTeam("aninda", "A");
    if (role === "helper") {
      assert.match(a.el("helperList").innerHTML, /Chaitanya2/);
      ctx.toggleHelper(newcomer);
    }
    ctx.setupDone();
    assert.deepEqual(a.alerts, []);
    assert.equal(ctx.active.names[newcomer], "Chaitanya");
    assert.ok(ctx.active.teamA.ids.includes(old) && ctx.active.teamB.ids.includes(maverick));
    assert.equal(ctx.active.teamA.ids.includes(newcomer), role === "A" || role === "S");
    assert.equal(ctx.active.teamB.ids.includes(newcomer), role !== "A");
    assert.equal(ctx.active.shared, role === "S" ? newcomer : null);
    assert.deepEqual(json(ctx.active.helpers), role === "helper" ? [newcomer] : []);
  }
});

test("scoring, fielding, scorecard, POM, history and correction use the alias without leaking it into sync", () => {
  const a = app();
  const { ctx } = a;
  startFirst(ctx, { b: ["arunabha", newcomer, "biplab", maverick], overs: 1 });
  ctx.wkt("striker", "caught");
  assert.match(modalHtml(a), /Chaitanya2/);
  ctx.wkt("striker", "stumped");
  assert.match(modalHtml(a), /Chaitanya2/);
  ctx.startRunOut("striker");
  ctx.runOutSetRuns(0);
  assert.match(modalHtml(a), /Chaitanya2/);
  ctx.pushWicket("striker", "caught", newcomer);
  ctx.assignNext("rohit");
  ctx.addRun(4);
  for (let i = 0; i < 4; i++) ctx.addRun(0);
  ctx.startSecondInnings();
  assert.match(a.el("openersBody").innerHTML, /Chaitanya2/);
  ctx.openSel = { s: newcomer, ns: maverick, bw: old };
  ctx.openersDone();
  assert.match(a.el("batLines").innerHTML, /Chaitanya2/);
  ctx.addRun(4);
  ctx.addRun(1);
  const m = ctx.active;
  ctx.potmFlow();
  assert.match(modalHtml(a), /finishMatch\('chaitanya-2'\).*Chaitanya2/);
  m.potm = newcomer;
  ctx.matches = [m];
  ctx.renderHistory();
  assert.match(a.el("historyList").innerHTML, /Regression match/);
  ctx.viewMatch(m.id);
  assert.match(a.el("matchViewBody").innerHTML, /c\. Chaitanya2 b\. Arunabha/);
  assert.match(a.el("matchViewBody").innerHTML, /Fielding: Chaitanya2 1 ct/);
  assert.match(a.el("matchViewBody").innerHTML, /<div class="who">Chaitanya2<\/div>/);
  ctx.openEditor(m.id);
  assert.match(a.el("editorBody").innerHTML, /PotM: Chaitanya2/);
  const payload = ctx.convertMatch(m);
  assert.equal(payload.inningsAEvents[0].strikerId, old);
  assert.equal(payload.inningsAEvents[0].wicket.fielderId, newcomer);
  assert.equal(payload.inningsBEvents[0].strikerId, newcomer);
  assert.equal(payload.inningsBEvents[0].nonStrikerId, maverick);
  assert.equal(payload.inningsBEvents[0].bowlerId, old);
  assert.ok(!JSON.stringify(payload).includes("Chaitanya2"));
});

test("Balance Teams request sends only IDs and its applied roster renders the alias", async () => {
  const a = app();
  const { ctx } = a;
  ctx.settings.accessToken = "test-token";
  const selected = [old, newcomer, maverick, "rohit"];
  ctx.fetch = async (url, opts) => {
    assert.equal(url, "/api/app-sync/team-balance");
    assert.deepEqual(JSON.parse(opts.body), { playerIds: selected, sharedPlayerId: null });
    return { status: 200, json: async () => ({ teamAPlayerIds: [old, newcomer], teamBPlayerIds: [maverick, "rohit"] }) };
  };
  const result = await ctx.requestBalanceTeams(selected, null);
  assert.equal(result.ok, true);
  ctx.applyBalancedTeams(result.j, selected);
  assert.equal(ctx.pickState[newcomer], "A");
  assert.match(a.el("teamPickList").innerHTML, /Chaitanya2/);
});

test("previous teams and saved MAVERICK event history remain intact after roster upgrade", () => {
  const a = app();
  const { ctx } = a;
  startFirst(ctx);
  ctx.addRun(4);
  ctx.active.finished = true;
  ctx.active.stage = "done";
  ctx.active.completedAt = "2026-12-03T15:00:00Z";
  ctx.active.syncState = "pending_review";
  ctx.active.syncVersion = 2;
  ctx.active.lastUploadedSyncVersion = 2;
  ctx.matches = [ctx.active];
  ctx.active = null;
  ctx.roster = ctx.roster.filter((p) => p.id !== newcomer);
  ctx.save();
  const baseline = JSON.parse(a.storage.get("gla_matches"))[0];
  const restored = app(a.storage);
  const saved = restored.ctx.matches[0];
  restored.ctx.viewMatch(saved.id);
  restored.ctx.openEditor(saved.id);
  assert.deepEqual(json(saved), baseline);
  assert.equal(restored.ctx.pendingMatches().length, 0);
  const previous = restored.ctx.previousSetupTemplate();
  assert.deepEqual(json(previous.a), baseline.teamA.ids);
  assert.deepEqual(json(previous.b), baseline.teamB.ids);
  assert.ok(previous.b.includes(maverick) && !previous.b.includes(newcomer));
  restored.ctx.prepareMatchSetup(previous);
  assert.equal(restored.ctx.pickState[maverick], "B");
  assert.equal(restored.ctx.pickState[newcomer], undefined);
});

test("later eligible bowler uses the event-time late-player roster without shifting boundaries", () => {
  const a = app();
  const { ctx } = a;
  startFirst(ctx);
  playOver(ctx, 4);
  buttonAction(a, "modal", "closeModal();pushEv({t:'bowler',id:'amrit'})");
  const overOne = json(ctx.curInn().events.slice(0, -1));
  ctx.openChangeBowler();
  assert.ok(!modalHtml(a).includes(`changeCurrentBowler('${newcomer}')`));
  ctx.closeModal();
  ctx.openLatePlayers();
  assert.match(modalHtml(a), /Chaitanya2/);
  ctx.toggleLatePlayer(newcomer);
  ctx.continueLatePlayers();
  ctx.applyLatePlayers();
  assert.deepEqual(a.alerts, ["Players added. Score and match history preserved."]);
  const transitions = json(ctx.active.rosterTransitions);
  assert.equal(transitions.at(-1).eventIndex, 8);
  assert.equal(transitions.at(-1).sharedPlayerId, newcomer);
  assert.equal(ctx.active.names[newcomer], "Chaitanya");
  pickReplacement(a, newcomer);
  assert.deepEqual(json(ctx.active.rosterTransitions), transitions);
  assert.deepEqual(json(ctx.curInn().events.slice(0, -1)), overOne);
  assert.equal(ctx.curState().bowlers[newcomer], undefined);
  ctx.addRun(0);
  const events = ctx.convertMatch(ctx.active).inningsAEvents;
  assert.equal(events[5].bowlerId, "arunabha");
  assert.equal(events[6].bowlerId, newcomer);
});

for (const mode of ["two_batter", "single_batter"]) {
  test(`opening bowler can change repeatedly in ${mode} without delivery, stats, XP or Undo artifacts`, () => {
    const a = app();
    const { ctx } = a;
    startFirst(ctx, { mode });
    const xp = json(ctx.computeXP(ctx.active));
    assert.equal(ctx.curState().nonStriker, mode === "single_batter" ? null : "aninda");
    assert.equal(ctx.curState().bowlers.arunabha, undefined);
    ctx.openChangeBowler();
    assert.equal(ctx.modalDismissable, true);
    buttonAction(a, "modal", "closeModal()");
    assert.equal(ctx.curState().bowler, "arunabha");
    for (const replacement of ["amrit", "biplab", "amrit"]) pickReplacement(a, replacement);
    assert.equal(a.el("bowlerLine").textContent, "Amrit");
    const view = ctx.curState();
    assert.deepEqual([view.score, view.balls, view.wickets, view.extras, view.overs.length], [0, 0, 0, 0, 0]);
    assert.deepEqual(json(view.bowlers), {});
    assert.deepEqual(json(view.fielding), {});
    assert.deepEqual(json(ctx.curInn().events), [{ t: "bowler", id: "amrit" }]);
    assert.deepEqual(json(ctx.computeXP(ctx.active)), xp);
    assert.deepEqual(json(ctx.convertMatch(ctx.active).inningsAEvents), []);
    ctx.undo();
    assert.equal(ctx.curState().bowler, "amrit", "selection is not a scoring Undo entry");
    ctx.addRun(0);
    assert.equal(ctx.convertMatch(ctx.active).inningsAEvents[0].bowlerId, "amrit");
    assert.equal(ctx.curState().bowlers.arunabha, undefined);
    ctx.undo();
    assert.ok(changeButtonVisible(a));
    assert.equal(ctx.curState().bowlers.amrit, undefined);
  });
}

test("reported second-innings Arunabha to Rohit change survives relaunch and attributes the first ball correctly", () => {
  const a = app();
  startFirst(a.ctx, {
    a: [old, "arunabha", "rohit", "dipanjan"],
    b: ["aninda", newcomer, "biplab", maverick], overs: 1,
  });
  playOver(a.ctx, 4);
  assert.equal(a.ctx.active.stage, "break");
  const firstInnings = json(a.ctx.curInn());
  a.ctx.startSecondInnings();
  a.ctx.openSel = { s: newcomer, ns: maverick, bw: "arunabha" };
  a.ctx.openersDone();
  assert.equal(a.ctx.curState().lastOverBowler, null);
  pickReplacement(a, "rohit");
  const restored = app(a.storage);
  restored.ctx.resumeMatch();
  assert.equal(restored.el("bowlerLine").textContent, "Rohit");
  assert.ok(changeButtonVisible(restored));
  assert.deepEqual(json(restored.ctx.curInn().events), [{ t: "bowler", id: "rohit" }]);
  restored.ctx.addRun(0);
  assert.equal(restored.ctx.convertMatch(restored.ctx.active).inningsBEvents[0].bowlerId, "rohit");
  assert.equal(restored.ctx.curState().bowlers.arunabha, undefined);
  assert.deepEqual(json(restored.ctx.active.innings[0]), firstInnings);
});

test("next-over picker retains previous-over, Shared batter and helper-only restrictions", () => {
  const a = app();
  const { ctx } = a;
  startFirst(ctx, { shared: newcomer, helpers: ["rohit"] });
  playOver(ctx);
  const previous = json(ctx.curInn().events);
  buttonAction(a, "modal", "closeModal();pushEv({t:'bowler',id:'amrit'})");
  ctx.openChangeBowler();
  for (const barred of ["arunabha", "rohit"]) {
    assert.ok(!modalHtml(a).includes(`changeCurrentBowler('${barred}')`));
    ctx.changeCurrentBowler(barred);
    assert.equal(ctx.curState().bowler, "amrit");
  }
  assert.match(modalHtml(a), /changeCurrentBowler\('chaitanya-2'\).*Chaitanya2/);
  buttonAction(a, "modal", "changeCurrentBowler('chaitanya-2')");
  ctx.addRun(0);
  assert.equal(ctx.curState().bowler, newcomer);
  assert.deepEqual(json(ctx.curInn().events.slice(0, 7)), previous);
  assert.equal(ctx.convertMatch(ctx.active).inningsAEvents[6].bowlerId, newcomer);
  ctx.undo();
  assert.ok(changeButtonVisible(a));
  assert.equal(ctx.curState().lastOverBowler, "arunabha");
  ctx.changeCurrentBowler("arunabha");
  assert.equal(ctx.curState().bowler, newcomer);
  ctx.undo();
  assert.equal(ctx.curState().balls, 5);
  assert.equal(ctx.curState().bowler, "arunabha");
  assert.equal(changeButtonVisible(a), false);

  startFirst(ctx, { shared: newcomer });
  ctx.beginInnings("A", 1);
  ctx.openSel = { s: newcomer, ns: old, bw: "arunabha" };
  ctx.openersDone();
  ctx.openChangeBowler();
  assert.ok(!modalHtml(a).includes(`changeCurrentBowler('${newcomer}')`));
  ctx.changeCurrentBowler(newcomer);
  assert.equal(ctx.curState().bowler, "arunabha");
});

for (const [kind, record, legal] of [
  ["dot", (ctx) => ctx.addRun(0), 1],
  ["wide", (ctx) => ctx.addWide(), 0],
  ["no ball", (ctx) => ctx.pushEv({ t: "nb", r: 0 }), 0],
  ["wicket", (ctx) => { ctx.pushWicket("striker", "bowled", null); ctx.assignNext("dipanjan"); }, 1],
]) {
  test(`first ${kind} of a later over locks its bowler at ${legal} legal balls`, () => {
    const a = app();
    const { ctx } = a;
    startFirst(ctx);
    playOver(ctx);
    buttonAction(a, "modal", "closeModal();pushEv({t:'bowler',id:'amrit'})");
    pickReplacement(a, "biplab");
    record(ctx);
    assert.equal(ctx.curState().balls, 6 + legal);
    assert.equal(ctx.curState().thisOver.length, 1);
    assert.equal(changeButtonVisible(a), false);
    const saved = a.storage.get("gla_active");
    ctx.changeCurrentBowler("amrit");
    assert.equal(ctx.curState().bowler, "biplab");
    assert.equal(a.storage.get("gla_active"), saved);
    if (kind === "wide") {
      ctx.addRun(0);
      ctx.undo();
      assert.equal(ctx.curState().thisOver.length, 1);
      assert.equal(changeButtonVisible(a), false);
      assert.equal(ctx.curState().balls, 6);
      assert.equal(ctx.curState().extras, 1);
    }
    ctx.undo();
    assert.ok(changeButtonVisible(a));
    assert.equal(ctx.curState().balls, 6);
    assert.equal(ctx.curState().thisOver.length, 0);
  });
}
