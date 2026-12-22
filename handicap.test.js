/* Regression tests for WHS course handicaps and hole strokes.
   Run: node handicap.test.js
   The scoring code lives in index.html; this loads that script so the tests cannot drift. */
"use strict";
var fs = require("fs");
var path = require("path");
var vm = require("vm");
var assert = require("assert");

var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
var block = html.match(/<script id="logic">([\s\S]*?)<\/script>/);
if (!block) throw new Error("logic script missing");
var sandbox = { module: { exports: {} }, console: console };
vm.runInContext(block[1], vm.createContext(sandbox));
var MP = sandbox.module.exports;
var courses = JSON.parse(fs.readFileSync(path.join(__dirname, "courses.json"), "utf8")).courses;

function courseById(id) {
  var raw = courses.filter(function (c) { return c.id === id; })[0];
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  return checked.course;
}

/* 18-hole WHS: Course Handicap = round(index × slope/113 + (rating − par)), half away toward +∞. */
function expectCourse(index, slope, rating, par) {
  var raw = index * (slope / 113) + (rating - par);
  var rounded = Math.round(raw);
  assert.strictEqual(Object.is(rounded, -0) ? 0 : rounded, rounded);
  return rounded;
}

function round(opts) {
  var s = MP.defaultState();
  s.game = opts.game || "nassau";
  s.format = opts.format || "singles";
  s.allowance = opts.allowance || "100";
  s.useHcp = opts.useHcp !== false;
  s.names = opts.names || ["A", "B", "C", "D", "E"];
  s.indexes = opts.indexes;
  if (opts.course) MP.applyCourse(s, opts.course, opts.tee);
  else {
    s.par = (opts.par || Array(18).fill(4)).map(String);
    s.si = (opts.si || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]).map(String);
    s.slope = String(opts.slope);
    s.rating = String(opts.rating);
    s.tee = "Custom";
    s.teePar = opts.teePar != null ? String(opts.teePar) : "";
  }
  if (s.game === "skins") s.skinN = opts.n || 2;
  if (s.game === "stableford") s.stbN = opts.n || 2;
  if (s.game === "wolf") s.wolfN = opts.n || 4;
  if (opts.skinMode) s.skinMode = opts.skinMode;
  if (opts.vegasMode) s.vegasMode = opts.vegasMode;
  if (opts.birdNet != null) s.birdNet = opts.birdNet;
  if (opts.scores) s.scores = opts.scores;
  return MP.normalizeGame(s);
}

function strokeSum(strokes) { return strokes.reduce(function (a, n) { return a + n; }, 0); }
function holesWith(strokes, si, n) {
  var out = [];
  strokes.forEach(function (st, i) { if (st === n) out.push(Number(si[i])); });
  return out.sort(function (a, b) { return a - b; });
}

var muirfield = courseById("muirfield-village");
var annandale = courseById("annandale");
var failed = 0;
function test(name, fn) {
  try { fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("FAIL " + name + "\n" + (e.stack || e.message)); }
}
/* Arrays built inside the page script have that realm's prototype, so compare by value. */
function same(actual, expected, msg) {
  assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected), msg || "");
}

test("indexes 5 and 6 on Muirfield White are course handicaps 6 and 8, two strokes on the hardest holes", function () {
  var s = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], allowance: "100", format: "singles" });
  var c = MP.compute(s);
  assert.strictEqual(MP.coursePar(s), 72);
  assert.strictEqual(s.slope, "144");
  assert.strictEqual(s.rating, "72.1");
  same(c.courseH.slice(0, 2), [6, 8]);
  same(c.playingH.slice(0, 2), [6, 8]);
  same(c.diff.slice(0, 2), [0, 2]);
  assert.strictEqual(strokeSum(c.strokes[0]), 0);
  assert.strictEqual(strokeSum(c.strokes[1]), 2);
  same(holesWith(c.strokes[1], s.si, 1), [1, 2]);
  assert.notStrictEqual(c.diff[1], 1, "must not use the raw index gap of 1");
});

test("rating below par lowers the course handicap for both players", function () {
  var s = round({ slope: 113, rating: 70, teePar: 72, indexes: ["10", "10", "", "", ""] });
  var c = MP.compute(s);
  assert.strictEqual(expectCourse(10, 113, 70, 72), 8);
  same(c.courseH.slice(0, 2), [8, 8]);
  same(c.diff.slice(0, 2), [0, 0]);
  assert.strictEqual(strokeSum(c.strokes[0]) + strokeSum(c.strokes[1]), 0);
});

test("a different tee on the same course changes course handicaps", function () {
  var white = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""] });
  var memorial = round({ course: muirfield, tee: "Memorial", indexes: ["5", "6", "", "", ""] });
  assert.strictEqual(memorial.slope, "155");
  assert.strictEqual(memorial.rating, "77.4");
  var cw = MP.compute(white).courseH.slice(0, 2);
  var cm = MP.compute(memorial).courseH.slice(0, 2);
  same(cw, [6, 8]);
  same(cm, [expectCourse(5, 155, 77.4, 72), expectCourse(6, 155, 77.4, 72)]);
  same(cm, [12, 14]);
  assert.notStrictEqual(JSON.stringify(cw), JSON.stringify(cm));
});

test("Annandale Blue is 6 and 7 for indexes 5 and 6, one stroke: the 6-vs-8 case is the tee, not every course", function () {
  var s = round({ course: annandale, tee: "Blue", indexes: ["5", "6", "", "", ""] });
  var c = MP.compute(s);
  assert.strictEqual(s.slope, "128");
  assert.strictEqual(s.rating, "70.4");
  assert.strictEqual(MP.coursePar(s), 70);
  same(c.courseH.slice(0, 2), [6, 7]);
  assert.strictEqual(c.diff[1], 1);
  assert.strictEqual(strokeSum(c.strokes[1]), 1);
});

test("plus indexes round half toward positive infinity and the higher player receives the full gap", function () {
  var half = round({ slope: 113, rating: 72, teePar: 72, indexes: ["+1.5", "0", "", "", ""] });
  assert.strictEqual(MP.compute(half).courseH[0], -1);
  var plus = round({ slope: 113, rating: 72, teePar: 72, indexes: ["+2.4", "5", "", "", ""] });
  var c = MP.compute(plus);
  same(c.courseH.slice(0, 2), [-2, 5]);
  same(c.diff.slice(0, 2), [0, 7]);
  assert.strictEqual(strokeSum(c.strokes[1]), 7);
  same(holesWith(c.strokes[1], plus.si, 1), [1, 2, 3, 4, 5, 6, 7]);
  var up = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0.5", "0.5", "", "", ""] });
  assert.strictEqual(MP.compute(up).courseH[0], 1);
});

test("more than 18 strokes, including a third stroke past 36", function () {
  var twenty = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "20", "", "", ""] });
  var c = MP.compute(twenty);
  assert.strictEqual(strokeSum(c.strokes[1]), 20);
  same(holesWith(c.strokes[1], twenty.si, 2), [1, 2]);
  assert.strictEqual(holesWith(c.strokes[1], twenty.si, 1).length, 16);
  var thirtySeven = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "37", "", "", ""] });
  var d = MP.compute(thirtySeven);
  assert.strictEqual(d.diff[1], 37);
  assert.strictEqual(strokeSum(d.strokes[1]), 37);
  same(holesWith(d.strokes[1], thirtySeven.si, 3), [1]);
  assert.strictEqual(holesWith(d.strokes[1], thirtySeven.si, 2).length, 17);
  for (var h = 1; h <= 60; h++) {
    for (var si = 1; si <= 18; si++) assert.strictEqual(MP.strokesOn(si, h), MP.ownStrokes(si, h));
  }
});

test("90% allowance changes playing handicaps and not the course handicaps", function () {
  var s = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], allowance: "90", format: "singles" });
  var c = MP.compute(s);
  same(c.courseH.slice(0, 2), [6, 8]);
  same(c.playingH.slice(0, 2), [5, 7]);
  same(c.diff.slice(0, 2), [0, 2]);
  var stepped = round({ slope: 113, rating: 72.5, teePar: 72, indexes: ["10", "10", "", "", ""], allowance: "90" });
  var p = MP.compute(stepped);
  assert.strictEqual(p.courseH[0], 11);
  assert.strictEqual(p.playingH[0], 10);
});

test("gross games ignore strokes; net games use them", function () {
  function scored() {
    var scores = MP.emptyScores();
    scores[0][4] = "4";
    scores[1][4] = "4";
    return scores;
  }
  var net = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], game: "skins", skinMode: "net", scores: scored() });
  var gross = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], game: "skins", skinMode: "gross", scores: scored() });
  assert.strictEqual(MP.skins(net, MP.compute(net)).holes[4].winner, 1);
  assert.strictEqual(MP.skins(gross, MP.compute(gross)).holes[4].winner, null);
  var off = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], useHcp: false, game: "skins", skinMode: "net", scores: scored() });
  var offCalc = MP.compute(off);
  same(offCalc.diff.slice(0, 2), [0, 0]);
  assert.strictEqual(strokeSum(offCalc.strokes[0]) + strokeSum(offCalc.strokes[1]), 0);
  assert.strictEqual(MP.skins(off, offCalc).holes[4].winner, null);
  var vegasScores = MP.emptyScores();
  [0, 1, 2, 3].forEach(function (p) { vegasScores[p][0] = "4"; });
  var vg = round({ slope: 125, rating: 72.9, teePar: 72, indexes: ["5", "6", "5", "6", ""], game: "vegas", vegasMode: "gross", scores: vegasScores, format: "bestball" });
  assert.strictEqual(MP.vegas(vg, MP.compute(vg)).holes[0].pts, 0);
  var birdScores = MP.emptyScores();
  birdScores[1][0] = "4";
  var bird = round({ course: muirfield, tee: "White", indexes: ["5", "6", "", "", ""], game: "skins", scores: birdScores, birdNet: false });
  var holePar = Number(bird.par[0]);
  assert.ok(holePar >= 4);
  assert.strictEqual(MP.birdies(bird, MP.compute(bird)).count[1], 0);
});

test("Stableford plays off each player's own playing handicap, and a plus gives strokes back", function () {
  var s = round({ slope: 113, rating: 72, teePar: 72, indexes: ["+2", "18", "", "", ""], game: "stableford", allowance: "100" });
  var c = MP.compute(s);
  same(c.courseH.slice(0, 2), [-2, 18]);
  same(c.diff.slice(0, 2), [-2, 18]);
  assert.strictEqual(strokeSum(c.strokes[0]), -2);
  same(holesWith(c.strokes[0], s.si, -1), [17, 18]);
  assert.strictEqual(strokeSum(c.strokes[1]), 18);
});

test("Annandale Orange uses the supplied 73.0/134 and gives Hosp 5.6 three strokes on Speaker 3.7", function () {
  var s = round({ course: annandale, tee: "Orange", indexes: ["5.6", "3.7", "", "", ""], allowance: "100", format: "singles" });
  assert.strictEqual(s.slope, "134");
  assert.strictEqual(Number(s.rating), 73);
  assert.strictEqual(s.course.tees[0].yards, 6640);
  assert.strictEqual(MP.coursePar(s), 70);
  var c = MP.compute(s);
  same(c.courseH.slice(0, 2), [10, 7]);
  same(c.playingH.slice(0, 2), [10, 7]);
  same(c.diff.slice(0, 2), [3, 0]);
  assert.strictEqual(strokeSum(c.strokes[0]), 3);
  same(holesWith(c.strokes[0], s.si, 1), [1, 2, 3]);
  var team = round({
    course: annandale, tee: "Orange", allowance: "90", format: "bestball", game: "nassau",
    indexes: ["5.6", "3.7", "18", "18", ""], names: ["Hosp", "Speaker", "C", "D", "E"]
  });
  var t = MP.compute(team);
  same(t.courseH.slice(0, 2), [10, 7]);
  same(t.playingH.slice(0, 2), [9, 6]);
  assert.strictEqual(t.playingH[0] - t.playingH[1], 3);
  var blue = annandale.tees.filter(function (x) { return x.name === "Blue"; })[0];
  assert.strictEqual(blue.rating, 70.4);
  assert.strictEqual(blue.slope, 128);
  same(annandale.tees.map(function (t) { return [t.name, t.rating, t.slope, t.yards]; }), [
    ["Orange", 73, 134, 6640], ["Orange/Blue", 71.8, 131, 6386], ["Blue", 70.4, 128, 6095], ["Blue/White", 69, 125, 5792],
    ["White", 68.2, 123, 5626], ["White/Green", 66.5, 119, 5264], ["Green", 65.3, 116, 5003], ["Yellow", 63, 110, 4488]
  ]);
});

test("a saved stock Annandale round picks up the GHIN tees, keeps its tee name and scores", function () {
  var old = {
    id: "annandale", name: "Annandale Golf Club", location: "Pasadena, CA",
    par: annandale.par.slice(), si: annandale.si.slice(),
    tees: [
      { name: "Orange", rating: 73, slope: 134, yards: 6602 },
      { name: "Orange/Blue", rating: 71.3, slope: 127, yards: 6387 },
      { name: "Blue", rating: 70.4, slope: 125, yards: 6191 },
      { name: "Runyan", rating: 68.7, slope: 121, yards: 5848 },
      { name: "White", rating: 67.7, slope: 119, yards: 5657 },
      { name: "White/Green", rating: 65.7, slope: 113, yards: 5214 },
      { name: "Green", rating: 64.9, slope: 110, yards: 5041 }
    ]
  };
  function saved(tee, slope, rating) {
    var s = MP.defaultState();
    s.course = JSON.parse(JSON.stringify(old)); s.courseId = "annandale";
    s.tee = tee; s.slope = slope; s.rating = rating; s.teePar = "";
    s.par = annandale.par.map(String); s.si = annandale.si.map(String);
    s.scores = MP.emptyScores(); s.scores[0][0] = "5";
    return s;
  }
  var orange = saved("Orange", "134", "73");
  assert.strictEqual(MP.refreshBuiltinAnnandale(orange), true);
  assert.strictEqual(orange.tee, "Orange");
  assert.strictEqual(Number(orange.slope), 134);
  assert.strictEqual(Number(orange.rating), 73);
  assert.strictEqual(orange.course.tees[0].yards, 6640);
  assert.strictEqual(orange.scores[0][0], "5");
  assert.strictEqual(orange.course.tees.length, 8);
  var blueRound = saved("Blue", "125", "70.4");
  MP.refreshBuiltinAnnandale(blueRound);
  assert.strictEqual(blueRound.tee, "Blue");
  assert.strictEqual(blueRound.slope, "128");
  assert.strictEqual(blueRound.rating, "70.4");
  assert.strictEqual(blueRound.scores[0][0], "5");
  var runyan = saved("Runyan", "121", "68.7");
  MP.refreshBuiltinAnnandale(runyan);
  assert.strictEqual(runyan.tee, "Runyan");
  assert.strictEqual(runyan.slope, "121");
  assert.strictEqual(runyan.rating, "68.7");
  assert.strictEqual(runyan.course.tees.some(function (t) { return t.name === "Runyan"; }), false);
  var custom = saved("Orange", "134", "73");
  custom.courseId = "custom";
  assert.strictEqual(MP.refreshBuiltinAnnandale(custom), false);
  assert.strictEqual(custom.course.tees[0].yards, 6602);
  var typed = saved("Custom", "140", "74.0");
  MP.refreshBuiltinAnnandale(typed);
  assert.strictEqual(typed.tee, "Custom");
  assert.strictEqual(typed.slope, "140");
  assert.strictEqual(typed.rating, "74.0");
});

test("Chevy Chase Glendale is the verified GHIN 18-hole card, and unknown tee lengths are omitted", function () {
  var raw = courses.filter(function (c) { return c.id === "chevy-chase-glendale"; })[0];
  assert.ok(raw, "course missing");
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  var c = checked.course;
  assert.strictEqual(c.name, "Chevy Chase Country Club");
  assert.strictEqual(c.location, "Glendale, CA");
  same(c.par, [5, 5, 3, 4, 3, 3, 4, 3, 4, 5, 4, 3, 4, 3, 3, 4, 3, 4]);
  same(c.si, [13, 9, 17, 5, 3, 7, 1, 11, 15, 12, 2, 14, 8, 6, 16, 4, 10, 18]);
  assert.strictEqual(c.par.slice(0, 9).reduce(function (a, b) { return a + b; }, 0), 34);
  assert.strictEqual(c.par.slice(9).reduce(function (a, b) { return a + b; }, 0), 33);
  same(c.tees.map(function (t) { return [t.name, t.rating, t.slope, t.par || null, t.yards || null]; }), [
    ["Black/Blue", 65.8, 124, 67, 5032],
    ["Blue/White", 64.2, 120, 67, null],
    ["White/Red", 62.6, 116, 67, null]
  ]);
  assert.strictEqual(JSON.stringify(raw.tees[1]).indexOf("5032"), -1);
  assert.strictEqual(JSON.stringify(raw.tees[2]).indexOf("5032"), -1);
  var s = round({ course: c, tee: "Black/Blue", indexes: ["10", "10", "", "", ""], allowance: "100" });
  assert.strictEqual(s.slope, "124");
  assert.strictEqual(s.rating, "65.8");
  assert.strictEqual(MP.coursePar(s), 67);
  assert.strictEqual(courses.some(function (x) { return x.id === "annandale"; }), true);
});

test("Royal Cape uses the BlueGolf card: par 72, one stroke index, six rated tees, no guessed lengths", function () {
  var raw = courses.filter(function (c) { return c.id === "royal-cape"; })[0];
  assert.ok(raw, "course missing");
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  var c = checked.course;
  assert.strictEqual(c.name, "Royal Cape Golf Club");
  assert.strictEqual(c.location, "Wynberg, Cape Town, South Africa");
  same(c.par, [4, 4, 4, 3, 5, 4, 5, 3, 4, 4, 5, 4, 3, 4, 3, 5, 4, 4]);
  assert.strictEqual(c.par.reduce(function (a, b) { return a + b; }, 0), 72);
  same(c.si, [5, 11, 1, 17, 7, 9, 13, 15, 3, 6, 18, 16, 10, 2, 14, 8, 4, 12]);
  var seen = {};
  c.si.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; });
  for (var k = 1; k <= 18; k++) assert.strictEqual(seen[k], 1);
  same(c.tees.map(function (t) { return [t.name, t.rating, t.slope, t.par, t.yards || null]; }), [
    ["Yellow (Men)", 72.4, 134, 72, null],
    ["White (Men)", 70.4, 133, 72, null],
    ["Blue (Men)", 69, 127, 72, null],
    ["Red (Men)", 68, 123, 72, null],
    ["White (Women)", 77, 140, 72, null],
    ["Red (Women)", 73.7, 133, 72, null]
  ]);
  raw.tees.forEach(function (t) { assert.strictEqual(Object.prototype.hasOwnProperty.call(t, "yards"), false); });
  var s = round({ course: c, tee: "Yellow (Men)", indexes: ["10", "12", "", "", ""], allowance: "100" });
  assert.strictEqual(s.slope, "134");
  assert.strictEqual(Number(s.rating), 72.4);
  assert.strictEqual(MP.coursePar(s), 72);
  assert.strictEqual(courses.some(function (x) { return x.id === "chevy-chase-glendale"; }), true);
  assert.strictEqual(courses.some(function (x) { return x.id === "annandale"; }), true);
});

test("Trinity Forest is the GHIN card: par 72, eight men's tees, hole yards sum to each total", function () {
  var raw = courses.filter(function (c) { return c.id === "trinity-forest"; })[0];
  assert.ok(raw, "course missing");
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  var c = checked.course;
  assert.strictEqual(c.name, "Trinity Forest Golf Club");
  assert.strictEqual(c.location, "Dallas, TX");
  same(c.par, [4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4, 4, 4, 5, 3, 4]);
  assert.strictEqual(c.par.reduce(function (a, b) { return a + b; }, 0), 72);
  same(c.si, [11, 7, 17, 1, 3, 9, 13, 15, 5, 10, 14, 12, 4, 16, 8, 6, 18, 2]);
  var seen = {};
  c.si.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; });
  for (var k = 1; k <= 18; k++) assert.strictEqual(seen[k], 1);
  var holes = {
    "Plates": [420, 596, 250, 515, 630, 440, 429, 215, 502, 554, 241, 412, 443, 315, 420, 570, 160, 505],
    "Blue": [400, 537, 205, 458, 592, 422, 390, 200, 485, 539, 205, 385, 424, 287, 420, 555, 138, 467],
    "White/Blue": [400, 537, 205, 449, 592, 412, 390, 164, 434, 539, 175, 385, 409, 287, 373, 555, 138, 467],
    "Tournament": [359, 537, 205, 449, 592, 412, 390, 200, 434, 539, 175, 385, 409, 287, 373, 555, 138, 452],
    "White": [359, 500, 164, 449, 565, 412, 366, 164, 434, 516, 175, 349, 409, 265, 373, 514, 110, 452],
    "Red/White": [359, 500, 138, 403, 546, 387, 366, 164, 390, 516, 153, 349, 409, 250, 320, 514, 110, 431],
    "Red": [347, 450, 138, 403, 546, 387, 346, 135, 390, 497, 153, 306, 303, 250, 320, 425, 75, 431],
    "Jr.": [347, 425, 138, 310, 475, 300, 305, 135, 350, 497, 153, 306, 303, 250, 320, 425, 75, 350]
  };
  same(c.tees.map(function (t) { return [t.name, t.rating, t.slope, t.par, t.yards]; }), [
    ["Plates", 76.9, 140, 72, 7617],
    ["Blue", 74.3, 136, 72, 7109],
    ["White/Blue", 73.4, 133, 72, 6911],
    ["Tournament", 73.3, 132, 72, 6891],
    ["White", 71.7, 131, 72, 6576],
    ["Red/White", 70.4, 125, 72, 6305],
    ["Red", 68.7, 117, 72, 5902],
    ["Jr.", 67, 113, 72, 5464]
  ]);
  c.tees.forEach(function (t) {
    var list = holes[t.name];
    assert.strictEqual(list.length, 18);
    assert.strictEqual(list.reduce(function (a, b) { return a + b; }, 0), t.yards, t.name + " hole yards");
  });
  var s = round({ course: c, tee: "Plates", indexes: ["10", "10", "", "", ""], allowance: "100" });
  assert.strictEqual(s.slope, "140");
  assert.strictEqual(Number(s.rating), 76.9);
  assert.strictEqual(s.course.tees[0].yards, 7617);
  assert.strictEqual(MP.coursePar(s), 72);
  var idx = JSON.parse(fs.readFileSync(path.join(__dirname, "indexes.json"), "utf8"));
  var feed = MP.parseIndexFile(idx);
  assert.strictEqual(feed.ok, true, feed.errors && feed.errors.join("; "));
  assert.strictEqual(feed.asOf, "2026-12-21");
  assert.strictEqual(feed.players["sean frost"].index, "+2.0");
  assert.strictEqual(feed.players["sean frost"].name, "Sean Frost");
  assert.strictEqual(feed.players["jan pieterse"].index, "6.4");
  assert.strictEqual(feed.players["charlie colby"].index, "11.0");
  assert.strictEqual(feed.players["elliott neumayer"].index, "7.2");
  assert.strictEqual(feed.players["rick nowak"].index, "+0.2");
  assert.strictEqual(feed.players["mike speaker"].index, "2.4");
  assert.strictEqual(feed.players["brian bohlig"].index, "+2.1");
  assert.strictEqual(feed.players["goran hagegard"].index, "+1.6");
  assert.strictEqual(feed.players["john lewis"].index, "5.5");
  assert.strictEqual(feed.players["brad king"].index, "11.0");
  assert.strictEqual(feed.players["norm labrador"].name, "Norm Labrador");
  assert.strictEqual(feed.players["norm labrador"].index, "10.1");
  assert.strictEqual(feed.players["michael buchanan"].index, "17.8");
  assert.strictEqual(feed.players["scott mcbride"].index, "15.3");
  assert.strictEqual(Object.keys(feed.players).length, 27);
  assert.strictEqual(feed.aliases["charles colby"], "charlie colby");
  assert.strictEqual(feed.aliases["robert cooper"], "bob cooper");
  assert.strictEqual(feed.aliases["norman labrador"], "norm labrador");
});

test("BlackHorse North is par 72 with men's and women's tees, and hole yards sum to each total", function () {
  var raw = courses.filter(function (c) { return c.id === "blackhorse-north"; })[0];
  assert.ok(raw, "course missing");
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  var c = checked.course;
  assert.strictEqual(c.name, "BlackHorse Golf Club - North");
  assert.strictEqual(c.location, "Cypress, TX");
  same(c.par, [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 4, 4, 3, 4, 3, 4, 5]);
  assert.strictEqual(c.par.reduce(function (a, b) { return a + b; }, 0), 72);
  same(c.si, [9, 13, 15, 1, 3, 11, 7, 17, 5, 4, 6, 8, 16, 18, 2, 12, 10, 14]);
  var seen = {};
  c.si.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; });
  for (var k = 1; k <= 18; k++) assert.strictEqual(seen[k], 1);
  var holes = {
    "Big Jake": [465, 211, 548, 420, 419, 179, 413, 522, 425, 457, 545, 441, 436, 159, 462, 214, 439, 546],
    "Black": [437, 192, 525, 409, 419, 173, 379, 522, 425, 439, 545, 433, 399, 159, 456, 206, 429, 528],
    "Blue": [400, 175, 499, 381, 392, 160, 360, 503, 407, 413, 510, 410, 373, 137, 436, 186, 396, 477],
    "White": [395, 145, 488, 352, 377, 147, 343, 462, 371, 392, 463, 365, 359, 137, 417, 162, 385, 439],
    "Red": [343, 117, 439, 321, 349, 138, 311, 423, 326, 377, 430, 347, 316, 107, 383, 140, 348, 425],
    "Green": [322, 93, 400, 284, 302, 99, 282, 391, 314, 349, 420, 291, 283, 72, 349, 98, 316, 400]
  };
  same(c.tees.map(function (t) { return [t.name, t.rating, t.slope, t.par, t.yards]; }), [
    ["Big Jake", 75.7, 138, 72, 7301],
    ["Black", 74.7, 134, 72, 7075],
    ["Blue", 72.7, 132, 72, 6615],
    ["White", 71.1, 123, 72, 6199],
    ["Red", 68.4, 118, 72, 5640],
    ["Green", 65.7, 114, 72, 5065],
    ["Big Jake (Women)", 83.2, 149, 72, 7301],
    ["Black (Women)", 81.9, 144, 72, 7075],
    ["Blue (Women)", 79.4, 140, 72, 6615],
    ["White (Women)", 77.1, 132, 72, 6199],
    ["Red (Women)", 74, 127, 72, 5640],
    ["Green (Women)", 70.5, 120, 72, 5065]
  ]);
  c.tees.forEach(function (t) {
    var base = t.name.replace(" (Women)", "");
    var list = holes[base];
    assert.strictEqual(list.length, 18);
    assert.strictEqual(list.reduce(function (a, b) { return a + b; }, 0), t.yards, t.name + " hole yards");
  });
  var s = round({ course: c, tee: "Big Jake", indexes: ["10", "10", "", "", ""], allowance: "100" });
  assert.strictEqual(s.slope, "138");
  assert.strictEqual(Number(s.rating), 75.7);
  assert.strictEqual(s.course.tees[0].yards, 7301);
  assert.strictEqual(MP.coursePar(s), 72);
  var women = round({ course: c, tee: "Big Jake (Women)", indexes: ["10", "10", "", "", ""], allowance: "100" });
  assert.strictEqual(women.slope, "149");
  assert.strictEqual(Number(women.rating), 83.2);
  assert.strictEqual(women.course.tees[6].yards, 7301);
});

test("Paarl has three layouts, Boschenmeer + River is the default, and a saved boschenmeer-paarl round still loads", function () {
  var raw = courses.filter(function (c) { return c.id === "paarl-gc"; })[0];
  assert.ok(raw, "course missing");
  assert.strictEqual(courses.some(function (c) { return c.id === "boschenmeer-paarl"; }), false);
  var checked = MP.checkCourse(raw);
  assert.strictEqual(checked.ok, true, checked.errors && checked.errors.join("; "));
  var c = checked.course;
  assert.strictEqual(c.name, "Paarl Golf Club (Boschenmeer)");
  assert.strictEqual(c.location, "Paarl, South Africa");
  assert.strictEqual(c.layouts.length, 3);
  same(c.layouts.map(function (L) { return L.id; }), ["boschenmeer", "winelands", "old"]);
  same(c.layouts.map(function (L) { return L.name; }), ["Boschenmeer + River", "Winelands (Paarl + Boschenmeer)", "Old Course (River + Paarl)"]);
  c.layouts.forEach(function (L) {
    assert.strictEqual(L.par.reduce(function (a, b) { return a + b; }, 0), 72, L.name);
    var seen = {};
    L.si.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; });
    for (var k = 1; k <= 18; k++) assert.strictEqual(seen[k], 1, L.name + " stroke " + k);
    L.tees.forEach(function (t) { assert.strictEqual(t.yards, undefined); });
    ["Yellow (Men)", "Red (Women)"].forEach(function (teeName) {
      var s = MP.defaultState();
      s.indexes = ["10", "12", "", "", ""];
      MP.applyCourse(s, c, teeName, L.id);
      assert.strictEqual(s.layoutId, L.id);
      assert.strictEqual(s.layoutName, L.name);
      assert.strictEqual(s.tee, teeName);
      var calc = MP.compute(s);
      assert.strictEqual(calc.courseH[0], expectCourse(10, Number(s.slope), Number(s.rating), 72));
      assert.strictEqual(calc.courseH[1], expectCourse(12, Number(s.slope), Number(s.rating), 72));
    });
  });
  same(c.layouts[0].par, [4, 3, 4, 5, 3, 4, 4, 4, 5, 4, 4, 4, 3, 4, 5, 3, 4, 5]);
  same(c.layouts[1].par, [5, 4, 4, 4, 3, 4, 4, 3, 5, 4, 3, 4, 5, 3, 4, 4, 4, 5]);
  same(c.layouts[2].par, [4, 4, 4, 3, 4, 5, 3, 4, 5, 5, 4, 4, 4, 3, 4, 4, 3, 5]);
  var s = round({ course: c, tee: "Yellow (Men)", indexes: ["10", "12", "", "", ""], allowance: "100" });
  assert.strictEqual(s.layoutId, "boschenmeer");
  assert.strictEqual(s.slope, "133");
  assert.strictEqual(Number(s.rating), 72.9);
  assert.strictEqual(s.par[0], "4");
  MP.applyLayout(s, c, "winelands");
  assert.strictEqual(s.layoutId, "winelands");
  assert.strictEqual(s.layoutName, "Winelands (Paarl + Boschenmeer)");
  assert.strictEqual(s.slope, "127");
  assert.strictEqual(Number(s.rating), 72.2);
  assert.strictEqual(s.par[0], "5");
  assert.strictEqual(s.si[4], "18");
  var plain = MP.defaultState();
  MP.applyCourse(plain, MP.ANNANDALE, "Blue");
  assert.strictEqual(plain.layoutId, "");
  assert.strictEqual(plain.layoutName, "");
  assert.strictEqual(plain.slope, "128");
  var legacy = MP.defaultState();
  legacy.courseId = "boschenmeer-paarl";
  legacy.layoutId = "";
  MP.normalizeGame(legacy);
  assert.strictEqual(legacy.courseId, "paarl-gc");
  assert.strictEqual(legacy.layoutId, "boschenmeer");
  assert.strictEqual(MP.courseChanged(s, c), false);
});

test("GHIN post message is gross scores only, with the Nov 7 Annandale 41/41/82 card", function () {
  var s = MP.defaultState();
  s.format = "singles"; s.game = "nassau"; s.useHcp = true; s.allowance = "100";
  s.names = ["Jan Pieterse", "Mike Speaker", "", "", ""];
  s.indexes = ["6.9", "3.7", "", "", ""];
  s.tee = "Orange"; s.slope = "134"; s.rating = "73.0"; s.teePar = "70";
  s.course.name = "Annandale Golf Club";
  s.scores = MP.emptyScores();
  s.scores[0] = ["5", "5", "5", "4", "4", "6", "5", "5", "2", "4", "4", "4", "6", "4", "3", "6", "6", "4"];
  var msg = MP.ghinPostMessage(s, 0, "2026-11-07");
  assert.strictEqual(msg.text, [
    "GHIN POST REQUEST",
    "Golfer: Jan Pieterse",
    "Date: 2026-11-07",
    "Course: Annandale Golf Club",
    "Tee: Orange (73.0/134, par 70)",
    "Holes 1-9: 5 5 5 4 4 6 5 5 2 = 41",
    "Holes 10-18: 4 4 4 6 4 3 6 6 4 = 41",
    "Total: 82"
  ].join("\n"));
  assert.strictEqual(msg.complete, true);
  assert.strictEqual(msg.front, 41);
  assert.strictEqual(msg.back, 41);
  assert.strictEqual(msg.total, 82);
  assert.strictEqual(MP.ghinDefaultPlayer(s), 0);
  s.names[0] = "Mike Speaker"; s.names[1] = "Jan Pieterse";
  assert.strictEqual(MP.ghinDefaultPlayer(s), 1);
  s.scores[0][2] = "";
  var gap = MP.ghinPostMessage(s, 0, "2026-11-07");
  assert.strictEqual(gap.complete, false);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(gap.missing)), [3]);
  assert.ok(gap.text.indexOf("Holes 1-9: 5 5 blank 4 4 6 5 5 2 = 36") >= 0);
  assert.ok(gap.text.indexOf("Missing: holes 3") >= 0);
  assert.strictEqual(gap.total, 77);
});

test("a plus index +2.3 is shown with a plus, stored as negative, and gives strokes back on the easiest holes", function () {
  assert.strictEqual(MP.parseIndex("+2.3"), -2.3);
  assert.strictEqual(MP.parseIndex("-2.3"), -2.3);
  assert.strictEqual(MP.parseIndex(-2.3), -2.3);
  assert.strictEqual(MP.cleanIndex("+2.3"), "+2.3");
  assert.strictEqual(MP.cleanIndex("-2.3"), "+2.3");
  assert.strictEqual(MP.cleanIndex(-2.3), "+2.3");
  assert.strictEqual(MP.cleanIndex(4.2), "4.2");
  assert.strictEqual(MP.validIndex("+2.3"), true);
  assert.strictEqual(MP.validIndex("-2.3"), true);
  assert.strictEqual(MP.validIndex("2.3"), true);
  assert.strictEqual(MP.validIndex("+"), false);
  assert.strictEqual(MP.togglePlusIndex("2.3"), "+2.3");
  assert.strictEqual(MP.togglePlusIndex("+2.3"), "2.3");
  assert.strictEqual(MP.togglePlusIndex("-2.3"), "2.3");
  assert.strictEqual(MP.togglePlusIndex(""), "+");
  assert.strictEqual(MP.togglePlusIndex("+"), "");
  var manual = MP.setManualIndex({}, "Ada Plus", "-2.3", "2026-11-13");
  assert.strictEqual(manual.ok, true);
  assert.strictEqual(manual.manual["ada plus"].index, "+2.3");
  assert.strictEqual(MP.setManualIndex({}, "Ada Plus", "+2.3", "2026-11-13").manual["ada plus"].index, "+2.3");
  var feed = MP.parseIndexFile({ asOf: "2026-11-13", source: "GHIN", players: { "Ada Plus": -2.3, "Bob": 4.2 } });
  assert.strictEqual(feed.ok, true);
  assert.strictEqual(feed.players["ada plus"].index, "+2.3");
  assert.strictEqual(feed.players.bob.index, "4.2");

  var s = round({ slope: 113, rating: 72, teePar: 72, indexes: ["+2.3", "10", "", "", ""], game: "stableford" });
  var c = MP.compute(s);
  assert.strictEqual(c.courseH[0], -2);
  assert.strictEqual(c.courseH[0], expectCourse(-2.3, 113, 72, 72));
  assert.strictEqual(c.playingH[0], -2);
  assert.strictEqual(c.diff[0], -2);
  assert.strictEqual(strokeSum(c.strokes[0]), -2);
  same(holesWith(c.strokes[0], s.si, -1), [17, 18]);
  for (var si = 1; si <= 16; si++) assert.strictEqual(MP.ownStrokes(si, -2) + 0, 0);
  assert.strictEqual(MP.ownStrokes(17, -2), -1);
  assert.strictEqual(MP.ownStrokes(18, -2), -1);

  var steep = round({ slope: 125, rating: 71.2, teePar: 72, indexes: ["+1.6", "8", "", "", ""], game: "stableford" });
  var sc = MP.compute(steep);
  assert.strictEqual(sc.courseH[0], -3);
  assert.strictEqual(sc.courseH[0], expectCourse(-1.6, 125, 71.2, 72));
  same(holesWith(sc.strokes[0], steep.si, -1), [16, 17, 18]);

  var match = round({ slope: 113, rating: 72, teePar: 72, indexes: ["+2.3", "10", "", "", ""], game: "nassau" });
  var mc = MP.compute(match);
  same(mc.courseH.slice(0, 2), [-2, 10]);
  same(mc.playingH.slice(0, 2), [-2, 10]);
  same(mc.diff.slice(0, 2), [0, 12]);
  assert.strictEqual(strokeSum(mc.strokes[0]), 0);
  same(holesWith(mc.strokes[1], match.si, 1), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test("Nine Points pays 5-3-1 for every tie, waits on a blank hole, and settles a full round", function () {
  same(MP.nineSplit([4, 5, 6]), [5, 3, 1]);
  same(MP.nineSplit([4, 4, 6]), [4, 4, 1]);
  same(MP.nineSplit([4, 5, 5]), [5, 2, 2]);
  same(MP.nineSplit([4, 4, 4]), [3, 3, 3]);
  same(MP.nineSplit([-1, 0, 1]), [5, 3, 1]);
  same(MP.nineSplit([-1, -1, 2]), [4, 4, 1]);

  function scored(rows) {
    var scores = MP.emptyScores();
    rows.forEach(function (row, p) { row.forEach(function (v, h) { if (v !== "" && v != null) scores[p][h] = String(v); }); });
    return scores;
  }
  var shifted = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "10", "0", "", ""], game: "nine", allowance: "100", scores: scored([[5], [5], [5]]) });
  var shiftCalc = MP.compute(shifted);
  assert.strictEqual(shiftCalc.strokes[1][0], 1, "the 10 index gets the stroke on the hardest hole");
  assert.strictEqual(shiftCalc.strokes[0][0], 0);
  var shiftPts = MP.ninePoints(shifted, shiftCalc);
  same([shiftPts.pts[0][0], shiftPts.pts[1][0], shiftPts.pts[2][0]], [2, 5, 2]);
  same(shiftPts.total.slice(0, 3), [2, 5, 2]);

  var even = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", scores: scored([[5], [5], [5]]) });
  var evenPts = MP.ninePoints(even, MP.compute(even));
  same([evenPts.pts[0][0], evenPts.pts[1][0], evenPts.pts[2][0]], [3, 3, 3]);

  var waiting = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", scores: scored([[4, 4], [5, 5], [6]]) });
  var waitPts = MP.ninePoints(waiting, MP.compute(waiting));
  same([waitPts.pts[0][0], waitPts.pts[1][0], waitPts.pts[2][0]], [5, 3, 1]);
  assert.strictEqual(waitPts.pts[0][1], null);
  assert.strictEqual(waitPts.pts[2][1], null);
  same(waitPts.total.slice(0, 3), [5, 3, 1]);
  assert.ok(waitPts.pending.indexOf(1) >= 0);
  same(waitPts.partial, [1]);
  same(waitPts.net.slice(0, 3), [6, 0, -6]);

  var rows = [[], [], []];
  function put(h, a, b, c) { rows[0][h] = a; rows[1][h] = b; rows[2][h] = c; }
  for (var h = 0; h < 6; h++) put(h, 4, 5, 6);
  for (h = 6; h < 9; h++) put(h, 4, 4, 5);
  for (h = 9; h < 12; h++) put(h, 4, 5, 5);
  for (h = 12; h < 15; h++) put(h, 4, 4, 4);
  put(15, 4, 5, "");
  put(16, 3, 4, 5);
  put(17, 3, 4, 5);
  var full = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", allowance: "100", scores: scored(rows) });
  var fullPts = MP.ninePoints(full, MP.compute(full));
  same(fullPts.total.slice(0, 3), [76, 51, 26]);
  same(fullPts.front.slice(0, 3), [42, 30, 9]);
  same(fullPts.back.slice(0, 3), [34, 21, 17]);
  assert.strictEqual(fullPts.pts[0][15], null);
  assert.strictEqual(fullPts.played, 17);
  same(fullPts.net.slice(0, 3), [75, 0, -75]);
  assert.strictEqual(fullPts.net[0] + fullPts.net[1] + fullPts.net[2], 0);
  full.nineAmt = "2";
  var doubled = MP.ninePoints(full, MP.compute(full));
  same(doubled.net.slice(0, 3), [150, 0, -150]);

  var addon = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", scores: scored([[3], [4], [5]]) });
  addon.birdOn = true; addon.birdAmt = "5"; addon.snakeOn = true; addon.snakeAmt = "1"; addon.putts[0] = "0";
  var all = MP.settleAll(addon, MP.compute(addon));
  same(all.nineNet.slice(0, 3), [6, 0, -6]);
  same(all.birdNet.slice(0, 3), [10, -5, -5]);
  same(all.snakeNet.slice(0, 3), [-2, 1, 1]);
  same(all.total.slice(0, 3), [14, -4, -10]);
  assert.strictEqual(all.total[0] + all.total[1] + all.total[2], 0);

  var legacy = MP.defaultState();
  delete legacy.nineAmt;
  delete legacy.game;
  MP.normalizeGame(legacy);
  assert.strictEqual(legacy.game, "nassau");
  assert.strictEqual(legacy.nineAmt, "1");
  same(MP.activePlayers(legacy), [0, 1, 2, 3]);
  var kept = MP.defaultState();
  kept.game = "nine";
  kept.nineAmt = "3";
  MP.normalizeGame(kept);
  assert.strictEqual(kept.game, "nine");
  assert.strictEqual(kept.nineAmt, "3");
  same(MP.activePlayers(kept), [0, 1, 2]);
});

test("Nine Points sweep gives 9-0-0 only for a net win of 3 or more, and stays off by default", function () {
  same(MP.nineSplit([4, 7, 8], true), [9, 0, 0]);
  same(MP.nineSplit([4, 7, 7], true), [9, 0, 0]);
  same(MP.nineSplit([8, 4, 7], true), [0, 9, 0]);
  same(MP.nineSplit([4, 6, 8], true), [5, 3, 1]);
  same(MP.nineSplit([4, 6, 6], true), [5, 2, 2]);
  same(MP.nineSplit([4, 4, 8], true), [4, 4, 1]);
  same(MP.nineSplit([4, 4, 4], true), [3, 3, 3]);
  same(MP.nineSplit([4, 7, 8], false), [5, 3, 1]);
  same(MP.nineSplit([4, 7, 8]), [5, 3, 1]);

  function scored(rows) {
    var scores = MP.emptyScores();
    rows.forEach(function (row, p) { row.forEach(function (v, h) { if (v !== "" && v != null) scores[p][h] = String(v); }); });
    return scores;
  }
  var on = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", scores: scored([[4, 4, 4], [7, 6, 4], [8, 8, 4]]) });
  on.nineSweep = true;
  var onPts = MP.ninePoints(on, MP.compute(on));
  same([onPts.pts[0][0], onPts.pts[1][0], onPts.pts[2][0]], [9, 0, 0]);
  assert.strictEqual(onPts.swept[0], true);
  same([onPts.pts[0][1], onPts.pts[1][1], onPts.pts[2][1]], [5, 3, 1]);
  assert.strictEqual(onPts.swept[1], false);
  same([onPts.pts[0][2], onPts.pts[1][2], onPts.pts[2][2]], [3, 3, 3]);
  assert.strictEqual(onPts.swept[2], false);
  same(onPts.total.slice(0, 3), [17, 6, 4]);

  var off = round({ slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "0", "", ""], game: "nine", scores: scored([[4], [7], [8]]) });
  assert.strictEqual(off.nineSweep, false);
  var offPts = MP.ninePoints(off, MP.compute(off));
  same([offPts.pts[0][0], offPts.pts[1][0], offPts.pts[2][0]], [5, 3, 1]);
  assert.strictEqual(offPts.swept[0], false);

  var legacy = MP.defaultState();
  delete legacy.nineSweep;
  MP.normalizeGame(legacy);
  assert.strictEqual(legacy.nineSweep, false);
  legacy.nineSweep = true;
  MP.normalizeGame(legacy);
  assert.strictEqual(legacy.nineSweep, true);
});

test("press toast labels Front 9, Back 9, and Overall; Overall is never Back 9", function () {
  assert.strictEqual(MP.pressSideLabel("Front"), "Front 9");
  assert.strictEqual(MP.pressSideLabel("Back"), "Back 9");
  assert.strictEqual(MP.pressSideLabel("Overall"), "Overall");
  assert.notStrictEqual(MP.pressSideLabel("Overall"), "Back 9");

  function nassauRound(scores) {
    return round({
      slope: 113, rating: 72, teePar: 72, indexes: ["0", "0", "", "", ""],
      game: "nassau", format: "singles", useHcp: false, names: ["Al", "Bob", "", "", ""],
      scores: scores
    });
  }
  function holeWins(pairs) {
    var scores = MP.emptyScores();
    pairs.forEach(function (pair, h) {
      if (!pair) return;
      scores[0][h] = String(pair[0]);
      scores[1][h] = String(pair[1]);
    });
    return scores;
  }

  var frontPrev = nassauRound(holeWins([[3, 5]]));
  var frontNext = nassauRound(holeWins([[3, 5], [3, 5]]));
  var frontEv = MP.diffEvents(frontPrev, frontNext).filter(function (e) { return e.type === "press"; });
  assert.strictEqual(frontEv.length, 1);
  assert.strictEqual(frontEv[0].text, "Press started on #3: Bob 2 down (Front 9)");

  var backPrevScores = holeWins([]);
  backPrevScores[0][9] = "3"; backPrevScores[1][9] = "5";
  var backNextScores = holeWins([]);
  backNextScores[0][9] = "3"; backNextScores[1][9] = "5";
  backNextScores[0][10] = "3"; backNextScores[1][10] = "5";
  var backEv = MP.diffEvents(nassauRound(backPrevScores), nassauRound(backNextScores)).filter(function (e) { return e.type === "press"; });
  assert.strictEqual(backEv.length, 1);
  assert.strictEqual(backEv[0].text, "Press started on #12: Bob 2 down (Back 9)");

  var htmlNow = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.ok(htmlNow.indexOf("pressSideLabel(bt.kind)") >= 0);
  assert.ok(htmlNow.indexOf('bt.kind === "Front" ? "Front 9" : "Back 9"') < 0);
});

test("default allowance is 100% singles and 90% team or wheel, independent of game and change order", function () {
  assert.strictEqual(MP.defaultAllowance("singles"), "100");
  assert.strictEqual(MP.defaultAllowance("bestball"), "90");
  assert.strictEqual(MP.defaultAllowance("wheel"), "90");

  function applyGame(state, game) { state.game = game; state.allowance = MP.defaultAllowance(state.format); }
  function applyFormat(state, format) { state.format = format; state.allowance = MP.defaultAllowance(state.format); }

  var formatThenGame = { game: "nassau", format: "singles", allowance: "100" };
  applyFormat(formatThenGame, "bestball");
  applyGame(formatThenGame, "skins");
  assert.strictEqual(formatThenGame.allowance, "90");

  var gameThenFormat = { game: "nassau", format: "singles", allowance: "100" };
  applyGame(gameThenFormat, "skins");
  applyFormat(gameThenFormat, "bestball");
  assert.strictEqual(gameThenFormat.allowance, "90");
  assert.strictEqual(formatThenGame.allowance, gameThenFormat.allowance);

  var nassauTeam = { game: "skins", format: "singles", allowance: "100" };
  applyGame(nassauTeam, "nassau");
  applyFormat(nassauTeam, "wheel");
  assert.strictEqual(nassauTeam.allowance, "90");

  var backToSingles = { game: "skins", format: "bestball", allowance: "90" };
  applyFormat(backToSingles, "singles");
  applyGame(backToSingles, "stableford");
  assert.strictEqual(backToSingles.allowance, "100");

  var manual = { game: "skins", format: "bestball", allowance: "80" };
  assert.strictEqual(manual.allowance, "80");
  applyGame(manual, "vegas");
  assert.strictEqual(manual.allowance, "90");
  manual.allowance = "75";
  applyFormat(manual, "wheel");
  assert.strictEqual(manual.allowance, "90");

  var htmlNow = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.ok(htmlNow.indexOf('S.allowance = MP.defaultAllowance(S.format)') >= 0);
  assert.ok(htmlNow.indexOf('v === "nassau" ? (S.format === "singles" ? "100" : "90") : "100"') < 0);
  assert.strictEqual((htmlNow.match(/S\.allowance = MP\.defaultAllowance\(S\.format\)/g) || []).length, 2);
});

if (failed) { console.error("\n" + failed + " failed"); process.exit(1); }
console.log("\nall handicap tests passed");
