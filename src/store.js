'use strict';
// Tiny JSON-file store. Good enough for a classroom prototype; swap for
// Postgres later without touching the viva logic.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const EMPTY = { classes: [], assignments: [], submissions: [], sessions: [] };

let db = null;
let saveTimer = null;

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const k of Object.keys(EMPTY)) db[k] = db[k] || [];
  } catch (e) {
    db = JSON.parse(JSON.stringify(EMPTY));
  }
  return db;
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 50);
}

function flush() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[store] could not save:', e.message);
  }
}

function all(kind) { return load()[kind]; }
function get(kind, key) { return load()[kind].find((x) => x.id === key) || null; }

function insert(kind, obj) {
  const item = { id: obj.id || id(kind.slice(0, 3)), createdAt: Date.now(), ...obj };
  load()[kind].push(item);
  save();
  return item;
}

function update(kind, key, patch) {
  const item = get(kind, key);
  if (!item) return null;
  Object.assign(item, patch, { updatedAt: Date.now() });
  save();
  return item;
}

function remove(kind, key) {
  const list = load()[kind];
  const i = list.findIndex((x) => x.id === key);
  if (i >= 0) { list.splice(i, 1); save(); return true; }
  return false;
}

function reset(data) {
  db = JSON.parse(JSON.stringify(data || EMPTY));
  flush();
}

function isEmpty() {
  const d = load();
  return !d.classes.length && !d.assignments.length;
}

module.exports = { id, load, all, get, insert, update, remove, reset, isEmpty, flush, FILE };
