-- SGG - Esquema SQLite (equivalente al esquema MySQL original)
-- Es el mismo que usa js/db.js internamente.
PRAGMA foreign_keys = ON;

CREATE TABLE usuarios (
  id_usuario     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  fecha_registro TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categorias (
  id_categoria INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre       TEXT NOT NULL UNIQUE
);

CREATE TABLE gastos (
  id_gasto      INTEGER PRIMARY KEY AUTOINCREMENT,
  id_usuario    INTEGER NOT NULL REFERENCES usuarios (id_usuario),
  id_categoria  INTEGER NOT NULL REFERENCES categorias (id_categoria),
  monto         REAL    NOT NULL CHECK (monto > 0),
  fecha         TEXT    NOT NULL,                       -- 'YYYY-MM-DD'
  descripcion   TEXT    NOT NULL,
  estado_activo INTEGER NOT NULL DEFAULT 1 CHECK (estado_activo IN (0, 1)), -- baja lógica
  creado_en     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_gastos_usuario_estado ON gastos (id_usuario, estado_activo);

INSERT INTO categorias (nombre) VALUES ('Alimentación'), ('Transporte'), ('Servicios'), ('Ocio');
