/**
 * Simulador de Costos CD — guardado compartido.
 * - Sirve la página (index.html de la rama main del repo público) solo a cuentas @rappi.com.
 * - Sabe quién entra (mail) y guarda cada carga al instante en Google Drive:
 *   carpeta "Simulador Costos CD - datos" (dentro de TURBO SUPPLY CHAIN ARGENTINA), un <PAIS>.json por país.
 * - Nota: el Google de Rappi no deja conectar a api.github.com desde Apps Script ("Dirección no disponible"), por eso no escribe directo en GitHub.
 * - Permisos: data/permisos.json de la rama datos (ven todos los de Rappi; editan los admins).
 */
var REPO = 'ososuarez/cd-simulador-costos';
var RAW = 'https://raw.githubusercontent.com/' + REPO + '/';
var PARENT_ID = '1VHE6dXD3fSZTZ3TOPjdIF86YuVStaXSf'; // TURBO SUPPLY CHAIN ARGENTINA
var FOLDER_NAME = 'Simulador Costos CD - datos';
var PAISES = ['AR', 'BR', 'CL', 'CO', 'PE', 'MX'];
var PERMISOS_DEF = {
  abierto: false,
  admins: ['jorge.suarez@rappi.com', 'viviana.torres@rappi.com', 'alicia.paredes@rappi.com', 'ext-j.espindola@rappi.com'],
  editores: {}
};

function raw_(path) {
  var r = UrlFetchApp.fetch(RAW + path, { muteHttpExceptions: true });
  return r.getResponseCode() === 200 ? r.getContentText('UTF-8') : null;
}

function carpeta_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var parent;
  try { parent = DriveApp.getFolderById(PARENT_ID); } catch (e) { parent = DriveApp.getRootFolder(); }
  var it = parent.getFoldersByName(FOLDER_NAME);
  var f = it.hasNext() ? it.next() : parent.createFolder(FOLDER_NAME);
  props.setProperty('FOLDER_ID', f.getId());
  return f;
}

function archivo_(cc) {
  var it = carpeta_().getFilesByName(cc + '.json');
  return it.hasNext() ? it.next() : null;
}

function leer_(cc) {
  var f = archivo_(cc);
  if (!f) return null;
  try { return JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) { return null; }
}

function usuario_() {
  return (Session.getActiveUser().getEmail() || '').toLowerCase();
}

function permisos_() {
  var p = null;
  try { var s = raw_('datos/data/permisos.json?t=' + new Date().getTime()); if (s) p = JSON.parse(s); } catch (e) {}
  p = p || {};
  var admins = (p.admins || []).concat(PERMISOS_DEF.admins).map(function (x) { return String(x).toLowerCase(); });
  return { abierto: !!p.abierto, admins: admins, editores: p.editores || {} };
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
  var datos = {}, edita = {};
  PAISES.forEach(function (cc) { var d = leer_(cc); if (d) datos[cc] = d; edita[cc] = puedeEditar_(email, cc, p); });
  var html = raw_('main/index.html') || '<h1>No se pudo cargar la página</h1>';
  var ctx = { user: email, edita: edita, remote: datos, server: new Date().getTime() };
  var inj = '<script>window.__CDSIM=' + JSON.stringify(ctx).replace(/</g, '\\x3c') + ';</script>';
  html = html.replace('<head>', '<head>' + inj);
  return HtmlService.createHtmlOutput(html)
    .setTitle('Simulador de costos CD')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Lo llama la página: guarda el archivo del país en Drive (y en GitHub si hay token). */
function guardar(cc, data) {
  var email = usuario_();
  cc = String(cc || '').toUpperCase();
  if (PAISES.indexOf(cc) < 0) return { ok: false, error: 'País inválido' };
  if (!puedeEditar_(email, cc, permisos_())) return { ok: false, error: 'No tenés permiso para editar ' + cc };
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    data = data || {};
    var cur = leer_(cc);
    if (cur && (cur.ts || 0) > (data.ts || 0)) return { ok: true, skipped: true };
    data.por = email;
    data.fecha = Utilities.formatDate(new Date(), 'America/Buenos_Aires', 'yyyy-MM-dd HH:mm');
    var txt = JSON.stringify(data, null, 1);
    var f = archivo_(cc);
    if (f) f.setContent(txt); else carpeta_().createFile(cc + '.json', txt, 'application/json');
    return { ok: true, ts: data.ts, fecha: data.fecha };
  } finally {
    lock.releaseLock();
  }
}

/** Opcional: escribe directo en GitHub si existe GH_TOKEN. */
function github_(cc, txt, data) {
  var token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  if (!token) return;
  var h = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
  var url = 'https://api.github.com/repos/' + REPO + '/contents/data/' + cc + '.json';
  var g = UrlFetchApp.fetch(url + '?ref=datos', { headers: h, muteHttpExceptions: true });
  var put = { message: 'Carga ' + cc + ' · ' + data.por + ' · ' + data.fecha, content: Utilities.base64Encode(txt, Utilities.Charset.UTF_8), branch: 'datos' };
  if (g.getResponseCode() === 200) put.sha = JSON.parse(g.getContentText()).sha;
  UrlFetchApp.fetch(url, { method: 'put', headers: h, contentType: 'application/json', payload: JSON.stringify(put), muteHttpExceptions: true });
}

/** Prueba desde el editor: crea la carpeta y muestra permisos. */
function probar() {
  Logger.log('Usuario: ' + usuario_());
  Logger.log('Carpeta: ' + carpeta_().getUrl());
  Logger.log('Permisos: ' + JSON.stringify(permisos_()));
  Logger.log('index.html: ' + (raw_('main/index.html') || '').length + ' caracteres');
}
