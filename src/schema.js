// Esquema de la base de datos (D1) del panel MixyBot.
// Se aplica solo en el primer request (ensureSchema en worker.js).
export const BASE = [
  // Cada sub bot que el panel conoce. El host los crea/prende según esto.
  `CREATE TABLE IF NOT EXISTS subbots(
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    want TEXT NOT NULL DEFAULT 'run',        -- run | sleep | pause | delete
    pair_seq INTEGER NOT NULL DEFAULT 0,     -- sube cada vez que piden código nuevo
    state TEXT NOT NULL DEFAULT 'unlinked',  -- lo reporta el host
    code TEXT,                               -- código de vinculación (cuando state=pairing)
    code_at INTEGER,
    groups INTEGER NOT NULL DEFAULT 0,       -- cuántos grupos tiene
    users INTEGER NOT NULL DEFAULT 0,        -- cuántos usuarios atiende (si el host lo reporta)
    err TEXT,
    connected_at INTEGER,
    last_report INTEGER,                     -- última vez que el host lo reportó
    created INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS subbots_number ON subbots(number)`,
  // Estado del/los servidor(es) host que se conectan al panel.
  `CREATE TABLE IF NOT EXISTS hosts(
    id TEXT PRIMARY KEY,                      -- huella de la llave del host
    version TEXT,
    capacity INTEGER NOT NULL DEFAULT 0,
    running INTEGER NOT NULL DEFAULT 0,
    mem TEXT,
    last_seen INTEGER
  )`,
  // Ajustes del panel (totales globales editables, llaves de host permitidas, etc.)
  `CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)`,
];
