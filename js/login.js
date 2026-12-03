/* SGG - Autenticación, registro y control de vistas (una sola página)
   Usuarios en SQLite (js/db.js). La sesión y el tema siguen en localStorage. */
const CLAVE_SESION = 'usuario_activo';   // JSON {usuario, email}

const $ = id => document.getElementById(id);

function obtenerSesion() {
  const raw = almacen.getItem(CLAVE_SESION);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (s && typeof s === 'object' && s.email) return s;
    if (typeof s === 'string' && s.includes('@')) return { usuario: s, email: s };
    return null;
  } catch (e) {
    return raw.includes('@') ? { usuario: raw, email: raw } : null; // sesión en texto plano
  }
}

/* ---- Modo Día/Noche (persistente, compartido por ambas vistas) ---- */
function pintarTema() {
  const noche = document.body.classList.contains('dark');
  $('theme').textContent = noche ? '☀️' : '🌙';
  $('btn-tema').textContent = noche ? 'Modo día' : 'Modo noche';
  $('btn-tema').setAttribute('aria-pressed', String(noche));
}
function alternarTema() {
  document.body.classList.toggle('dark');
  almacen.setItem('theme', document.body.classList.contains('dark'));
  pintarTema();
}
$('theme').onclick = alternarTema;
$('btn-tema').onclick = alternarTema;
if (almacen.getItem('theme') === 'true') document.body.classList.add('dark');
pintarTema();

/* ---- Control de vistas: el panel solo se muestra con sesión activa ---- */
function mostrarPanel(sesion) {
  $('vista-auth').hidden = true;
  $('vista-panel').hidden = false;
  document.body.classList.remove('auth');
  document.title = 'SGG - Panel de gastos';
  SGG.iniciar(sesion.email);
}
function mostrarAcceso(sec) {
  ocultarClaves();
  $('vista-panel').hidden = true;
  $('vista-auth').hidden = false;
  document.body.classList.add('auth');
  document.title = 'SGG - Acceso';
  $('sec-login').hidden = sec !== 'registro' ? false : true;
  $('sec-registro').hidden = sec === 'registro' ? false : true;
  $('m').textContent = ''; $('rm').textContent = '';
}
function cambiarForm(sec) {
  mostrarAcceso(sec);
  (sec === 'login' ? $('u') : $('ru')).focus();
}
$('ir-registro').onclick = () => cambiarForm('registro');
$('ir-login').onclick = () => cambiarForm('login');

/* ---- Botón "ver contraseña" (ojito) ---- */
function ponerVisibilidad(btn, ver) {
  $(btn.dataset.target).type = ver ? 'text' : 'password';
  btn.textContent = ver ? '🙈' : '👁️';
  btn.setAttribute('aria-pressed', String(ver));
  btn.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
}
function ocultarClaves() {
  document.querySelectorAll('.ver-pass').forEach(function (b) { ponerVisibilidad(b, false); });
}
document.querySelectorAll('.ver-pass').forEach(function (b) {
  b.addEventListener('click', function () {
    ponerVisibilidad(b, $(b.dataset.target).type === 'password');
  });
});

function mensaje(el, texto, ok) {
  el.textContent = texto;
  el.classList.toggle('ok', !!ok);
}

/* ---- Login ---- */
$('form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  try {
    const user = await DB.autenticar($('u').value, $('p').value);
    if (!user) { mensaje($('m'), 'Credenciales inválidas', false); return; }
    almacen.setItem(CLAVE_SESION, JSON.stringify(user));
    form.reset();
    mostrarPanel(user);
  } catch (err) {
    mensaje($('m'), 'Error: ' + err.message, false);
  }
});

/* ---- Registro ---- */
$('form-registro').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const u = $('ru').value.trim();
  const email = $('re').value.trim().toLowerCase();
  const p = $('rp').value, p2 = $('rp2').value;
  const r = $('rm');

  if (u.length < 3) return mensaje(r, 'El usuario debe tener al menos 3 caracteres.', false);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return mensaje(r, 'Ingresá un email válido.', false);
  if (p.length < 4) return mensaje(r, 'La contraseña debe tener al menos 4 caracteres.', false);
  if (p !== p2) return mensaje(r, 'Las contraseñas no coinciden.', false);

  try {
    const res = await DB.crearUsuario(u, email, p);
    if (!res.ok) return mensaje(r, res.error, false);
    form.reset();
    cambiarForm('login');
    $('u').value = u;
    mensaje($('m'), 'Cuenta creada. Ya podés iniciar sesión.', true);
  } catch (err) {
    mensaje(r, 'Error: ' + err.message, false);
  }
});

/* ---- Cerrar sesión ---- */
$('btn-salir').onclick = () => {
  almacen.removeItem(CLAVE_SESION);
  SGG.detener();
  cambiarForm('login');
};

/* ---- Arranque: abre la base; con sesión válida → panel; si no → login ---- */
mostrarAcceso('login');
DB.init().then(() => {
  const sesion = obtenerSesion();
  if (!sesion) return;
  if (DB.existeUsuario(sesion.email)) mostrarPanel(sesion);
  else almacen.removeItem(CLAVE_SESION); // la sesión apuntaba a un usuario que ya no existe
}).catch(err => {
  mensaje($('m'), 'No se pudo iniciar la base de datos: ' + err.message, false);
});
