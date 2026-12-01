import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES, dictionaryKeys, translate } from '../src/i18n.js';

const ROOT = process.cwd();
const engine = fs.readFileSync(path.join(ROOT, 'src/wizardChessEngine.js'), 'utf-8');
const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf-8');

test('i18n dictionaries are symmetric across all four languages', () => {
  const ids = LANGUAGES.map((l) => l.id);
  assert.ok(ids.length >= 4, 'expected at least four languages');
  const base = new Set(dictionaryKeys('en'));
  assert.ok(base.size > 150, 'en dictionary unexpectedly small');
  for (const id of ids) {
    const keys = new Set(dictionaryKeys(id));
    const missing = [...base].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !base.has(k));
    assert.deepEqual(missing, [], `${id} missing keys: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${id} extra keys: ${extra.join(', ')}`);
  }
});

test('draw settlement keys exist and interpolate in every language', () => {
  const required = [
    'status.drawMaterial',
    'draw.title',
    'draw.stalemateSub',
    'draw.materialSub'
  ];
  for (const l of LANGUAGES) {
    for (const key of required) {
      const val = translate(l.id, key);
      assert.notEqual(val, key, `${l.id} missing ${key}`);
      assert.ok(typeof val === 'string' && val.length > 0);
    }
    const sub = translate(l.id, 'draw.stalemateSub', { side: 'X' });
    assert.ok(sub.includes('X'), `${l.id} draw.stalemateSub must interpolate {side}`);
    assert.ok(!sub.includes('{side}'), `${l.id} draw.stalemateSub leftover placeholder`);
    const hint = translate(l.id, 'actions.controlsHint');
    assert.ok(hint.includes('1–4'), `${l.id} controlsHint must document camera shortcuts`);
    assert.ok(hint.includes('['), `${l.id} controlsHint must document script step keys`);
  }
});

test('stalemate and insufficient material trigger a draw settlement banner', () => {
  assert.ok(engine.includes('function showDrawBanner(reason)'), 'showDrawBanner missing');
  assert.ok(engine.includes('function isInsufficientMaterial()'), 'isInsufficientMaterial missing');
  const drawFn = engine.match(/function showDrawBanner\(reason\) \{([\s\S]*?)\n    \}/);
  assert.ok(drawFn, 'showDrawBanner body not found');
  assert.ok(drawFn[1].includes("replayBtn.style.display = 'none'"), 'draw banner must hide the king-fall replay button');
  assert.ok(drawFn[1].includes("overlay.classList.add('visible')"), 'draw banner must show the overlay');
  const turnFn = engine.match(/function updateTurnUI\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(turnFn, 'updateTurnUI not found');
  assert.ok(turnFn[1].includes("showDrawBanner('stalemate')"), 'stalemate must open the draw banner');
  assert.ok(turnFn[1].includes("showDrawBanner('material')"), 'insufficient material must open the draw banner');
  assert.ok(turnFn[1].includes('reviewingHistoryIndex === null && !checkmateState.bannerVisible && !drawState.active'), 'draw banner must not pop up during history review');
});

test('isInsufficientMaterial only declares dead positions', () => {
  const fn = engine.match(/function isInsufficientMaterial\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(fn, 'isInsufficientMaterial body not found');
  const body = fn[1];
  assert.ok(body.includes("p.type === 'pawn' || p.type === 'rook' || p.type === 'queen'"), 'must bail out when mating material remains');
  assert.ok(body.includes('minors.length <= 1'), 'K vs K and K+minor vs K must be draws');
  assert.ok(body.includes("minors[0].color !== minors[1].color"), 'same-color bishops rule must require opposite sides');
  assert.ok(body.includes('minors[0].sq === minors[1].sq'), 'same-color bishops rule must compare square colors');
  assert.ok(!body.includes('minors.length <= 2'), 'two knights must NOT be an automatic draw');
});

test('clearCheckmateSequence resets draw state and restores the replay button', () => {
  const fn = engine.match(/function clearCheckmateSequence\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(fn, 'clearCheckmateSequence not found');
  assert.ok(fn[1].includes('drawState.active = false'), 'must clear draw active flag');
  assert.ok(fn[1].includes('drawState.reason = null'), 'must clear draw reason');
  assert.ok(fn[1].includes("replayBtn.style.display = ''"), 'must restore replay button for the next checkmate');
});

test('keyboard shortcuts: 1-4 camera presets and [ ] script stepping are wired', () => {
  for (const [code, preset] of [['Digit1', 'player'], ['Digit2', 'top'], ['Digit3', 'side'], ['Digit4', 'wide']]) {
    assert.ok(engine.includes(`e.code === '${code}'`), `${code} shortcut missing`);
    assert.ok(engine.includes(`setCameraPreset('${preset}')`), `${preset} preset call missing`);
  }
  assert.ok(engine.includes("e.code === 'BracketLeft' && scriptedGameActive"), '[ must step the script back only in script mode');
  assert.ok(engine.includes("e.code === 'BracketRight' && scriptedGameActive"), '] must step the script forward only in script mode');
});

test('simplified HUD stays intact: no speed sliders or script bar re-added', () => {
  for (const id of ['input-cam-speed', 'input-rot-speed', 'script-panel', 'btn-load-notation', 'input-notation']) {
    assert.ok(!app.includes(`id="${id}"`), `simplified HUD must not re-add #${id}`);
  }
  assert.ok(!css.includes('.script-panel-body'), 'script panel CSS must stay out of the simplified HUD');
});