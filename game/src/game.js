// Letter Ladder: change one letter at a time to climb from START to TARGET.
// Each round gives a start word and a target word; every rung must be a real
// word, exactly one letter different from the rung below it. Finish in as
// few rungs as possible — par is the shortest possible ladder.
import { WORDS4, WORDS5 } from './words.js';
import { makeRng, pick } from './random.js';
import { ROUNDS, ROUND_BASE_SCORE, MOVE_PENALTY, TIME_BONUS_PER_SEC, TIME_BONUS_CAP_SEC } from './config.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7);
const shot = params.get('shot') || '';
const rng = makeRng(seed);

// One deduped list per length, so the word data can stay loose.
function wordList(len) {
  const seen = new Set();
  const out = [];
  for (const w of WORDS4.concat(WORDS5)) {
    if (w.length === len && !seen.has(w)) { seen.add(w); out.push(w); }
  }
  return out;
}
const LISTS = { 4: wordList(4), 5: wordList(5) };

function oneApart(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d === 1;
}

// Breadth-first search: shortest ladder distance between two words.
// Neighbours share a wildcard pattern (e.g. COLD ~ ?OLD), indexed once.
function bfsDist(list, start, target) {
  const patterns = new Map();
  for (const w of list) {
    for (let i = 0; i < w.length; i++) {
      const p = w.slice(0, i) + '_' + w.slice(i + 1);
      if (!patterns.has(p)) patterns.set(p, []);
      patterns.get(p).push(w);
    }
  }
  const dist = new Map([[start, 0]]);
  const q = [start];
  while (q.length) {
    const w = q.shift();
    if (w === target) return dist.get(w);
    for (let i = 0; i < w.length; i++) {
      const p = w.slice(0, i) + '_' + w.slice(i + 1);
      for (const c of patterns.get(p) || []) {
        if (!dist.has(c)) { dist.set(c, dist.get(w) + 1); q.push(c); }
      }
    }
  }
  return -1;
}

// Pick a start/target pair whose shortest ladder is within [minDist, maxDist].
function pickPair(len, minDist, maxDist) {
  const list = LISTS[len];
  for (let tries = 0; tries < 400; tries++) {
    const start = pick(rng, list);
    const target = pick(rng, list);
    if (start === target) continue;
    const d = bfsDist(list, start, target);
    if (d >= minDist && d <= maxDist) return { start, target, par: d };
  }
  return { start: list[0], target: list[1], par: 1 };
}

const state = {
  screen: 'start', round: 0, ladder: [], input: '', message: '',
  scores: [], total: 0, best: null, roundStart: 0, elapsed: 0, timer: null,
};

function roundScore(moves, par, secs) {
  const movePts = Math.max(0, ROUND_BASE_SCORE - Math.max(0, moves - par) * MOVE_PENALTY);
  const timePts = Math.max(0, TIME_BONUS_CAP_SEC - Math.floor(secs)) * TIME_BONUS_PER_SEC;
  return movePts + timePts;
}

function startRound(i) {
  state.round = i;
  const cfg = ROUNDS[i];
  const pair = pickPair(cfg.len, cfg.minDist, cfg.maxDist);
  state.ladder = [pair.start];
  state.target = pair.target;
  state.par = pair.par;
  state.input = '';
  state.message = `Round ${i + 1} of ${ROUNDS.length} — par ${pair.par} rungs.`;
  state.roundStart = Date.now();
  state.screen = 'play';
  clearInterval(state.timer);
  state.timer = setInterval(() => { state.elapsed = (Date.now() - state.roundStart) / 1000; $('clock').textContent = fmtTime(state.elapsed); }, 250);
  render();
}

function fmtTime(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${m}:${String(ss).padStart(2, '0')}`;
}

function submitWord() {
  const w = state.input.trim().toLowerCase();
  const cur = state.ladder[state.ladder.length - 1];
  const list = LISTS[cur.length];
  if (w.length !== cur.length) { state.message = `That word must be ${cur.length} letters.`; render(); return; }
  if (!oneApart(cur, w)) { state.message = `Change exactly ONE letter of ${cur.toUpperCase()}.`; render(); return; }
  if (!list.includes(w)) { state.message = `${w.toUpperCase()} is not in the word list — try another.`; render(); return; }
  if (state.ladder.includes(w)) { state.message = `You already used ${w.toUpperCase()} on this ladder.`; render(); return; }
  state.ladder.push(w);
  state.input = '';
  if (w === state.target) {
    const moves = state.ladder.length - 1;
    const secs = (Date.now() - state.roundStart) / 1000;
    const pts = roundScore(moves, state.par, secs);
    state.scores.push({ moves, par: state.par, secs: Math.round(secs), pts });
    state.total += pts;
    if (state.best === null || moves < state.best) state.best = moves;
    state.message = `Reached ${state.target.toUpperCase()} in ${moves} rungs (par ${state.par}) — +${pts} points!`;
    clearInterval(state.timer);
    if (state.round + 1 < ROUNDS.length) { render(); setTimeout(() => startRound(state.round + 1), 1600); }
    else { state.screen = 'end'; render(); }
    return;
  }
  state.message = `${w.toUpperCase()} — ${state.ladder.length - 1} rung${state.ladder.length > 2 ? 's' : ''} climbed. ${state.target.toUpperCase()} is still above you.`;
  render();
}

function render() {
  $('screen-start').hidden = state.screen !== 'start';
  $('screen-play').hidden = state.screen !== 'play';
  $('screen-end').hidden = state.screen !== 'end';
  if (state.screen === 'play') {
    $('round-label').textContent = `Round ${state.round + 1} / ${ROUNDS.length}`;
    $('score-label').textContent = `Score ${state.total}`;
    $('start-word').textContent = state.ladder[0].toUpperCase();
    $('target-word').textContent = state.target.toUpperCase();
    $('par-label').textContent = `Par ${state.par} rungs`;
    $('ladder').innerHTML = state.ladder.map((w, i) =>
      `<div class="rung ${i === 0 ? 'start' : ''} ${w === state.target ? 'target' : ''}">${w.toUpperCase().split('').map((ch) => `<span class="tile">${ch}</span>`).join('')}</div>`).join('');
    $('word-input').value = state.input;
    $('word-input').maxLength = state.ladder[0].length;
    $('word-input').placeholder = 'Type a word, one letter different…';
    $('message').textContent = state.message;
    $('hint').textContent = `Next rung: change ONE letter of ${state.ladder[state.ladder.length - 1].toUpperCase()}.`;
  }
  if (state.screen === 'end') {
    $('final-score').textContent = state.total;
    $('final-best').textContent = state.best === null ? '—' : `${state.best} rungs (best ladder)`;
    $('final-rows').innerHTML = state.scores.map((s, i) =>
      `<div class="final-row"><span>Round ${i + 1}</span><span>${s.moves} rungs (par ${s.par})</span><span>${fmtTime(s.secs)}</span><span>+${s.pts}</span></div>`).join('');
  }
}

function newGame() {
  state.scores = []; state.total = 0; state.best = null;
  startRound(0);
}

$('start-btn').addEventListener('click', newGame);
$('again-btn').addEventListener('click', newGame);
$('climb-btn').addEventListener('click', submitWord);
$('word-input').addEventListener('input', (e) => { state.input = e.target.value; });
$('word-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitWord(); });
document.querySelectorAll('#keys button').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.k === 'back') { state.input = state.input.slice(0, -1); }
    else if (state.input.length < state.ladder[0].length) { state.input += b.dataset.k; }
    render(); $('word-input').focus();
  }));

// Deterministic shot scenes for the screenshots.
if (shot === 'play') {
  newGame();
  // Climb two real rungs toward the target so the shot shows a live ladder.
  const list = LISTS[state.ladder[0].length];
  let cur = state.ladder[0];
  for (let step = 0; step < 2; step++) {
    const next = list.find((w) => oneApart(cur, w) && w !== state.target && !state.ladder.includes(w));
    if (!next) break;
    state.ladder.push(next); cur = next;
  }
  state.input = state.target.slice(0, 1);
  state.message = 'Two rungs climbed — keep changing one letter at a time.';
  render();
} else if (shot === 'end') {
  newGame();
  state.scores = [
    { moves: 4, par: 3, secs: 41, pts: 175 },
    { moves: 5, par: 4, secs: 52, pts: 140 },
    { moves: 4, par: 3, secs: 38, pts: 185 },
  ];
  state.total = 500; state.best = 4; state.screen = 'end';
  render();
} else {
  render();
}
window.__shotReady = true;
