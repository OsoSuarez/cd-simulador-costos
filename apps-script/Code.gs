/**
 * Simulador de Costos CD — guardado compartido.
 * - Sirve la página (index.html de la rama main del repo) solo a cuentas @rappi.com.
 * - Sabe quién entra (mail) y guarda cada carga en GitHub: rama "datos", data/<PAIS>.json.
 * - Permisos en data/permisos.json (rama datos). Ven todos los de Rappi; editan los admins (y, si se usa, los editores por país).
 * El token de GitHub vive en Propiedades del script (GH_TOKEN), nunca en la página.
 */
var REPO = 'ososuarez/cd-simulador-costos';
var BRANCH = 'datos';
var PAISES = ['AR', 'BR', 'CL', 'CO', 'PE', 'MX'];
var PERMISOS_DEF = {
  abierto: false,
  admins: ['jorge.suarez@rappi.com', 'viviana.torres@rappi.com', 'alicia.paredes@rappi.com'],
  editores: {}
};

function gh_(method, path, body, raw) {
  var token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  if (!token) throw new Error('Falta GH_TOKEN en Propiedades del script');
  var opt = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + path, opt);
  var txt = r.getContentText('UTF-8');
  return { code: r.getResponseCode(), text: txt, json: (!raw && txt) ? JSON.parse(txt) : null };
}

function leer_(file) {
  var r = gh_('get', '/contents/data/' + file + '?ref=' + BRANCH);
  if (r.code === 404) return { sha: null, data: null };
  if (r.code !== 200) throw new Error('GitHub ' + r.code + ': ' + r.text.slice(0, 200));
  var txt = Utilities.newBlob(Utilities.base64Decode(r.json.content.replace(/\n/g, ''))).getDataAsString('UTF-8');
  return { sha: r.json.sha, data: JSON.parse(txt) };
}

function usuario_() {
  return (Session.getActiveUser().getEmail() || '').toLowerCase();
}

function permisos_() {
  try { var p = leer_('permisos.json').data; if (p) return p; } catch (e) {}
  return PERMISOS_DEF;
}

function puedeEditar_(email, cc, p) {
  if (!email || !/@rappi\.com$/.test(email)) return false;
  if ((p.admins || []).indexOf(email) >= 0) return true;
  if (p.abierto) return true;
  return ((p.editores || {})[cc] || []).indexOf(email) >= 0;
}

/** Página: index.html de main + lo guardado de todos los países + quién es el usuario. */
function doGet(e) {
  var email = usuario_();
  var p = permisos_();
  var datos = {};
  PAISES.forEach(function (cc) { try { var x = leer_(cc + '.json'); if (x.data) datos[cc] = x.data; } catch (err) {} });
  var edita = {};
  PAISES.forEach(function (cc) { edita[cc] = puedeEditar_(email, cc, p); });
  var html = gh_('get', '/contents/index.html?ref=main', null, true).text;
  var ctx = { user: email, edita: edita, remote: datos, server: new Date().getTime() };
  var inj = '<script>window.__CDSIM=' + JSON.stringify(ctx).replace(/</g, '\\x3c') + ';</script>';
  html = html.replace('<head>', '<head>' + inj);
  return HtmlService.createHtmlOutput(html)
    .setTitle('Simulador de costos CD')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Lo llama la página: guarda el archivo del país en GitHub. */
function guardar(cc, data) {
  var email = usuario_();
  cc = String(cc || '').toUpperCase();
  if (PAISES.indexOf(cc) < 0) return { ok: false, error: 'País inválido' };
  if (!puedeEditar_(email, cc, permisos_())) return { ok: false, error: 'No tenés permiso para editar ' + cc };
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    data = data || {};
    var cur = leer_(cc + '.json');
    if (cur.data && (cur.data.ts || 0) > (data.ts || 0)) return { ok: true, skipped: true, remote: cur.data };
    data.por = email;
    data.fecha = Utilities.formatDate(new Date(), 'America/Buenos_Aires', 'yyyy-MM-dd HH:mm');
    var txt = JSON.stringify(data, null, 1);
    if (txt.length > 900000) return { ok: false, error: 'Archivo demasiado grande' };
    var put = {
      message: 'Carga ' + cc + ' · ' + email + ' · ' + data.fecha,
      content: Utilities.base64Encode(txt, Utilities.Charset.UTF_8),
      branch: BRANCH
    };
    if (cur.sha) put.sha = cur.sha;
    var r = gh_('put', '/contents/data/' + cc + '.json', put);
    if (r.code !== 200 && r.code !== 201) return { ok: false, error: 'GitHub ' + r.code + ': ' + r.text.slice(0, 200) };
    return { ok: true, ts: data.ts, fecha: data.fecha };
  } finally {
    lock.releaseLock();
  }
}

/** Prueba desde el editor, después de cargar GH_TOKEN. */
function probar() {
  Logger.log('Usuario: ' + usuario_());
  Logger.log('Repo: ' + gh_('get', '').json.full_name);
  Logger.log('Permisos: ' + JSON.stringify(permisos_()));
}
