/* SGG - Módulo de Gestión de Gastos (CRUD sobre SQLite)
   No se ejecuta solo: js/login.js llama a SGG.iniciar(email) cuando hay sesión activa. */
(function () {
  'use strict';

  // Almacenamiento: usa localStorage; si el navegador lo bloquea, cae a memoria para que igual funcione
  // (lo usan login.js para sesión/tema y db.js para guardar la base SQLite)
  window.almacen = (function () {
    try {
      localStorage.setItem('__sgg_test', '1'); localStorage.removeItem('__sgg_test');
      return localStorage;
    } catch (e) {
      var m = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
        setItem: function (k, v) { m[k] = String(v); },
        removeItem: function (k) { delete m[k]; }
      };
    }
  })();

  var usuario = null;                // email del usuario logueado (trazabilidad)

  // ===== DOM =====
  var $ = function (id) { return document.getElementById(id); };
  var form = $('form-gasto');
  var campos = { monto: $('monto'), fecha: $('fecha'), categoria: $('categoria'), 'categoria-nueva': $('categoria-nueva'), descripcion: $('descripcion') };
  var campoNueva = $('campo-categoria-nueva');
  var OTRO = '__otro__';               // valor de la opción "Otro (agregar nueva)...".
  var inputId = $('gasto-id');
  var btnGuardar = $('btn-guardar');
  var btnCancelar = $('btn-cancelar');
  var cuerpo = $('cuerpo-tabla');
  var msgVacio = $('mensaje-vacio');
  var totalEl = $('total-gastado');
  var modal = $('modal-eliminar');
  var idPendienteEliminar = null;
  var formatoMoneda = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

  // Fecha de hoy según la hora local (no UTC), formato YYYY-MM-DD
  function hoyLocal() {
    var d = new Date();
    var mes = ('0' + (d.getMonth() + 1)).slice(-2), dia = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + mes + '-' + dia;
  }

  // ===== Categorías: las fijas + las que agrega el usuario con "Otro" =====
  function nombreNuevaCategoria() {
    return campos['categoria-nueva'].value.replace(/\s+/g, ' ').trim();
  }
  function categoriaElegida() {
    if (campos.categoria.value !== OTRO) return campos.categoria.value;
    var nueva = nombreNuevaCategoria();
    var existente = DB.categorias().find(function (n) { return n.toLowerCase() === nueva.toLowerCase(); });
    return existente || (nueva.charAt(0).toUpperCase() + nueva.slice(1)); // evita duplicar "ocio" / "Ocio"
  }
  function mostrarCampoNueva() {
    var visible = campos.categoria.value === OTRO;
    campoNueva.hidden = !visible;
    if (!visible) { campos['categoria-nueva'].value = ''; mostrarError('categoria-nueva', ''); }
  }
  function opcion(valor, texto) {
    var o = document.createElement('option');
    o.value = valor; o.textContent = texto; // textContent evita inyección de HTML
    return o;
  }
  function cargarCategorias(seleccion) {
    campos.categoria.textContent = '';
    campos.categoria.appendChild(opcion('', 'Seleccionar...'));
    DB.categorias().forEach(function (n) { campos.categoria.appendChild(opcion(n, n)); });
    campos.categoria.appendChild(opcion(OTRO, 'Otro (agregar nueva)...'));
    campos.categoria.value = seleccion || '';
    mostrarCampoNueva();
  }

  // ===== Validación (RF-05) =====
  function mostrarError(campo, mensaje) {
    $('err-' + campo).textContent = mensaje;
    campos[campo].setAttribute('aria-invalid', mensaje ? 'true' : 'false');
  }
  function validar() {
    var ok = true;
    var monto = parseFloat(campos.monto.value);
    if (isNaN(monto) || monto <= 0) { mostrarError('monto', 'El monto debe ser mayor a cero.'); ok = false; } else mostrarError('monto', '');
    if (!campos.fecha.value) { mostrarError('fecha', 'Ingresá una fecha.'); ok = false; }
    else if (campos.fecha.value > hoyLocal()) { mostrarError('fecha', 'La fecha no puede ser futura.'); ok = false; }
    else mostrarError('fecha', '');
    if (!campos.categoria.value) { mostrarError('categoria', 'Seleccioná una categoría.'); ok = false; } else mostrarError('categoria', '');
    if (campos.categoria.value === OTRO && !nombreNuevaCategoria()) { mostrarError('categoria-nueva', 'Escribí el nombre de la nueva categoría.'); ok = false; }
    else mostrarError('categoria-nueva', '');
    if (!campos.descripcion.value.trim()) { mostrarError('descripcion', 'Ingresá una descripción.'); ok = false; } else mostrarError('descripcion', '');
    return ok;
  }

  // ===== Render (RF-06) y total (RF-09) =====
  function render() {
    cuerpo.textContent = '';
    if (!usuario) { totalEl.textContent = formatoMoneda.format(0); return; }
    var lista = DB.gastosActivos(usuario); // ya viene ordenado por fecha desc desde SQL
    msgVacio.hidden = lista.length > 0;
    var total = 0;

    lista.forEach(function (g) {
      total += g.monto;
      var tr = document.createElement('tr');
      [g.fecha, g.categoria, g.descripcion].forEach(function (txt) {
        var td = document.createElement('td');
        td.textContent = txt; // textContent evita inyección de HTML
        tr.appendChild(td);
      });
      var tdMonto = document.createElement('td');
      tdMonto.className = 'num';
      tdMonto.textContent = formatoMoneda.format(g.monto);
      tr.appendChild(tdMonto);

      var tdAcc = document.createElement('td');
      var cont = document.createElement('div');
      cont.className = 'acciones';
      var bEd = document.createElement('button');
      bEd.type = 'button'; bEd.className = 'btn btn-secundario btn-sm'; bEd.textContent = 'Editar';
      bEd.setAttribute('aria-label', 'Editar gasto: ' + g.descripcion);
      bEd.addEventListener('click', function () { iniciarEdicion(g.id); });
      var bEl = document.createElement('button');
      bEl.type = 'button'; bEl.className = 'btn btn-peligro btn-sm'; bEl.textContent = 'Eliminar';
      bEl.setAttribute('aria-label', 'Eliminar gasto: ' + g.descripcion);
      bEl.addEventListener('click', function () { pedirConfirmacion(g.id, g.descripcion); });
      cont.appendChild(bEd); cont.appendChild(bEl);
      tdAcc.appendChild(cont); tr.appendChild(tdAcc);
      cuerpo.appendChild(tr);
    });
    totalEl.textContent = formatoMoneda.format(total);
  }

  // ===== Create / Update (RF-05, RF-07) =====
  function resetFormulario() {
    form.reset();
    cargarCategorias('');
    campos.fecha.max = hoyLocal(); // el calendario no deja elegir días futuros
    inputId.value = '';
    ['monto', 'fecha', 'categoria', 'categoria-nueva', 'descripcion'].forEach(function (c) { mostrarError(c, ''); });
    btnGuardar.textContent = 'Guardar gasto';
    btnCancelar.hidden = true;
    $('titulo-form').textContent = 'Cargar gasto';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!usuario || !validar()) return;
    var datos = {
      monto: Math.round(parseFloat(campos.monto.value) * 100) / 100,
      fecha: campos.fecha.value,
      categoria: categoriaElegida(),
      descripcion: campos.descripcion.value.trim()
    };
    try {
      if (inputId.value) DB.actualizarGasto(usuario, Number(inputId.value), datos);
      else DB.crearGasto(usuario, datos);
    } catch (err) {
      mostrarError('descripcion', 'No se pudo guardar: ' + err.message);
      return;
    }
    resetFormulario();
    render();
  });

  function iniciarEdicion(id) {
    var g = DB.gastosActivos(usuario).find(function (x) { return x.id === id; });
    if (!g) return;
    inputId.value = g.id;
    campos.monto.value = g.monto; campos.fecha.value = g.fecha;
    cargarCategorias(g.categoria); campos.descripcion.value = g.descripcion;
    btnGuardar.textContent = 'Actualizar gasto';
    btnCancelar.hidden = false;
    $('titulo-form').textContent = 'Editar gasto';
    campos.monto.focus();
  }
  btnCancelar.addEventListener('click', resetFormulario);
  campos.categoria.addEventListener('change', function () {
    mostrarCampoNueva();
    if (!campoNueva.hidden) campos['categoria-nueva'].focus();
  });

  // ===== Delete con baja lógica (RF-08): UPDATE estado_activo = 0, sin DELETE =====
  function pedirConfirmacion(id, descripcion) {
    idPendienteEliminar = id;
    $('modal-texto').textContent = '¿Seguro que querés eliminar "' + descripcion + '"?';
    modal.showModal();
  }
  $('modal-confirmar').addEventListener('click', function () {
    if (idPendienteEliminar !== null) DB.bajaGasto(usuario, idPendienteEliminar);
    idPendienteEliminar = null;
    modal.close();
    render();
  });
  $('modal-cancelar').addEventListener('click', function () { idPendienteEliminar = null; modal.close(); });

  // ===== API pública para login.js =====
  window.SGG = {
    iniciar: function (email) {
      usuario = email;
      $('usuario-activo').textContent = email;
      resetFormulario();
      render();
    },
    detener: function () {
      usuario = null;
      resetFormulario();
      render();
    }
  };
})();
