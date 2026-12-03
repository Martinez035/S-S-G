/* SGG - Capa de base de datos SQLite (sql.js, SQLite compilado a WebAssembly)
   - La base vive en memoria y se guarda completa en localStorage (base64) tras cada cambio.
   - Requiere cargar antes: sql-wasm.js (CDN) y gastos.js (define window.almacen).
   - Expone window.DB. Primera vez: crea el esquema y migra los datos viejos de localStorage. */
(function () {
  'use strict';

  var CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/';
  var CLAVE_DB = 'sgg_sqlite';
  var db = null;
  var listo = null;

  var ESQUEMA = [
    'CREATE TABLE usuarios (',
    '  id_usuario     INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  nombre         TEXT NOT NULL UNIQUE COLLATE NOCASE,',
    '  email          TEXT NOT NULL UNIQUE,',
    '  password_hash  TEXT NOT NULL,',
    "  fecha_registro TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP",
    ');',
    'CREATE TABLE categorias (',
    '  id_categoria INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  nombre       TEXT NOT NULL UNIQUE',
    ');',
    'CREATE TABLE gastos (',
    '  id_gasto      INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  id_usuario    INTEGER NOT NULL REFERENCES usuarios (id_usuario),',
    '  id_categoria  INTEGER NOT NULL REFERENCES categorias (id_categoria),',
    '  monto         REAL    NOT NULL CHECK (monto > 0),',
    '  fecha         TEXT    NOT NULL,',
    '  descripcion   TEXT    NOT NULL,',
    '  estado_activo INTEGER NOT NULL DEFAULT 1 CHECK (estado_activo IN (0, 1)),',
    "  creado_en     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP",
    ');',
    'CREATE INDEX idx_gastos_usuario_estado ON gastos (id_usuario, estado_activo);',
    "INSERT INTO categorias (nombre) VALUES ('Alimentación'), ('Transporte'), ('Servicios'), ('Ocio');"
  ].join('\n');

  var USUARIOS_INICIALES = [
    { u: 'admin',  email: 'admin@sgg.local',  p: '1234' },
    { u: 'alumno', email: 'alumno@sgg.local', p: 'abcd' }
  ];

  // ===== Utilidades =====
  function aBase64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }
  function deBase64(b64) {
    var s = atob(b64), bytes = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes;
  }
  function guardar() {
    var bytes = db.export();               // OJO: export() reinicia los PRAGMA
    db.run('PRAGMA foreign_keys = ON');
    almacen.setItem(CLAVE_DB, aBase64(bytes));
  }
  function filas(sql, params) {
    var st = db.prepare(sql);
    st.bind(params || []);
    var r = [];
    while (st.step()) r.push(st.getAsObject());
    st.free();
    return r;
  }
  function hashClave(email, clave) {
    if (!(window.crypto && crypto.subtle)) {
      return Promise.reject(new Error('Este navegador no permite cifrar contraseñas (usá https o localhost).'));
    }
    var datos = new TextEncoder().encode('sgg:' + email.toLowerCase() + ':' + clave);
    return crypto.subtle.digest('SHA-256', datos).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }
  function leerJSON(clave) {
    try { return JSON.parse(almacen.getItem(clave)); } catch (e) { return null; }
  }

  // ===== Inicialización y migración =====
  function sembrar() {
    var viejos = leerJSON('usuarios_sgg');
    var usuarios = Array.isArray(viejos) && viejos.length ? viejos : USUARIOS_INICIALES;
    var gastosViejos = leerJSON('gastos_sgg');
    gastosViejos = Array.isArray(gastosViejos) ? gastosViejos : [];

    return Promise.all(usuarios.map(function (x) {
      return hashClave(x.email, x.p).then(function (h) { return { u: x.u, email: x.email, h: h }; });
    })).then(function (lista) {
      db.run('BEGIN');
      try {
        lista.forEach(function (x) {
          db.run('INSERT INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)', [x.u, x.email, x.h]);
        });
        gastosViejos.forEach(function (g) {
          var u = filas('SELECT id_usuario AS id FROM usuarios WHERE email = ?', [g.email_usuario])[0];
          if (!u) return;
          db.run('INSERT OR IGNORE INTO categorias (nombre) VALUES (?)', [g.categoria]);
          var c = filas('SELECT id_categoria AS id FROM categorias WHERE nombre = ?', [g.categoria])[0];
          db.run(
            'INSERT INTO gastos (id_usuario, id_categoria, monto, fecha, descripcion, estado_activo) VALUES (?, ?, ?, ?, ?, ?)',
            [u.id, c.id, g.monto, g.fecha, g.descripcion, g.estado_activo === false ? 0 : 1]
          );
        });
        db.run('COMMIT');
      } catch (e) { db.run('ROLLBACK'); throw e; }
    });
  }

  function init() {
    if (listo) return listo;
    listo = (function () {
      if (typeof initSqlJs !== 'function') {
        return Promise.reject(new Error('No se pudo cargar sql.js (¿sin conexión a internet?).'));
      }
      return initSqlJs({ locateFile: function (f) { return CDN + f; } }).then(function (SQL) {
        var guardada = almacen.getItem(CLAVE_DB);
        if (guardada) {
          try { db = new SQL.Database(deBase64(guardada)); } catch (e) { db = null; }
        }
        if (db) { db.run('PRAGMA foreign_keys = ON'); return; }
        db = new SQL.Database();
        db.run('PRAGMA foreign_keys = ON');
        db.run(ESQUEMA);
        return sembrar().then(guardar);
      });
    })();
    listo.catch(function () { listo = null; }); // permite reintentar si falló
    return listo;
  }

  // ===== Usuarios =====
  function existeUsuario(email) {
    return filas('SELECT 1 AS x FROM usuarios WHERE email = ?', [email]).length > 0;
  }
  function crearUsuario(nombre, email, clave) {
    return init().then(function () {
      email = email.toLowerCase();
      if (filas('SELECT 1 AS x FROM usuarios WHERE nombre = ?', [nombre]).length) {
        return { ok: false, error: 'Ese usuario ya existe.' };
      }
      if (existeUsuario(email)) return { ok: false, error: 'Ese email ya está registrado.' };
      return hashClave(email, clave).then(function (h) {
        db.run('INSERT INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)', [nombre, email, h]);
        guardar();
        return { ok: true };
      });
    });
  }
  function autenticar(ident, clave) {
    return init().then(function () {
      ident = ident.trim();
      var u = filas('SELECT nombre, email, password_hash AS h FROM usuarios WHERE nombre = ? OR email = ?',
        [ident, ident.toLowerCase()])[0];
      if (!u) return null;
      return hashClave(u.email, clave).then(function (h) {
        return h === u.h ? { usuario: u.nombre, email: u.email } : null;
      });
    });
  }

  // ===== Gastos (siempre filtrados por el email del usuario logueado) =====
  function gastosActivos(email) {
    return filas(
      'SELECT g.id_gasto AS id, g.fecha, c.nombre AS categoria, g.descripcion, g.monto ' +
      'FROM gastos g ' +
      'JOIN categorias c ON c.id_categoria = g.id_categoria ' +
      'JOIN usuarios u ON u.id_usuario = g.id_usuario ' +
      'WHERE u.email = ? AND g.estado_activo = 1 ' +
      'ORDER BY g.fecha DESC, g.id_gasto DESC', [email]);
  }
  function validarFecha(f) {
    var h = new Date();
    var hoy = h.getFullYear() + '-' + ('0' + (h.getMonth() + 1)).slice(-2) + '-' + ('0' + h.getDate()).slice(-2);
    if (f > hoy) throw new Error('La fecha no puede ser futura.');
  }
  // Categorías: las del esquema + las que agrega el usuario con "Otro"
  function categorias() {
    if (!db) return [];
    return filas('SELECT nombre FROM categorias ORDER BY id_categoria').map(function (r) { return r.nombre; });
  }
  function asegurarCategoria(nombre) {
    nombre = (nombre || '').trim();
    if (!nombre) throw new Error('Categoría inválida.');
    db.run('INSERT OR IGNORE INTO categorias (nombre) VALUES (?)', [nombre]);
    return nombre;
  }
  function crearGasto(email, d) {
    validarFecha(d.fecha);
    d.categoria = asegurarCategoria(d.categoria);
    db.run(
      'INSERT INTO gastos (id_usuario, id_categoria, monto, fecha, descripcion) ' +
      'SELECT u.id_usuario, c.id_categoria, ?, ?, ? FROM usuarios u, categorias c ' +
      'WHERE u.email = ? AND c.nombre = ?',
      [d.monto, d.fecha, d.descripcion, email, d.categoria]);
    if (db.getRowsModified() === 0) throw new Error('Usuario o categoría inexistente.');
    guardar();
  }
  function actualizarGasto(email, id, d) {
    validarFecha(d.fecha);
    d.categoria = asegurarCategoria(d.categoria);
    db.run(
      'UPDATE gastos SET id_categoria = (SELECT id_categoria FROM categorias WHERE nombre = ?), ' +
      'monto = ?, fecha = ?, descripcion = ? ' +
      'WHERE id_gasto = ? AND estado_activo = 1 ' +
      'AND id_usuario = (SELECT id_usuario FROM usuarios WHERE email = ?)',
      [d.categoria, d.monto, d.fecha, d.descripcion, id, email]);
    guardar();
  }
  function bajaGasto(email, id) { // baja lógica (RF-08)
    db.run(
      'UPDATE gastos SET estado_activo = 0 WHERE id_gasto = ? ' +
      'AND id_usuario = (SELECT id_usuario FROM usuarios WHERE email = ?)',
      [id, email]);
    guardar();
  }

  window.DB = {
    init: init,
    existeUsuario: existeUsuario,
    crearUsuario: crearUsuario,
    autenticar: autenticar,
    gastosActivos: gastosActivos,
    categorias: categorias,
    crearGasto: crearGasto,
    actualizarGasto: actualizarGasto,
    bajaGasto: bajaGasto
  };
})();
