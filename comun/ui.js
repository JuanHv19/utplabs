/* UTPLabs · Armazón de interfaz
   ------------------------------------------------------------------
   Lo que comparten los ocho portales: la sesión, el login, la cabecera,
   las pestañas, los modales y los avisos. Las pantallas de cada portal
   viven en su propia carpeta y solo usan lo que este archivo expone.

   Tres reglas que vienen de `docs/Rol 1 - Frontend.md` y que acá se
   cumplen a propósito:

   1. Nada de `innerHTML` con texto de la API o del usuario. Se arma el
      DOM con `UI.el()`, que usa `textContent`. El chat, los comentarios
      obligatorios y los registros son lo más expuesto y son justo lo que
      más texto libre tiene.
   2. Un token de un portal no sirve en otro. La sesión se guarda con la
      clave del portal y `autenticar()` revisa el rol antes de dejar
      entrar, aunque la contraseña sea correcta.
   3. Ningún estado se dice solo con color: `UI.estado()` devuelve
      siempre texto + clase.

   Cuando exista el backend, lo único que cambia acá es de dónde salen
   los datos (`window.UTPLabsDatos` → `fetch`) y que la sesión pasa a una
   cookie HttpOnly que este archivo ya no lee. */

(function () {
  "use strict";

  const D = () => window.UTPLabsDatos;
  /* El correo de verdad (comun/correo.js). Cada operación que avisa por la
     campana le pasa también sus datos; si el archivo no está —la guía de
     estilo, una página suelta—, no se manda nada y no falla nada. */
  const M = () => window.UTPLabsCorreo || null;

  /* ---------- Los ocho portales ---------- */
  const PORTALES = {
    alumno:         { nombre: "Portal del alumno", corto: "Alumno", sub: "alumno.labs.example.org",         roles: ["ALUMNO"],      login: true,  icono: "fa-graduation-cap" },
    supervisor:     { nombre: "Portal del encargado", corto: "Encargado de laboratorio", sub: "supervisor.labs.example.org",     roles: ["ENCARGADO"],   login: true,  icono: "fa-clipboard-user" },
    asistencia:     { nombre: "Asistencia", corto: "Asistencia", sub: "asistencia.labs.example.org",     roles: ["ENCARGADO"],   login: false, sso: "supervisor",  icono: "fa-list-check" },
    coordinador:    { nombre: "Portal de coordinación", corto: "Coordinación de laboratorios", sub: "coordinador.labs.example.org",    roles: ["COORDINADOR"], login: true,  icono: "fa-user-tie" },
    logistica:      { nombre: "Logística", corto: "Logística", sub: "logistica.labs.example.org",      roles: ["COORDINADOR", "ADMIN"], login: false, sso: "coordinador", ssoDesde: ["coordinador", "admin"], icono: "fa-boxes-stacked" },
    sae:            { nombre: "Portal del SAE", corto: "Gestor SAE", sub: "sae.labs.example.org",            roles: ["SAE"],         login: true,  icono: "fa-headset" },
    admin:          { nombre: "Administración", corto: "Administración web", sub: "admin.labs.example.org",          roles: ["ADMIN"],       login: true,  icono: "fa-user-shield" },
    automatizacion: { nombre: "Automatización", corto: "Bot de automatización", sub: "automatizacion.labs.example.org", roles: ["ADMIN"],       login: true,  sinSso: true, icono: "fa-robot" }
  };

  const ROLES = { ALUMNO: "alumnos", ENCARGADO: "encargados de laboratorio", COORDINADOR: "coordinación", SAE: "el gestor SAE", ADMIN: "la administración" };

  /* ---------- El tamaño del grupo ----------
     De 3 a 6. El mínimo es el de todos los documentos, el del Bizagi y el
     de la decisión 7 del Lean Canvas: no hay reservas individuales, y con
     dos tampoco, porque un laboratorio entero por dos personas es lo mismo
     que el problema que se quiso evitar.

     El código tenía 2 y las pantallas decían 3: el login prometía «mínimo
     tres integrantes» y el formulario aceptaba dos. Se corrigió el código,
     no el texto, porque el texto es el que coincide con lo acordado.

     El máximo no es la capacidad del aula sino un tope fijo, porque lo que
     escasea no son las sillas sino el equipamiento: seis personas con seis
     buretas dejan sin buretas a los demás grupos del día. Si el aula fuera
     más chica que el tope, manda la capacidad: eso se revisa al agregar. */
  const GRUPO_MIN = 3;
  const GRUPO_MAX = 6;

  /* =======================================================================
     1. DOM sin innerHTML
     ======================================================================= */

  /* el("div", { clase, texto, href, onclick, ...attrs }, [hijos])
     `texto` entra por textContent, así que ningún dato de usuario puede
     traer etiquetas. Para íconos se pasa `icono: "fa-flask"`. */
  function el(tag, props, hijos) {
    const n = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      const v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "clase") n.className = v;
      else if (k === "texto") n.textContent = v;
      else if (k === "icono") n.appendChild(el("i", { clase: "fa-solid " + v, "aria-hidden": "true" }));
      else if (k === "estilo") n.setAttribute("style", v);
      else if (k.slice(0, 2) === "on" && typeof v === "function") n.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.keys(v).forEach(d => { n.dataset[d] = v[d]; });
      else if (v === true) n.setAttribute(k, "");
      else n.setAttribute(k, v);
    });
    (Array.isArray(hijos) ? hijos : hijos ? [hijos] : []).forEach(function (h) {
      if (h === null || h === undefined || h === false) return;
      n.appendChild(typeof h === "string" || typeof h === "number" ? document.createTextNode(String(h)) : h);
    });
    return n;
  }

  function vaciar(n) { while (n && n.firstChild) n.removeChild(n.firstChild); return n; }
  function poner(cont, hijos) {
    vaciar(cont);
    (Array.isArray(hijos) ? hijos : [hijos]).forEach(h => { if (h) cont.appendChild(h); });
    return cont;
  }
  function icono(nombre, clase) { return el("i", { clase: "fa-solid " + nombre + (clase ? " " + clase : ""), "aria-hidden": "true" }); }

  /* campo(control, { etiqueta, ayuda, clase }) — la envoltura de todo
     campo de formulario del sistema.

     NORMA DE LOS PLACEHOLDERS, y vale para los ocho portales. Está copiada
     del login real de la universidad, `sso.example.org`:

       etiqueta     nombra el dato            "Código UTP"
       placeholder  dice qué hacer, imperativo "Ingresa tu usuario"
       ayuda        el ejemplo, debajo         "Ejemplo: U99000000"

     Nunca al revés. Un ejemplo metido de placeholder ("U99000000") se lee
     como un valor ya escrito, y encima se borra al primer tecleo, que es
     justo cuando hacía falta. El placeholder no repite la etiqueta ni
     sustituye a la etiqueta: sin `label` no hay campo. */
  function campo(control, op) {
    op = op || {};
    return el("div", { clase: "campo" + (op.clase ? " " + op.clase : "") }, [
      op.etiqueta ? el("label", { for: control.id, texto: op.etiqueta }) : null,
      control,
      op.ayuda ? el("span", { clase: "campo-ayuda", texto: op.ayuda }) : null
    ]);
  }

  /* =======================================================================
     2. Formato
     ======================================================================= */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const DIAS_CORTOS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

  function d(x) { return x instanceof Date ? x : new Date(x); }
  function hh(x) { return d(x).toTimeString().slice(0, 5); }
  function fecha(x) { const v = d(x); return v.getDate() + " " + MESES[v.getMonth()]; }
  function fechaLarga(x) { const v = d(x); return DIAS[v.getDay()] + " " + v.getDate() + " de " + MESES[v.getMonth()]; }
  function rango(a, b) { return fechaLarga(a) + ", " + hh(a) + " a " + hh(b); }
  function duracion(min) {
    min = Number(min) || 0;
    const h = Math.floor(min / 60), m = min % 60;
    return (h ? h + " h" : "") + (h && m ? " " : "") + (m ? m + " min" : h ? "" : "0 min");
  }
  function hace(x) {
    const ms = Date.now() - d(x).getTime();
    const min = Math.round(ms / 60000);
    if (min < 1) return "recién";
    if (min < 60) return "hace " + min + " min";
    const h = Math.round(min / 60);
    if (h < 24) return "hace " + h + " h";
    return fecha(x);
  }
  function soles(n) { return "S/ " + Number(n || 0).toFixed(2); }
  function reloj(seg) {
    seg = Math.max(0, Math.round(seg));
    return String(Math.floor(seg / 60)).padStart(2, "0") + ":" + String(seg % 60).padStart(2, "0");
  }
  function iniciales(u) {
    if (!u) return "?";
    return ((u.nombres || " ")[0] + (u.apellidos || " ")[0]).toUpperCase().trim() || "?";
  }

  /* =======================================================================
     3. Accesos a los datos de demostración
     ======================================================================= */
  function usuario(id) { return D().usuarios.find(u => u.id === Number(id)) || null; }
  function nombre(id) { const u = usuario(id); return u ? u.nombres + " " + u.apellidos : "—"; }
  function laboratorio(id) { return D().laboratorios.find(l => l.id === Number(id)) || null; }
  function tipoDe(labId) {
    const l = typeof labId === "object" ? labId : laboratorio(labId);
    return l ? D().tiposLaboratorio.find(t => t.id === l.tipoId) : null;
  }
  function sede(id) { return D().sedes.find(s => s.id === Number(id)) || null; }
  function producto(id) { return D().productos.find(p => p.id === Number(id)) || null; }
  function material(id) { return D().materiales.find(m => m.id === Number(id)) || null; }
  function equipamientoDe(tipoId) {
    return (D().equipamiento || []).filter(e => e.tipoId === Number(tipoId));
  }
  function clasesDe(labId) {
    return (D().clases || []).filter(c => c.laboratorioId === Number(labId));
  }

  /* ---------- Lo que la demo crea, y por qué se hidrata ----------
     Las reservas y las compras que se hacen en el prototipo van a
     `localStorage` con la misma forma que las de `datos.js`, para que
     sobrevivan a un F5 y para que el coordinador las vea en su buzón.

     Y al arrancar se vuelcan dentro de `UTPLabsDatos`. Eso es a propósito:
     `canales.js` y `bot.js` leen `UTPLabsDatos.reservas` directamente, y si
     las guardadas vivieran aparte, reportar un problema sobre una reserva
     recién hecha fallaría con REFERENCIA_REQUERIDA. Así no hay dos fuentes
     de verdad y esos dos archivos no se tocan. El día que exista la API,
     todo esto se borra de una sola vez. */
  const CLAVE_RESERVAS = "utplabs_reservas_nuevas";
  const CLAVE_COMPRAS = "utplabs_compras_nuevas";

  function leerGuardadas(clave) {
    try { return JSON.parse(localStorage.getItem(clave) || "[]"); } catch (e) { return []; }
  }
  function escribirGuardadas(clave, lista) {
    try { localStorage.setItem(clave, JSON.stringify(lista)); } catch (e) {}
  }

  /* Reemplaza por id y agrega las que no estaban. */
  function fundir(destino, entrantes) {
    entrantes.forEach(function (x) {
      const i = destino.findIndex(y => y.id === x.id);
      if (i === -1) destino.push(x); else destino[i] = x;
    });
  }

  /* Los ids de las reservas que trae `datos.js`, tomados antes de mezclar
     nada: son las que se recalculan en cada carga. */
  let idsSemilla = null;

  function hidratar() {
    if (!D()) return;
    if (!idsSemilla) idsSemilla = D().reservas.map(function (r) { return r.id; });
    const hoy = new Date().toDateString();
    fundir(D().reservas, leerGuardadas(CLAVE_RESERVAS)
      /* Una reserva de ejemplo que la demo modificó vale solo el día en que
         se modificó. Las de `datos.js` se anclan a la fecha y la hora de cada
         carga: la cancelación guardada ayer de la reserva "en curso" dejaría
         hoy una reserva cancelada en un horario que ya no es el suyo. Las que
         creó la demo, en cambio, se quedan siempre. */
      .filter(function (r) {
        return idsSemilla.indexOf(r.id) === -1 || (r.guardadoEn && new Date(r.guardadoEn).toDateString() === hoy);
      })
      .map(function (r) {
        return Object.assign({}, r, { inicio: new Date(r.inicio), fin: new Date(r.fin) });
      }));
    fundir(D().compras, leerGuardadas(CLAVE_COMPRAS));
    fundir(D().usuarios, leerGuardadas("utplabs_usuarios_nuevos"));
    fundir(D().materiales, leerGuardadas("utplabs_materiales_nuevos"));
    fundir(D().laboratorios, leerGuardadas("utplabs_laboratorios_nuevos"));
    try {
      const ciclo = JSON.parse(localStorage.getItem("utplabs_ciclo") || "null");
      if (ciclo) Object.assign(D().ciclo, ciclo, { inicio: new Date(ciclo.inicio), fin: new Date(ciclo.fin) });
    } catch (e) {}
    fundir(D().productos, leerGuardadas("utplabs_productos_nuevos"));
    if (D().reportesDano) fundir(D().reportesDano, leerGuardadas("utplabs_reportes_nuevos"));
    if (D().deudas) fundir(D().deudas, leerGuardadas("utplabs_deudas_nuevas"));
    if (D().notificaciones) {
      fundir(D().notificaciones, leerGuardadas("utplabs_notificaciones_nuevas").map(function (n) {
        return Object.assign({}, n, { ts: new Date(n.ts) });
      }));
    }
  }

  function reservas() { return D().reservas; }
  function compras() { return D().compras; }

  function guardarReserva(r) {
    const lista = leerGuardadas(CLAVE_RESERVAS);
    const plano = Object.assign({}, r, {
      inicio: new Date(r.inicio).toISOString(), fin: new Date(r.fin).toISOString(),
      guardadoEn: new Date().toISOString()
    });
    const i = lista.findIndex(x => x.id === r.id);
    if (i === -1) lista.push(plano); else lista[i] = plano;
    escribirGuardadas(CLAVE_RESERVAS, lista);
    fundir(D().reservas, [r]);
    return r;
  }

  function guardarCompra(c) {
    const lista = leerGuardadas(CLAVE_COMPRAS);
    const i = lista.findIndex(x => x.id === c.id);
    if (i === -1) lista.push(c); else lista[i] = c;
    escribirGuardadas(CLAVE_COMPRAS, lista);
    fundir(D().compras, [c]);
    return c;
  }

  function nuevaReservaId() {
    return reservas().reduce((m, r) => Math.max(m, Number(r.id) || 0), 100) + 1;
  }
  function nuevaCompraId() {
    return compras().reduce((m, c) => Math.max(m, Number(c.id) || 0), 100) + 1;
  }
  function codigoReserva(id) { return "RES-" + String(200000 + Number(id)); }
  function codigoBoleta(id) { return "BOL-" + String(90000 + Number(id)); }

  function reserva(id) { return reservas().find(r => r.id === Number(id)) || null; }
  function comprasDe(reservaId) {
    return compras().filter(c => c.reservaId === Number(reservaId) && c.estado === "ACEPTADA");
  }

  /* ---------- Quién ocupa un bloque ----------
     Dos cosas distintas pueden tener tomada un aula: otra reserva o una
     clase fija del ciclo. La clase no genera fila en `reservas`, se repite
     todas las semanas, así que se compara por día de la semana y hora. */
  function minutosDe(hhmm) {
    const p = String(hhmm).split(":");
    return Number(p[0]) * 60 + Number(p[1] || 0);
  }
  function minutosEn(fecha) {
    const f = d(fecha);
    return f.getHours() * 60 + f.getMinutes();
  }

  function claseEn(labId, inicio, fin) {
    const dia = d(inicio).getDay();
    const a = minutosEn(inicio), b = minutosEn(fin);
    return clasesDe(labId).find(c =>
      c.dia === dia && minutosDe(c.inicio) < b && minutosDe(c.fin) > a) || null;
  }

  /* ---------- Mantenimiento diario ----------
     Dos horas al día, de lunes a sábado, a la hora de almuerzo. Las aulas de
     `datos.js` traen su fila; un aula registrada en la demo toma la regla:
     de 13:00 a 15:00 o de 12:00 a 14:00, la que empiece en el borde de un
     bloque de dos horas contado desde la apertura. Si ninguna calza, la
     primera que entre en su horario de atención; si no entra ninguna, el
     aula no abre a esa hora y no le hace falta. */
  const MANTENIMIENTO_MIN = 120;
  const MANTENIMIENTO_INICIOS = ["13:00", "12:00"];

  function mantenimientoDe(labId) {
    const lab = typeof labId === "object" ? labId : laboratorio(labId);
    if (!lab) return null;
    const fila = (D().mantenimientos || []).find(m => m.laboratorioId === lab.id);
    if (fila) return fila;

    const abre = minutosDe(lab.apertura), cierra = minutosDe(lab.cierre);
    const entran = MANTENIMIENTO_INICIOS.filter(h =>
      minutosDe(h) >= abre && minutosDe(h) + MANTENIMIENTO_MIN <= cierra);
    const inicio = entran.find(h => (minutosDe(h) - abre) % MANTENIMIENTO_MIN === 0) || entran[0];
    if (!inicio) return null;
    const m = minutosDe(inicio) + MANTENIMIENTO_MIN;
    return { laboratorioId: lab.id, inicio: inicio,
      fin: String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"),
      motivo: "Mantenimiento diario" };
  }

  /* ---------- Los domingos no se atiende ----------
     Las aulas abren de lunes a sábado: el mantenimiento diario ya se describe
     así en `Estructura del sistema.md` y el horario semanal se dibuja con seis
     columnas por lo mismo.

     La regla estaba escrita en un solo sitio, y era el peor: el minicalendario
     del alumno, que pintaba el domingo como «Sin atención» y no dibujaba sus
     bloques. Por debajo nadie la comprobaba, así que una reserva de domingo
     que no pasara por esa pantalla —la semilla de la demo, el chatbot, una
     petición armada a mano— nacía válida y le llegaba a coordinación como una
     solicitud aprobable, con encargados libres y todo. Es el mismo error que
     ofrecer un canal que la matriz no permite: que el botón no esté no es la
     protección.

     Acá está una sola vez, y la usan el minicalendario, la aprobación y la
     semilla. */
  const DIA_SIN_ATENCION = 0;
  function atiendeEl(fecha) { return d(fecha).getDay() !== DIA_SIN_ATENCION; }

  /* El domingo no hay atención, así que tampoco mantenimiento que mostrar. */
  function mantenimientoEn(labId, inicio, fin) {
    if (!atiendeEl(inicio)) return null;
    const m = mantenimientoDe(labId);
    if (!m) return null;
    const a = minutosEn(inicio), b = minutosEn(fin);
    return minutosDe(m.inicio) < b && minutosDe(m.fin) > a ? m : null;
  }

  function reservaEn(labId, inicio, fin, excluirId) {
    const a = d(inicio).getTime(), b = d(fin).getTime();
    return reservas().find(r =>
      r.laboratorioId === Number(labId) && r.id !== excluirId &&
      ["EN_ESPERA", "APROBADA", "EN_CURSO", "RETENIDA"].indexOf(r.estado) !== -1 &&
      d(r.inicio).getTime() < b && d(r.fin).getTime() > a) || null;
  }

  /* =======================================================================
     4. Estados — color y texto, siempre juntos
     ======================================================================= */
  const ESTADOS = {
    /* Reservas */
    EN_ESPERA:   { texto: "En espera",        clase: "estado-espera" },
    APROBADA:    { texto: "Aprobada",         clase: "estado-ok" },
    RECHAZADA:   { texto: "Rechazada",        clase: "estado-alto" },
    EN_CURSO:    { texto: "En curso",         clase: "estado-curso" },
    CUMPLIDA:    { texto: "Cumplida",         clase: "estado-neutro" },
    CANCELADA:   { texto: "Cancelada",        clase: "estado-alto" },
    /* Laboratorios */
    DISPONIBLE:       { texto: "Disponible",       clase: "estado-ok" },
    EN_MANTENIMIENTO: { texto: "En mantenimiento", clase: "estado-espera" },
    EN_DESUSO:        { texto: "En desuso",        clase: "estado-neutro" },
    NO_DISPONIBLE:    { texto: "No disponible",    clase: "estado-neutro" },
    /* Materiales */
    BUEN_ESTADO: { texto: "Buen estado", clase: "estado-ok" },
    GASTADO:     { texto: "Gastado",     clase: "estado-espera" },
    ROTO:        { texto: "Roto",        clase: "estado-alto" },
    VISIBLE:     { texto: "Visible",     clase: "estado-ok" },
    NO_VISIBLE:  { texto: "No visible",  clase: "estado-alto" },
    /* Ocupación del aula, para la línea de tiempo del encargado */
    OCUPADO:     { texto: "Ocupado",     clase: "estado-curso" },
    DESOCUPADO:  { texto: "Desocupado",  clase: "estado-neutro" },
    /* Hilos, incidencias y cola del bot */
    ABIERTA:     { texto: "Abierta",     clase: "estado-ok" },
    EN_ATENCION: { texto: "En atención", clase: "estado-espera" },
    CERRADA:     { texto: "Cerrada",     clase: "estado-neutro" },
    RESUELTO:    { texto: "Resuelto",    clase: "estado-ok" },
    NO_PROCEDE:  { texto: "No procede",  clase: "estado-neutro" },
    PENDIENTE:   { texto: "Pendiente",   clase: "estado-espera" },
    /* Reporte de daño: ENVIADO_SAE → NOTIFICADO → PAGADO | EXONERADO */
    ENVIADO_SAE: { texto: "Enviado al SAE", clase: "estado-espera" },
    NOTIFICADO:  { texto: "Notificado",  clase: "estado-frio" },
    PAGADO:      { texto: "Pagado",      clase: "estado-ok" },
    EXONERADO:   { texto: "Exonerado",   clase: "estado-neutro" },
    ENVIADO:     { texto: "Enviado",     clase: "estado-ok" },
    REDIRIGIDO:  { texto: "Redirigido",  clase: "estado-frio" },
    AGRUPADO:    { texto: "Agrupado",    clase: "estado-frio" },
    OMITIDO:     { texto: "Omitido",     clase: "estado-neutro" },
    FALLIDO:     { texto: "Fallido",     clase: "estado-alto" },
    ENSAYO:      { texto: "Ensayo",      clase: "estado-frio" },
    CUARENTENA:  { texto: "En cuarentena", clase: "estado-alto" },
    /* Inventario al abrir y cerrar el ciclo */
    FALTANTE:    { texto: "Faltante",    clase: "estado-alto" },
    OBSOLETO:    { texto: "Obsoleto",    clase: "estado-neutro" },
    DE_BAJA:     { texto: "De baja",     clase: "estado-neutro" },
    /* Ciclo y evaluación */
    PLANIFICADO: { texto: "Planificado", clase: "estado-frio" },
    EN_CIERRE:   { texto: "En cierre",   clase: "estado-espera" },
    CERRADO:     { texto: "Cerrado",     clase: "estado-neutro" },
    APTO:        { texto: "Apto",        clase: "estado-ok" },
    NO_APTO:     { texto: "No apto",     clase: "estado-alto" },
    /* Elementos que el grupo toma del aula */
    PEDIDO:         { texto: "Por entregar",  clase: "estado-espera" },
    ENTREGADO:      { texto: "Entregado",     clase: "estado-curso" },
    DEVUELTO:       { texto: "Devuelto",      clase: "estado-ok" },
    DANADO_PARCIAL: { texto: "Dañado",        clase: "estado-alto" },
    /* Compras */
    ACEPTADA:    { texto: "Aceptada",    clase: "estado-ok" },
    ANULADA:     { texto: "Anulada",     clase: "estado-neutro" },
    /* Caja del SAE (Pendiente y Pagado ya están arriba) */
    PARCIAL:     { texto: "Parcial",     clase: "estado-frio" },
    CANCELADO:   { texto: "Cancelado",   clase: "estado-neutro" },
    ANULADO:     { texto: "Anulado",     clase: "estado-neutro" },
    DEVUELTA:    { texto: "Devuelta",    clase: "estado-neutro" },
    /* Cuentas y sesiones, que mira el SAE */
    ACTIVA:        { texto: "Activa",        clase: "estado-ok" },
    SIN_ACTIVAR:   { texto: "Sin activar",   clase: "estado-espera" },
    INACTIVA:      { texto: "Inactiva",      clase: "estado-neutro" },
    BLOQUEADA:     { texto: "Bloqueada",     clase: "estado-alto" },
    SIN_ROL:       { texto: "Sin rol",       clase: "estado-neutro" },
    SIN_MATRICULA: { texto: "Sin matrícula", clase: "estado-espera" },
    CONECTADO:     { texto: "Conectado",     clase: "estado-ok" }
  };

  /* La cancelación de un encargado no deja la reserva cancelada: queda
     esperando que coordinación la confirme o la revierta, con
     `cancelacion.revision` en null. Al grupo se le avisa recién al confirmar.
     Revertir solo se puede mientras la reserva no haya empezado. */
  function cancelacionPendiente(r) {
    return !!(r && r.cancelacion && r.cancelacion.origen === "ENCARGADO" && !r.cancelacion.revision &&
      r.estado !== "CANCELADA");
  }
  function cancelacionRevertible(r) {
    return cancelacionPendiente(r) && d(r.inicio).getTime() > Date.now();
  }

  function estado(codigo, textoAlterno) {
    const e = ESTADOS[codigo] || { texto: textoAlterno || String(codigo || "—"), clase: "estado-neutro" };
    return el("span", { clase: "estado " + e.clase, texto: textoAlterno || e.texto });
  }

  /* =======================================================================
     5. Sesión y autenticación
     ======================================================================= */
  function clave(portal) { return "utplabs_sesion_" + portal; }

  function sesion(portal) {
    try {
      const crudo = sessionStorage.getItem(clave(portal)) || localStorage.getItem(clave(portal));
      if (!crudo) return null;
      const u = usuario(JSON.parse(crudo).id);
      return u || null;
    } catch (e) { return null; }
  }

  function guardarSesion(portal, u) {
    const dato = JSON.stringify({ id: u.id, aud: portal, desde: Date.now() });
    try { localStorage.setItem(clave(portal), dato); }
    catch (e) { try { sessionStorage.setItem(clave(portal), dato); } catch (e2) {} }
  }

  function cerrarSesion(portal, sinRecargar) {
    try { localStorage.removeItem(clave(portal)); } catch (e) {}
    try { sessionStorage.removeItem(clave(portal)); } catch (e) {}
    if (!sinRecargar) location.reload();
  }

  /* El orden de los rechazos importa y es el del documento técnico:
     credenciales, cuenta activada, portal correcto y, recién al final,
     matrícula. Si la matrícula se revisara antes, cualquiera podría
     averiguar quién está matriculado sin saber ninguna contraseña. */
  function autenticar(portal, identificador, clavePlana) {
    const cfg = PORTALES[portal];
    const id = String(identificador || "").trim();
    const GENERICO = { ok: false, error: "CREDENCIALES_INVALIDAS", mensaje: "El código o la contraseña no coinciden." };

    let u = D().usuarios.find(x => x.codigo.toUpperCase() === id.toUpperCase());
    /* Solo el administrador puede entrar con el correo; es el único con
       correo institucional propio del sistema. */
    if (!u && id.indexOf("@") !== -1) {
      const porCorreo = D().usuarios.find(x => (x.correo || "").toLowerCase() === id.toLowerCase());
      if (porCorreo && porCorreo.rol === "ADMIN") u = porCorreo;
    }
    if (!u) return GENERICO;
    /* La cuenta bloqueada va antes que la contraseña, y es el único rechazo
       que se adelanta: con cinco intentos fallidos ya no importa si la que
       viene ahora es la buena, y callarlo dejaría a la persona probando
       contraseñas correctas creyendo que se equivoca. */
    if (cuentaBloqueada(u)) {
      const min = minutosDeBloqueo(u);
      return { ok: false, error: "CUENTA_BLOQUEADA",
        mensaje: "La cuenta quedó bloqueada por " + INTENTOS_PARA_BLOQUEO + " intentos fallidos. Vuelve a intentar en " +
          min + (min === 1 ? " minuto" : " minutos") + ", o pídele al SAE que la desbloquee desde «No puedo entrar a mi cuenta»." };
    }
    if (!u.clave || u.clave !== clavePlana) {
      anotarIntentoFallido(u);
      registrar({ portal: portal, tipo: "SESION", evento: "SESION_RECHAZADA", actorId: u.id, nivel: "AVISO",
        detalle: cuentaBloqueada(u)
          ? "Intento fallido número " + u.intentosFallidos + ": la cuenta queda bloqueada " + MINUTOS_BLOQUEO + " minutos."
          : "Intento fallido número " + u.intentosFallidos + " de " + INTENTOS_PARA_BLOQUEO + "." });
      /* Una cuenta bloqueada no llega hasta acá (se rechaza antes), así que si
         ahora lo está, la bloqueó este intento: el dueño se entera por correo,
         que es justo lo que no controla quien está probando contraseñas. */
      if (cuentaBloqueada(u) && M()) M().cuentaBloqueada(u, u.intentosFallidos, MINUTOS_BLOQUEO);
      return GENERICO;
    }
    if (u.rol === "SIN_ROL") {
      return { ok: false, error: "SIN_PERMISO",
        mensaje: "Esta cuenta ya no tiene un rol asignado, así que no entra a ningún portal. " +
          "Si crees que es un error, escríbele al SAE desde «No puedo entrar a mi cuenta»." };
    }
    if (!u.activo) {
      return { ok: false, error: "CUENTA_NO_ACTIVADA",
        mensaje: "Tu cuenta todavía no está activada. Revisa el correo con el enlace que te mandó el SAE." };
    }
    if (cfg.roles.indexOf(u.rol) === -1) {
      return { ok: false, error: "PORTAL_INCORRECTO",
        mensaje: "Tu usuario no entra a este portal. " + cfg.nombre + " es solo para " + cfg.roles.map(r => ROLES[r] || r).join(" o ") + "." };
    }
    if (u.rol === "ALUMNO" && !u.matriculado) {
      /* La pantalla promete un correo con el motivo: acá sale. */
      if (M()) M().matriculaNoVigente(u, D().ciclo.codigo);
      return { ok: false, error: "MATRICULA_NO_VIGENTE",
        mensaje: "No figuras matriculado en el ciclo " + D().ciclo.codigo + ". Te mandamos un correo con el motivo para que regularices tu matrícula." };
    }
    /* Y al final, la validación institucional. Tener cuenta en UTPLabs no
       prueba que alguien sea alumno: la cuenta la puede haber creado el SAE
       a mano. Si el código no figura en el padrón del ciclo, no entra, y se
       le dice exactamente por qué y a quién pedirle que lo arregle.

       Va después de la contraseña, por lo mismo que la matrícula: si fuera
       antes, cualquiera podría averiguar qué códigos están en el padrón sin
       saber ninguna contraseña. Los demás casos —matrícula en trámite, rol
       sin validar, deuda que bloquea— dejan entrar y no dejan reservar, y
       eso lo resuelve `accesoDeAlumno()` dentro del portal: al alumno le
       sirve poder entrar a leer por qué y a escribirle al SAE. */
    if (u.rol === "ALUMNO") {
      const v = validacionDe(u);
      if (v.estado === "NO_FIGURA") {
        registrar({ portal: portal, tipo: "SESION", evento: "SESION_RECHAZADA", actorId: u.id, nivel: "AVISO",
          detalle: "Rechazada: " + u.codigo + " no figura en el padrón del ciclo " + D().ciclo.codigo + "." });
        return { ok: false, error: "ALUMNO_NO_VALIDADO",
          mensaje: "Tu código no figura en el padrón de alumnos del ciclo " + D().ciclo.codigo + ", así que el " +
            "sistema todavía no puede confirmar que seas alumno de la universidad. Tener una cuenta no alcanza. " +
            "Escríbele al SAE desde «No puedo entrar a mi cuenta» para que cargue tu matrícula." };
      }
    }
    if (u.intentosFallidos) guardarUsuario(Object.assign(u, { intentosFallidos: 0 }));
    registrar({ portal: portal, tipo: "SESION", evento: "INICIO_SESION", actorId: u.id,
      detalle: "Sesión iniciada en " + cfg.nombre + "." });
    guardarSesion(portal, u);
    if (u.rol === "ALUMNO" && M()) M().inicioSesion(u, portal);
    return { ok: true, usuario: u };
  }

  /* SSO: asistencia y logística no tienen login; se entra desde el portal
     que las abre, con un código de un solo uso que dura 60 segundos.

     El origen solo deja el código; NO abre la sesión. La sesión se acuña en
     el destino, una sola vez, al canjear el código (ver `iniciarPortal`). Así
     el prototipo respeta lo que dice el documento técnico —un solo uso, 60
     segundos— en lugar de dejar una sesión permanente que nunca caduca: si el
     código venció o ya se usó, el destino manda de vuelta a pedir uno nuevo. */
  function abrirPorSso(portalDestino, portalOrigen, u) {
    try {
      sessionStorage.setItem("utplabs_sso_" + portalDestino,
        JSON.stringify({ id: u.id, origen: portalOrigen, vence: Date.now() + 60000 }));
    } catch (e) {}
  }

  function ssoVigente(portalDestino) {
    try {
      const c = JSON.parse(sessionStorage.getItem("utplabs_sso_" + portalDestino) || "null");
      return c && c.vence > Date.now() ? c : null;
    } catch (e) { return null; }
  }

  /* Un solo uso: apenas se canjea, el código se borra. Un segundo intento con
     el mismo código no entra. */
  function consumirSso(portalDestino) {
    try { sessionStorage.removeItem("utplabs_sso_" + portalDestino); } catch (e) {}
  }

  /* =======================================================================
     6. Avisos: tostada, modal, confirmación con contraseña
     ======================================================================= */
  function tostada(texto, tipo) {
    const t = el("div", { clase: "tostada " + (tipo === "mal" ? "tostada-mal" : tipo === "ok" ? "tostada-ok" : ""), role: "status", texto: texto });
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity 220ms"; }, 3200);
    setTimeout(() => t.remove(), 3500);
  }

  /* modal({ titulo, antetitulo, cuerpo: nodo|[nodos], acciones: [{texto, clase, onclick}], ancho })
     Devuelve { cerrar, caja }. Escape y clic afuera cierran. */
  function modal(op) {
    op = op || {};
    const fondo = el("div", { clase: "modal-fondo", role: "dialog", "aria-modal": "true" });
    const caja = el("div", { clase: "modal" + (op.ancho ? " modal-ancho" : "") });

    function cerrar() { fondo.remove(); document.removeEventListener("keydown", tecla); }
    /* Con dos modales abiertos —un formulario y su confirmación— Esc cierra
       solo el de arriba. */
    function tecla(ev) {
      const todos = document.querySelectorAll(".modal-fondo");
      if (ev.key === "Escape" && todos[todos.length - 1] === fondo) cerrar();
    }

    /* El titular es opcional: hay modales que se explican con el rótulo y el
       formulario, y un `h3` vacío dejaba un hueco con el margen puesto. */
    const cabeza = el("div", { clase: "modal-cabeza" }, [
      op.antetitulo ? el("span", { clase: "antetitulo", texto: op.antetitulo }) : null,
      op.titulo ? el("h3", { texto: op.titulo, estilo: op.antetitulo ? "margin-top:10px" : "" }) : null,
      op.bajada ? el("p", { clase: "sutil mt-1", texto: op.bajada }) : null
    ]);
    caja.appendChild(cabeza);
    (Array.isArray(op.cuerpo) ? op.cuerpo : op.cuerpo ? [op.cuerpo] : []).forEach(n => caja.appendChild(n));

    const pie = el("div", { clase: "modal-pie" });
    (op.acciones || [{ texto: "Cerrar", clase: "btn-linea" }]).forEach(function (a) {
      pie.appendChild(el("button", {
        clase: "btn " + (a.clase || "btn-linea"), texto: a.texto, type: "button",
        onclick: function () { if (!a.onclick || a.onclick(cerrar) !== false) cerrar(); }
      }));
    });
    caja.appendChild(pie);
    fondo.appendChild(caja);
    fondo.addEventListener("mousedown", ev => { if (ev.target === fondo) cerrar(); });
    document.addEventListener("keydown", tecla);
    document.body.appendChild(fondo);
    const primero = caja.querySelector("input, select, textarea, button");
    if (primero) primero.focus();
    return { cerrar: cerrar, caja: caja };
  }

  /* hoja({ antetitulo, titulo, bajada, cuerpo, pie, alCerrar }) → { cerrar, caja, cuerpo }
     Panel que sube desde abajo y oscurece el fondo. Es para un formulario
     corto que sale de la pantalla en la que uno está, como el reporte de
     daño. En celular ocupa todo el ancho; en escritorio queda centrado.
     Cierra con Esc, con la X o tocando el fondo, y le devuelve el foco a
     quien lo abrió. El pie queda fijo y el cuerpo se desliza. */
  let hojas = 0;
  function hoja(op) {
    op = op || {};
    const previo = document.activeElement;
    const idTitulo = "hojaTitulo" + (++hojas);
    const fondo = el("div", { clase: "hoja-fondo" });
    const caja = el("div", { clase: "hoja", role: "dialog", "aria-modal": "true", "aria-labelledby": idTitulo });

    function cerrar() {
      if (!fondo.parentNode) return;
      fondo.remove();
      document.removeEventListener("keydown", tecla);
      if (op.alCerrar) op.alCerrar();
      if (previo && previo.isConnected && previo.focus) previo.focus();
    }
    /* Con una confirmación abierta encima, Esc cierra solo la confirmación. */
    function tecla(ev) { if (ev.key === "Escape" && !document.querySelector(".modal-fondo")) cerrar(); }

    const cuerpo = el("div", { clase: "hoja-cuerpo" }, op.cuerpo);
    caja.appendChild(el("div", { clase: "hoja-cabeza" }, [
      el("span", { clase: "hoja-asa", "aria-hidden": "true" }),
      el("div", { clase: "entre", estilo: "align-items:flex-start" }, [
        el("div", { clase: "crece" }, [
          op.antetitulo ? el("span", { clase: "antetitulo", texto: op.antetitulo }) : null,
          el("h3", { id: idTitulo, texto: op.titulo || "", estilo: op.antetitulo ? "margin-top:8px" : "" }),
          op.bajada ? el("p", { clase: "sutil mt-1", texto: op.bajada }) : null
        ]),
        el("button", { clase: "btn btn-fantasma btn-chico", type: "button", "aria-label": "Cerrar el panel", onclick: cerrar },
          [icono("fa-xmark")])
      ])
    ]));
    caja.appendChild(cuerpo);
    if (op.pie) caja.appendChild(el("div", { clase: "hoja-pie" }, op.pie));
    fondo.appendChild(caja);
    fondo.addEventListener("mousedown", ev => { if (ev.target === fondo) cerrar(); });
    document.addEventListener("keydown", tecla);
    document.body.appendChild(fondo);
    /* Sin campos —una ficha de consulta—, el foco va a la X: tiene que
       entrar al panel igual. */
    const primero = cuerpo.querySelector("input:not([type=hidden]):not(.sr-solo), select, textarea") || caja.querySelector(".hoja-cabeza button");
    if (primero) primero.focus({ preventScroll: true });
    return { cerrar: cerrar, caja: caja, cuerpo: cuerpo };
  }

  /* Todo cambio importante vuelve a pedir la contraseña de quien lo hace,
     y para cerrar o poner en mantenimiento un laboratorio, además el
     código del aula. Mirar nunca la pide. La confirmación vale 5 minutos. */
  let confirmadoHasta = 0;
  function confirmarClave(op, alConfirmar) {
    op = op || {};
    const u = op.usuario;

    /* Algunas acciones piden, además de la contraseña, escribir una palabra
       a mano: el código del aula para cerrar un laboratorio, la palabra
       PAUSAR para frenar el bot entero. No es burocracia, es el segundo que
       hace falta para darse cuenta de lo que uno está por hacer, y por eso
       estas nunca se saltan la confirmación aunque siga vigente la de los
       cinco minutos. `codigoAula` es la forma corta de lo mismo. */
    const exige = op.palabra || (op.codigoAula ? {
      valor: op.codigoAula, etiqueta: "Código del aula",
      placeholder: "Ingresa el código del aula",
      ayuda: "Ejemplo: A-201.",
      error: "El código del aula no coincide."
    } : null);

    if (!op.siempre && Date.now() < confirmadoHasta && !exige) { alConfirmar(); return; }

    const campoClave = el("input", { type: "password", id: "cfClave", autocomplete: "current-password", placeholder: "Ingresa tu contraseña" });
    const campoAula = exige ? el("input", { type: "text", id: "cfPalabra", autocomplete: "off", placeholder: exige.placeholder }) : null;
    const error = el("p", { clase: "campo-error", hidden: true });

    const cuerpo = [
      el("div", { clase: "aviso mb-3" }, [icono("fa-shield-halved"), el("span", { texto: op.detalle || "Confirma con tu contraseña." })]),
      campoAula ? campo(campoAula, { etiqueta: exige.etiqueta, ayuda: exige.ayuda }) : null,
      campo(campoClave, { etiqueta: "Contraseña" }),
      error
    ].filter(Boolean);

    const m = modal({
      antetitulo: "Confirmación requerida",
      titulo: op.titulo || "Confirma la operación",
      cuerpo: cuerpo,
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: op.boton || "Confirmar", clase: "btn-primario", onclick: function (cerrar) {
            if (campoAula && campoAula.value.trim().toUpperCase() !== String(exige.valor).toUpperCase()) {
              error.hidden = false;
              error.textContent = exige.error || "Lo que escribiste no coincide.";
              return false;
            }
            if (!u || campoClave.value !== u.clave) {
              error.hidden = false; error.textContent = "La contraseña no coincide.";
              return false;
            }
            confirmadoHasta = Date.now() + 5 * 60 * 1000;
            cerrar();
            alConfirmar();
            return false;
          } }
      ]
    });
    return m;
  }

  /* =======================================================================
     7. Bloques de estado: vacío, cargando
     ======================================================================= */
  function vacio(titulo, texto, accion) {
    return el("div", { clase: "vacio" }, [
      el("div", { clase: "vacio-icono" }, [icono("fa-inbox")]),
      el("h4", { texto: titulo }),
      texto ? el("p", { clase: "sutil", texto: texto }) : null,
      accion ? el("div", { clase: "mt-3" }, [accion]) : null
    ]);
  }

  /* Lo que no entra en una línea corta y no se puede perder —una
     advertencia, una consecuencia—: la síntesis queda en la pantalla y la
     explicación completa, en un desplegable. */
  function masInfo(texto) {
    return el("details", { clase: "mas-info" }, [
      el("summary", { texto: "Más información" }),
      el("p", { clase: "sutil", texto: texto })
    ]);
  }

  function cargando(texto) {
    return el("div", { clase: "cargando", role: "status" }, [
      el("span", { clase: "girador" }), el("span", { texto: texto || "Cargando…" })
    ]);
  }

  function esqueleto(lineas) {
    const n = el("div", {});
    n.appendChild(el("div", { clase: "esqueleto esqueleto-titulo" }));
    for (let i = 0; i < (lineas || 3); i++) n.appendChild(el("div", { clase: "esqueleto esqueleto-linea" }));
    return n;
  }

  /* Andamio: la pantalla todavía no construida. No es un "próximamente"
     decorativo — lista lo que va a ir ahí, según `Estructura del sistema.md`,
     y en qué bloque del plan se construye. Sirve para que la demo se pueda
     recorrer entera desde el primer día y para que la siguiente sesión sepa
     exactamente qué le toca. */
  function pendiente(op) {
    op = op || {};
    return el("div", { clase: "panel" }, [
      el("span", { clase: "antetitulo", texto: "Bloque " + (op.bloque || "?") + " · por construir" }),
      el("h3", { clase: "mt-2", texto: op.titulo || "Esta pantalla todavía no está" }),
      op.texto ? el("p", { clase: "sutil mt-2", texto: op.texto }) : null,
      op.puntos && op.puntos.length
        ? el("ul", { clase: "lista-marcada mt-4" }, op.puntos.map(p => el("li", { texto: p })))
        : null,
      el("div", { clase: "aviso mt-4" }, [
        icono("fa-diagram-project"),
        el("span", { texto: "Pendiente: bloque " + (op.bloque || "?") + "." })
      ])
    ]);
  }

  /* =======================================================================
     8. Marca y piezas de cabecera
     ======================================================================= */
  /* El logotipo: el archivo oficial UTP+Labs, con las tres letras en sus
     cajas, el signo en rosa y «Labs» al lado. Va como imagen de fondo de un
     solo `span` y no como `<img>` a propósito, por dos razones: la ruta la
     resuelve `estilos.css`, así que vale igual desde la portada y desde
     cualquier portal, y sobre fondo oscuro la hoja de estilo cambia sola al
     archivo en negativo sin que haya que decírselo acá. El `aria-label` lo
     lee de una sola vez: quien usa lector de pantalla no tiene por qué oír
     las letras sueltas.
     Con `href` en `null` sale como imagen y no como enlace: es el caso de la
     pantalla de inicio de sesión, donde el logo no debe sacar al usuario del
     portal. */
  function logo(href) {
    const img = el("span", { clase: "logo-img", "aria-hidden": "true" });
    if (href === null) return el("span", { clase: "logo", role: "img", "aria-label": "UTP+Labs" }, [img]);
    return el("a", { clase: "logo", href: href || "#", "aria-label": "UTP+Labs" }, [img]);
  }

  function barraTope(portal) {
    const cfg = PORTALES[portal];
    return el("div", { clase: "portal-tope" }, [
      el("div", { clase: "contenedor" }, [
        el("span", { clase: "dominio", texto: cfg.sub }),
        el("span", { texto: "Ciclo " + D().ciclo.codigo + " · " + fechaLarga(new Date()) })
      ])
    ]);
  }

  /* =======================================================================
     9. Login (los seis portales con login usan este mismo diseño)
     ======================================================================= */
  /* El login no le cuenta al alumno cómo está armado el sistema por
     dentro. Nada de subdominio a la vista, nada de "Alumno" como título y
     ningún cartel explicando que existen otros roles: los portales del
     personal son de acceso restringido y se llega a ellos por la URL, así
     que la pantalla del alumno es, simplemente, el acceso a los
     laboratorios de la UTP. Los portales internos sí se nombran, porque
     quien llega ahí ya sabe a qué va. */
  function pintarLogin(portal, raiz, alEntrar) {
    const cfg = PORTALES[portal];
    const esAlumno = portal === "alumno";
    document.title = "UTPLabs · " + (esAlumno ? "Iniciar sesión" : cfg.nombre);

    const usuario_ = el("input", { type: "text", id: "lgUsuario", autocomplete: "username",
      placeholder: esAlumno ? "Ingresa tu código" : "Ingresa tu usuario" });
    const clave_ = el("input", { type: "password", id: "lgClave", autocomplete: "current-password",
      placeholder: "Ingresa tu contraseña" });
    const error = el("div", { clase: "aviso aviso-alto mb-3", hidden: true, role: "alert" });
    const errorTexto = el("span", {});
    error.appendChild(icono("fa-circle-exclamation"));
    error.appendChild(errorTexto);

    const form = el("form", { clase: "mt-4", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      const r = autenticar(portal, usuario_.value, clave_.value);
      if (!r.ok) {
        error.hidden = false;
        errorTexto.textContent = r.mensaje;
        clave_.value = "";
        clave_.focus();
        return;
      }
      if (alEntrar) alEntrar(r.usuario); else location.reload();
    } }, [
      error,
      el("p", { clase: "aviso mb-3", texto: "Simulación local. No ingreses credenciales reales." }),
      el("button", { clase: "btn btn-contorno btn-bloque mb-3", type: "button", texto: "Probar con cuenta de demostración",
        onclick: function () {
          const codigo = { alumno: "U99000000", coordinador: "C0001", supervisor: "E0001",
            admin: "A0001", sae: "S0001", automatizacion: "A0001" }[portal];
          const demo = D().usuarios.find(x => x.codigo === codigo);
          if (demo) {
            usuario_.value = demo.codigo;
            clave_.value = demo.clave;
            form.requestSubmit();
          }
        } }),
      campo(usuario_, { etiqueta: esAlumno ? "Código UTP" : "Usuario" }),
      campo(clave_, { etiqueta: "Contraseña" }),
      esAlumno
        ? el("p", { clase: "acceso-enlace" }, [
            el("button", { clase: "enlace", type: "button", texto: "No puedo entrar a mi cuenta",
              onclick: function () { ayudaAcceso(); } })
          ])
        : null,
      el("button", { clase: "btn btn-primario btn-bloque btn-grande", type: "submit", texto: "Iniciar sesión" })
    ]);

    poner(raiz, el("div", { clase: "acceso" }, [
      /* Columna oscura: la marca. Para el alumno, la universidad; para el
         personal, el nombre del portal al que acaba de llegar. El logotipo no
         va acá: acompaña al formulario, como en el acceso de UTP+class. */
      el("section", { clase: "acceso-relato" }, [
        el("div", { clase: "acceso-relato-caja" }, [
          el("span", { clase: "antetitulo", texto: esAlumno ? "Sede Lima Centro" : "Acceso restringido" }),
          el("h1", { clase: "mt-2", texto: esAlumno ? "Laboratorios UTP" : (cfg.corto || cfg.nombre) }),
          el("p", { clase: "acceso-relato-texto mt-3", texto: textoPortal(portal) })
        ])
      ]),
      /* Columna blanca: el logotipo y el formulario. El logo ocupa el lugar
         del titular que había antes: dice de qué sistema es este acceso sin
         gastar una línea de texto en repetirlo. */
      el("section", { clase: "acceso-forma" }, [
        el("div", { clase: "acceso-forma-caja" }, [
          logo(null),
          /* En celular la banda negra no se muestra: el nombre del portal
             pasa acá, que es lo que el personal necesita ver. */
          esAlumno ? null : el("span", { clase: "antetitulo acceso-portal", texto: cfg.corto || cfg.nombre }),
          esAlumno ? null : el("p", { clase: "sutil mt-4", texto: "La cuenta te la da el SAE." }),
          form
        ])
      ])
    ]));
    usuario_.focus();
  }

  /* =======================================================================
     9 bis. El enlace del correo
     -----------------------------------------------------------------------
     `#/enlace/<token>` es lo que abre el botón del correo de activación o
     de contraseña nueva (despliegue/correo). Es la pantalla que tenía
     `/cuenta/` hasta el 21/10/2026, cuando se retiró porque no había correo
     que la abriera; ahora el correo existe y el enlace tiene dónde caer.

     Va antes que la sesión: quien abre el enlace puede tener otra sesión
     abierta en ese navegador. Las reglas se ven antes de escribir y se van
     marcando solas, con el estado dicho también en texto. */
  function tokenDelEnlace() {
    const m = /^#\/enlace\/([a-z0-9-]{6,64})$/i.exec(location.hash || "");
    return m ? m[1] : null;
  }

  function pintarEnlace(portal, raiz, token) {
    const e = enlacePorToken(token);
    const cual = estadoEnlace(e);
    const p = e ? usuario(e.usuarioId) : null;
    const activa = !!e && e.tipo === "ACTIVACION";
    document.title = "UTPLabs · " + (activa ? "Activa tu cuenta" : "Contraseña nueva");

    function alLogin() {
      history.replaceState(null, "", location.pathname + location.search);
      location.reload();
    }
    const caja = el("div", { clase: "acceso-forma-caja" });
    function pintarFin(titulo, texto) {
      poner(caja, [
        logo(null),
        el("h2", { clase: "mt-4", texto: titulo }),
        el("p", { clase: "sutil mt-2", texto: texto }),
        el("button", { clase: "btn btn-primario btn-bloque btn-grande mt-4", type: "button", texto: "Iniciar sesión",
          onclick: alLogin })
      ]);
    }

    if (cual !== "VIGENTE" || !p) {
      pintarFin(cual === "USADO" ? "Ese enlace ya se usó" : cual === "VENCIDO" ? "Ese enlace venció" : "Ese enlace no existe",
        "Pide otro al SAE.");
    } else {
      const clave1 = el("input", { type: "password", id: "enClave", autocomplete: "new-password",
        placeholder: "Ingresa tu contraseña nueva" });
      const clave2 = el("input", { type: "password", id: "enClave2", autocomplete: "new-password",
        placeholder: "Repite la contraseña" });
      const error = el("div", { clase: "aviso aviso-alto mb-3", hidden: true, role: "alert" });
      const errorTexto = el("span", {});
      error.appendChild(icono("fa-circle-exclamation"));
      error.appendChild(errorTexto);

      /* Las mismas reglas que `validarContrasena()`, dichas en corto. */
      const suyo = piezasDe(p);
      const REGLAS = [
        { texto: "De " + MIN_CLAVE + " a " + MAX_CLAVE + " caracteres.", ok: function (c) { return c.length >= MIN_CLAVE && c.length <= MAX_CLAVE; } },
        { texto: "Una letra y un número.", ok: function (c) { return /[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/.test(c) && /[0-9]/.test(c); } },
        { texto: "Que no sea de las comunes.", ok: function (c) { return !!c && CLAVES_COMUNES.indexOf(normalizar(c)) === -1; } },
        { texto: "Sin tu código ni tu nombre.", ok: function (c) {
            return !!c && !suyo.some(function (s) { return normalizar(c).indexOf(s) !== -1; }); } }
      ];
      const filas = REGLAS.map(function (r) {
        const dicho = el("span", { clase: "sr-solo", texto: "Falta: " });
        const ico = icono("fa-circle");
        return { r: r, ico: ico, dicho: dicho,
          li: el("li", { clase: "regla-clave" }, [ico, el("span", {}, [dicho, document.createTextNode(r.texto)])]) };
      });
      function revisar() {
        const c = clave1.value;
        filas.forEach(function (f) {
          const ok = f.r.ok(c);
          f.li.className = "regla-clave" + (ok ? " regla-cumplida" : c ? " regla-rota" : "");
          f.ico.className = "fa-solid " + (ok ? "fa-circle-check" : "fa-circle");
          f.dicho.textContent = ok ? "Cumplida: " : "Falta: ";
        });
      }
      clave1.addEventListener("input", revisar);

      const form = el("form", { clase: "mt-4", novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        const r = usarEnlace(token, clave1.value, clave2.value);
        if (!r.ok) {
          error.hidden = false;
          errorTexto.textContent = r.mensaje;
          clave2.value = "";
          clave1.focus();
          return;
        }
        clave1.value = "";
        clave2.value = "";
        pintarFin(r.tipo === "ACTIVACION" ? "Tu cuenta quedó activa" : "Contraseña cambiada", "Ya puedes entrar.");
      } }, [
        error,
        campo(clave1, { etiqueta: "Contraseña nueva" }),
        el("ul", { clase: "reglas-clave mb-3", "aria-label": "Reglas de la contraseña" }, filas.map(function (f) { return f.li; })),
        campo(clave2, { etiqueta: "Repite la contraseña" }),
        el("button", { clase: "btn btn-primario btn-bloque btn-grande", type: "submit",
          texto: activa ? "Activar mi cuenta" : "Guardar la contraseña" })
      ]);
      poner(caja, [
        logo(null),
        el("h2", { clase: "mt-4", texto: activa ? "Crea tu contraseña" : "Crea una contraseña nueva" }),
        el("p", { clase: "sutil mt-2", texto: "Cuenta " + p.codigo + "." }),
        form
      ]);
      revisar();
      setTimeout(function () { clave1.focus(); }, 0);
    }

    poner(raiz, el("div", { clase: "acceso" }, [
      el("section", { clase: "acceso-relato" }, [
        el("div", { clase: "acceso-relato-caja" }, [
          el("span", { clase: "antetitulo", texto: "Sede Lima Centro" }),
          el("h1", { clase: "mt-2", texto: "Laboratorios UTP" }),
          el("p", { clase: "acceso-relato-texto mt-3", texto: activa ? "Activa tu cuenta." : "Tu contraseña nueva." })
        ])
      ]),
      el("section", { clase: "acceso-forma" }, [caja])
    ]));
  }

  function textoPortal(portal) {
    return {
      alumno: "Reserva con tu grupo.",
      supervisor: "Abre el aula y pasa lista.",
      coordinador: "Revisa y asigna reservas.",
      sae: "Cuentas, accesos y cobros.",
      admin: "Soporte técnico de la web.",
      automatizacion: "La consola del bot."
    }[portal] || "";
  }


  /* Las credenciales de prueba ya no se listan en el login: la pantalla de
     acceso es la del producto y no un panel de ayuda. Están en
     `web/CREDENCIALES-DEMO.txt`, junto a los datos de `comun/datos.js`.
     Tampoco hay pistas debajo de los campos (códigos de ejemplo como E0001 o
     A0001, ni el aviso de con qué cuenta se entra a automatización): eran
     cuentas reales de la demo y le ahorraban medio trabajo a quien quisiera
     adivinar un acceso. */

  /* "No puedo entrar a mi cuenta": el único hilo que se abre sin sesión,
     porque el alumno que lo necesita justamente no pudo entrar. La
     respuesta es siempre la misma, haya coincidido o no. */
  function ayudaAcceso() {
    const codigo = el("input", { type: "text", id: "aaCodigo", placeholder: "Ingresa tu código" });
    const correo = el("input", { type: "email", id: "aaCorreo", placeholder: "Ingresa tu correo institucional" });
    const texto = el("textarea", { id: "aaTexto", placeholder: "Describe qué ocurre cuando intentas entrar" });

    /* Sin titular ni bajada: el rótulo «Canal SAE» y los tres campos ya
       dicen que esto es un pedido de ayuda al SAE. Tampoco se ofrece el
       enlace para crear la contraseña, porque ese llega al correo
       institucional y se abre desde ahí, no desde esta pantalla. */
    modal({
      antetitulo: "Canal SAE",
      cuerpo: [
        campo(codigo, { etiqueta: "Código UTP", ayuda: "Ejemplo: U99000000." }),
        campo(correo, { etiqueta: "Correo institucional", ayuda: "Ejemplo: u99000000@alumno.example.org." }),
        campo(texto, { etiqueta: "Qué ocurre", ayuda: "En qué momento falla." })
      ],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Enviar al SAE", clase: "btn-primario", onclick: function () {
            if (window.UTPLabsCanales && window.UTPLabsCanales.pedirAyudaAcceso) {
              window.UTPLabsCanales.pedirAyudaAcceso(codigo.value.trim(), correo.value.trim(), texto.value.trim());
            }
            tostada("Pedido enviado al SAE.", "ok");
          } }
      ]
    });
  }

  /* ---------- El menú del usuario ----------
     El saludo con el nombre y el código, y debajo lo que de verdad hace
     falta: los dos portales de la universidad y salir.

     «Ver perfil» y «Cambiar contraseña» no están a propósito. El perfil y la
     contraseña son de la cuenta UTP, no de UTPLabs: se cambian en el portal
     de la universidad, y poner acá un atajo que en realidad no cambia nada
     sería mentir. Los enlaces salen en pestaña nueva para no tirar abajo lo
     que se estaba haciendo. */
  const PORTALES_UTP = [
    { nombre: "UTP+portal", url: "https://portal.utp.edu.pe", icono: "fa-graduation-cap",
      detalle: "Matrícula, notas, pagos y trámites" },
    { nombre: "UTP+class", url: "https://class.utp.edu.pe", icono: "fa-chalkboard-user",
      detalle: "Tus cursos y el material de clase" }
  ];

  let cerrarCajonAlElegir = null;

  function menuUsuario(u, portal) {
    const caja = el("div", { clase: "usuario-caja" });
    const flecha = icono("fa-chevron-down", "usuario-flecha");

    const boton = el("button", {
      clase: "usuario-boton", type: "button", "aria-haspopup": "true", "aria-expanded": "false",
      "aria-label": "Menú de " + nombre(u.id)
    }, [
      el("span", { clase: "avatar" + (u.rol === "ALUMNO" ? "" : " avatar-rojo"), "aria-hidden": "true", texto: iniciales(u) }),
      el("span", { clase: "usuario-datos" }, [
        el("span", { clase: "usuario-hola" }, [document.createTextNode("Hola, "), el("strong", { texto: u.nombres })]),
        el("span", { clase: "usuario-codigo", texto: u.codigo })
      ]),
      flecha
    ]);

    const menu = el("div", { clase: "usuario-menu", hidden: true, role: "menu" }, [].concat(
      PORTALES_UTP.map(function (p) {
        return el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer", role: "menuitem",
          title: p.detalle }, [
          icono(p.icono),
          el("span", { clase: "crece", texto: p.nombre }),
          el("span", { clase: "externo", "aria-label": "se abre en una pestaña nueva" }, [icono("fa-arrow-up-right-from-square")])
        ]);
      }),
      [
        el("hr", {}),
        el("button", { type: "button", role: "menuitem", onclick: function () { cerrarSesion(portal); } },
          [icono("fa-right-from-bracket"), el("span", { texto: "Cerrar sesión" })])
      ]
    ));

    function alternar(abrir) {
      menu.hidden = !abrir;
      boton.setAttribute("aria-expanded", abrir ? "true" : "false");
      flecha.className = "fa-solid " + (abrir ? "fa-chevron-up" : "fa-chevron-down") + " usuario-flecha";
      if (abrir) { const p = menu.querySelector("a, button"); if (p) p.focus(); }
    }
    boton.addEventListener("click", function () { alternar(menu.hidden); });
    /* Clic afuera y Escape lo cierran, como cualquier menú. */
    document.addEventListener("click", function (ev) {
      if (!menu.hidden && !caja.contains(ev.target)) alternar(false);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !menu.hidden) { alternar(false); boton.focus(); }
    });

    caja.appendChild(boton);
    caja.appendChild(menu);
    return caja;
  }

  /* =======================================================================
     10. Armazón del portal: barras, pestañas y ruteo por #hash
     ======================================================================= */
  /* iniciarPortal({
       portal: "alumno",
       apartados: [{ id, nombre, icono, pintar(contenedor, usuario) }],
       acciones: [nodo],                 // campana, botón de SSO…
       alEntrar(usuario)                 // opcional
     }) */
  function iniciarPortal(cfg) {
    const portal = cfg.portal;
    const def = PORTALES[portal];
    const raiz = document.getElementById("app");
    /* El botón del correo de activación o de contraseña nueva cae acá, antes
       que la sesión (ver `pintarEnlace`). */
    const token = def.login ? tokenDelEnlace() : null;
    if (token) { pintarEnlace(portal, raiz, token); return; }
    let u = sesion(portal);

    /* Canje del SSO. Los portales sin login (asistencia, logística) no traen
       sesión propia: la primera vez se entra canjeando el código de un solo
       uso que dejó el portal de origen. Si el código está vigente, se acuña la
       sesión y se quema el código; de ahí en más vale la sesión ya acuñada,
       como cualquier cookie que el servidor hubiera emitido tras validarlo.
       Sin sesión y sin código vigente, no se entra. */
    if (!u && !def.login) {
      const sso = ssoVigente(portal);
      if (sso) {
        const dueno = usuario(sso.id);
        if (dueno) {
          guardarSesion(portal, dueno);
          consumirSso(portal);
          registrar({ portal: portal, tipo: "SESION", evento: "USO_SSO", actorId: dueno.id,
            detalle: "Ingreso a " + def.nombre + " por SSO desde " + (PORTALES[sso.origen] ? PORTALES[sso.origen].nombre : sso.origen) + "." });
          u = dueno;
        }
      }
    }

    if (!u) {
      if (def.login) { pintarLogin(portal, raiz); return; }
      /* Asistencia y logística: sin SSO vigente no se entra. A logística se
         llega desde dos portales, y los dos se ofrecen. */
      const desde = def.ssoDesde || [def.sso];
      poner(raiz, el("main", { clase: "vista" }, [
        el("div", { clase: "contenedor-angosto" }, [
          el("div", { clase: "panel centrado" }, [
            el("span", { clase: "antetitulo", texto: def.sub }),
            el("h2", { clase: "mt-2", texto: "Este portal se abre por SSO" }),
            el("p", { clase: "sutil mt-2", texto: "Se entra desde " + desde.map(p => PORTALES[p].nombre).join(" o ") + "." }),
            el("div", { clase: "fila mt-4", estilo: "justify-content:center" }, desde.map(p =>
              el("a", { clase: "btn btn-contorno", href: "../" + p + "/index.html", texto: "Ir a " + PORTALES[p].nombre })))
          ])
        ])
      ]));
      return;
    }

    document.title = "UTPLabs · " + def.nombre;
    if (cfg.alEntrar) cfg.alEntrar(u);

    const contenido = el("main", { clase: "vista", id: "contenido" }, [el("div", { clase: "contenedor" })]);
    const pestanas = el("div", { clase: "lateral-nav", role: "tablist", "aria-orientation": "vertical" });

    function irA(id, empujar) {
      const ap = cfg.apartados.find(a => a.id === id) || cfg.apartados[0];
      Array.prototype.forEach.call(pestanas.children, b => {
        const activa = b.dataset.id === ap.id;
        b.classList.toggle("activa", activa);
        b.setAttribute("aria-selected", activa ? "true" : "false");
      });
      const caja = vaciar(contenido.firstChild);
      ap.pintar(caja, u, { ir: irA });
      if (empujar !== false) history.replaceState(null, "", "#/" + ap.id);
      /* En celular la columna es un cajón: elegir un apartado lo cierra, que
         es lo que uno espera después de tocar algo de un menú. */
      if (cerrarCajonAlElegir) cerrarCajonAlElegir();
      window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    }

    /* Un apartado puede traer `contador(usuario)`: el número sale al lado del
       nombre y se actualiza cuando cualquier pantalla avisa que cambió algo. */
    const contadores = [];
    cfg.apartados.forEach(function (ap) {
      const punto = ap.contador ? el("span", { clase: "punto-aviso", hidden: true }) : null;
      pestanas.appendChild(el("button", {
        clase: "lateral-item", type: "button", role: "tab", dataset: { id: ap.id },
        onclick: function () { irA(ap.id); }
      }, [
        ap.icono ? icono(ap.icono) : null,
        el("span", { clase: "crece", texto: ap.nombre }),
        punto
      ]));
      if (punto) contadores.push({ ap: ap, punto: punto });
    });

    function refrescarContadores() {
      contadores.forEach(function (c) {
        const n = Number(c.ap.contador(u)) || 0;
        c.punto.hidden = n <= 0;
        c.punto.textContent = n > 9 ? "9+" : String(n);
        const texto = c.ap.contadorTexto;
        c.punto.title = n + " " + (typeof texto === "function" ? texto(n) : texto || "sin leer");
      });
    }
    window.addEventListener("utplabs:avisos", refrescarContadores);

    const menu = menuUsuario(u, portal);
    const acciones = el("div", { clase: "portal-usuario" }, (cfg.acciones || []).concat([menu]));

    /* El cajón de celular. La columna es la misma; lo que cambia es que a
       menos de 780 px entra desde la izquierda en vez de estar siempre. */
    /* Debajo del logotipo no va el nombre del rol: la cabecera ya dice en qué
       portal está uno, y repetirlo acá era decir dos veces lo mismo a dos
       centímetros de distancia. */
    const lateral = el("nav", { clase: "lateral", id: "lateralPortal", "aria-label": "Apartados del portal" }, [
      el("div", { clase: "lateral-marca" }, [
        logo("#/" + cfg.apartados[0].id)
      ]),
      pestanas,
      el("div", { clase: "lateral-pie" }, [
        el("span", { clase: "dominio", texto: def.sub }),
        el("span", { texto: "Todos los derechos reservados · UTP+Labs 2026" })
      ])
    ]);

    let fondoCajon = null;
    function cerrarCajon() {
      lateral.classList.remove("abierto");
      if (fondoCajon) { fondoCajon.remove(); fondoCajon = null; }
      botonCajon.setAttribute("aria-expanded", "false");
    }
    function abrirCajon() {
      lateral.classList.add("abierto");
      botonCajon.setAttribute("aria-expanded", "true");
      fondoCajon = el("div", { clase: "cajon-fondo", onclick: cerrarCajon });
      document.body.appendChild(fondoCajon);
      const primero = lateral.querySelector(".lateral-item");
      if (primero) primero.focus();
    }
    const botonCajon = el("button", {
      clase: "btn btn-linea btn-chico abrir-cajon", type: "button",
      "aria-controls": "lateralPortal", "aria-expanded": "false", "aria-label": "Abrir los apartados",
      onclick: function () { lateral.classList.contains("abierto") ? cerrarCajon() : abrirCajon(); }
    }, [icono("fa-bars")]);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && lateral.classList.contains("abierto")) { cerrarCajon(); botonCajon.focus(); }
    });
    cerrarCajonAlElegir = cerrarCajon;

    poner(raiz, [
      el("div", { clase: "armazon" }, [
        lateral,
        el("div", { clase: "armazon-cuerpo" }, [
          el("header", { clase: "cabecera-app" }, [
            el("div", { clase: "fila-apretada" }, [
              botonCajon,
              el("span", { clase: "portal-nombre", texto: def.nombre })
            ]),
            acciones
          ]),
          contenido
        ])
      ])
    ]);

    refrescarContadores();

    const inicial = (location.hash || "").replace("#/", "");
    irA(cfg.apartados.some(a => a.id === inicial) ? inicial : cfg.apartados[0].id);
    window.addEventListener("hashchange", function () {
      const id = (location.hash || "").replace("#/", "");
      if (cfg.apartados.some(a => a.id === id)) irA(id, false);
    });
  }

  /* =======================================================================
     11. Errores con su mensaje en español
     -----------------------------------------------------------------------
     La API responde siempre { error, mensaje }. Si trae mensaje, manda ese:
     es el que conoce el caso ("RES-000103 está en estado APROBADA"). Este
     mapa es la red para cuando no lo trae. La lista es la del contrato de
     `Stack y modelo de datos.md`, completa, más ADJUNTO_INVALIDO, CODIGO_DUPLICADO y AULA_EN_USO. */
  const ERRORES = {
    CREDENCIALES_INVALIDAS: "El código o la contraseña no coinciden.",
    CUENTA_BLOQUEADA: "La cuenta está bloqueada por intentos fallidos. Espera unos minutos o pide ayuda al SAE.",
    CUENTA_NO_ACTIVADA: "La cuenta todavía no está activada. Revisa el correo con el enlace de activación.",
    PORTAL_INCORRECTO: "Tu usuario no entra a este portal.",
    MATRICULA_NO_VIGENTE: "No figuras matriculado en el ciclo vigente.",
    CONTRASENA_DEBIL: "La contraseña no cumple las reglas que se muestran debajo del campo.",
    TOKEN_VENCIDO: "El enlace venció. Pide uno nuevo.",
    CONFIRMACION_REQUERIDA: "Esta acción pide que confirmes tu contraseña.",
    CODIGO_AULA_INCORRECTO: "El código del aula no coincide.",
    LABORATORIO_NO_DISPONIBLE: "El laboratorio no está disponible para reservar.",
    FUERA_DEL_CICLO: "La fecha está fuera del ciclo académico.",
    FUERA_DE_RANGO: "Se reserva con hasta dos semanas de anticipación y como mínimo una hora antes.",
    DURACION_NO_PERMITIDA: "Ese tipo de laboratorio no admite esa duración.",
    GRUPO_INCOMPLETO: "El grupo necesita al menos 3 integrantes: no hay reservas individuales ni de dos.",
    CAPACIDAD_EXCEDIDA: "El grupo no puede pasar de 6 integrantes, ni de la capacidad del aula.",
    INTEGRANTE_NO_MATRICULADO: "Uno de los integrantes no está matriculado en el ciclo.",
    REGLA_TRES_DIAS: "Uno de los integrantes ya tiene una reserva de ese tipo a menos de tres días.",
    RESERVA_SOLAPADA: "Ese horario ya lo tomó otro grupo o una clase.",
    ENCARGADO_OCUPADO: "El encargado ya tiene otra aula asignada a esa hora.",
    RETENCION_VENCIDA: "La retención venció y el bloque volvió a quedar libre.",
    ANFITRION_AUSENTE: "No se puede iniciar la sala sin el anfitrión marcado.",
    TOLERANCIA_VENCIDA: "Pasaron los diez minutos de tolerancia.",
    BOLETA_INVALIDA: "Ese código de boleta no existe o no corresponde a esta reserva.",
    BOLETA_YA_RETIRADA: "Los productos de esa boleta ya se retiraron.",
    SIN_STOCK: "No queda stock de ese producto.",
    COMENTARIO_OBLIGATORIO: "El comentario es obligatorio.",
    MONTO_EXCEDE_VALOR: "El monto no puede pasar el valor del material.",
    SIN_PERMISO: "No tienes permiso para hacer eso.",
    CANAL_NO_PERMITIDO: "Esa conversación no existe para tu rol, así que el sistema no la abre.",
    MOTIVO_REQUERIDO: "Elige un motivo de la lista.",
    REFERENCIA_REQUERIDA: "Este motivo necesita que elijas una reserva.",
    DESTINATARIO_NO_RESUELTO: "Ahora no hay a quién asignarle el hilo. El sistema lo va a derivar.",
    HILO_CERRADO: "El hilo está cerrado y quedó de solo lectura.",
    LIMITE_HILOS: "Ya tienes tres hilos abiertos, que es el máximo.",
    DEMASIADOS_MENSAJES: "Mandaste muchos mensajes seguidos. Espera unos minutos.",
    ADJUNTO_INVALIDO: "Solo se aceptan imágenes JPG o PNG de hasta 5 MB.",
    CODIGO_DUPLICADO: "Ya existe un registro con ese código.",
    AULA_EN_USO: "El aula tiene una reserva en curso: espera a que termine.",
    TAREA_CRITICA: "Esa tarea es crítica y no se puede apagar.",
    REGLA_INVALIDA: "La regla apunta a un canal que no existe.",
    BOT_PAUSADO: "El bot está pausado.",
    ROL_EN_USO: "Esa cuenta todavía tiene trabajo asignado: primero hay que reasignarlo.",
    DATO_INVALIDO: "Ese dato no tiene el formato que el sistema espera.",
    ELEMENTOS_REQUERIDOS: "Elige al menos un elemento del aula: el encargado entrega solo lo que el grupo pidió.",
    ELEMENTO_NO_DISPONIBLE: "Ese elemento no se presta en el aula, o pediste más de los que hay.",
    /* Los seis del 26/09: acceso por deudas, validación del alumno y plazos
       de descargo. Cada uno dice qué pasó y a quién le toca resolverlo,
       porque el que los lee no puede hacer nada con un código. */
    ACCESO_RESTRINGIDO: "Tienes el acceso a los laboratorios restringido. El motivo está en Inicio, en tu portal.",
    DEUDA_PENDIENTE: "Hay una deuda pendiente que cierra el acceso a los laboratorios.",
    ALUMNO_NO_VALIDADO: "Ese código no figura en el padrón de alumnos del ciclo, así que el sistema no puede confirmar que sea alumno.",
    VALIDACION_PENDIENTE: "La matrícula está en proceso: el padrón todavía no la confirma.",
    ROL_NO_VALIDADO: "El rol de alumno se asignó a mano y coordinación todavía no lo validó.",
    PLAZO_VIGENTE: "El plazo para presentar el descargo sigue abierto.",
    PLAZO_VENCIDO: "El plazo para presentar el descargo ya venció."
  };

  function textoError(r) {
    if (!r) return "Algo falló. Vuelve a intentarlo.";
    return r.mensaje || ERRORES[r.error] || "Algo falló. Vuelve a intentarlo.";
  }

  /* Cuándo, dicho como lo diría una persona: "hace 5 min" si es de hoy,
     "15 set, 09:30" si no. */
  function cuando(x) {
    const ms = Date.now() - d(x).getTime();
    return ms < 20 * 3600 * 1000 && ms >= 0 ? hace(x) : fecha(x) + ", " + hh(x);
  }

  /* Un portal cambió algo que otro muestra con un contador. */
  function avisar() {
    try { window.dispatchEvent(new CustomEvent("utplabs:avisos")); } catch (e) {}
  }

  /* =======================================================================
     12. Notificaciones: la campana
     -----------------------------------------------------------------------
     Una sola vía. Las deja cualquier portal —coordinación al aprobar, el SAE
     al cobrar, el sistema al vencer una retención— y el alumno las lee en su
     campana, sin poder contestarlas. */
  const CLAVE_NOTIFICACIONES = "utplabs_notificaciones_nuevas";

  function notificacionesDe(usuarioId) {
    return (D().notificaciones || [])
      .filter(n => n.usuarioId === Number(usuarioId))
      .sort((a, b) => d(b.ts) - d(a.ts));
  }

  function guardarNotificacion(n) {
    const lista = leerGuardadas(CLAVE_NOTIFICACIONES);
    const plano = Object.assign({}, n, { ts: d(n.ts).toISOString() });
    const i = lista.findIndex(x => x.id === n.id);
    if (i === -1) lista.push(plano); else lista[i] = plano;
    escribirGuardadas(CLAVE_NOTIFICACIONES, lista);
    fundir(D().notificaciones, [Object.assign({}, n, { ts: d(n.ts) })]);
  }

  /* `referencia` { tipo, id } es a dónde lleva el aviso al tocarlo:
     CONVERSACION abre ese hilo en Mensajes y COMPRA abre la ventana de la
     compra, con su boleta o con el motivo del rechazo. */
  function notificar(usuarioId, asunto, mensaje, tipo, referencia) {
    const id = (D().notificaciones || []).reduce((m, n) => Math.max(m, Number(n.id) || 0), 100) + 1;
    guardarNotificacion({ id: id, usuarioId: Number(usuarioId), asunto: asunto, mensaje: mensaje,
      tipo: tipo || null, referencia: referencia || null, ts: new Date(), leida: false });
    avisar();
  }

  function marcarNotificacionesLeidas(usuarioId) {
    notificacionesDe(usuarioId).filter(n => !n.leida)
      .forEach(n => guardarNotificacion(Object.assign({}, n, { leida: true })));
    avisar();
  }

  /* =======================================================================
     13. Hilos: no leídos, adjuntos y la vista reutilizable
     ======================================================================= */
  const C = () => window.UTPLabsCanales;
  const CLAVE_VISTOS = "utplabs_hilos_vistos";
  const CLAVE_ADJUNTOS = "utplabs_adjuntos";
  const MAX_ADJUNTOS_HILO = 3;
  const MAX_BYTES_ADJUNTO = 5 * 1024 * 1024;

  const ROL_FIRMA = { ALUMNO: "alumno", ENCARGADO: "encargado del aula", COORDINADOR: "coordinación",
    SAE: "gestor SAE", ADMIN: "soporte técnico", SIN_ROL: "cuenta sin rol" };
  const NIVEL_TEXTO = { ABIERTO: "Canal abierto", GUIADO: "Canal guiado", DIRIGIDO: "Canal dirigido" };

  function leerObjeto(clave) {
    try { return JSON.parse(localStorage.getItem(clave) || "{}"); } catch (e) { return {}; }
  }
  function escribirObjeto(clave, o) {
    try { localStorage.setItem(clave, JSON.stringify(o)); return true; } catch (e) { return false; }
  }

  /* ---------- No leídos ----------
     Hasta dónde vio cada usuario cada hilo. En el modelo es `leido_por` en
     cada mensaje; acá alcanza con la marca del último que vio. Las marcas de
     tiempo son ISO, así que se comparan como texto. */
  function noLeidosEnHilo(h, usuarioId) {
    const visto = leerObjeto(CLAVE_VISTOS)[usuarioId + ":" + h.id] || "";
    return h.mensajes.filter(m => m.emisor !== usuarioId && m.ts > visto).length;
  }

  function marcarHiloVisto(h, usuarioId) {
    const vistos = leerObjeto(CLAVE_VISTOS);
    vistos[usuarioId + ":" + h.id] = C().ultimoTs(h);
    escribirObjeto(CLAVE_VISTOS, vistos);
    avisar();
  }

  function noLeidosDe(usuarioId) {
    if (!C()) return 0;
    return C().hilosDe(Number(usuarioId))
      .reduce((n, h) => n + noLeidosEnHilo(h, Number(usuarioId)), 0);
  }

  /* ---------- Adjuntos ----------
     En el modelo viajan dentro del mensaje, en Mongo. Acá van aparte porque
     `canales.js` guarda el mensaje sin ellos y ese archivo no se toca: se
     enganchan al mensaje por su marca de tiempo y su emisor. El tope de tres
     es por hilo, no por mensaje. */
  function adjuntosDeHilo(hiloId) { return leerObjeto(CLAVE_ADJUNTOS)[hiloId] || []; }

  function adjuntosDeMensaje(hiloId, m) {
    return adjuntosDeHilo(hiloId).filter(a => a.ts === m.ts && a.emisor === m.emisor);
  }

  function guardarAdjuntos(hiloId, m, lista) {
    if (!lista || !lista.length) return { ok: true };
    const todo = leerObjeto(CLAVE_ADJUNTOS);
    const previos = todo[hiloId] || [];
    if (previos.length + lista.length > MAX_ADJUNTOS_HILO) {
      return { ok: false, error: "ADJUNTO_INVALIDO",
        mensaje: "Un hilo admite hasta " + MAX_ADJUNTOS_HILO + " imágenes en total." };
    }
    todo[hiloId] = previos.concat(lista.map(a => ({ nombre: a.nombre, datos: a.datos, ts: m.ts, emisor: m.emisor })));
    if (!escribirObjeto(CLAVE_ADJUNTOS, todo)) {
      return { ok: false, error: "ADJUNTO_INVALIDO",
        mensaje: "El navegador no tiene espacio para guardar las imágenes. El mensaje salió sin ellas." };
    }
    return { ok: true };
  }

  /* Se revisa el contenido y no la extensión, igual que con las fotos de
     evidencia: un JPG empieza con FF D8 FF y un PNG con 89 50 4E 47. Un
     archivo renombrado a .jpg no pasa. Después se achica para que quepa en
     el navegador; en el sistema real el original va al servidor. */
  function prepararImagen(archivo) {
    return new Promise(function (listo) {
      function mal(texto) { listo({ ok: false, error: "ADJUNTO_INVALIDO", mensaje: texto }); }
      if (archivo.size > MAX_BYTES_ADJUNTO) { mal(archivo.name + " pesa más de 5 MB."); return; }

      archivo.slice(0, 8).arrayBuffer().then(function (buf) {
        const b = new Uint8Array(buf);
        const esJpg = b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
        const esPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
        if (!esJpg && !esPng) { mal(archivo.name + " no es una imagen JPG o PNG."); return; }

        const url = URL.createObjectURL(archivo);
        const img = new Image();
        img.onload = function () {
          const escala = Math.min(1, 1024 / Math.max(img.width, img.height));
          const lienzo = document.createElement("canvas");
          lienzo.width = Math.max(1, Math.round(img.width * escala));
          lienzo.height = Math.max(1, Math.round(img.height * escala));
          const g = lienzo.getContext("2d");
          g.fillStyle = "#ffffff";
          g.fillRect(0, 0, lienzo.width, lienzo.height);
          g.drawImage(img, 0, 0, lienzo.width, lienzo.height);
          URL.revokeObjectURL(url);
          listo({ ok: true, adjunto: { nombre: archivo.name, datos: lienzo.toDataURL("image/jpeg", 0.78) } });
        };
        img.onerror = function () { URL.revokeObjectURL(url); mal(archivo.name + " no se pudo abrir como imagen."); };
        img.src = url;
      }, function () { mal("No se pudo leer " + archivo.name + "."); });
    });
  }

  /* selectorAdjuntos({ id, usados, max, donde, boton, iniciales }) → { previa, control, error, obtener(), limpiar() }
     Devuelve las piezas sueltas para que cada formulario las acomode. Un
     hilo admite 3 imágenes; un reporte de daño, 5 fotos (`max: 5, donde:
     "este reporte", boton: "Agregar fotos"`). */
  function selectorAdjuntos(op) {
    op = op || {};
    const usados = op.usados || 0;
    const tope = op.max || MAX_ADJUNTOS_HILO;
    const donde = op.donde || "este hilo";
    /* `iniciales`: las que ya se habían elegido en un borrador. */
    const elegidos = (op.iniciales || []).slice(0, Math.max(0, tope - usados));
    const previa = el("div", { clase: "adjuntos-previa" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
    const entrada = el("input", { type: "file", id: op.id || "adjuntos", accept: "image/jpeg,image/png",
      multiple: true, clase: "sr-solo adjuntar-entrada" });
    const boton = el("label", { for: entrada.id, clase: "btn btn-linea btn-chico" },
      [icono("fa-image"), document.createTextNode(" " + (op.boton || "Adjuntar imagen"))]);
    const nota = el("span", { clase: "mini" });

    function quedan() { return tope - usados - elegidos.length; }

    function pintar() {
      vaciar(previa);
      elegidos.forEach(function (a, i) {
        previa.appendChild(el("div", { clase: "adjunto-miniatura" }, [
          el("img", { src: a.datos, alt: a.nombre }),
          el("button", { clase: "adjunto-quitar", type: "button", "aria-label": "Quitar " + a.nombre,
            onclick: function () { elegidos.splice(i, 1); pintar(); } }, [icono("fa-xmark")])
        ]));
      });
      const q = quedan();
      nota.textContent = q > 0
        ? "Hasta " + q + (q === 1 ? " foto más" : " fotos más") + ", de 5 MB."
        : donde.charAt(0).toUpperCase() + donde.slice(1) + " ya tiene las " + tope + " imágenes que admite.";
      entrada.disabled = q <= 0;
      boton.setAttribute("aria-disabled", q <= 0 ? "true" : "false");
    }

    entrada.addEventListener("change", function () {
      error.hidden = true;
      let archivos = Array.prototype.slice.call(entrada.files || []);
      entrada.value = "";
      const avisos = [];
      if (archivos.length > quedan()) {
        avisos.push("Solo entran " + quedan() + " más en " + donde + "; el resto no se agregó.");
        archivos = archivos.slice(0, Math.max(0, quedan()));
      }
      Promise.all(archivos.map(prepararImagen)).then(function (res) {
        res.forEach(function (r) {
          if (!r.ok) avisos.push(textoError(r));
          else if (quedan() > 0) elegidos.push(r.adjunto);
        });
        if (avisos.length) { error.hidden = false; error.textContent = avisos.join(" "); }
        pintar();
      });
    });

    pintar();
    return {
      previa: previa,
      control: el("div", { clase: "fila-apretada" }, [entrada, boton, nota]),
      error: error,
      obtener: function () { return elegidos.slice(); },
      limpiar: function () { elegidos.length = 0; error.hidden = true; pintar(); }
    };
  }

  /* ---------- La vista de un hilo ---------- */
  function tituloHilo(h) {
    if (h.motivo && C().MOTIVOS[h.motivo]) return C().MOTIVOS[h.motivo].texto;
    const canal = C().porCodigo(h.canal);
    return canal ? canal.titulo : h.canal;
  }

  function nombreBot() {
    try { return window.UTPLabsBot.estado().identidad.nombre || "UTPLabs Bot"; }
    catch (e) { return "UTPLabs Bot"; }
  }

  function firmaDe(id) {
    const p = usuario(id);
    return p ? p.nombres + " " + p.apellidos + " · " + (ROL_FIRMA[p.rol] || "") : "—";
  }

  function referenciaHilo(h) {
    if (!h.referencia) return null;
    if (h.referencia.tipo === "RESERVA") {
      const r = reserva(h.referencia.id);
      return r ? "Reserva " + r.codigo : null;
    }
    if (h.referencia.tipo === "REPORTE_DANO") {
      const rep = (D().reportesDano || []).find(x => x.id === Number(h.referencia.id));
      const r = rep ? reserva(rep.reservaId) : null;
      return r ? "Daño en " + r.codigo : "Reporte de daño";
    }
    return null;
  }

  function burbujaMensaje(h, m, yo) {
    const adjuntos = adjuntosDeMensaje(h.id, m);
    /* Un mensaje atado a un reporte de daño lleva su número y las fotos de
       evidencia, que son del reporte y no cuentan para el tope del hilo. */
    const deReporte = m.referencia && m.referencia.tipo === "REPORTE_DANO" ? reporteDano(m.referencia.id) : null;
    const chipReporte = deReporte
      ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Reporte de daño N.º " + deReporte.id }) : null;
    const evidencias = deReporte ? galeriaEvidencias(deReporte.id) : null;
    const galeria = adjuntos.length
      ? el("div", { clase: "mensaje-adjuntos" }, adjuntos.map(function (a) {
          return el("button", { clase: "adjunto-miniatura", type: "button", "aria-label": "Ver " + a.nombre,
            onclick: function () {
              modal({ antetitulo: "Imagen adjunta", titulo: a.nombre, ancho: true,
                cuerpo: el("img", { src: a.datos, alt: a.nombre, estilo: "width:100%;border-radius:12px" }) });
            } }, [el("img", { src: a.datos, alt: "" })]);
        }))
      : null;

    /* Lo que escribe el sistema va firmado con el nombre del bot y con filo
       rojo: nadie tiene que creer que le contestó una persona. */
    if (m.emisor === "SISTEMA") {
      return el("div", { clase: "mensaje mensaje-sistema" }, [
        el("div", { clase: "mensaje-cabeza" }, [
          el("span", { clase: "etiqueta etiqueta-bot" }, [icono("fa-robot"), document.createTextNode(" " + nombreBot())]),
          m.prioritario ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Prioritario" }) : null,
          chipReporte
        ]),
        el("div", { clase: "mensaje-texto", texto: m.texto }),
        evidencias,
        el("div", { clase: "mensaje-firma", texto: "Mensaje automático · " + cuando(m.ts) })
      ]);
    }

    const mio = m.emisor === yo.id;
    return el("div", { clase: "mensaje" + (mio ? " mensaje-mio" : "") }, [
      (m.prioritario && !mio) || chipReporte
        ? el("div", { clase: "mensaje-cabeza" }, [
            m.prioritario && !mio ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Prioritario" }) : null,
            chipReporte
          ])
        : null,
      el("div", { clase: "mensaje-texto", texto: m.texto }),
      galeria,
      evidencias,
      el("div", { clase: "mensaje-firma", texto: (mio ? "Tú" : firmaDe(m.emisor)) + " · " + cuando(m.ts) })
    ]);
  }

  /* Cerrar con resultado: solo quien atiende un hilo guiado. */
  function cerrarConResultado(h, yo, alCambiar) {
    const nombreGrupo = "resultado" + h.id;
    const resuelto = el("input", { type: "radio", name: nombreGrupo, value: "RESUELTO", checked: true });
    const noProcede = el("input", { type: "radio", name: nombreGrupo, value: "NO_PROCEDE" });
    const final = el("textarea", { id: "hiloFinal" + h.id, placeholder: "Escribe cómo se resolvió" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    modal({
      antetitulo: "Cerrar hilo",
      titulo: tituloHilo(h),
      bajada: "Queda de solo lectura.",
      cuerpo: [
        el("fieldset", { clase: "campo" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Resultado" }),
          el("label", { clase: "radio" }, [resuelto, document.createTextNode(" Resuelto")]),
          el("label", { clase: "radio" }, [noProcede, document.createTextNode(" No procede")])
        ]),
        campo(final, { etiqueta: "Mensaje final", ayuda: "Opcional. Último mensaje." }),
        error
      ],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Cerrar hilo", clase: "btn-primario", onclick: function (cerrarModal) {
            if (final.value.trim()) {
              const r1 = C().responder(h.id, yo, final.value);
              if (!r1.ok) { error.hidden = false; error.textContent = textoError(r1); return false; }
            }
            const r = C().cerrar(h.id, yo, noProcede.checked ? "NO_PROCEDE" : "RESUELTO");
            if (!r.ok) { error.hidden = false; error.textContent = textoError(r); return false; }
            cerrarModal();
            tostada("Hilo cerrado: " + ESTADOS[r.hilo.resultado].texto.toLowerCase() + ".", "ok");
            if (alCambiar) alCambiar(r.hilo);
            return false;
          } }
      ]
    });
  }

  /* vistaHilo(hilo, yo, op) — la conversación entera, lista para colgar.
     La usa el alumno en Mensajes y la van a usar el chat flotante del
     encargado, la mensajería del coordinador, las bandejas del SAE y la del
     administrador. Lo que cambia entre portales entra por `op`:

       encabezado   nodo extra arriba: el detalle del cobro, de la reserva…
       soloLectura  por qué no se puede responder aunque el hilo siga abierto
       puedeCerrar  ofrece "Cerrar con resultado" a quien atiende
       adjuntos     false para no ofrecer imágenes
       alCambiar(h) después de responder o de cerrar
       alVolver()   botón de volver a la lista, para celular

     Que el formulario no aparezca no es la protección: `responder()` y
     `cerrar()` de canales.js vuelven a revisarlo todo. */
  function vistaHilo(h, yo, op) {
    op = op || {};
    const cerrado = h.estado === "CERRADA";
    const otros = h.participantes.filter(p => p !== yo.id);
    /* Una conversación abierta es una sola por par de personas y habla de
       muchas cosas: la referencia va en cada mensaje, no en la cabecera. */
    const ref = h.nivel === "ABIERTO" ? null : referenciaHilo(h);

    const cuerpo = el("div", { clase: "conversacion-cuerpo", role: "log", "aria-label": "Mensajes del hilo" });
    /* En orden de tiempo, no de llegada al arreglo: las conversaciones de
       ejemplo no vienen ordenadas. */
    h.mensajes.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
      .forEach(m => cuerpo.appendChild(burbujaMensaje(h, m, yo)));
    requestAnimationFrame(function () { cuerpo.scrollTop = cuerpo.scrollHeight; });

    const cabeza = el("div", { clase: "conversacion-cabeza" }, [
      op.alVolver
        ? el("button", { clase: "btn btn-fantasma btn-chico solo-movil mb-2", type: "button", onclick: op.alVolver },
            [icono("fa-arrow-left"), document.createTextNode(" Volver a la lista")])
        : null,
      el("div", { clase: "entre" }, [
        el("div", { clase: "crece" }, [
          el("h3", { texto: op.titulo || tituloHilo(h) }),
          otros.length ? el("p", { clase: "mini", texto: "Con " + otros.map(firmaDe).join(" y ") }) : null
        ]),
        cerrado ? estado(h.resultado || "CERRADA") : estado("ABIERTA")
      ]),
      el("div", { clase: "fila-apretada mt-2" }, [
        el("span", { clase: "etiqueta etiqueta-contorno", texto: NIVEL_TEXTO[h.nivel] || h.nivel }),
        ref ? el("span", { clase: "etiqueta etiqueta-contorno", texto: ref }) : null,
        op.puedeCerrar && !cerrado && C().puedeCerrar(h, yo)
          ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Cerrar con resultado",
              onclick: function () { cerrarConResultado(h, yo, op.alCambiar); } })
          : null
      ]),
      op.encabezado || null
    ]);

    const razon = cerrado
      ? "Cerrado: " + (ESTADOS[h.resultado] ? ESTADOS[h.resultado].texto.toLowerCase() : "sin resultado") + "."
      : op.soloLectura || null;

    let pie;
    if (razon) {
      pie = el("div", { clase: "conversacion-pie" }, [
        el("div", { clase: "aviso crece" }, [icono("fa-lock"), el("span", { texto: razon })])
      ]);
    } else {
      const texto = el("textarea", { id: "hiloTexto" + h.id, rows: "2", placeholder: "Escribe tu respuesta" });
      const selector = op.adjuntos === false ? null
        : selectorAdjuntos({ id: "hiloAdjuntos" + h.id, usados: adjuntosDeHilo(h.id).length });
      const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
      const enviar = el("button", { clase: "btn btn-primario btn-chico", type: "submit" },
        [icono("fa-paper-plane"), document.createTextNode(" Enviar")]);

      const forma = el("form", { clase: "pila crece", estilo: "gap:var(--e2)", novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        error.hidden = true;
        const r = C().responder(h.id, yo, texto.value);
        if (!r.ok) { error.hidden = false; error.textContent = textoError(r); return; }
        const ultimo = r.hilo.mensajes[r.hilo.mensajes.length - 1];
        const ra = guardarAdjuntos(h.id, ultimo, selector ? selector.obtener() : []);
        if (!ra.ok) tostada(textoError(ra), "mal");
        marcarHiloVisto(r.hilo, yo.id);
        if (op.alCambiar) op.alCambiar(r.hilo);
      } }, [
        el("label", { clase: "sr-solo", for: texto.id, texto: "Tu respuesta" }),
        selector ? selector.previa : null,
        texto,
        el("div", { clase: "entre" }, [selector ? selector.control : el("span", {}), enviar]),
        selector ? selector.error : null,
        error
      ]);
      pie = el("div", { clase: "conversacion-pie" }, [forma]);
    }

    return el("div", { clase: "conversacion" }, [cabeza, cuerpo, pie]);
  }

  /* Lo que otra pestaña guardó: reservas, compras y avisos. Así la campana
     del alumno se entera sin recargar cuando coordinación aprueba en otra
     pestaña del mismo navegador. */
  window.addEventListener("storage", function (ev) {
    if (!ev.key || ev.key.indexOf("utplabs_") !== 0) return;
    hidratar();
    avisar();
  });

  /* =======================================================================
     14. Inventario y almacén: materiales, productos y movimientos
     -----------------------------------------------------------------------
     Lo que cambia en el inventario se guarda igual que las reservas: en
     `localStorage` con la forma de `datos.js`, y al arrancar se vuelca
     dentro de `UTPLabsDatos`. Los movimientos no tienen semilla: nacen de
     lo que se hace en la demo y los lee Logística en su historial. */
  const CLAVE_MATERIALES = "utplabs_materiales_nuevos";
  const CLAVE_PRODUCTOS = "utplabs_productos_nuevos";
  const CLAVE_MOVIMIENTOS = "utplabs_movimientos";

  function guardarEnColeccion(clave, coleccion, obj) {
    const lista = leerGuardadas(clave);
    const i = lista.findIndex(x => x.id === obj.id);
    if (i === -1) lista.push(obj); else lista[i] = obj;
    escribirGuardadas(clave, lista);
    fundir(coleccion, [obj]);
    return obj;
  }

  function guardarMaterial(m) { return guardarEnColeccion(CLAVE_MATERIALES, D().materiales, m); }
  function guardarProducto(p) { return guardarEnColeccion(CLAVE_PRODUCTOS, D().productos, p); }

  function materialPorCodigo(codigo) {
    const c = String(codigo || "").trim().toUpperCase();
    return D().materiales.find(m => m.codigo.toUpperCase() === c) || null;
  }
  function reservaPorCodigo(codigo) {
    const c = String(codigo || "").trim().toUpperCase();
    return reservas().find(r => String(r.codigo).toUpperCase() === c) || null;
  }
  function compraPorBoleta(codigo) {
    const c = String(codigo || "").trim().toUpperCase();
    return compras().find(x => x.boleta && x.boleta.toUpperCase() === c) || null;
  }

  /* ¿El cambio empeora el material, o lo deja de ver? Es lo que obliga al
     comentario y dispara el aviso al coordinador. La escala es `GRAVEDAD_MATERIAL`,
     la misma que ya usa Logística: no se duplica para que un estado no pese
     distinto según quién lo cambie. */
  function empeoraMaterial(m, cambio) {
    return cambio.estado !== undefined && GRAVEDAD_MATERIAL[cambio.estado] > GRAVEDAD_MATERIAL[m.estado];
  }
  function dejaDeVerse(m, cambio) {
    return cambio.visible === false && m.visible === true;
  }

  /* `PUT /api/supervisor/inventario/{reservaId}/materiales/{materialId}` —
     el encargado guarda el estado de los materiales de su aula.

     Un cambio que empeora un material, o que lo deja de ver, pide comentario
     y le sale al coordinador por el chat. Estaba todo en la pantalla: la
     comprobación de que el material fuera de esa aula, la del comentario y la
     de que quien guarda sea el encargado de esa reserva. */
  function guardarInventarioDeAula(reservaId, cambios, comentarios, encargado) {
    const x = reservaDelEncargado({ id: reservaId }, encargado);
    if (!x.ok) return x;
    const r = x.reserva;
    if (["APROBADA", "EN_CURSO"].indexOf(r.estado) === -1) {
      return falla("SIN_PERMISO", "El inventario se toca mientras supervisas el aula. " + r.codigo +
        " está " + ((ESTADOS[r.estado] || {}).texto || r.estado).toLowerCase() + ".");
    }
    const lista = [];
    const claves = Object.keys(cambios || {});
    for (let i = 0; i < claves.length; i++) {
      const m = D().materiales.find(function (y) { return y.id === Number(claves[i]); });
      if (!m) return falla("REFERENCIA_REQUERIDA", "Uno de los materiales ya no existe.");
      if (m.laboratorioId !== r.laboratorioId) {
        return falla("SIN_PERMISO", m.codigo + " no está en el aula de " + r.codigo + ".");
      }
      const c = cambios[claves[i]] || {};
      const avisa = empeoraMaterial(m, c) || dejaDeVerse(m, c);
      const texto = String((comentarios || {})[claves[i]] || "").trim();
      if (avisa && !texto) {
        return falla("COMENTARIO_OBLIGATORIO", "Falta el comentario de " + m.codigo +
          ". Sin comentario no se guarda el cambio: es lo que lee el coordinador.");
      }
      lista.push({ m: m, c: c, avisa: avisa, texto: texto });
    }
    if (!lista.length) return falla("DATO_INVALIDO", "No hay ningún cambio que guardar.");

    const coord = D().usuarios.find(function (p) { return p.rol === "COORDINADOR" && p.activo; });
    const lab = laboratorio(r.laboratorioId);
    let avisos = 0;
    lista.forEach(function (it) {
      guardarMaterial(Object.assign({}, it.m, it.c));
      if (!it.avisa || !coord || !C()) return;
      const p = producto(it.m.productoId);
      const frase = dejaDeVerse(it.m, it.c)
        ? "pasó de visible a no visible durante " + r.codigo + ": posible desaparición"
        : "pasó de " + (ESTADOS[it.m.estado] || {}).texto.toLowerCase() + " a " +
          (ESTADOS[it.c.estado] || {}).texto.toLowerCase() + " durante " + r.codigo;
      const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR",
        "Material " + it.m.codigo + " (" + p.nombre + ", " + lab.aula + ") " + frase +
        ". Comentario del encargado: " + it.texto,
        { tipo: "MATERIAL", id: it.m.id }, [encargado.id, coord.id]);
      if (envio.ok) { avisos++; marcarHiloVisto(envio.hilo, encargado.id); }
      if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("AVISO_MATERIAL", coord.id, it.m.id);
    });
    registrar({ portal: "supervisor", tipo: "CAMBIO", evento: "INVENTARIO_GUARDADO", actorId: encargado.id,
      recurso: "reserva/" + r.id,
      detalle: lista.length + (lista.length === 1 ? " material actualizado" : " materiales actualizados") +
        " en " + lab.aula + (avisos ? ", " + avisos + " con aviso al coordinador." : ".") });
    avisar();
    return { ok: true, guardados: lista.length, avisos: avisos };
  }

  /* `POST /api/supervisor/almacen/reemplazos` — el dañado sale del aula y el
     nuevo queda en su lugar.

     Las nueve comprobaciones estaban en el paso de revisión de la pantalla y
     el botón escribía sobre los materiales que esa revisión había dejado
     capturados. Acá se vuelven a leer antes de escribir, que es lo que evita
     que dos pestañas usen el mismo material de repuesto. */
  function reemplazarMaterial(datos, encargado) {
    if (!encargado || encargado.rol !== "ENCARGADO") {
      return falla("SIN_PERMISO", "El reemplazo lo hace el encargado del aula.");
    }
    const r = reservaPorCodigo((datos || {}).reserva);
    if (!r) return falla("REFERENCIA_REQUERIDA", "Esa reserva no existe. Ejemplo de código: RES-000101.");
    if (r.encargadoId !== encargado.id) {
      return falla("SIN_PERMISO", "La reserva " + r.codigo + " no la supervisas tú: el reemplazo lo hace el encargado de esa aula.");
    }
    const lab = laboratorio(r.laboratorioId);
    const roto = materialPorCodigo((datos || {}).roto);
    if (!roto) return falla("REFERENCIA_REQUERIDA", "Ese material no existe. El código está en su etiqueta.");
    if (roto.laboratorioId !== lab.id) return falla("SIN_PERMISO", roto.codigo + " no está en el aula " + lab.aula + " de esa reserva.");
    if (roto.estado === "BUEN_ESTADO") {
      return falla("SIN_PERMISO", roto.codigo + " figura en buen estado. Si está dañado, márcalo primero en Inventario: " +
        "así le llega el aviso al coordinador.");
    }
    const nuevo = materialPorCodigo((datos || {}).nuevo);
    if (!nuevo) return falla("REFERENCIA_REQUERIDA", "El material de reemplazo no existe.");
    if (nuevo.id === roto.id) return falla("DATO_INVALIDO", "El reemplazo tiene que ser otro material.");
    if (nuevo.laboratorioId !== null) {
      return falla("SIN_PERMISO", nuevo.codigo + " no está en el almacén: está asignado al aula " +
        laboratorio(nuevo.laboratorioId).aula + ".");
    }
    if (nuevo.productoId !== roto.productoId) {
      return falla("DATO_INVALIDO", nuevo.codigo + " es " + producto(nuevo.productoId).nombre.toLowerCase() +
        " y el dañado es " + producto(roto.productoId).nombre.toLowerCase() + ": tiene que ser el mismo producto.");
    }
    if (nuevo.estado !== "BUEN_ESTADO" || !nuevo.visible) {
      return falla("SIN_STOCK", nuevo.codigo + " no está en buen estado, así que no sirve de reemplazo.");
    }
    guardarMaterial(Object.assign({}, roto, { laboratorioId: null, reservado: false }));
    guardarMaterial(Object.assign({}, nuevo, { laboratorioId: lab.id, reservado: roto.reservado, visible: true }));
    registrarMovimiento({ tipo: "REEMPLAZO", productoId: roto.productoId, cantidad: 1,
      materialId: nuevo.id, materialReemplazadoId: roto.id, reservaId: r.id, laboratorioId: lab.id,
      comentario: String((datos || {}).comentario || "").trim(), realizadoPor: encargado.id });
    registrar({ portal: "supervisor", tipo: "CAMBIO", evento: "MATERIAL_REEMPLAZADO", actorId: encargado.id,
      recurso: "material/" + nuevo.id,
      detalle: nuevo.codigo + " reemplaza a " + roto.codigo + " en " + lab.aula + " durante " + r.codigo + "." });
    avisar();
    return { ok: true, roto: roto, nuevo: nuevo, laboratorio: lab };
  }

  /* `POST /api/supervisor/almacen/retiros` — el encargado entrega lo que el
     grupo compró, contra el código de boleta.

     Todas las comprobaciones vivían en el paso de búsqueda de la pantalla, y
     el botón escribía directo sobre la `compra` que esa búsqueda había dejado
     capturada. Con dos pestañas en la misma boleta —o con dos clics seguidos,
     porque el botón tampoco se apagaba— las dos pasaban la comprobación de
     «ya retirada» y el stock se descontaba dos veces: 40 → 37 → 34, con dos
     movimientos por producto para una sola compra.

     `Stack y modelo de datos.md` lo pide explícito: «Una boleta se retira una
     sola vez: el UPDATE filtra WHERE retirada_en IS NULL y se revisa que haya
     afectado una fila». Eso es lo que hace la relectura de acá dentro: la
     compra se vuelve a leer del almacén en el momento de escribir, no se
     confía en la que traía quien llama. */
  function retirarBoleta(codigo, encargado) {
    if (!encargado || ["ENCARGADO", "ADMIN"].indexOf(encargado.rol) === -1) {
      return falla("SIN_PERMISO", "El retiro lo hace el encargado del laboratorio.");
    }
    const texto = String(codigo || "").trim();
    if (!texto) {
      return falla("BOLETA_INVALIDA", "Sin código de boleta no se retira nada de venta. " +
        "Pídele al alumno el código que le llegó al comprar.");
    }
    /* La lectura fresca: es la que decide, no la que trajo la pantalla. */
    const compra = compraPorBoleta(texto);
    if (!compra) {
      return falla("BOLETA_INVALIDA", "La boleta " + texto.toUpperCase() + " no existe. Revisa el código con el alumno.");
    }
    if (compra.estado === "ANULADA") {
      return falla("BOLETA_INVALIDA", "La boleta " + compra.boleta + " está anulada: la reserva se rechazó o " +
        "se canceló, así que no se entrega nada.");
    }
    if (compra.estado !== "ACEPTADA") {
      return falla("BOLETA_INVALIDA", "No se aceptó la compra de la boleta " + compra.boleta + ".");
    }
    if (compra.retirada) {
      return falla("BOLETA_YA_RETIRADA", "Los productos de " + compra.boleta + " ya se retiraron" +
        (compra.retiradaEn ? " " + cuando(compra.retiradaEn) : "") +
        (compra.retiradaPor ? " por " + nombre(compra.retiradaPor) : "") + ".");
    }
    /* La boleta se entrega completa o no se entrega. */
    const faltan = compra.detalle.filter(function (d) { return (producto(d.productoId).stock || 0) < d.cantidad; });
    if (faltan.length) {
      return falla("SIN_STOCK", "No alcanza el stock para entregar toda la boleta (" +
        faltan.map(function (d) { return producto(d.productoId).nombre; }).join(", ") +
        "). Pide la reposición al Almacén UTP y retira cuando llegue.");
    }
    const r = reserva(compra.reservaId);
    compra.detalle.forEach(function (d) {
      const p = producto(d.productoId);
      guardarProducto(Object.assign({}, p, { stock: (p.stock || 0) - d.cantidad }));
      registrarMovimiento({ tipo: "RETIRO_VENTA", productoId: p.id, cantidad: d.cantidad,
        compraId: compra.id, reservaId: compra.reservaId,
        laboratorioId: r ? r.laboratorioId : null, realizadoPor: encargado.id });
    });
    const guardada = guardarCompra(Object.assign({}, compra, {
      retirada: true, retiradaEn: new Date().toISOString(), retiradaPor: encargado.id
    }));
    registrar({ portal: "supervisor", tipo: "CAMBIO", evento: "BOLETA_RETIRADA", actorId: encargado.id,
      recurso: "compra/" + compra.id,
      detalle: "Boleta " + compra.boleta + " retirada del almacén" + (r ? " para " + r.codigo : "") + "." });
    avisar();
    return { ok: true, compra: guardada };
  }

  /* Tipos del modelo: INGRESO, ASIGNACION, RETIRO_VENTA, REEMPLAZO, BAJA,
     PEDIDO_UTP y REPOSICION_UTP. Los de `datos.js` son la historia previa a
     la demo; los de la demo se suman. Es un registro: nada se edita ni se
     borra. */
  function movimientos() {
    return (D().movimientos || []).concat(leerGuardadas(CLAVE_MOVIMIENTOS))
      .sort((a, b) => String(b.realizadoEn).localeCompare(String(a.realizadoEn)));
  }
  function registrarMovimiento(mov) {
    const lista = leerGuardadas(CLAVE_MOVIMIENTOS);
    const nuevo = Object.assign({
      id: (D().movimientos || []).concat(lista).reduce((m, x) => Math.max(m, x.id), 0) + 1,
      realizadoEn: new Date().toISOString()
    }, mov);
    lista.push(nuevo);
    escribirGuardadas(CLAVE_MOVIMIENTOS, lista);
    avisar();
    return nuevo;
  }

  /* =======================================================================
     14 bis. El día de la reserva: la tolerancia de 10 minutos
     -----------------------------------------------------------------------
     No es la retención de 5 a 7 minutos del alumno: esa aparta un horario
     mientras se arma el grupo; esta cancela la reserva si el grupo no llega.
     Cuenta desde el inicio del bloque. Si al vencer la sala no se inició y
     el anfitrión no está marcado presente —en lo guardado, que es lo que ve
     el servidor—, la reserva se cancela sola. */
  const TOLERANCIA_MIN = 10;

  function finDeTolerancia(r) { return d(r.inicio).getTime() + TOLERANCIA_MIN * 60000; }

  function anfitrionMarcado(r) {
    return !!(r.asistencia && r.asistencia[r.anfitrionId] === true);
  }

  /* ¿Ya venció la tolerancia de esta reserva sin que llegara el anfitrión? */
  function toleranciaVencida(r, ahora) {
    return !!r && r.estado === "APROBADA" && !r.iniciada && !anfitrionMarcado(r) &&
      (ahora || Date.now()) >= finDeTolerancia(r);
  }

  /* La cancela, anula sus boletas, avisa al grupo por notificación y al
     coordinador con un mensaje automático en la conversación del encargado,
     y la anota en la bitácora del bot. Es la tarea CANCELAR_INASISTENCIA. */
  function cancelarPorInasistencia(r) {
    const lab = laboratorio(r.laboratorioId);
    const coord = D().usuarios.find(x => x.rol === "COORDINADOR" && x.activo);
    const cancelada = guardarReserva(Object.assign({}, r, {
      estado: "CANCELADA",
      cancelacion: { origen: "INASISTENCIA", motivo: "El grupo no llegó en los 10 minutos",
        comentario: "Cancelada por el sistema: el anfitrión no estaba marcado presente al vencer la tolerancia.",
        ts: new Date().toISOString(), revision: null }
    }));
    const boletas = comprasDe(r.id);
    boletas.forEach(b => guardarCompra(Object.assign({}, b, { estado: "ANULADA", anuladaEn: new Date().toISOString() })));

    r.integrantes.forEach(function (id) {
      notificar(id, "Reserva cancelada por inasistencia",
        r.codigo + ", aula " + lab.aula + ", " + fechaLarga(r.inicio) + " a las " + hh(r.inicio) +
        ": " + nombre(r.anfitrionId) + ", el anfitrión, no estaba marcado a los 10 minutos del inicio y la reserva se canceló sola." +
        (boletas.length ? " La boleta quedó anulada." : ""), "INASISTENCIA");
    });
    if (M()) M().reservaInasistencia(cancelada, boletas.length > 0);

    if (coord && C()) {
      const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR",
        "Inasistencia en " + r.codigo + " (" + lab.aula + ", " + rango(r.inicio, r.fin) + "). " +
        "El anfitrión, " + nombre(r.anfitrionId) + ", no estaba marcado a los 10 minutos del inicio: la reserva se canceló sola y se avisó al grupo.",
        { tipo: "RESERVA", id: r.id }, r.encargadoId ? [r.encargadoId, coord.id] : null);
      if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("CANCELAR_INASISTENCIA", coord.id, r.id);
      if (!envio.ok) tostada(textoError(envio), "mal");
    }
    avisar();
    return cancelada;
  }

  /* =======================================================================
     16. Laboratorios, cierres, ciclo y evaluaciones
     -----------------------------------------------------------------------
     Lo que coordinación cambia en la estructura: laboratorios nuevos, sus
     estados, los cierres por mantenimiento y el ciclo con sus evaluaciones
     de apertura y de cierre. Todo se guarda y se hidrata como lo demás. */
  const CLAVE_LABORATORIOS = "utplabs_laboratorios_nuevos";
  const CLAVE_CIERRES = "utplabs_cierres";
  const CLAVE_CICLO = "utplabs_ciclo";
  const CLAVE_EVALUACIONES = "utplabs_evaluaciones";

  const FOTO_POR_TIPO = { 1: "Quimica.jpeg", 2: "Fisica.jpg", 3: "Medicina.jpg", 4: "Circuitos-y-Sistemas.png", 5: "Computo.jpg", 6: "Redes-practica.jpg" };

  function guardarLaboratorio(l) { return guardarEnColeccion(CLAVE_LABORATORIOS, D().laboratorios, l); }
  function nuevoLaboratorioId() { return D().laboratorios.reduce((m, l) => Math.max(m, l.id), 0) + 1; }

  function cierres() {
    return leerGuardadas(CLAVE_CIERRES).map(c => Object.assign({}, c, {
      desde: new Date(c.desde), hasta: c.hasta ? new Date(c.hasta) : null
    }));
  }
  function guardarCierre(c) {
    const lista = leerGuardadas(CLAVE_CIERRES);
    const plano = Object.assign({}, c, { desde: d(c.desde).toISOString(), hasta: c.hasta ? d(c.hasta).toISOString() : null });
    const i = lista.findIndex(x => x.id === c.id);
    if (i === -1) lista.push(plano); else lista[i] = plano;
    escribirGuardadas(CLAVE_CIERRES, lista);
    avisar();
    return c;
  }
  function nuevoCierreId() { return leerGuardadas(CLAVE_CIERRES).reduce((m, c) => Math.max(m, c.id), 0) + 1; }

  /* El cierre vigente que cubre ese rango, si hay. `hasta` null es sin fecha
     de fin: cubre todo lo que venga. */
  function cierreEn(labId, inicio, fin) {
    return cierres().find(c => c.laboratorioId === Number(labId) && !c.reabiertoEn &&
      c.desde < d(fin) && (!c.hasta || c.hasta > d(inicio))) || null;
  }

  function guardarCiclo(cambios) {
    Object.assign(D().ciclo, cambios);
    const c = D().ciclo;
    try {
      localStorage.setItem(CLAVE_CICLO, JSON.stringify(Object.assign({}, c, {
        inicio: d(c.inicio).toISOString(), fin: d(c.fin).toISOString()
      })));
    } catch (e) {}
    avisar();
    return c;
  }

  function evaluaciones(filtro) {
    filtro = filtro || {};
    return leerGuardadas(CLAVE_EVALUACIONES).filter(e =>
      (!filtro.ciclo || e.ciclo === filtro.ciclo) && (!filtro.tipo || e.tipo === filtro.tipo) &&
      (!filtro.laboratorioId || e.laboratorioId === Number(filtro.laboratorioId)));
  }
  function guardarEvaluacion(e) {
    const lista = leerGuardadas(CLAVE_EVALUACIONES);
    const i = lista.findIndex(x => x.ciclo === e.ciclo && x.tipo === e.tipo && x.laboratorioId === e.laboratorioId);
    if (i === -1) lista.push(e); else lista[i] = e;
    escribirGuardadas(CLAVE_EVALUACIONES, lista);
    avisar();
    return e;
  }

  /* =======================================================================
     17. Solicitudes: encargados libres, aprobar, rechazar, cancelar
     ======================================================================= */
  const OCUPAN_ENCARGADO = ["APROBADA", "EN_CURSO"];

  /* Los encargados activos que no tienen otra aula asignada que se cruce. */
  function encargadosLibres(r) {
    const a = d(r.inicio).getTime(), b = d(r.fin).getTime();
    return D().usuarios.filter(u => u.rol === "ENCARGADO" && u.activo).filter(u =>
      !reservas().some(x => x.id !== r.id && x.encargadoId === u.id && OCUPAN_ENCARGADO.indexOf(x.estado) !== -1 &&
        d(x.inicio).getTime() < b && d(x.fin).getTime() > a));
  }

  function anularBoletas(r) {
    const boletas = comprasDe(r.id);
    boletas.forEach(b => guardarCompra(Object.assign({}, b, { estado: "ANULADA", anuladaEn: new Date().toISOString() })));
    return boletas;
  }

  function aprobarReserva(r, encargadoId, porId) {
    const lab = laboratorio(r.laboratorioId);
    const fresca = reserva(r.id);
    if (!fresca || fresca.estado !== "EN_ESPERA") {
      return { ok: false, error: "SIN_PERMISO", mensaje: "La solicitud ya no está en espera: alguien la revisó o venció." };
    }
    if (!encargadoId) return { ok: false, error: "ENCARGADO_OCUPADO", mensaje: "Elige al encargado que va a supervisar antes de aprobar." };
    if (lab.estado !== "DISPONIBLE" || cierreEn(lab.id, fresca.inicio, fresca.fin)) {
      return { ok: false, error: "LABORATORIO_NO_DISPONIBLE", mensaje: "El aula " + lab.aula + " no está disponible en ese horario: rechaza la solicitud con ese motivo." };
    }
    /* Antes que el mantenimiento, porque el domingo el aula no abre en ninguna
       hora. Una solicitud así no se aprueba ni eligiendo otro encargado: se
       rechaza. */
    if (!atiendeEl(fresca.inicio)) {
      return { ok: false, error: "LABORATORIO_NO_DISPONIBLE", mensaje: "El " + fechaLarga(fresca.inicio) +
        " no hay atención: las aulas abren de lunes a sábado. Recházala con el motivo " +
        "«Laboratorio en mantenimiento o cerrado»." };
    }
    const mant = mantenimientoEn(lab.id, fresca.inicio, fresca.fin);
    if (mant) {
      return { ok: false, error: "LABORATORIO_NO_DISPONIBLE", mensaje: "El aula " + lab.aula + " está en mantenimiento de " +
        mant.inicio + " a " + mant.fin + " todos los días: rechaza la solicitud con el motivo «Laboratorio en mantenimiento o cerrado»." };
    }
    if (!encargadosLibres(fresca).some(u => u.id === Number(encargadoId))) {
      return { ok: false, error: "ENCARGADO_OCUPADO", mensaje: nombre(encargadoId) + " ya tiene otra aula asignada a esa hora." };
    }
    const otra = reservas().find(x => x.id !== fresca.id && x.laboratorioId === fresca.laboratorioId &&
      OCUPAN_ENCARGADO.indexOf(x.estado) !== -1 && d(x.inicio) < d(fresca.fin) && d(x.fin) > d(fresca.inicio));
    if (otra || claseEn(lab.id, fresca.inicio, fresca.fin)) {
      return { ok: false, error: "RESERVA_SOLAPADA", mensaje: "Ese horario ya lo tiene " + (otra ? "la reserva " + otra.codigo : "una clase") + "." };
    }
    /* Y lo último, que es del 26/09: que ningún integrante tenga el acceso
       cerrado. La solicitud pudo enviarse antes de que a alguien le
       bloquearan una deuda o le revocaran el rol, y aprobarla igual sería
       darle el laboratorio a quien el sistema ya dijo que no puede entrar. */
    const sinAcceso = fresca.integrantes.map(function (id) {
      const p = usuario(id);
      const a = accesoDeAlumno(p);
      return a.ok ? null : { p: p, acceso: a };
    }).filter(Boolean);
    if (sinAcceso.length) {
      return { ok: false, error: "ACCESO_RESTRINGIDO",
        mensaje: sinAcceso.map(function (x) {
          return nombre(x.p.id) + " (" + x.p.codigo + "): " + x.acceso.bloqueos.map(function (b) { return b.titulo.toLowerCase(); }).join(" y ");
        }).join(". ") + ". Recházala con «El grupo no cumple los requisitos» o resuelve el acceso primero." };
    }

    const aprobada = guardarReserva(Object.assign({}, fresca, {
      estado: "APROBADA", encargadoId: Number(encargadoId), revisadaPor: porId, revisadaEn: new Date().toISOString()
    }));
    fresca.integrantes.forEach(function (id) {
      notificar(id, "Reserva aprobada",
        fresca.codigo + ", aula " + lab.aula + ", " + fechaLarga(fresca.inicio) + " de " + hh(fresca.inicio) + " a " + hh(fresca.fin) +
        ". Te supervisa " + nombre(encargadoId) + ". El .ics está en Reservas.", "APROBADA");
    });
    if (M()) M().reservaAprobada(aprobada);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("AVISO_APROBADA", fresca.anfitrionId, fresca.id);
    avisar();
    return { ok: true, reserva: aprobada };
  }

  function rechazarReserva(r, motivo, comentario, porId) {
    const lab = laboratorio(r.laboratorioId);
    const boletas = anularBoletas(r);
    const rechazada = guardarReserva(Object.assign({}, r, {
      estado: "RECHAZADA", motivoRechazo: motivo, comentarioRechazo: comentario || "",
      revisadaPor: porId || null, revisadaEn: new Date().toISOString()
    }));
    r.integrantes.forEach(function (id) {
      notificar(id, "Reserva rechazada",
        r.codigo + ", aula " + lab.aula + ", " + fechaLarga(r.inicio) + " a las " + hh(r.inicio) + ". Motivo: " + motivo +
        (comentario ? " — " + comentario : "") + "." + (boletas.length ? " La boleta quedó anulada." : ""), "RECHAZO");
    });
    if (M()) M().reservaRechazada(rechazada, motivo, comentario, !porId, boletas.length > 0);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento(porId ? "RESERVA_RECHAZADA" : "RECHAZO_SIN_REVISION", r.anfitrionId, r.id);
    avisar();
    return rechazada;
  }

  /* Cancela con un origen dado, anula boletas, avisa al grupo por notificación
     y, si se pide, al encargado por su chat con el coordinador.
     `sinAvisar` es quien no necesita el aviso porque fue quien canceló. */
  function cancelarReserva(r, cancelacion, avisoGrupo, avisoEncargado, sinAvisar) {
    const lab = laboratorio(r.laboratorioId);
    const boletas = anularBoletas(r);
    const cancelada = guardarReserva(Object.assign({}, r, { estado: "CANCELADA", cancelacion: cancelacion }));
    r.integrantes.filter(function (id) { return id !== sinAvisar; }).forEach(function (id) {
      notificar(id, "Reserva cancelada",
        r.codigo + ", aula " + lab.aula + ", " + fechaLarga(r.inicio) + " a las " + hh(r.inicio) + ": " + avisoGrupo +
        (boletas.length ? " La boleta quedó anulada." : ""), "CANCELACION");
    });
    if (M()) M().reservaCancelada(cancelada, avisoGrupo, boletas.length > 0, sinAvisar);
    const coord = D().usuarios.find(x => x.rol === "COORDINADOR" && x.activo);
    if (avisoEncargado && r.encargadoId && coord && C()) {
      const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR", avisoEncargado, { tipo: "RESERVA", id: r.id }, [r.encargadoId, coord.id]);
      if (envio.ok) marcarHiloVisto(envio.hilo, coord.id);
    }
    avisar();
    return cancelada;
  }

  /* `DELETE /api/alumno/reservas/{id}` — la cancela el alumno desde su panel.
     Es la única operación de reserva que no tenía dueño validado: la pantalla
     llamaba a `guardarReserva()` directo y las tres reglas —ser el anfitrión,
     que la reserva no haya empezado y que esté en un estado cancelable— vivían
     en el `if` que decidía si se dibujaba el botón. Con eso, cualquier
     integrante podía cancelar una reserva en curso y hasta una ya cumplida,
     anulando de paso una boleta que ya se había retirado.

     La comprobación va acá, como en el resto del proyecto: que el botón no
     aparezca nunca fue la protección. */
  function cancelarReservaAlumno(reservaId, u) {
    const r = reserva(reservaId);
    if (!u || u.rol !== "ALUMNO") return falla("SIN_PERMISO", "Esta cancelación es la del alumno.");
    if (!r) return falla("REFERENCIA_REQUERIDA", "Esa reserva no existe.");
    if (r.anfitrionId !== u.id) {
      return falla("SIN_PERMISO", "Solo el anfitrión, " + nombre(r.anfitrionId) + ", puede cancelar " + r.codigo +
        ". Es quien responde por el grupo.");
    }
    if (["EN_ESPERA", "APROBADA"].indexOf(r.estado) === -1) {
      return falla("SIN_PERMISO", r.codigo + " está " + (ESTADOS[r.estado] || {}).texto.toLowerCase() +
        ": ya no se puede cancelar.");
    }
    if (new Date(r.inicio).getTime() <= Date.now()) {
      return falla("SIN_PERMISO", r.codigo + " ya empezó. Si hay un problema en el aula, el encargado es quien " +
        "la cancela, con su motivo.");
    }
    /* Al anfitrión no se le avisa: la canceló él. */
    const cancelada = cancelarReserva(r,
      { origen: "ALUMNO", motivo: "Cancelada por el anfitrión", comentario: "", por: u.id },
      "la canceló el anfitrión, " + nombre(u.id) + ".", null, u.id);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("RESERVA_CANCELADA_ALUMNO", r.anfitrionId, r.id);
    registrar({ portal: "alumno", tipo: "CAMBIO", evento: "RESERVA_CANCELADA_ALUMNO", actorId: u.id,
      recurso: "reserva/" + r.id, detalle: r.codigo + " cancelada por su anfitrión." });
    return { ok: true, reserva: cancelada };
  }

  /* =======================================================================
     18. El reloj del sistema
     -----------------------------------------------------------------------
     En el sistema real hay tareas del bot que corren solas cada minuto, la
     mire alguien o no. Acá corren en cualquier portal abierto: al cargar y
     cada minuto. Son tres:
       RECHAZO_SIN_REVISION  la solicitud en espera que llegó a su hora se
                             rechaza con "sin revisión a tiempo".
       CANCELAR_INASISTENCIA la reserva cuya tolerancia venció sin la sala
                             iniciada ni el anfitrión marcado se cancela.
       CERRAR_CUMPLIDA       la reserva cuyo bloque terminó y no tiene nada
                             pendiente se cierra sola. */
  function relojDelSistema() {
    if (!D() || !C()) return;
    const ahora = Date.now();
    reservas().filter(r => r.estado === "EN_ESPERA" && d(r.inicio).getTime() <= ahora).forEach(function (r) {
      rechazarReserva(r, "Sin revisión a tiempo", "Llegó su hora de inicio y seguía en espera.", null);
    });
    reservas().filter(r => toleranciaVencida(r, ahora)).forEach(cancelarPorInasistencia);
    /* CERRAR_CUMPLIDA es una tarea crítica del carril automático del Bizagi y
       hasta ahora no la disparaba nadie: solo existía el botón del encargado.
       Si se olvidaba de pulsarlo, la reserva se quedaba EN_CURSO para siempre
       —abriendo la demo de noche se veía una «En curso» que había terminado
       once horas antes—, y el sistema se contradecía solo: `aulaEnUso()` mira
       el reloj y decía que el aula estaba libre mientras la reserva decía que
       estaba ocupada.

       No cierra lo que tiene elementos sin recibir: esa es la supervisión
       final y es del encargado, no del reloj. Cerrarla por él daría por
       devuelto material que nadie revisó. Esas quedan en curso y su portal
       las sigue mostrando como «Sala sin cerrar», que es lo correcto. */
    reservas().filter(function (r) {
      return r.estado === "EN_CURSO" && d(r.fin).getTime() <= ahora &&
        !elementosDe(r).some(function (l) { return l.estado === "ENTREGADO"; });
    }).forEach(function (r) {
      const cumplida = guardarReserva(Object.assign({}, r, {
        estado: "CUMPLIDA", finalizadaEn: new Date(r.fin).toISOString(), finalizadaPor: null
      }));
      if (M()) M().reservaCumplida(cumplida);
      if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("CERRAR_CUMPLIDA", r.anfitrionId, r.id);
      registrar({ portal: "sistema", tipo: "CAMBIO", evento: "RESERVA_CUMPLIDA", actorId: null,
        recurso: "reserva/" + r.id,
        detalle: r.codigo + " cerrada como cumplida por el sistema: su bloque terminó y no quedaba nada por recibir." });
      avisar();
    });
    /* Y la tercera, del 26/09: que cada reporte notificado tenga su deuda y
       que las de los reportes cerrados queden cerradas. Solo escribe cuando
       algo cambió, así que correrla cada minuto no cuesta nada. */
    sincronizarDeudas();
  }

  /* =======================================================================
     19. Horario semanal de un aula
     -----------------------------------------------------------------------
     horarioSemanal(lab, { semana, conEspera, etiquetaReserva })
     Lunes a sábado en columnas y las horas de atención en filas. Las clases
     se repiten todas las semanas; las reservas y los cierres se miran contra
     la fecha real de cada columna.
       semana           el lunes de la semana a mostrar. Sin ella, los
                        próximos siete días, cada uno en su columna.
       conEspera        dibuja también las solicitudes en espera.
       etiquetaReserva  (r) => [texto fuerte, texto chico] de la celda. */
  const DIAS_LABORABLES = [1, 2, 3, 4, 5, 6];

  function horarioSemanal(lab, op) {
    op = op || {};
    const abre = minutosDe(lab.apertura), cierra = minutosDe(lab.cierre);
    const estados = ["APROBADA", "EN_CURSO"].concat(op.conEspera ? ["EN_ESPERA"] : []);
    const usadas = {};

    function fechaDe(dia) {
      if (op.semana) {
        const f = new Date(op.semana); f.setHours(0, 0, 0, 0); f.setDate(f.getDate() + (dia - 1));
        return f;
      }
      const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
      for (let i = 0; i < 7; i++) {
        const f = new Date(hoy); f.setDate(f.getDate() + i);
        if (f.getDay() === dia) return f;
      }
      return null;
    }
    function hora(min) { return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0"); }
    function celda(clase, hijos, titulo) {
      usadas[clase] = true;
      return el("div", { clase: "horario-celda " + clase, title: titulo || null }, hijos);
    }

    const rejilla = el("div", { clase: "horario" });
    rejilla.appendChild(el("div", {}));
    DIAS_LABORABLES.forEach(function (dia) {
      rejilla.appendChild(el("div", { clase: "horario-cabeza" }, [
        DIAS_CORTOS[dia],
        op.semana ? el("span", { clase: "mini", estilo: "display:block;font-weight:400", texto: fecha(fechaDe(dia)) }) : null
      ]));
    });

    const clases = clasesDe(lab.id);
    for (let m = abre; m + 60 <= cierra; m += 60) {
      rejilla.appendChild(el("div", { clase: "horario-hora", texto: hora(m) }));
      DIAS_LABORABLES.forEach(function (dia) {
        const cl = clases.find(c => c.dia === dia && minutosDe(c.inicio) <= m && minutosDe(c.fin) > m);
        if (cl) {
          rejilla.appendChild(celda("horario-clase", minutosDe(cl.inicio) >= m && minutosDe(cl.inicio) < m + 60
            ? [el("strong", { texto: cl.curso }), el("span", { texto: "Sección " + cl.seccion }), el("span", { texto: cl.docente })]
            : [el("span", { texto: "Continúa" })], cl.curso + " · sección " + cl.seccion + " · " + cl.docente));
          return;
        }
        const f = fechaDe(dia);
        const ini = new Date(f); ini.setHours(0, m, 0, 0);
        const fin = new Date(ini.getTime() + 3600000);

        const ci = cierreEn(lab.id, ini, fin);
        if (ci) {
          rejilla.appendChild(celda("horario-cerrado", [el("strong", { texto: "Cerrado" }), el("span", { texto: ci.motivo })], "Laboratorio cerrado: " + ci.motivo));
          return;
        }
        const mant = mantenimientoEn(lab.id, ini, fin);
        if (mant) {
          rejilla.appendChild(celda("horario-mantenimiento", minutosDe(mant.inicio) >= m
            ? [el("strong", { texto: "Mantenimiento" }), el("span", { texto: mant.inicio + " a " + mant.fin })]
            : [el("span", { texto: "Continúa" })], "Mantenimiento diario de " + mant.inicio + " a " + mant.fin));
          return;
        }
        const r = reservas().find(x => x.laboratorioId === lab.id && estados.indexOf(x.estado) !== -1 &&
          d(x.inicio) < fin && d(x.fin) > ini);
        if (r) {
          const primera = d(r.inicio) >= ini;
          const partes = op.etiquetaReserva ? op.etiquetaReserva(r) : ["Reservado", r.codigo];
          rejilla.appendChild(celda(r.estado === "EN_ESPERA" ? "horario-espera" : "horario-reserva",
            primera ? [el("strong", { texto: partes[0] }), el("span", { texto: partes[1] })] : [el("span", { texto: "Continúa" })],
            partes.join(" · ")));
          return;
        }
        rejilla.appendChild(celda("horario-libre", [document.createTextNode("Libre")]));
      });
    }

    function muestra(clase, texto, detalle) {
      return el("span", {}, [
        el("span", { clase: "horario-celda " + clase, estilo: "min-height:auto;padding:2px 7px;display:inline-block", texto: texto }),
        document.createTextNode(" " + detalle)
      ]);
    }
    const leyenda = el("div", { clase: "leyenda mt-3" }, [
      muestra("horario-clase", "Clase", "del plan de estudios"),
      muestra("horario-reserva", "Reservado", "aprobado o en curso"),
      usadas["horario-espera"] || op.conEspera ? muestra("horario-espera", "En espera", "por aprobar") : null,
      usadas["horario-mantenimiento"] ? muestra("horario-mantenimiento", "Mantenimiento", "diario, a la hora de almuerzo") : null,
      usadas["horario-cerrado"] ? muestra("horario-cerrado", "Cerrado", "por un cierre del laboratorio") : null,
      muestra("horario-libre", "Libre", "para reservar")
    ]);

    /* La rejilla no entra en un celular y se desliza dentro de su caja. Una
       zona que se desplaza tiene que poder recorrerse con teclado, así que
       la caja es enfocable y se anuncia como región: si no, con Tab se pasa
       de largo y las columnas de la derecha quedan fuera de alcance. */
    return el("div", {}, [
      el("div", {
        clase: "horario-caja", tabindex: "0", role: "region",
        "aria-label": "Horario semanal, se desplaza de lado"
      }, [rejilla]),
      leyenda
    ]);
  }

  /* El lunes de la semana de una fecha. */
  function lunesDe(fechaX) {
    const f = new Date(fechaX); f.setHours(0, 0, 0, 0);
    const dia = f.getDay();
    f.setDate(f.getDate() + (dia === 0 ? -6 : 1 - dia));
    return f;
  }

  /* =======================================================================
     20. Reportes de daño
     -----------------------------------------------------------------------
     Coordinación los arma y el SAE los cobra. El reporte se guarda con la
     forma de `datos.js` —cabecera y detalle— y las fotos van aparte, como en
     el servidor real, donde se guardan fuera de la carpeta pública y la base
     solo lleva la ruta. */
  const CLAVE_REPORTES = "utplabs_reportes_nuevos";
  const CLAVE_EVIDENCIAS = "utplabs_evidencias";
  const MAX_EVIDENCIAS = 5;

  function redondear(n) { return Math.round(Number(n) * 100) / 100; }

  function reportesDano() {
    return (D().reportesDano || []).slice().sort((a, b) => b.id - a.id);
  }
  function reporteDano(id) {
    return (D().reportesDano || []).find(x => x.id === Number(id)) || null;
  }
  function guardarReporteDano(rep) {
    const lista = leerGuardadas(CLAVE_REPORTES);
    const i = lista.findIndex(x => x.id === rep.id);
    if (i === -1) lista.push(rep); else lista[i] = rep;
    escribirGuardadas(CLAVE_REPORTES, lista);
    fundir(D().reportesDano, [rep]);
    return rep;
  }
  function evidenciasDe(reporteId) { return leerObjeto(CLAVE_EVIDENCIAS)[reporteId] || []; }

  /* El reporte en el que ya figura un material. Un material se cobra una
     sola vez: si se vuelve a romper después de repuesto, es otro código. */
  function reporteDeMaterial(materialId) {
    return (D().reportesDano || []).find(rep => rep.detalle.some(d => d.materialId === Number(materialId))) || null;
  }

  /* Los integrantes que la lista de asistencia marcó presentes. */
  function presentesDe(r) {
    return (r.integrantes || []).filter(id => r.asistencia && r.asistencia[id] === true);
  }

  /* Una reserva admite reporte si ya empezó y alguien del grupo estuvo: sin
     nadie presente no hay a quién hacer responsable. Las más recientes
     primero. */
  function reservasConDano() {
    const ahora = Date.now();
    return reservas().filter(r => new Date(r.inicio).getTime() <= ahora && presentesDe(r).length > 0 &&
      r.estado !== "EN_ESPERA" && r.estado !== "RECHAZADA")
      .sort((a, b) => new Date(b.inicio) - new Date(a.inicio));
  }

  /* Los materiales que estuvieron en el aula: los que están hoy y los que
     Logística sacó en un reemplazo, que vuelven al almacén sin aula. */
  function materialesDelAula(labId) {
    const reemplazados = movimientos()
      .filter(mv => mv.tipo === "REEMPLAZO" && mv.laboratorioId === Number(labId))
      .map(mv => mv.materialReemplazadoId);
    return D().materiales.filter(m => m.laboratorioId === Number(labId) || reemplazados.indexOf(m.id) !== -1);
  }

  const TIPO_DANO = { ROTO_TOTAL: "roto completamente", DANO_PARCIAL: "dañado parcialmente" };

  /* El texto que le llega al SAE. Lleva todo lo que necesita para abrirle
     el hilo de cobro al alumno sin tener que preguntar nada. */
  function textoReporte(rep) {
    const r = reserva(rep.reservaId);
    const lab = r ? laboratorio(r.laboratorioId) : null;
    const alumno = usuario(rep.alumnoId);
    const lineas = [
      "Reporte de daño N.º " + rep.id + (r ? " · " + r.codigo + ", aula " + lab.aula + ", " + rango(r.inicio, r.fin) : "") + ".",
      "Responsable: " + nombre(rep.alumnoId) + (alumno ? " (" + alumno.codigo + ")" : "") +
        (r && r.anfitrionId === rep.alumnoId ? ", anfitrión del grupo." : ", integrante presente."),
      ""
    ];
    rep.detalle.forEach(function (d) {
      const m = material(d.materialId), p = m ? producto(m.productoId) : null;
      lineas.push("• " + (m ? m.codigo : "Material") + " · " + (p ? p.nombre : "") + " · " + TIPO_DANO[d.tipo] +
        " · " + soles(d.monto) + ". «" + d.comentario + "»");
    });
    lineas.push("");
    lineas.push("Total: " + soles(rep.total) + ". " + (rep.evidencias
      ? (rep.evidencias === 1 ? "Va 1 foto de evidencia." : "Van " + rep.evidencias + " fotos de evidencia.")
      : "Sin fotos de evidencia."));
    return lineas.join("\n");
  }

  /* enviarReporteDano({ reservaId, alumnoId, detalle: [{ materialId, tipo,
     monto, comentario }], evidencias: [{ nombre, datos }] }, coordinador)
     Es el POST /api/coordinador/reportes-dano: valida todo, guarda el
     reporte en ENVIADO_SAE, se lo escribe al SAE por su canal como mensaje
     prioritario y, si la regla del bot está activa, deja la copia al
     administrador. */
  function enviarReporteDano(datos, autor) {
    function mal(error, mensaje) { return { ok: false, error: error, mensaje: mensaje }; }
    if (!autor || autor.rol !== "COORDINADOR") return mal("SIN_PERMISO", "Solo coordinación reporta daños al SAE.");

    const r = reserva(datos.reservaId);
    if (!r) return mal("REFERENCIA_REQUERIDA", "Elige la reserva en la que pasó el daño.");
    if (new Date(r.inicio).getTime() > Date.now()) return mal("FUERA_DE_RANGO", r.codigo + " todavía no empieza.");
    const presentes = presentesDe(r);
    if (!presentes.length) return mal("ANFITRION_AUSENTE", "En " + r.codigo + " nadie figura presente en la asistencia.");
    if (presentes.indexOf(Number(datos.alumnoId)) === -1) {
      return mal("SIN_PERMISO", "El responsable tiene que ser un integrante que estuvo presente en " + r.codigo + ".");
    }

    const detalle = datos.detalle || [];
    if (!detalle.length) return mal("REFERENCIA_REQUERIDA", "Agrega al menos un material.");
    const delAula = materialesDelAula(r.laboratorioId).map(m => m.id);
    const vistos = {};
    let total = 0;
    for (let i = 0; i < detalle.length; i++) {
      const d = detalle[i];
      const m = material(d.materialId);
      if (!m) return mal("REFERENCIA_REQUERIDA", "El material " + (i + 1) + " no existe.");
      const p = producto(m.productoId);
      if (vistos[m.id]) return mal("REFERENCIA_REQUERIDA", m.codigo + " está dos veces en el reporte.");
      vistos[m.id] = true;
      if (delAula.indexOf(m.id) === -1) {
        return mal("REFERENCIA_REQUERIDA", m.codigo + " no es del aula " + laboratorio(r.laboratorioId).aula + ".");
      }
      const previo = reporteDeMaterial(m.id);
      if (previo) return mal("REFERENCIA_REQUERIDA", m.codigo + " ya está en el reporte N.º " + previo.id + ".");
      if (!TIPO_DANO[d.tipo]) return mal("MOTIVO_REQUERIDO", "Indica si " + m.codigo + " quedó roto o dañado parcialmente.");
      const monto = redondear(d.monto);
      if (!(monto > 0)) return mal("FUERA_DE_RANGO", "El monto de " + m.codigo + " tiene que ser mayor que cero.");
      if (monto > p.reposicion) {
        return mal("MONTO_EXCEDE_VALOR", "El monto de " + m.codigo + " (" + soles(monto) + ") pasa su valor de reposición, " + soles(p.reposicion) + ".");
      }
      if (d.tipo === "ROTO_TOTAL" && monto !== p.reposicion) {
        return mal("FUERA_DE_RANGO", m.codigo + " está roto completamente: se cobra su valor de reposición, " + soles(p.reposicion) + ".");
      }
      if (!String(d.comentario || "").trim()) return mal("COMENTARIO_OBLIGATORIO", "Falta el comentario de " + m.codigo + ".");
      total += monto;
    }

    const fotos = datos.evidencias || [];
    if (fotos.length > MAX_EVIDENCIAS) return mal("ADJUNTO_INVALIDO", "Un reporte admite hasta " + MAX_EVIDENCIAS + " fotos.");

    const sae = D().usuarios.find(x => x.rol === "SAE" && x.activo);
    if (!sae) return mal("DESTINATARIO_NO_RESUELTO", "No hay una cuenta del SAE activa que reciba el reporte.");

    const rep = {
      id: (D().reportesDano || []).reduce((mx, x) => Math.max(mx, x.id), 0) + 1,
      reservaId: r.id, alumnoId: Number(datos.alumnoId), reportadoPor: autor.id, estado: "ENVIADO_SAE",
      total: redondear(total), creadoEn: new Date().toISOString(), evidencias: fotos.length,
      /* El daño ocurrió durante la práctica, no cuando coordinación lo
         escribió: son dos fechas distintas y las dos hacen falta para saber
         cuánto se tardó en avisar. El plazo de descargo todavía no existe,
         porque el alumno todavía no sabe nada: lo abre el SAE al notificar. */
      incidenteEn: new Date(r.fin).toISOString(),
      notificadoPor: null, notificadoEn: null, plazoVence: null,
      descargo: null, sancion: null,
      detalle: detalle.map(d => ({ materialId: Number(d.materialId), tipo: d.tipo, monto: redondear(d.monto),
        comentario: String(d.comentario).trim() }))
    };

    /* Las fotos primero: si el navegador no tiene espacio, el reporte sale
       igual y dice que va sin ellas. En el servidor real sería un 413 y no
       saldría nada; acá el límite es del navegador, no del sistema. */
    let fotosGuardadas = true;
    if (fotos.length) {
      const todo = leerObjeto(CLAVE_EVIDENCIAS);
      todo[rep.id] = fotos.map(f => ({ nombre: f.nombre, datos: f.datos, subidaEn: rep.creadoEn }));
      fotosGuardadas = escribirObjeto(CLAVE_EVIDENCIAS, todo);
      if (!fotosGuardadas) rep.evidencias = 0;
    }
    guardarReporteDano(rep);

    /* Al SAE lo escribe coordinación, no el bot: es su reporte. */
    const envio = C().abrirConversacion(autor, "COORDINADOR_SAE", sae.id, textoReporte(rep),
      { prioritario: true, referencia: { tipo: "REPORTE_DANO", id: rep.id } });
    if (envio.ok) marcarHiloVisto(envio.hilo, autor.id);

    if (window.UTPLabsBot) {
      window.UTPLabsBot.registrarEvento("REPORTE_DANO", sae.id, rep.id);
      const admin = window.UTPLabsBot.copiaAlAdmin ? window.UTPLabsBot.copiaAlAdmin("REPORTE_DANO", rep.id) : null;
      if (admin) {
        const r0 = reserva(rep.reservaId);
        const copia = C().mensajeAutomatico("COORDINADOR_ADMIN",
          "Copia del reporte de daño N.º " + rep.id + " que coordinación le envió al SAE: " + r0.codigo + ", " +
          rep.detalle.length + (rep.detalle.length === 1 ? " material" : " materiales") + ", " + soles(rep.total) +
          ", responsable " + nombre(rep.alumnoId) + ".",
          { tipo: "REPORTE_DANO", id: rep.id }, [autor.id, admin.id]);
        if (copia.ok) marcarHiloVisto(copia.hilo, autor.id);
      }
    }
    avisar();
    return { ok: true, reporte: rep, hilo: envio.ok ? envio.hilo : null, fotosGuardadas: fotosGuardadas };
  }

  /* Las fotos de un reporte como miniaturas que se abren en grande. */
  function galeriaEvidencias(reporteId) {
    const fotos = evidenciasDe(reporteId);
    if (!fotos.length) return null;
    return el("div", { clase: "mensaje-adjuntos" }, fotos.map(function (a, i) {
      return el("button", { clase: "adjunto-miniatura", type: "button", "aria-label": "Ver la foto " + (i + 1) + " de evidencia",
        onclick: function () {
          modal({ antetitulo: "Evidencia del reporte N.º " + reporteId, titulo: a.nombre, ancho: true,
            cuerpo: el("img", { src: a.datos, alt: "Foto " + (i + 1) + " de evidencia: " + a.nombre, estilo: "width:100%;border-radius:12px" }) });
        } }, [el("img", { src: a.datos, alt: "" })]);
    }));
  }

  /* =======================================================================
     20 bis. Los elementos que el grupo toma del aula
     -----------------------------------------------------------------------
     El alumno no tiene el aula entera a su disposición: al reservar elige
     qué va a tomar y cuántos, y el encargado le entrega eso y nada más.
     Cada línea de `reserva.elementos` pasa por PEDIDO → ENTREGADO →
     DEVUELTO, DANADO_PARCIAL o ROTO. Solo en los tipos que prestan
     elementos (`prestaElementos`); en Cómputo y Redes la lista va vacía.

     Si un elemento vuelve dañado o roto, el encargado le abre al alumno
     responsable un hilo por ENCARGADO_ALUMNO_DANO, con un aviso que escribe
     el sistema, y le llega una notificación que lleva a ese hilo. A
     coordinación le llega el mensaje automático de siempre, y si el
     encargado no avisó al alumno, lo puede hacer coordinación por él.

     Son `PUT /api/alumno/reservas/{id}/solicitud` (la lista que se valida al
     enviar), `POST /api/supervisor/reservas/{id}/elementos/entrega` y
     `PUT /api/supervisor/reservas/{id}/elementos/{linea}`. */
  function prestaElementos(labOId) {
    const t = tipoDe(labOId);
    return !!(t && t.prestaElementos);
  }

  function elemento(id) { return (D().equipamiento || []).find(e => e.id === Number(id)) || null; }

  /* Lo que se puede pedir: ni los programas, ni lo que es parte del aula
     (`fijo`), ni lo que no tiene cantidad porque lo reparte el encargado. */
  function elementosPedibles(labOId) {
    if (!prestaElementos(labOId)) return [];
    return equipamientoDe(tipoDe(labOId).id).filter(e => e.categoria !== "SOFTWARE" && !e.fijo && e.cantidad);
  }

  function elementosDe(r) { return (r && r.elementos) || []; }

  /* Para meter un nombre en medio de una frase: «Bureta graduada» pasa a
     «bureta graduada», pero «pH-metro» se queda como está, porque bajarlo
     entero lo dejaba en «ph-metro». */
  function minusculaInicial(t) {
    t = String(t || "");
    return t.length > 1 && t[1] === t[1].toUpperCase() && t[1] !== t[1].toLowerCase() ? t : t.charAt(0).toLowerCase() + t.slice(1);
  }

  function textoLinea(linea) {
    const e = elemento(linea.equipamientoId);
    return (e ? e.nombre : "Elemento") + " × " + linea.cantidad;
  }

  /* validarElementos(lab, [{ equipamientoId, cantidad }]) → { ok, elementos } */
  function validarElementos(labOId, lista) {
    const lab = typeof labOId === "object" ? labOId : laboratorio(labOId);
    if (!prestaElementos(lab)) return { ok: true, elementos: [] };
    const pedibles = elementosPedibles(lab);
    const limpios = (lista || []).filter(x => Number(x.cantidad) > 0);
    if (!limpios.length) {
      return { ok: false, error: "ELEMENTOS_REQUERIDOS",
        mensaje: "Elige al menos un elemento: en " + tipoDe(lab).nombre + " el encargado entrega solo lo que el grupo pidió." };
    }
    for (let i = 0; i < limpios.length; i++) {
      const x = limpios[i];
      const e = pedibles.find(p => p.id === Number(x.equipamientoId));
      if (!e) return { ok: false, error: "ELEMENTO_NO_DISPONIBLE", mensaje: "Ese elemento no se presta en el aula " + lab.aula + "." };
      const n = Number(x.cantidad);
      if (Math.floor(n) !== n || n > e.cantidad) {
        return { ok: false, error: "ELEMENTO_NO_DISPONIBLE", mensaje: "De " + minusculaInicial(e.nombre) + " el aula tiene " + e.cantidad + "." };
      }
    }
    return { ok: true, elementos: limpios.map(x => ({ equipamientoId: Number(x.equipamientoId), cantidad: Number(x.cantidad), estado: "PEDIDO" })) };
  }

  function reservaDelEncargado(r, encargado) {
    const fresca = reserva(r.id);
    if (!fresca || fresca.encargadoId !== encargado.id) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Solo el encargado asignado controla los elementos de esa reserva." };
    }
    return { ok: true, reserva: fresca };
  }

  /* ---------- La lista de asistencia ----------
     `PUT /api/supervisor/asistencia/{reservaId}` y su `/inicio`.

     La asistencia es la prueba de quién estuvo en el aula, y de ella cuelga
     quién puede responder por un daño: `presentesDe()` es lo que mira el
     reporte al elegir responsable. Por eso deja de ser editable en cuanto la
     reserva sale de EN_CURSO.

     Antes no era así. La pantalla se daba por de solo lectura solo con la
     reserva CANCELADA, y su cálculo de fase mandaba cualquier reserva ya
     iniciada —incluida una CUMPLIDA— a la fase «INICIADA», que es editable.
     Bastaba dejar Asistencia abierta y cerrar la sala desde el Panel: la
     lista de una reserva cerrada seguía aceptando cambios, y con ella cambiaba
     a quién se podía cobrar el daño. La casilla del anfitrión sí estaba
     protegida al iniciar; las de los demás no, y el reporte también los admite
     como responsables.

     Quién puede tocarla y hasta cuándo se decide acá y no en el botón. */
  const ESTADOS_ASISTENCIA = ["APROBADA", "EN_CURSO"];

  function asistenciaEditable(r) {
    return !!r && ESTADOS_ASISTENCIA.indexOf(r.estado) !== -1;
  }

  /* Las marcas que llegan de la pantalla, limpias: solo integrantes de esa
     reserva y solo booleanos. */
  function marcasLimpias(r, marcas) {
    const lista = {};
    r.integrantes.forEach(function (id) { lista[id] = (marcas || {})[id] === true; });
    return lista;
  }

  function motivoNoEditable(r) {
    if (r.estado === "CANCELADA") {
      return r.codigo + " está cancelada: la lista quedó como estaba cuando se canceló.";
    }
    if (r.estado === "CUMPLIDA") {
      return r.codigo + " ya se cerró como cumplida y su lista quedó firme. Si hay que corregir " +
        "una marca, pídeselo a coordinación: la asistencia es la prueba de quién estuvo y de ella " +
        "depende quién responde por un daño.";
    }
    return r.codigo + " está " + ((ESTADOS[r.estado] || {}).texto || r.estado).toLowerCase() +
      ": su lista de asistencia no se toca.";
  }

  function guardarAsistencia(reservaId, marcas, encargado) {
    const x = reservaDelEncargado({ id: reservaId }, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    if (!asistenciaEditable(fresca)) return falla("SIN_PERMISO", motivoNoEditable(fresca));
    const lista = marcasLimpias(fresca, marcas);
    /* Iniciada la sala, el anfitrión ya no se desmarca: con su presencia se
       inició, y borrarla dejaría una sala en curso sin quien respondiera por
       el grupo. Estaba en la pantalla; acá vale aunque no se pase por ella. */
    if (fresca.iniciada || fresca.estado === "EN_CURSO") {
      lista[fresca.anfitrionId] = (fresca.asistencia || {})[fresca.anfitrionId] === true;
    }
    const guardada = guardarReserva(Object.assign({}, fresca, {
      asistencia: lista, asistenciaGuardadaEn: new Date().toISOString(), asistenciaPor: encargado.id
    }));
    avisar();
    return { ok: true, reserva: guardada };
  }

  function iniciarSala(reservaId, marcas, encargado) {
    const x = reservaDelEncargado({ id: reservaId }, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    if (fresca.estado === "EN_CURSO" || fresca.iniciada) {
      return falla("SIN_PERMISO", fresca.codigo + " ya está en curso.");
    }
    if (fresca.estado !== "APROBADA") return falla("SIN_PERMISO", motivoNoEditable(fresca));
    /* Igual que con los elementos: una reserva con la cancelación esperando
       revisión no se abre. Si se iniciara, el encargado no podría ni entregar
       lo que el grupo pidió. */
    if (cancelacionPendiente(fresca)) {
      return falla("SIN_PERMISO", fresca.codigo + " tiene una cancelación esperando a que coordinación la revise.");
    }
    if (Date.now() < new Date(fresca.inicio).getTime()) {
      return falla("SIN_PERMISO", "La sala se inicia desde las " + hh(fresca.inicio) + ", cuando empieza el bloque.");
    }
    const lista = marcasLimpias(fresca, marcas);
    if (lista[fresca.anfitrionId] !== true) {
      return falla("ANFITRION_AUSENTE", "No se puede iniciar la sala: falta marcar al anfitrión, " +
        nombre(fresca.anfitrionId) + ".");
    }
    const ts = new Date().toISOString();
    const iniciada = guardarReserva(Object.assign({}, fresca, {
      estado: "EN_CURSO", iniciada: true, iniciadaEn: ts, iniciadaPor: encargado.id,
      asistencia: lista, asistenciaGuardadaEn: ts, asistenciaPor: encargado.id
    }));
    registrar({ portal: "asistencia", tipo: "CAMBIO", evento: "SALA_INICIADA", actorId: encargado.id,
      recurso: "reserva/" + fresca.id, detalle: fresca.codigo + " iniciada con el anfitrión presente." });
    avisar();
    return { ok: true, reserva: iniciada };
  }

  /* El encargado entrega todo lo pedido, al abrir el aula. */
  function entregarElementos(r, encargado) {
    const x = reservaDelEncargado(r, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    if (["APROBADA", "EN_CURSO"].indexOf(fresca.estado) === -1 || cancelacionPendiente(fresca)) {
      return { ok: false, error: "SIN_PERMISO", mensaje: fresca.codigo + " no está vigente: no se entrega nada." };
    }
    if (!elementosDe(fresca).some(l => l.estado === "PEDIDO")) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "No queda nada por entregar." };
    }
    const ts = new Date().toISOString();
    guardarReserva(Object.assign({}, fresca, { elementos: elementosDe(fresca).map(l =>
      l.estado === "PEDIDO" ? Object.assign({}, l, { estado: "ENTREGADO", entregadoPor: encargado.id, entregadoEn: ts }) : l) }));
    registrar({ portal: "supervisor", evento: "ELEMENTOS_ENTREGADOS", actorId: encargado.id, recurso: "reserva/" + fresca.id,
      detalle: "Elementos de " + fresca.codigo + " entregados al grupo." });
    avisar();
    return { ok: true };
  }

  /* Lo que vuelve sin novedad, todo junto. */
  function recibirTodoBien(r, encargado) {
    const x = reservaDelEncargado(r, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    if (!elementosDe(fresca).some(l => l.estado === "ENTREGADO")) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "No hay elementos entregados por recibir." };
    }
    const ts = new Date().toISOString();
    guardarReserva(Object.assign({}, fresca, { elementos: elementosDe(fresca).map(l =>
      l.estado === "ENTREGADO" ? Object.assign({}, l, { estado: "DEVUELTO", recibidoPor: encargado.id, recibidoEn: ts }) : l) }));
    registrar({ portal: "supervisor", evento: "ELEMENTOS_RECIBIDOS", actorId: encargado.id, recurso: "reserva/" + fresca.id,
      detalle: "Elementos de " + fresca.codigo + " devueltos en buen estado." });
    avisar();
    return { ok: true };
  }

  /* ---------- Cerrar la sala ----------
     La tarea CERRAR_CUMPLIDA del carril automático del Bizagi existía en el
     bot desde el primer día, pero ninguna pantalla la disparaba: una reserva
     entraba en curso y se quedaba ahí para siempre. El portal del encargado
     hasta mostraba «Sala sin cerrar» sin darle forma de cerrarla.

     No se cierra con nada pendiente: si el grupo se llevó elementos, hay que
     haberlos recibido uno por uno. Eso es la supervisión final, y cerrar sin
     hacerla dejaría el aula sin saber qué volvió y qué no. */
  function cerrarSala(r, encargado) {
    const x = reservaDelEncargado(r, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    if (fresca.estado !== "EN_CURSO") {
      return { ok: false, error: "SIN_PERMISO",
        mensaje: fresca.codigo + " no está en curso: " + (ESTADOS[fresca.estado] || {}).texto + "." };
    }
    const sinRecibir = elementosDe(fresca).filter(function (l) { return l.estado === "ENTREGADO"; });
    if (sinRecibir.length) {
      return { ok: false, error: "ELEMENTOS_REQUERIDOS",
        mensaje: "Faltan recibir " + sinRecibir.length + (sinRecibir.length === 1 ? " elemento" : " elementos") +
          " que el grupo se llevó: " + sinRecibir.map(textoLinea).join(", ") +
          ". Recíbelos en el panel antes de cerrar la sala." };
    }
    const cerrada = guardarReserva(Object.assign({}, fresca, {
      estado: "CUMPLIDA", finalizadaEn: new Date().toISOString(), finalizadaPor: encargado.id
    }));
    if (M()) M().reservaCumplida(cerrada);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("CERRAR_CUMPLIDA", fresca.anfitrionId, fresca.id);
    registrar({ portal: "supervisor", tipo: "CAMBIO", evento: "RESERVA_CUMPLIDA", actorId: encargado.id,
      recurso: "reserva/" + fresca.id,
      detalle: fresca.codigo + " cerrada como cumplida. " +
        (elementosDe(fresca).length ? "Todos los elementos recibidos." : "El grupo no pidió elementos.") });
    avisar();
    return { ok: true, reserva: cerrada };
  }

  /* El aviso con el que abre el hilo. Lo escribe el sistema, no una
     persona: por eso va firmado por el bot en la conversación. */
  function textoAvisoDano(r, linea, autor) {
    const lab = laboratorio(r.laboratorioId);
    const e = elemento(linea.equipamientoId);
    return "Durante tu reserva " + r.codigo + " (aula " + lab.aula + ", " + fechaLarga(r.inicio) + ") el encargado registró este elemento como " +
      (linea.estado === "ROTO" ? "roto" : "dañado") + ": " + (e ? minusculaInicial(e.nombre) : "elemento") + " × " + (linea.afectados || 1) + ". " +
      "Figuras como responsable. Por acá te escribe " + nombre(r.encargadoId) + ", el encargado del aula, con el detalle y las fotos; " +
      "responde con tu versión y tus propias fotos si las tienes. El monto, si corresponde, te lo avisa el SAE aparte." +
      (autor && autor.rol === "COORDINADOR" ? " Este hilo lo abrió coordinación." : "");
  }

  /* Abre el hilo, le avisa al alumno y deja anotado el hilo en la línea. */
  function avisarDanoAlAlumno(r, indice, autor) {
    const fresca = reserva(r.id);
    const linea = elementosDe(fresca)[indice];
    if (!linea || (linea.estado !== "ROTO" && linea.estado !== "DANADO_PARCIAL")) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Ese elemento no figura dañado." };
    }
    const h = C().abrirHiloDano(autor, fresca.id, linea.responsableId, textoAvisoDano(fresca, linea, autor));
    if (!h.ok) return h;
    const lineas = elementosDe(fresca).slice();
    lineas[indice] = Object.assign({}, linea, { hiloId: h.hilo.id, avisadoPor: autor.id, avisadoEn: new Date().toISOString() });
    guardarReserva(Object.assign({}, fresca, { elementos: lineas }));
    notificar(linea.responsableId, "Elemento dañado en " + fresca.codigo,
      "El encargado registró " + minusculaInicial(textoLinea({ equipamientoId: linea.equipamientoId, cantidad: linea.afectados || 1 })) +
      (linea.estado === "ROTO" ? " roto" : " dañado") + " durante tu reserva. Toca para ver el hilo con el detalle.",
      "DANO", { tipo: "CONVERSACION", id: h.hilo.id });
    if (M()) M().danoRegistrado(fresca, linea, h.hilo);
    return { ok: true, hilo: h.hilo };
  }

  /* recibirElemento(r, indice, { estado, afectados, responsableId, comentario, avisarAlumno, fotos }, encargado)
     Una línea a la vez. DEVUELTO no pide nada más; dañado o roto pide
     cuántos, quién y qué pasó. */
  function recibirElemento(r, indice, datos, encargado) {
    const x = reservaDelEncargado(r, encargado);
    if (!x.ok) return x;
    const fresca = x.reserva;
    const linea = elementosDe(fresca)[indice];
    if (!linea || linea.estado !== "ENTREGADO") {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Ese elemento no está entregado: no hay nada que recibir." };
    }
    const estadoNuevo = datos.estado;
    if (["DEVUELTO", "DANADO_PARCIAL", "ROTO"].indexOf(estadoNuevo) === -1) {
      return { ok: false, error: "DATO_INVALIDO", mensaje: "Elige cómo volvió el elemento." };
    }
    const cambio = { estado: estadoNuevo, recibidoPor: encargado.id, recibidoEn: new Date().toISOString() };
    if (estadoNuevo !== "DEVUELTO") {
      const n = Number(datos.afectados);
      if (!n || Math.floor(n) !== n || n < 1 || n > linea.cantidad) {
        return { ok: false, error: "DATO_INVALIDO", mensaje: "Indica cuántos volvieron mal: entre 1 y " + linea.cantidad + "." };
      }
      if (fresca.integrantes.indexOf(Number(datos.responsableId)) === -1) {
        return { ok: false, error: "DATO_INVALIDO", mensaje: "Elige al integrante responsable." };
      }
      if (!String(datos.comentario || "").trim()) {
        return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "Cuenta qué pasó: el comentario es obligatorio." };
      }
      Object.assign(cambio, { afectados: n, responsableId: Number(datos.responsableId), comentario: datos.comentario.trim() });
    }
    const lineas = elementosDe(fresca).slice();
    lineas[indice] = Object.assign({}, linea, cambio);
    const guardada = guardarReserva(Object.assign({}, fresca, { elementos: lineas }));

    if (estadoNuevo === "DEVUELTO") { avisar(); return { ok: true }; }

    /* A coordinación, como cualquier material que empeora: es lo que arma
       su buzón y lo que decide si se cobra. */
    const lab = laboratorio(fresca.laboratorioId);
    const coord = D().usuarios.find(u => u.rol === "COORDINADOR" && u.activo);
    const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR",
      "Elemento " + (estadoNuevo === "ROTO" ? "roto" : "dañado") + " en " + fresca.codigo + " (" + lab.aula + "): " +
      minusculaInicial(textoLinea({ equipamientoId: linea.equipamientoId, cantidad: cambio.afectados })) +
      ". Responsable: " + nombre(cambio.responsableId) + ". Comentario: " + cambio.comentario,
      { tipo: "RESERVA", id: fresca.id }, coord ? [encargado.id, coord.id] : null);
    if (envio.ok) marcarHiloVisto(envio.hilo, encargado.id);
    registrar({ portal: "supervisor", evento: "ELEMENTO_DANADO", actorId: encargado.id, recurso: "reserva/" + fresca.id,
      detalle: textoLinea(linea) + " de " + fresca.codigo + " recibido " + (estadoNuevo === "ROTO" ? "roto" : "dañado") +
        " (" + cambio.afectados + "). Responsable " + nombre(cambio.responsableId) + ".", nivel: "AVISO" });

    let hilo = null;
    if (datos.avisarAlumno !== false) {
      const aviso = avisarDanoAlAlumno(guardada, indice, encargado);
      if (!aviso.ok) { avisar(); return { ok: true, aviso: aviso }; }
      hilo = aviso.hilo;
      /* Lo que escribió el encargado va como su primer mensaje, con las fotos. */
      const r1 = C().responder(hilo.id, encargado, cambio.comentario);
      if (r1.ok) {
        const ultimo = r1.hilo.mensajes[r1.hilo.mensajes.length - 1];
        const ra = guardarAdjuntos(hilo.id, ultimo, datos.fotos || []);
        if (!ra.ok) tostada(textoError(ra), "mal");
        marcarHiloVisto(r1.hilo, encargado.id);
      }
    }
    avisar();
    return { ok: true, hilo: hilo };
  }

  /* Los daños que todavía piden una decisión de coordinación: sin revisar y
     sin un reporte al SAE de esa reserva. */
  function elementosDanados() {
    const lista = [];
    reservas().forEach(function (r) {
      const reportada = (D().reportesDano || []).some(rep => rep.reservaId === r.id);
      elementosDe(r).forEach(function (l, i) {
        if ((l.estado === "ROTO" || l.estado === "DANADO_PARCIAL") && !l.revision && !reportada) {
          lista.push({ r: r, indice: i, linea: l });
        }
      });
    });
    return lista.sort((a, b) => String(b.linea.recibidoEn || "").localeCompare(String(a.linea.recibidoEn || "")));
  }

  function archivarElementoDanado(r, indice, coord) {
    const fresca = reserva(r.id);
    const lineas = elementosDe(fresca).slice();
    if (!lineas[indice]) return { ok: false, error: "SIN_PERMISO", mensaje: "Ese elemento ya no está." };
    lineas[indice] = Object.assign({}, lineas[indice], { revision: { por: coord.id, en: new Date().toISOString(), decision: "ARCHIVADO" } });
    guardarReserva(Object.assign({}, fresca, { elementos: lineas }));
    avisar();
    return { ok: true };
  }

  /* =======================================================================
     20 ter. El resultado de la compra
     -----------------------------------------------------------------------
     La compra simulada de la universidad vuelve aceptada o rechazada. Las
     dos terminan en una notificación al alumno que abre su ventana: la
     boleta con lo comprado, para mostrársela al encargado, o el motivo del
     rechazo. Es `POST /api/pasarela/{compraId}/resultado`. */
  function resultadoCompra(datos) {
    const r = reserva(datos.reservaId);
    const alumno = usuario(datos.alumnoId);
    if (!r || !alumno) return { ok: false, error: "REFERENCIA_REQUERIDA", mensaje: "La compra tiene que ir atada a una reserva." };
    if (!datos.detalle || !datos.detalle.length) return { ok: false, error: "DATO_INVALIDO", mensaje: "La compra no tiene productos." };
    /* Con qué se pagó: lo pide la caja del SAE para cuadrar el día. */
    if (datos.aceptada && METODOS_PAGO_WEB.indexOf(datos.metodo) === -1) {
      return { ok: false, error: "DATO_INVALIDO", mensaje: "Elige con qué se pagó la compra." };
    }
    let motivo = null, comentario = "";
    if (!datos.aceptada) {
      motivo = String(datos.motivo || "");
      comentario = String(datos.comentario || "").trim();
      if ((D().motivos.RECHAZO_COMPRA || []).indexOf(motivo) === -1) {
        return { ok: false, error: "MOTIVO_REQUERIDO", mensaje: "Elige por qué se rechazó la compra." };
      }
      if (motivo === "Otro" && !comentario) {
        return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "Con «Otro», escribe el motivo: es lo que va a leer el alumno." };
      }
    }
    const id = nuevaCompraId();
    const compra = guardarCompra({
      id: id, boleta: datos.aceptada ? codigoBoleta(id) : null, reservaId: r.id, alumnoId: alumno.id,
      estado: datos.aceptada ? "ACEPTADA" : "RECHAZADA", retirada: false, detalle: datos.detalle,
      motivoRechazo: motivo, comentarioRechazo: comentario, resueltaEn: new Date().toISOString(),
      metodo: METODOS_PAGO_WEB.indexOf(datos.metodo) !== -1 ? datos.metodo : null,
      pago: pagoLimpio(datos.pago)
    });
    if (datos.aceptada) {
      notificar(alumno.id, "Compra aceptada · " + compra.boleta,
        "Tu compra para " + r.codigo + " fue aceptada. Toca para ver la boleta que le muestras al encargado.",
        "COMPRA", { tipo: "COMPRA", id: compra.id });
    } else {
      notificar(alumno.id, "Compra rechazada",
        "La universidad no aceptó tu compra para " + r.codigo + ". Toca para ver el motivo.",
        "COMPRA", { tipo: "COMPRA", id: compra.id });
    }
    if (M()) M().compra(compra, r);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento(datos.aceptada ? "EMITIR_BOLETA" : "COMPRA_RECHAZADA", alumno.id, compra.id);
    return { ok: true, compra: compra };
  }

  /* Del pago se guarda lo que guardaría cualquier comercio: el medio, el
     aplicativo o la marca y el tipo de tarjeta, sus últimos cuatro dígitos
     y las cuotas. Nunca el número completo ni el CVV, aunque llegaran. */
  function pagoLimpio(p) {
    if (!p || (p.medio !== "QR" && p.medio !== "TARJETA")) return null;
    if (p.medio === "QR") return { medio: "QR", app: p.app === "Plin" ? "Plin" : "Yape" };
    return {
      medio: "TARJETA", tipo: p.tipo === "CREDITO" ? "CREDITO" : "DEBITO",
      marca: String(p.marca || "Tarjeta").slice(0, 20),
      ultimos4: String(p.ultimos4 || "").replace(/\D/g, "").slice(-4),
      cuotas: Math.max(1, Math.min(12, Math.floor(Number(p.cuotas) || 1)))
    };
  }

  /* «Visa crédito ···· 1111 · 3 cuotas» o «Yape (código QR)». */
  function textoPago(p) {
    if (!p) return "";
    if (p.medio === "QR") return p.app + " (código QR)";
    return p.marca + " " + (p.tipo === "CREDITO" ? "crédito" : "débito") + " ···· " + p.ultimos4 +
      (p.cuotas > 1 ? " · " + p.cuotas + " cuotas" : "");
  }

  function compra(id) { return compras().find(c => c.id === Number(id)) || null; }
  function totalCompra(c) { return c.detalle.reduce((s, x) => s + x.cantidad * x.precio, 0); }

  /* La ventana de una compra: la boleta, o el rechazo con su motivo. Sobre
     la página, con el fondo oscurecido, como toda ventana del sistema. */
  function ventanaCompra(idOCompra) {
    const c = typeof idOCompra === "object" ? idOCompra : compra(idOCompra);
    if (!c) { tostada("Esa compra ya no existe.", "mal"); return; }
    const r = reserva(c.reservaId);
    const lab = r ? laboratorio(r.laboratorioId) : null;
    const lista = el("ul", { clase: "lista-filas" }, c.detalle.map(function (x) {
      const p = producto(x.productoId);
      return el("li", {}, [
        el("span", { clase: "crece" }, [
          el("strong", { clase: "fuerte", texto: p ? p.nombre : "Producto" }),
          el("div", { clase: "mini", texto: soles(x.precio) + " c/u" })
        ]),
        el("span", { clase: "mono", texto: "× " + x.cantidad }),
        el("span", { clase: "mono", texto: soles(x.cantidad * x.precio) })
      ]);
    }));
    const pie = el("div", { clase: "entre mt-3" }, [
      el("strong", { clase: "fuerte", texto: "Total" }),
      el("span", { clase: "cifra-chica", texto: soles(totalCompra(c)) })
    ]);
    const deLaReserva = r ? el("p", { clase: "sutil mb-3", texto: r.codigo + " · aula " + lab.aula + " · " + rango(r.inicio, r.fin) }) : null;

    if (c.estado === "RECHAZADA") {
      modal({
        antetitulo: "Compra rechazada",
        titulo: "La universidad no aceptó tu compra",
        cuerpo: [
          deLaReserva,
          el("div", { clase: "aviso aviso-alto mb-3" }, [icono("fa-circle-xmark"),
            el("span", {}, [el("strong", { clase: "fuerte", texto: "Motivo: " }),
              document.createTextNode(c.motivoRechazo === "Otro" ? c.comentarioRechazo : c.motivoRechazo +
                (c.comentarioRechazo ? " — " + c.comentarioRechazo : ""))])]),
          el("span", { clase: "etiqueta-campo", texto: "Lo que intentaste comprar" }),
          el("div", { clase: "mt-2" }, [lista]), pie,
          el("p", { clase: "mini mt-3", texto: "No se cobró nada." })
        ],
        acciones: [{ texto: "Entendido", clase: "btn-primario" }]
      });
      return;
    }

    modal({
      antetitulo: "Boleta de compra",
      titulo: c.boleta || "Compra " + c.id,
      cuerpo: [
        el("div", { clase: "boleta" }, [
          el("div", { clase: "entre" }, [
            el("div", {}, [
              el("div", { clase: "mini", texto: "Universidad Tecnológica del Perú · Sede Lima Centro" }),
              el("code", { clase: "codigo", texto: c.boleta || "—" })
            ]),
            estado(c.estado)
          ]),
          deLaReserva ? el("div", { clase: "mt-2" }, [deLaReserva]) : null,
          lista, pie,
          c.pago || c.metodo
            ? el("p", { clase: "mini mt-2", texto: "Pagado con " + (c.pago ? textoPago(c.pago) : c.metodo) + "." })
            : null
        ]),
        el("div", { clase: "aviso mt-4" }, [icono("fa-hand-holding"),
          el("span", { texto: c.estado === "ACEPTADA"
            ? (c.retirada
                ? "El encargado ya retiró estos productos del almacén. Te los entrega en el aula."
                : "Muéstrale este código al encargado del aula: con él retira los productos del almacén y te los entrega al abrir.")
            : "Esta boleta quedó anulada porque la reserva se canceló o se rechazó." })])
      ],
      acciones: [{ texto: "Cerrar", clase: "btn-primario" }]
    });
  }

  /* =======================================================================
     21. Logística: ingresos, asignaciones, estados, bajas, catálogo y pedidos
     -----------------------------------------------------------------------
     Las operaciones de /api/logistica. Cada una valida lo que validaría el
     servicio, guarda con la forma de `datos.js` y deja su movimiento. La
     contraseña la pide la pantalla antes de llamarlas; acá se revisa el rol.
     ======================================================================= */
  const ROLES_LOGISTICA = ["COORDINADOR", "ADMIN"];
  const TIPOS_MOVIMIENTO = {
    INGRESO: "Ingreso", ASIGNACION: "Asignación", RETIRO_VENTA: "Venta retirada", REEMPLAZO: "Reemplazo",
    BAJA: "Baja", PEDIDO_UTP: "Pedido al Almacén UTP", REPOSICION_UTP: "Llegada del Almacén UTP"
  };
  const GRAVEDAD_MATERIAL = { BUEN_ESTADO: 0, GASTADO: 1, ROTO: 2 };
  /* Un producto de laboratorio es de un tipo, y su sección y el prefijo de
     su SKU salen de ese tipo. Los de venta no son de ningún laboratorio. */
  const SECCION_POR_TIPO = { 1: "Química", 2: "Física", 3: "Medicina", 4: "Circuitos", 5: "Cómputo", 6: "Redes" };

  function normalizar(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  function falla(error, mensaje) { return { ok: false, error: error, mensaje: mensaje }; }
  function entero(n, min, max) { n = Number(n); return Math.floor(n) === n && n >= min && n <= max; }
  function aSoles(texto) {
    const t = String(texto === undefined || texto === null ? "" : texto).trim().replace(",", ".");
    return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }
  function sinPermisoLogistica(u) {
    return !u || ROLES_LOGISTICA.indexOf(u.rol) === -1
      ? falla("SIN_PERMISO", "Logística es de coordinación y administración.") : null;
  }

  /* La reserva que usa el aula en este momento, si hay una. */
  function reservaEnCurso(labId) {
    const ahora = Date.now();
    return reservas().find(r => r.laboratorioId === Number(labId) &&
      (r.estado === "EN_CURSO" || (r.estado === "APROBADA" && r.iniciada)) &&
      new Date(r.inicio).getTime() <= ahora && ahora < new Date(r.fin).getTime()) || null;
  }
  /* Nada sale de un aula con un grupo trabajando adentro. */
  function aulaEnUso(labId, queHacer) {
    const r = labId ? reservaEnCurso(labId) : null;
    return r ? falla("AULA_EN_USO", laboratorio(labId).aula + " tiene " + r.codigo + " en curso hasta las " + hh(r.fin) +
      ": " + queHacer + " cuando termine.") : null;
  }

  function siguientesCodigos(n) {
    let max = D().materiales.reduce((mx, m) => Math.max(mx, Number(String(m.codigo).replace(/\D/g, "")) || 0), 0);
    const lista = [];
    for (let i = 0; i < n; i++) lista.push("MAT-" + String(++max).padStart(4, "0"));
    return lista;
  }
  function nuevoMaterialId() { return D().materiales.reduce((mx, m) => Math.max(mx, m.id), 100) + 1; }

  /* ---------- Pedidos al Almacén UTP ---------- */
  function llegadaDePedido(pedidoId) {
    return movimientos().find(m => m.tipo === "REPOSICION_UTP" && m.pedidoId === Number(pedidoId)) || null;
  }
  function pedidosPendientes() {
    const llegados = movimientos().filter(m => m.tipo === "REPOSICION_UTP" && m.pedidoId).map(m => m.pedidoId);
    return movimientos().filter(m => m.tipo === "PEDIDO_UTP" && llegados.indexOf(m.id) === -1);
  }

  /* POST /api/supervisor/almacen/pedidos-utp y /api/logistica/pedidos-utp */
  function pedirAlAlmacenUtp(datos, u) {
    if (!u || ["ENCARGADO", "COORDINADOR", "ADMIN"].indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "Los pedidos al Almacén UTP los hacen el encargado, coordinación y administración.");
    }
    const p = producto(datos.productoId);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Elige el producto que se pide.");
    if (!entero(datos.cantidad, 1, 100)) return falla("FUERA_DE_RANGO", "La cantidad tiene que ser un número entero entre 1 y 100.");
    return { ok: true, movimiento: registrarMovimiento({ tipo: "PEDIDO_UTP", productoId: p.id, cantidad: Number(datos.cantidad),
      comentario: String(datos.comentario || "").trim(), realizadoPor: u.id }) };
  }

  /* ---------- Ingresos ----------
     registrarIngreso({ productoId, cantidad, comentario, pedidoId }, u)
     Lo que entra, entra al almacén: los materiales con un código nuevo
     cada uno, que es la etiqueta que se les pega, y los de venta sumando
     stock. Si llega por un pedido al Almacén UTP, el movimiento es
     REPOSICION_UTP y el pedido deja de estar pendiente. */
  function registrarIngreso(datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const p = producto(datos.productoId);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Elige el producto que ingresa.");
    const n = Number(datos.cantidad);
    if (!entero(n, 1, 50)) return falla("FUERA_DE_RANGO", "La cantidad tiene que ser un número entero entre 1 y 50.");
    let pedido = null;
    if (datos.pedidoId) {
      pedido = pedidosPendientes().find(m => m.id === Number(datos.pedidoId)) || null;
      if (!pedido) return falla("REFERENCIA_REQUERIDA", "Ese pedido ya llegó o no existe.");
      if (pedido.productoId !== p.id) return falla("REFERENCIA_REQUERIDA", "El pedido es de otro producto.");
    }
    const comentario = String(datos.comentario || "").trim();
    if (!pedido && !comentario) {
      return falla("COMENTARIO_OBLIGATORIO", "Indica de dónde viene el ingreso: una compra, una donación o una devolución.");
    }
    const tipo = pedido ? "REPOSICION_UTP" : "INGRESO";
    const base = { tipo: tipo, productoId: p.id, pedidoId: pedido ? pedido.id : null, comentario: comentario, realizadoPor: u.id };

    if (p.venta) {
      guardarProducto(Object.assign({}, p, { stock: (p.stock || 0) + n }));
      registrarMovimiento(Object.assign({ cantidad: n, laboratorioId: null }, base));
      return { ok: true, producto: producto(p.id), materiales: [] };
    }
    const creados = siguientesCodigos(n).map(function (codigo) {
      const m = guardarMaterial({ id: nuevoMaterialId(), codigo: codigo, productoId: p.id, laboratorioId: null,
        estado: "BUEN_ESTADO", visible: true, reservado: false });
      registrarMovimiento(Object.assign({ materialId: m.id, cantidad: 1, laboratorioId: null }, base));
      return m;
    });
    return { ok: true, producto: p, materiales: creados };
  }

  /* ---------- Asignación ----------
     asignarMaterial(materialId, { laboratorioId, reservado, comentario }, u)
     A un aula, a otra aula o de vuelta al almacén (laboratorioId null). */
  function asignarMaterial(materialId, datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const m = material(materialId);
    if (!m) return falla("REFERENCIA_REQUERIDA", "Ese material no existe.");
    if (m.estado === "DE_BAJA") return falla("FUERA_DE_RANGO", m.codigo + " está dado de baja: ya no se asigna a ninguna parte.");
    const destino = datos.laboratorioId ? laboratorio(datos.laboratorioId) : null;
    if (datos.laboratorioId && !destino) return falla("REFERENCIA_REQUERIDA", "Elige a qué aula va.");
    const destinoId = destino ? destino.id : null;
    const reservado = destino ? !!datos.reservado : false;
    if (destinoId === m.laboratorioId && reservado === !!m.reservado) {
      return falla("FUERA_DE_RANGO", "No cambia nada: " + m.codigo + " ya está " + (destino ? "en " + destino.aula : "en el almacén") + " así.");
    }
    if (destino && m.estado === "ROTO") {
      return falla("FUERA_DE_RANGO", m.codigo + " está roto: no se lleva a un aula. Cámbialo de estado si lo repararon, o dalo de baja.");
    }
    if (m.laboratorioId !== null && m.visible === false && destinoId !== m.laboratorioId) {
      return falla("FUERA_DE_RANGO", m.codigo + " no está a la vista en " + laboratorio(m.laboratorioId).aula + ": no se puede mover lo que no se encuentra.");
    }
    if (destinoId !== m.laboratorioId) {
      const uso = aulaEnUso(m.laboratorioId, "sácalo del aula");
      if (uso) return uso;
    }
    guardarMaterial(Object.assign({}, m, { laboratorioId: destinoId, reservado: reservado, visible: true }));
    registrarMovimiento({ tipo: "ASIGNACION", productoId: m.productoId, materialId: m.id, cantidad: 1,
      laboratorioOrigenId: m.laboratorioId, laboratorioId: destinoId, comentario: String(datos.comentario || "").trim(),
      realizadoPor: u.id });
    return { ok: true, material: material(m.id) };
  }

  /* ---------- Estado de un material ----------
     cambiarEstadoMaterial(materialId, { estado, visible, comentario }, u)
     Cualquier cambio lleva comentario. Si lo empeora y lo hace
     administración, coordinación se entera por su chat con administración;
     si lo hace coordinación, le aparece en su propio buzón. */
  function cambiarEstadoMaterial(materialId, datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const m = material(materialId);
    if (!m) return falla("REFERENCIA_REQUERIDA", "Ese material no existe.");
    if (m.estado === "DE_BAJA") return falla("FUERA_DE_RANGO", m.codigo + " está dado de baja: su estado ya no cambia.");
    if (GRAVEDAD_MATERIAL[datos.estado] === undefined) return falla("MOTIVO_REQUERIDO", "Elige el estado del material.");
    const visible = m.laboratorioId === null ? true : datos.visible !== false;
    if (datos.estado === m.estado && visible === m.visible) return falla("FUERA_DE_RANGO", "No cambió nada.");
    const comentario = String(datos.comentario || "").trim();
    if (!comentario) return falla("COMENTARIO_OBLIGATORIO", "Explica el cambio: queda en la ficha del material.");

    const cambio = { por: u.id, rol: u.rol, en: new Date().toISOString(), comentario: comentario,
      de: { estado: m.estado, visible: m.visible }, a: { estado: datos.estado, visible: visible } };
    guardarMaterial(Object.assign({}, m, { estado: datos.estado, visible: visible, ultimoCambio: cambio }));

    const empeora = GRAVEDAD_MATERIAL[datos.estado] > GRAVEDAD_MATERIAL[m.estado] || (m.visible && !visible);
    const coord = D().usuarios.find(x => x.rol === "COORDINADOR" && x.activo);
    let avisado = false;
    if (empeora && u.rol === "ADMIN" && coord && m.laboratorioId !== null) {
      const lab = laboratorio(m.laboratorioId), p = producto(m.productoId);
      const frase = m.visible && !visible ? "pasó de visible a no visible"
        : "pasó de " + ESTADOS[m.estado].texto.toLowerCase() + " a " + ESTADOS[datos.estado].texto.toLowerCase();
      const envio = C().mensajeAutomatico("COORDINADOR_ADMIN",
        "Material " + m.codigo + " (" + p.nombre + ", " + lab.aula + ") " + frase + " en Logística. Comentario de administración: " + comentario,
        { tipo: "MATERIAL", id: m.id }, [coord.id, u.id]);
      if (envio.ok) { marcarHiloVisto(envio.hilo, u.id); avisado = true; }
      if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("AVISO_MATERIAL", coord.id, m.id);
    }
    avisar();
    return { ok: true, material: material(m.id), empeora: empeora, avisado: avisado };
  }

  /* ---------- Bajas ---------- */
  function darDeBajaMaterial(materialId, datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const m = material(materialId);
    if (!m) return falla("REFERENCIA_REQUERIDA", "Ese material no existe.");
    if (m.estado === "DE_BAJA") return falla("FUERA_DE_RANGO", m.codigo + " ya está dado de baja.");
    if ((D().motivos.BAJA || []).indexOf(datos.motivo) === -1) return falla("MOTIVO_REQUERIDO", "Elige el motivo de la baja.");
    const comentario = String(datos.comentario || "").trim();
    if (!comentario) return falla("COMENTARIO_OBLIGATORIO", "Explica la baja: queda en el historial.");
    const uso = aulaEnUso(m.laboratorioId, "dalo de baja");
    if (uso) return uso;
    const en = new Date().toISOString();
    guardarMaterial(Object.assign({}, m, { estado: "DE_BAJA", laboratorioId: null, reservado: false, visible: true,
      baja: { motivo: datos.motivo, comentario: comentario, por: u.id, en: en, laboratorioId: m.laboratorioId } }));
    registrarMovimiento({ tipo: "BAJA", productoId: m.productoId, materialId: m.id, cantidad: 1,
      laboratorioId: m.laboratorioId, motivo: datos.motivo, comentario: comentario, realizadoPor: u.id });
    return { ok: true, material: material(m.id) };
  }

  /* Unidades de venta que ya están pagadas en una boleta sin retirar. */
  function comprometidasDe(productoId) {
    return compras().filter(c => c.estado === "ACEPTADA" && !c.retirada).reduce(function (n, c) {
      return n + c.detalle.filter(d => d.productoId === Number(productoId)).reduce((t, d) => t + d.cantidad, 0);
    }, 0);
  }

  function darDeBajaStock(productoId, datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const p = producto(productoId);
    if (!p || !p.venta) return falla("REFERENCIA_REQUERIDA", "Las bajas por cantidad son de productos de venta.");
    const n = Number(datos.cantidad);
    if (!entero(n, 1, 100000)) return falla("FUERA_DE_RANGO", "La cantidad tiene que ser un número entero mayor que cero.");
    if (n > (p.stock || 0)) return falla("SIN_STOCK", "Hay " + (p.stock || 0) + " en stock: no se pueden dar de baja " + n + ".");
    if ((D().motivos.BAJA || []).indexOf(datos.motivo) === -1) return falla("MOTIVO_REQUERIDO", "Elige el motivo de la baja.");
    const comentario = String(datos.comentario || "").trim();
    if (!comentario) return falla("COMENTARIO_OBLIGATORIO", "Explica la baja: queda en el historial.");
    guardarProducto(Object.assign({}, p, { stock: p.stock - n }));
    registrarMovimiento({ tipo: "BAJA", productoId: p.id, cantidad: n, laboratorioId: null,
      motivo: datos.motivo, comentario: comentario, realizadoPor: u.id });
    return { ok: true, producto: producto(p.id) };
  }

  /* ---------- Catálogo ----------
     guardarEnCatalogo({ id?, sku, nombre, tipoId, venta, valor }, u)
     Sin id, lo crea sin unidades; con id, cambia el nombre y el valor. El
     SKU, si es de venta y el tipo no se cambian: ya hay unidades con esa
     forma, aulas con ese tipo y boletas con ese precio. */
  function guardarEnCatalogo(datos, u) {
    const np = sinPermisoLogistica(u); if (np) return np;
    const previo = datos.id ? producto(datos.id) : null;
    if (datos.id && !previo) return falla("REFERENCIA_REQUERIDA", "Ese producto no existe.");
    const venta = previo ? previo.venta : !!datos.venta;
    const tipoId = previo ? (previo.tipoId || null) : (venta ? null : Number(datos.tipoId) || null);
    const tipo = tipoId ? D().tiposLaboratorio.find(t => t.id === tipoId) : null;
    if (!venta && !tipo) return falla("REFERENCIA_REQUERIDA", "Elige el tipo de laboratorio del producto.");

    const sku = previo ? previo.sku : String(datos.sku || "").trim().toUpperCase();
    const prefijo = venta ? "VEN" : tipo.codigo;
    if (!previo) {
      if (!/^[A-Z]{3}-[A-Z]{3}-\d{2}$/.test(sku)) {
        return falla("FUERA_DE_RANGO", "El SKU va como " + prefijo + "-BUR-25: tres letras del tipo, tres del producto y dos dígitos.");
      }
      if (sku.slice(0, 3) !== prefijo) return falla("FUERA_DE_RANGO", "El SKU de " + (venta ? "un producto de venta" : tipo.nombre) + " empieza con " + prefijo + "-.");
      const mismo = D().productos.find(x => x.sku === sku);
      if (mismo) return falla("CODIGO_DUPLICADO", "Ya hay un producto con el SKU " + sku + ": " + mismo.nombre + ".");
    }
    const nombre = String(datos.nombre || "").trim().replace(/\s+/g, " ");
    if (nombre.length < 3 || nombre.length > 80) return falla("FUERA_DE_RANGO", "El nombre va entre 3 y 80 caracteres.");
    const repetido = D().productos.find(x => x.id !== (previo ? previo.id : null) && normalizar(x.nombre) === normalizar(nombre));
    if (repetido) return falla("CODIGO_DUPLICADO", "Ya hay un producto que se llama " + repetido.nombre + " (" + repetido.sku + ").");
    const valor = aSoles(datos.valor);
    if (isNaN(valor) || valor <= 0 || valor > 100000) {
      return falla("FUERA_DE_RANGO", (venta ? "El precio de venta" : "El valor de reposición") + " va entre S/ 0.01 y S/ 100000.00, con dos decimales como máximo.");
    }

    const p = Object.assign({}, previo || {
      id: D().productos.reduce((mx, x) => Math.max(mx, x.id), 0) + 1, sku: sku, venta: venta, tipoId: tipoId,
      seccion: venta ? "Venta" : SECCION_POR_TIPO[tipoId] || tipo.nombre, stock: venta ? 0 : undefined
    }, { nombre: nombre, reposicion: valor }, venta ? { precio: valor } : {});
    if (!venta) delete p.stock;
    guardarProducto(p);
    avisar();
    return { ok: true, producto: producto(p.id), nuevo: !previo, valorAnterior: previo ? (venta ? previo.precio : previo.reposicion) : null };
  }

  /* =======================================================================
     22. SAE: sesiones, cuentas, permisos y cobros
     -----------------------------------------------------------------------
     Las operaciones de `/api/sae`. Igual que las de Logística: validan lo
     que validaría el servicio, guardan con la forma de `datos.js` y revisan
     el rol. La contraseña la pide la pantalla antes de llamarlas.

     Dos reglas atraviesan todo este apartado y no se rompen en ninguna
     función, ni siquiera en las que la pantalla no ofrece:

     1. **El SAE nunca ve, escribe ni devuelve una contraseña.** Lo único que
        manda es un enlace de un solo uso. Ni el enlace se guarda: queda su
        tipo, a quién fue, cuándo salió y cuándo vence, que es lo que la
        pantalla necesita mostrar. En la base tampoco está el token, solo su
        SHA-256.
     2. **El SAE no toca administración.** Ni crea cuentas de administrador,
        ni las modifica, ni concede los permisos que solo tiene el
        administrador. Lo revisa `sinPermisoSae()` en cada operación, no la
        pantalla: que el botón no se dibuje no protege nada.
     ======================================================================= */
  const CLAVE_USUARIOS = "utplabs_usuarios_nuevos";
  const CLAVE_PERMISOS = "utplabs_permisos";
  const CLAVE_ENLACES = "utplabs_enlaces";
  const CLAVE_SESIONES_CERRADAS = "utplabs_sesiones_cerradas";

  const INTENTOS_PARA_BLOQUEO = 5;
  const MINUTOS_BLOQUEO = 15;
  const HORAS_ACTIVACION = 72;
  const MINUTOS_RESTABLECER = 30;
  /* Sin actividad por más de esto, una sesión deja de contar como conectada.
     En el sistema real lo dice `sesion.ultima_actividad` contra el mismo
     número que usa el backend para caducar el token. */
  const MINUTOS_SESION_VIVA = 15;

  const ROLES_SAE = ["SAE", "ADMIN"];
  /* Los roles que el SAE da de alta de a uno. Los alumnos no están: entran
     con la carga del padrón, porque no hay registro libre. El administrador
     tampoco, y ese es el límite del rol. */
  const ROLES_QUE_CREA_EL_SAE = ["COORDINADOR", "ENCARGADO"];
  const PREFIJO_ROL = { COORDINADOR: "C", ENCARGADO: "E", SAE: "S", ADMIN: "A", ALUMNO: "U" };
  const ORDEN_ROL = ["COORDINADOR", "ENCARGADO", "SAE", "ADMIN", "ALUMNO", "SIN_ROL"];

  function guardarUsuario(p) { return guardarEnColeccion(CLAVE_USUARIOS, D().usuarios, p); }

  /* ---------- Estado de una cuenta ----------
     No es un campo de la tabla: sale de cuatro que sí lo son, y es lo que la
     pantalla del SAE ordena, filtra y muestra. Sin contraseña es una cuenta
     que nunca se activó; inactiva es una a la que le quitaron el rol o la
     dieron de baja, que no es lo mismo. */
  function cuentaBloqueada(p) {
    return !!(p && p.bloqueadoHasta && new Date(p.bloqueadoHasta).getTime() > Date.now());
  }
  function minutosDeBloqueo(p) {
    return cuentaBloqueada(p)
      ? Math.max(1, Math.ceil((new Date(p.bloqueadoHasta).getTime() - Date.now()) / 60000)) : 0;
  }
  function estadoCuenta(p) {
    if (!p || p.rol === "SIN_ROL") return "SIN_ROL";
    if (cuentaBloqueada(p)) return "BLOQUEADA";
    if (!p.clave) return "SIN_ACTIVAR";
    if (!p.activo) return "INACTIVA";
    if (p.rol === "ALUMNO" && !p.matriculado) return "SIN_MATRICULA";
    return "ACTIVA";
  }

  /* El rol se comprueba antes de mirar a quién se apunta, y por eso está
     partida en dos: `sinPermisoSae(u)` responde solo por el rol y se llama
     antes de buscar la cuenta; con `sobre` añade la regla de administración.

     Es el mismo criterio que el orden del login —la matrícula va después de
     la contraseña— y por el mismo motivo: si primero se responde «esa cuenta
     no existe», el que no tiene permiso ya averiguó cuáles existen. */
  function sinPermisoSae(u, sobre) {
    if (!u || ROLES_SAE.indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "Las cuentas las gestionan el SAE y la administración.");
    }
    if (sobre && sobre.rol === "ADMIN" && u.rol !== "ADMIN") {
      return falla("SIN_PERMISO", "El SAE no crea ni modifica cuentas de administrador. " +
        "Esa cuenta se gestiona desde el portal de administración.");
    }
    return null;
  }

  /* ---------- Intentos fallidos y bloqueo ----------
     Cinco seguidos bloquean quince minutos, y el mensaje del login es
     siempre el mismo —"el código o la contraseña no coinciden"— para no
     contarle a nadie qué códigos existen. Lo único que cambia al quinto es
     que ya no deja intentar, y eso sí hay que decirlo: si no, la persona
     seguiría probando contraseñas correctas creyendo que se equivoca. */
  function anotarIntentoFallido(p) {
    const n = (Number(p.intentosFallidos) || 0) + 1;
    const cambios = { intentosFallidos: n };
    if (n >= INTENTOS_PARA_BLOQUEO) {
      cambios.bloqueadoHasta = new Date(Date.now() + MINUTOS_BLOQUEO * 60000).toISOString();
    }
    guardarUsuario(Object.assign(p, cambios));
  }

  /* ---------- Sesiones ----------
     `GET /api/sae/conectados`. A las sesiones de `datos.js` se les suman las
     de verdad de este navegador: si en otra pestaña hay un portal abierto,
     el SAE lo ve aparecer al recargar su Inicio. Una sesión de la demo que
     el SAE cerró al restablecer un acceso queda anotada aparte y no vuelve
     aunque se recargue. */
  function sesionesCerradas() { return leerGuardadas(CLAVE_SESIONES_CERRADAS); }

  function sesionesAbiertas() {
    const cerradas = sesionesCerradas();
    const lista = (D().sesiones || [])
      .filter(function (s) { return !s.cerradaEn && cerradas.indexOf(s.id) === -1; })
      .map(function (s) { return Object.assign({}, s); });

    Object.keys(PORTALES).forEach(function (portal) {
      let crudo = null;
      try { crudo = sessionStorage.getItem(clave(portal)) || localStorage.getItem(clave(portal)); } catch (e) { return; }
      if (!crudo) return;
      let dato = null;
      try { dato = JSON.parse(crudo); } catch (e) { return; }
      const p = dato && usuario(dato.id);
      if (!p) return;
      const real = {
        id: "real-" + portal, usuarioId: p.id, portal: portal,
        ip: "este navegador", agente: "Abierta en esta computadora",
        iniciadaEn: new Date(Number(dato.desde) || Date.now()).toISOString(),
        ultimaActividad: new Date().toISOString(), cerradaEn: null, deEstaMaquina: true
      };
      /* La de verdad manda sobre la sembrada de la misma persona en el mismo
         portal: es la que está pasando ahora, no la del ejemplo. */
      const i = lista.findIndex(function (s) { return s.usuarioId === p.id && s.portal === portal; });
      if (i === -1) lista.push(real); else lista[i] = real;
    });

    return lista.filter(function (s) {
      return Date.now() - new Date(s.ultimaActividad).getTime() < MINUTOS_SESION_VIVA * 60000;
    });
  }

  /* El personal conectado ahora, del más antiguo al más reciente. Los
     alumnos quedan fuera: el apartado es para saber quién está trabajando,
     y así lo dice `Estructura del sistema.md`. */
  function conectados() {
    return sesionesAbiertas().filter(function (s) {
      const p = usuario(s.usuarioId);
      return p && p.rol !== "ALUMNO";
    }).sort(function (a, b) { return String(a.iniciadaEn).localeCompare(String(b.iniciadaEn)); });
  }

  /* Restablecer un acceso cierra las sesiones abiertas de esa persona, que
     es lo que pide el documento técnico. Las de esta máquina se cierran de
     verdad; las sembradas quedan anotadas como cerradas. */
  function cerrarSesionesDe(usuarioId) {
    const cerradas = sesionesCerradas();
    let n = 0;
    sesionesAbiertas().forEach(function (s) {
      if (s.usuarioId !== Number(usuarioId)) return;
      n++;
      if (s.deEstaMaquina) { try { cerrarSesion(s.portal, true); } catch (e) {} }
      else if (cerradas.indexOf(s.id) === -1) cerradas.push(s.id);
    });
    escribirGuardadas(CLAVE_SESIONES_CERRADAS, cerradas);
    return n;
  }

  /* ---------- Enlaces de un solo uso ---------- */
  function enlaces() { return (D().enlaces || []).concat(leerGuardadas(CLAVE_ENLACES)); }
  function enlacesDe(usuarioId) {
    return enlaces().filter(function (e) { return e.usuarioId === Number(usuarioId); })
      .sort(function (a, b) { return String(b.enviadoEn).localeCompare(String(a.enviadoEn)); });
  }
  function ultimoEnlace(usuarioId) { return enlacesDe(usuarioId)[0] || null; }
  function enlaceVigente(e) {
    return !!(e && !e.usadoEn && new Date(e.expiraEn).getTime() > Date.now());
  }
  function registrarEnlace(usuarioId, tipo, porId) {
    const lista = leerGuardadas(CLAVE_ENLACES);
    const minutos = tipo === "ACTIVACION" ? HORAS_ACTIVACION * 60 : MINUTOS_RESTABLECER;
    const nuevo = {
      id: enlaces().reduce(function (m, e) { return Math.max(m, Number(e.id) || 0); }, 0) + 1,
      usuarioId: Number(usuarioId), tipo: tipo, enviadoPor: porId,
      enviadoEn: new Date().toISOString(),
      expiraEn: new Date(Date.now() + minutos * 60000).toISOString(), usadoEn: null,
      /* Solo para la demo: en el sistema real el token va en el correo y en
         la base queda su SHA-256. Ver el comentario de `enlaces` en datos.js. */
      token: "demo-" + (tipo === "ACTIVACION" ? "act" : "res") + "-" +
        Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
    };
    lista.push(nuevo);
    escribirGuardadas(CLAVE_ENLACES, lista);
    /* Todos los enlaces nacen acá —la carga del padrón, la cuenta excepcional,
       restablecer, reactivar—, así que el correo con el botón sale una sola
       vez y desde un solo lugar. */
    if (M()) M().enlaceAcceso(usuario(usuarioId), nuevo);
    return nuevo;
  }

  /* ---------- Usar un enlace ----------
     Lo que pasa cuando alguien hace clic en el enlace del correo: se busca
     el token, se comprueba que siga vivo y se deja crear la contraseña.

     Las reglas salen del documento técnico y se muestran en pantalla, no
     escondidas detrás de un error: quien está creando una contraseña tiene
     que poder leer qué se le pide antes de escribirla. */
  const MIN_CLAVE = 10;
  const MAX_CLAVE = 64;
  /* Las diez mil más comunes viven en el servidor. Acá va un puñado de las
     de siempre, que es lo que alguien va a probar en una demo. */
  const CLAVES_COMUNES = ["contrasena", "contraseña", "password", "1234567890", "12345678910",
    "qwertyuiop", "administrador", "utplabs2026", "laboratorio", "universidad", "passw0rd1",
    "abcdefghij", "0123456789", "contrasena1", "password01", "iloveyou12"];

  const REGLAS_CONTRASENA = [
    "Entre " + MIN_CLAVE + " y " + MAX_CLAVE + " caracteres. Una frase con espacios sirve y es más fácil de recordar.",
    "Al menos una letra y un número.",
    "Que no sea una de las contraseñas más usadas del mundo.",
    "Que no contenga tu código ni tu nombre."
  ];

  function enlacePorToken(token) {
    const t = String(token || "").trim();
    if (!t) return null;
    return enlaces().find(function (e) { return e.token === t; }) || null;
  }

  function estadoEnlace(e) {
    if (!e) return "INEXISTENTE";
    if (e.usadoEn) return "USADO";
    if (new Date(e.expiraEn).getTime() <= Date.now()) return "VENCIDO";
    return "VIGENTE";
  }

  /* Los enlaces que todavía sirven. La pantalla de la demo los lista para
     poder entrar sin correo; en el sistema real esta función no existiría. */
  function enlacesPendientes() {
    return enlaces().filter(function (e) { return estadoEnlace(e) === "VIGENTE"; })
      .sort(function (a, b) { return String(b.enviadoEn).localeCompare(String(a.enviadoEn)); });
  }

  /* Se valida el código y cada palabra del nombre. */
  function piezasDe(p) {
    return [p.codigo].concat(String(p.nombres || "").split(/\s+/), String(p.apellidos || "").split(/\s+/))
      .filter(Boolean).map(normalizar).filter(function (s) { return s.length >= 3; });
  }

  function validarContrasena(clave, p) {
    const c = String(clave || "");
    if (c.length < MIN_CLAVE) {
      return falla("CONTRASENA_DEBIL", "La contraseña necesita al menos " + MIN_CLAVE + " caracteres. Va " + c.length + ".");
    }
    if (c.length > MAX_CLAVE) {
      return falla("CONTRASENA_DEBIL", "La contraseña no puede pasar de " + MAX_CLAVE + " caracteres.");
    }
    /* BCrypt corta a los 72 bytes: una contraseña más larga se guardaría
       recortada y la parte de más no protegería nada. */
    if (new Blob([c]).size > 72) {
      return falla("CONTRASENA_DEBIL", "La contraseña es demasiado larga para guardarse entera. Prueba con una frase más corta.");
    }
    if (!/[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/.test(c) || !/[0-9]/.test(c)) {
      return falla("CONTRASENA_DEBIL", "La contraseña necesita al menos una letra y un número.");
    }
    if (CLAVES_COMUNES.indexOf(normalizar(c)) !== -1) {
      return falla("CONTRASENA_DEBIL", "Esa contraseña está entre las más usadas del mundo: sería lo primero que alguien probaría.");
    }
    if (p) {
      const suyo = piezasDe(p);
      const plana = normalizar(c);
      for (let i = 0; i < suyo.length; i++) {
        if (plana.indexOf(suyo[i]) !== -1) {
          return falla("CONTRASENA_DEBIL", "La contraseña no puede contener tu código ni tu nombre.");
        }
      }
    }
    return { ok: true };
  }

  /* Crear la contraseña desde el enlace. Activa la cuenta si era de
     activación, marca el token como usado —de un solo uso, de verdad— y
     cierra las sesiones abiertas, como pide el documento. */
  function usarEnlace(token, clave, claveRepetida) {
    const e = enlacePorToken(token);
    const estado = estadoEnlace(e);
    if (estado === "INEXISTENTE") {
      return falla("TOKEN_VENCIDO", "Ese enlace no existe. Puede que esté cortado a la mitad: cópialo entero desde el correo.");
    }
    if (estado === "USADO") {
      return falla("TOKEN_VENCIDO", "Ese enlace ya se usó. Los enlaces son de un solo uso; pide otro desde «No puedo entrar a mi cuenta».");
    }
    if (estado === "VENCIDO") {
      return falla("TOKEN_VENCIDO", e.tipo === "ACTIVACION"
        ? "El enlace de activación venció: dura " + HORAS_ACTIVACION + " horas. Pide otro al SAE."
        : "El enlace venció: dura " + MINUTOS_RESTABLECER + " minutos. Pide otro desde «No puedo entrar a mi cuenta».");
    }
    const p = usuario(e.usuarioId);
    if (!p) return falla("REFERENCIA_REQUERIDA", "La cuenta de ese enlace ya no existe.");

    if (String(clave) !== String(claveRepetida)) {
      return falla("CONTRASENA_DEBIL", "Las dos contraseñas no coinciden.");
    }
    const v = validarContrasena(clave, p);
    if (!v.ok) return v;

    guardarUsuario(Object.assign(p, {
      clave: String(clave), activo: true, intentosFallidos: 0, bloqueadoHasta: null,
      claveCambiadaEn: new Date().toISOString()
    }));

    const lista = leerGuardadas(CLAVE_ENLACES);
    const i = lista.findIndex(function (x) { return x.token === e.token; });
    const usado = Object.assign({}, e, { usadoEn: new Date().toISOString() });
    if (i === -1) lista.push(usado); else lista[i] = usado;
    escribirGuardadas(CLAVE_ENLACES, lista);

    const cerradas = cerrarSesionesDe(p.id);
    registrar({
      portal: "alumno", tipo: "CAMBIO",
      evento: e.tipo === "ACTIVACION" ? "CUENTA_ACTIVADA" : "CONTRASENA_CAMBIADA",
      actorId: p.id, recurso: "usuario/" + p.id,
      detalle: e.tipo === "ACTIVACION"
        ? "La cuenta se activó desde el enlace y quedó con contraseña."
        : "Contraseña cambiada desde el enlace de restablecimiento." +
          (cerradas ? " Se cerraron " + cerradas + " sesiones abiertas." : "")
    });
    if (M()) M().cuentaActivada(p, e.tipo, cerradas);
    avisar();
    return { ok: true, usuario: p, tipo: e.tipo, sesionesCerradas: cerradas };
  }

  /* ---------- Cuentas ---------- */
  /* GET /api/sae/cuentas?rol= */
  function cuentas(filtro) {
    filtro = filtro || {};
    const q = normalizar(filtro.q || "").trim();
    return D().usuarios.filter(function (p) {
      if (filtro.rol && p.rol !== filtro.rol) return false;
      if (filtro.estado && estadoCuenta(p) !== filtro.estado) return false;
      if (q && normalizar(p.codigo + " " + p.nombres + " " + p.apellidos + " " + (p.correo || "")).indexOf(q) === -1) return false;
      return true;
    }).sort(function (a, b) {
      return (ORDEN_ROL.indexOf(a.rol) - ORDEN_ROL.indexOf(b.rol)) || a.codigo.localeCompare(b.codigo);
    });
  }

  /* El código lo da el sistema, correlativo por rol: C0002, E0004… Se mira
     también el prefijo y no solo el rol, para que el código de alguien a
     quien le quitaron el rol no se le dé a otra persona. */
  function siguienteCodigoDeRol(rol) {
    const pre = PREFIJO_ROL[rol] || "U";
    const max = D().usuarios.filter(function (p) {
      return p.rol === rol || String(p.codigo).charAt(0).toUpperCase() === pre;
    }).reduce(function (m, p) {
      return Math.max(m, Number(String(p.codigo).replace(/\D/g, "")) || 0);
    }, 0);
    return pre + String(max + 1).padStart(4, "0");
  }

  function nuevoUsuarioId() {
    return D().usuarios.reduce(function (m, p) { return Math.max(m, Number(p.id) || 0); }, 0) + 1;
  }

  /* POST /api/sae/cuentas — coordinación y encargados. La cuenta nace sin
     contraseña y con su enlace de activación: el SAE no elige ninguna. */
  function crearCuenta(datos, u) {
    const no = sinPermisoSae(u);
    if (no) return no;
    datos = datos || {};
    const rol = String(datos.rol || "");
    if (ROLES_QUE_CREA_EL_SAE.indexOf(rol) === -1) {
      if (rol === "ADMIN") return falla("SIN_PERMISO", "Las cuentas de administrador se crean desde el portal de administración.");
      if (rol === "ALUMNO") return falla("SIN_PERMISO", "Los alumnos no se dan de alta de a uno: entran con la carga del padrón del ciclo.");
      return falla("MOTIVO_REQUERIDO", "Elige si la cuenta es de coordinación o de encargado.");
    }
    const nombres = String(datos.nombres || "").trim();
    const apellidos = String(datos.apellidos || "").trim();
    if (nombres.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe el nombre de la persona.");
    if (apellidos.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe los apellidos de la persona.");
    const correo = String(datos.correo || "").trim().toLowerCase();
    if (!/^[a-z0-9._-]+@personal\.example\.org$/.test(correo)) {
      return falla("DATO_INVALIDO", "El correo del personal es institucional y termina en @personal.example.org.");
    }
    if (D().usuarios.some(function (p) { return (p.correo || "").toLowerCase() === correo; })) {
      return falla("CODIGO_DUPLICADO", "Ya hay una cuenta con el correo " + correo + ".");
    }

    const nuevo = {
      id: nuevoUsuarioId(), codigo: siguienteCodigoDeRol(rol), clave: null,
      nombres: nombres, apellidos: apellidos, correo: correo, rol: rol, activo: false,
      intentosFallidos: 0, bloqueadoHasta: null, claveCambiadaEn: null,
      creadoEn: new Date().toISOString(), creadoPor: u.id
    };
    guardarUsuario(nuevo);
    const enlace = registrarEnlace(nuevo.id, "ACTIVACION", u.id);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ENLACE_ACTIVACION", nuevo.id, null);
    avisar();
    return { ok: true, usuario: nuevo, enlace: enlace };
  }

  /* POST /api/sae/cuentas/importacion — la carga del padrón del ciclo, que
     es la única vía de alta de alumnos.

     Se puede correr las veces que haga falta: la segunda vez no crea nada y
     el resultado lo dice. Eso es a propósito —un botón que no se puede
     apretar dos veces sin miedo no sirve— y es lo que la pantalla muestra. */
  function importarAlumnos(u) {
    const no = sinPermisoSae(u);
    if (no) return no;
    const padron = D().padron || [];
    if (!padron.length) return falla("REFERENCIA_REQUERIDA", "El padrón del ciclo todavía no está publicado.");

    const detalle = [];
    padron.forEach(function (fila) {
      const matriculado = fila.estado === "MATRICULADO";
      const quien = fila.nombres + " " + fila.apellidos;
      const ya = D().usuarios.find(function (p) {
        return String(p.codigo).toUpperCase() === String(fila.codigo).toUpperCase();
      });

      if (!ya) {
        const nuevo = {
          id: nuevoUsuarioId(), codigo: fila.codigo, clave: null,
          nombres: fila.nombres, apellidos: fila.apellidos,
          correo: String(fila.codigo).toLowerCase() + "@alumno.example.org",
          rol: "ALUMNO", activo: false, matriculado: matriculado,
          intentosFallidos: 0, bloqueadoHasta: null, claveCambiadaEn: null,
          creadoEn: new Date().toISOString(), creadoPor: u.id
        };
        guardarUsuario(nuevo);
        registrarEnlace(nuevo.id, "ACTIVACION", u.id);
        if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ENLACE_ACTIVACION", nuevo.id, null);
        detalle.push({ codigo: fila.codigo, nombre: quien, resultado: "NUEVA" });
        return;
      }
      /* Un código del padrón que en UTPLabs es de otra cosa no se pisa: se
         deja anotado para que alguien lo mire. */
      if (ya.rol !== "ALUMNO") {
        detalle.push({ codigo: fila.codigo, nombre: quien, resultado: "CONFLICTO" });
        return;
      }
      if (!!ya.matriculado !== matriculado) {
        guardarUsuario(Object.assign(ya, { matriculado: matriculado }));
        detalle.push({ codigo: fila.codigo, nombre: quien, resultado: matriculado ? "REMATRICULADO" : "RETIRADO" });
        return;
      }
      detalle.push({ codigo: fila.codigo, nombre: quien, resultado: matriculado ? "SIN_CAMBIOS" : "RETIRADO" });
    });

    function cuantos(t) { return detalle.filter(function (x) { return x.resultado === t; }).length; }
    avisar();
    return {
      ok: true, ciclo: D().ciclo.codigo, detalle: detalle,
      resumen: {
        total: padron.length, nuevas: cuantos("NUEVA"), sinCambios: cuantos("SIN_CAMBIOS"),
        rematriculados: cuantos("REMATRICULADO"), retirados: cuantos("RETIRADO"), conflictos: cuantos("CONFLICTO")
      }
    };
  }

  /* POST /api/sae/cuentas/{id}/restablecer — el enlace, nunca la contraseña.
     Si la cuenta todavía no se activó, lo que corresponde es otro enlace de
     activación, que dura 72 horas; si ya tenía contraseña, uno de
     restablecimiento, que dura 30 minutos y cierra sus sesiones abiertas. */
  function restablecerAcceso(id, u) {
    const rol = sinPermisoSae(u);
    if (rol) return rol;
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    const no = sinPermisoSae(u, p);
    if (no) return no;
    if (p.rol === "SIN_ROL") {
      return falla("SIN_PERMISO", nombre(p.id) + " no tiene rol: la cuenta no entra a ningún portal y no hay acceso que restablecer.");
    }
    const tipo = p.clave ? "RESTABLECER" : "ACTIVACION";
    const enlace = registrarEnlace(p.id, tipo, u.id);
    const cerradas = tipo === "RESTABLECER" ? cerrarSesionesDe(p.id) : 0;
    /* Quien pide un acceso nuevo no puede quedarse bloqueado por los
       intentos que lo trajeron hasta acá. */
    if (cuentaBloqueada(p)) guardarUsuario(Object.assign(p, { bloqueadoHasta: null, intentosFallidos: 0 }));
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ENLACE_ACTIVACION", p.id, null);
    notificar(p.id,
      tipo === "ACTIVACION" ? "Enlace de activación enviado" : "Enlace para crear una contraseña nueva",
      "El SAE te mandó a " + p.correo + " un enlace de un solo uso para que crees tu contraseña. " +
      (tipo === "ACTIVACION" ? "Vence en 72 horas." : "Vence en 30 minutos.") +
      " Nadie del SAE ve ni escribe tu contraseña.");
    avisar();
    return { ok: true, tipo: tipo, enlace: enlace, correo: p.correo, sesionesCerradas: cerradas };
  }

  /* POST /api/sae/cuentas/{id}/desbloqueo */
  function desbloquearCuenta(id, u) {
    const rol = sinPermisoSae(u);
    if (rol) return rol;
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    const no = sinPermisoSae(u, p);
    if (no) return no;
    if (!cuentaBloqueada(p)) {
      return falla("SIN_PERMISO", "La cuenta de " + nombre(p.id) + " no está bloqueada.");
    }
    guardarUsuario(Object.assign(p, { bloqueadoHasta: null, intentosFallidos: 0 }));
    notificar(p.id, "Cuenta desbloqueada",
      "El SAE desbloqueó tu cuenta. Ya puedes volver a entrar con tu contraseña de siempre. " +
      "Si no la recuerdas, pide el enlace para crear una nueva.");
    if (M()) M().cuentaDesbloqueada(p);
    avisar();
    return { ok: true, usuario: p };
  }

  /* DELETE /api/sae/cuentas/{id}/rol — la cuenta queda sin rol y no entra a
     ningún portal. No se borra: sus reservas, sus movimientos y sus mensajes
     siguen firmados con su nombre, y borrarla dejaría huecos en el historial.

     No se le quita el rol a quien todavía tiene trabajo encima. Un encargado
     con aulas asignadas dejaría esas reservas sin quien las atienda, y la
     última coordinación activa dejaría las solicitudes sin quien las
     apruebe. */
  function quitarRol(id, datos, u) {
    const rol = sinPermisoSae(u);
    if (rol) return rol;
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    const no = sinPermisoSae(u, p);
    if (no) return no;
    if (p.id === u.id) return falla("SIN_PERMISO", "No puedes quitarte el rol a ti mismo.");
    if (p.rol === "SIN_ROL") return falla("SIN_PERMISO", nombre(p.id) + " ya está sin rol.");
    if (p.rol === "ALUMNO") {
      return falla("SIN_PERMISO", "A un alumno no se le quita el rol: lo que cambia es su matrícula, " +
        "y eso lo trae la carga del padrón del ciclo.");
    }
    const otrosDelRol = D().usuarios.filter(function (x) {
      return x.rol === p.rol && x.activo && x.id !== p.id;
    }).length;
    if (p.rol === "SAE" && !otrosDelRol) {
      return falla("ROL_EN_USO", "Es la única cuenta del SAE activa. Sin ella, los alumnos se quedan sin a quién pedirle acceso.");
    }
    if (p.rol === "COORDINADOR" && !otrosDelRol) {
      return falla("ROL_EN_USO", "Es la única coordinación activa. Sin ella, las solicitudes se quedan sin quien las apruebe.");
    }
    if (p.rol === "ENCARGADO") {
      const asignadas = reservas().filter(function (r) {
        return r.encargadoId === p.id && OCUPAN_ENCARGADO.indexOf(r.estado) !== -1 && d(r.fin).getTime() > Date.now();
      });
      if (asignadas.length) {
        return falla("ROL_EN_USO", nombre(p.id) + " todavía tiene " + asignadas.length +
          (asignadas.length === 1 ? " aula asignada" : " aulas asignadas") + " (" +
          asignadas.map(function (r) { return r.codigo; }).join(", ") +
          "). Reasígnalas desde coordinación antes de quitarle el rol.");
      }
    }
    const motivo = String((datos && datos.motivo) || "").trim();
    if (!motivo) return falla("COMENTARIO_OBLIGATORIO", "Escribe por qué se le quita el rol: queda anotado en la cuenta.");

    const antes = p.rol;
    guardarUsuario(Object.assign(p, {
      rol: "SIN_ROL", activo: false, rolAnterior: antes,
      rolQuitado: { en: new Date().toISOString(), por: u.id, motivo: motivo }
    }));
    const cerradas = cerrarSesionesDe(p.id);
    avisar();
    return { ok: true, usuario: p, rolAnterior: antes, sesionesCerradas: cerradas };
  }

  /* ---------- Permisos ----------
     Los efectivos son los del rol más lo que `usuario_permiso` le haya
     concedido o quitado a esa persona. */
  function permisosDelRol(rol) { return (D().rolPermiso && D().rolPermiso[rol]) || []; }
  function ajustesDe(usuarioId) { return leerObjeto(CLAVE_PERMISOS)[usuarioId] || {}; }

  function permisosDe(p) {
    if (!p) return [];
    const base = permisosDelRol(p.rol);
    const ajustes = ajustesDe(p.id);
    return (D().permisos || []).filter(function (x) {
      return ajustes[x.codigo] === undefined ? base.indexOf(x.codigo) !== -1 : ajustes[x.codigo] === true;
    }).map(function (x) { return x.codigo; });
  }
  function tienePermiso(p, codigo) { return permisosDe(p).indexOf(codigo) !== -1; }

  /* PUT /api/sae/cuentas/{id}/permisos — pide contraseña, y la pantalla ya
     la pidió. Solo se guarda lo que se aparta del rol: si un permiso vuelve
     a coincidir con el de su rol, el ajuste se borra, para que un cambio de
     rol posterior siga mandando. */
  function guardarPermisos(id, cambios, u) {
    const rol = sinPermisoSae(u);
    if (rol) return rol;
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    const no = sinPermisoSae(u, p);
    if (no) return no;
    if (p.rol === "SIN_ROL") return falla("SIN_PERMISO", "Una cuenta sin rol no tiene permisos que configurar.");

    const catalogo = D().permisos || [];
    const base = permisosDelRol(p.rol);
    const previos = permisosDe(p);
    const ajustes = Object.assign({}, ajustesDe(p.id));
    const codigos = Object.keys(cambios || {});

    for (let i = 0; i < codigos.length; i++) {
      const codigo = codigos[i];
      const def = catalogo.find(function (x) { return x.codigo === codigo; });
      if (!def) return falla("REFERENCIA_REQUERIDA", "El permiso " + codigo + " no existe.");
      if (def.soloAdmin && u.rol !== "ADMIN") {
        return falla("SIN_PERMISO", "«" + def.descripcion + "» es un permiso de administración: solo el administrador lo concede.");
      }
      const quiere = cambios[codigo] === true;
      if ((base.indexOf(codigo) !== -1) === quiere) delete ajustes[codigo];
      else ajustes[codigo] = quiere;
    }

    const todo = leerObjeto(CLAVE_PERMISOS);
    if (Object.keys(ajustes).length) todo[p.id] = ajustes; else delete todo[p.id];
    escribirObjeto(CLAVE_PERMISOS, todo);

    const ahora = permisosDe(p);
    avisar();
    return {
      ok: true, usuario: p,
      concedidos: ahora.filter(function (c) { return previos.indexOf(c) === -1; }),
      quitados: previos.filter(function (c) { return ahora.indexOf(c) === -1; })
    };
  }

  /* ---------- Cobros por daño ----------
     El reporte llega de coordinación en ENVIADO_SAE. El SAE le abre el hilo
     al alumno y eso lo deja NOTIFICADO; cuando la universidad confirma el
     pago —o el SAE lo exonera—, pasa a PAGADO o EXONERADO y el hilo queda de
     solo lectura. El alumno nunca paga por el chat: paga en caja. */
  function hiloDeReporte(reporteId) {
    return C().hilosDeCanal("SAE_ALUMNO_COBRO").find(function (h) {
      return h.referencia && h.referencia.tipo === "REPORTE_DANO" && Number(h.referencia.id) === Number(reporteId);
    }) || null;
  }

  /* El primer mensaje del hilo de cobro. Lleva todo lo que el alumno
     necesita para entender el monto sin tener que preguntar, y dice dónde se
     paga y cómo se reclama. */
  function textoCobro(rep) {
    const r = reserva(rep.reservaId);
    const lab = r ? laboratorio(r.laboratorioId) : null;
    const lineas = [
      "Por la reserva " + (r ? r.codigo : "—") + (lab ? " del aula " + lab.aula : "") +
        (r ? ", " + fechaLarga(r.inicio) + " de " + hh(r.inicio) + " a " + hh(r.fin) : "") + " se registró un daño:",
      ""
    ];
    rep.detalle.forEach(function (x) {
      const m = material(x.materialId), p = m ? producto(m.productoId) : null;
      lineas.push("• " + (p ? p.nombre : "Material") + (m ? " (" + m.codigo + ")" : "") + ", " +
        TIPO_DANO[x.tipo] + ": " + soles(x.monto) + ".");
    });
    lineas.push("");
    lineas.push("Monto total a pagar: " + soles(rep.total) + ".");
    lineas.push(rep.evidencias
      ? (rep.evidencias === 1 ? "Va la foto de evidencia del reporte." : "Van las " + rep.evidencias + " fotos de evidencia del reporte.")
      : "El reporte llegó sin fotos de evidencia.");
    lineas.push("");
    lineas.push("El pago se hace en caja de la universidad, nunca por este chat. " +
      "Si no estás de acuerdo con el monto, respóndeme por acá con tu explicación o con una foto.");
    return lineas.join("\n");
  }

  /* POST /api/sae/reportes-dano/{id}/notificacion */
  function notificarCobro(reporteId, texto, u) {
    if (!u || ROLES_SAE.indexOf(u.rol) === -1) return falla("SIN_PERMISO", "El cobro se lo notifica el SAE al alumno.");
    const rep = reporteDano(reporteId);
    if (!rep) return falla("REFERENCIA_REQUERIDA", "Ese reporte no existe.");
    if (rep.estado !== "ENVIADO_SAE") {
      return falla("SIN_PERMISO", "El reporte N.º " + rep.id + " ya figura como " +
        ESTADOS[rep.estado].texto.toLowerCase() + ": el hilo con el alumno ya está abierto.");
    }
    const alumno = usuario(rep.alumnoId);
    if (!alumno) return falla("DESTINATARIO_NO_RESUELTO", "El alumno responsable del reporte ya no tiene cuenta.");

    const cuerpo = String(texto || "").trim() || textoCobro(rep);
    const abierto = C().abrirCobro(u, alumno.id, rep.id, cuerpo);
    if (!abierto.ok) return abierto;

    /* Acá empieza a correr el plazo de descargo, y no antes: hasta este
       momento el alumno no sabía nada del reporte. La fecha de vencimiento
       se guarda calculada y no se recalcula después, para que cambiar la
       configuración no le mueva el plazo a un expediente ya abierto. */
    const ahoraIso = new Date().toISOString();
    guardarReporteDano(Object.assign({}, rep, {
      estado: "NOTIFICADO", notificadoEn: ahoraIso, notificadoPor: u.id,
      plazoVence: new Date(Date.now() + PLAZO_DESCARGO_DIAS * DIA_MS).toISOString()
    }));
    /* Y desde acá el alumno tiene una deuda. Nace sin bloquear el acceso:
       quien decide si le cierra el laboratorio es coordinación. */
    sincronizarDeudas();
    marcarHiloVisto(abierto.hilo, u.id);
    const r = reserva(rep.reservaId);
    notificar(alumno.id, "Monto por daño a pagar",
      "El SAE te notificó " + soles(rep.total) + (r ? " por el daño registrado en " + r.codigo : "") +
      ". El detalle está en Mensajes.");
    /* Con el reporte ya guardado: el correo lleva el plazo de descargo. */
    if (M()) M().cobroDano(reporteDano(rep.id));
    avisar();
    return { ok: true, reporte: reporteDano(rep.id), hilo: abierto.hilo };
  }

  /* PATCH /api/sae/reportes-dano/{id} — PAGADO o EXONERADO.
     No se cierra un cobro que nunca se notificó: el alumno tiene que haber
     podido responder. Los dos piden comentario, y por distinto motivo: el
     pago necesita con qué comprobante de caja se confirma, y la exoneración
     necesita por qué se perdona un monto que ya se avisó. */
  function cerrarCobro(reporteId, datos, u) {
    if (!u || ROLES_SAE.indexOf(u.rol) === -1) return falla("SIN_PERMISO", "El cobro lo cierra el SAE.");
    const rep = reporteDano(reporteId);
    if (!rep) return falla("REFERENCIA_REQUERIDA", "Ese reporte no existe.");
    if (rep.estado === "PAGADO" || rep.estado === "EXONERADO") {
      return falla("HILO_CERRADO", "El reporte N.º " + rep.id + " ya figura como " + ESTADOS[rep.estado].texto.toLowerCase() + ".");
    }
    if (rep.estado !== "NOTIFICADO") {
      return falla("SIN_PERMISO", "Primero hay que notificarle el monto al alumno: no se cierra un cobro que nunca se avisó.");
    }
    const estadoNuevo = (datos && datos.estado) === "EXONERADO" ? "EXONERADO" : "PAGADO";
    if (estadoNuevo === "PAGADO" && METODOS_PAGO.indexOf(datos && datos.metodo) === -1) {
      return falla("DATO_INVALIDO", "Elige con qué pagó en caja: " + METODOS_PAGO.join(", ") + ".");
    }
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) {
      return falla("COMENTARIO_OBLIGATORIO", estadoNuevo === "PAGADO"
        ? "Escribe con qué comprobante de caja se confirma el pago: queda en el reporte y en el hilo."
        : "Exonerar un cobro pide el motivo por escrito: queda en el reporte y en el hilo.");
    }

    guardarReporteDano(Object.assign({}, rep, {
      estado: estadoNuevo, cerradoEn: new Date().toISOString(), cerradoPor: u.id, cierreComentario: comentario,
      metodoPago: estadoNuevo === "PAGADO" ? datos.metodo : null
    }));

    /* El hilo, antes que la deuda, y en este orden: primero el aviso y recién
       después el cierre.

       `mensajeAutomatico()` escribe en la conversación **abierta** del canal,
       así que sobre un hilo ya cerrado no tendría dónde dejar el aviso. Y
       `sincronizarDeudas()` va después porque su pasa de reparación también
       cierra los hilos de los reportes cerrados: si corriera antes, cerraría
       este y el alumno se quedaría sin leer por qué. */
    const h = hiloDeReporte(rep.id);
    const aviso = estadoNuevo === "PAGADO"
      ? "Pago confirmado por " + soles(rep.total) + ". «" + comentario + "» El hilo queda de solo lectura."
      : "Cobro exonerado: no hay monto que pagar. Motivo: «" + comentario + "» El hilo queda de solo lectura.";
    if (h) {
      C().mensajeAutomatico("SAE_ALUMNO_COBRO", aviso, { tipo: "REPORTE_DANO", id: rep.id }, h.participantes);
      /* El aviso lo provocó el SAE: no tiene por qué contarle como sin leer. */
      marcarHiloVisto(h, u.id);
      /* Pagado es un trámite que terminó como debía; exonerado es un cobro que
         no procedió, y así se lee el resultado en el hilo. */
      C().cerrarPorReferencia(h.id, estadoNuevo === "PAGADO" ? "RESUELTO" : "NO_PROCEDE");
    }
    /* La deuda del reporte se cierra con él: si el cobro quedó pagado y la
       deuda siguiera pendiente, el alumno seguiría sin poder reservar por
       algo que ya pagó. */
    sincronizarDeudas();
    notificar(rep.alumnoId, estadoNuevo === "PAGADO" ? "Cobro por daño pagado" : "Cobro por daño exonerado", aviso);
    if (M()) M().cobroCerrado(rep, estadoNuevo, comentario);
    avisar();
    return { ok: true, reporte: reporteDano(rep.id), hilo: h };
  }

  /* =======================================================================
     23. Administración: salud, incidencias, roles, IA y bitácora
     -----------------------------------------------------------------------
     Las operaciones de `/api/admin`. El administrador tiene los permisos de
     todos los demás roles y algunos propios, pero solo dentro de la web: lo
     que pide tocar código o servidor se escala al administrador de
     infraestructura, que no es un rol de este sistema.

     Dos cosas que este apartado hace a propósito:

     1. **El diagrama de estado no inventa.** Los nodos que se pueden deducir
        de algo real se deducen: el correo sale de la cola del bot, el
        servicio de IA sale de si el chatbot está encendido, y los portales
        salen de la tarea SALUD_PORTALES —si el bot está pausado, esa tarea
        no corre y el diagrama dice que no lo sabe, en vez de pintar verde.
     2. **Leer una conversación ajena deja rastro.** `conversacionesTodas()`
        no registra nada; `registrarLecturaAjena()` sí, y la pantalla la
        llama al abrir cada hilo que no es suyo. Es el único poder del
        administrador que no se le puede quitar, así que queda anotado.
     ======================================================================= */
  const CLAVE_BITACORA = "utplabs_bitacora";
  const CLAVE_IA = "utplabs_ia";
  const CLAVE_ROL_PERMISO = "utplabs_rol_permiso";
  const CLAVE_INCIDENCIAS = "utplabs_incidencias";
  const CLAVE_IA_USO = "utplabs_ia_uso";

  const MAX_BITACORA = 300;
  const TEMPERATURA_MAX = 2;
  /* Los que acepta el servicio del servidor; si se pide otro, usa el suyo
     por defecto. gemini-3.6-flash es el estable (1 a 2 s); los alias -latest
     apuntan al más nuevo, que puede estar saturado. Si el elegido no
     contesta, el servidor pasa solo al siguiente (ver ia.py, CASCADA). */
  const MODELOS_IA = ["gemini-3.6-flash", "gemini-flash-lite-latest", "gemini-flash-latest"];

  function sinPermisoAdmin(u) {
    return !u || u.rol !== "ADMIN"
      ? falla("SIN_PERMISO", "Este apartado es del administrador web.") : null;
  }

  /* ---------- Bitácora del sistema ----------
     La colección `bitacora` de Mongo. Las de `datos.js` son la historia
     previa; las de la demo se suman y se leen juntas, como los movimientos
     de Logística. Es un registro: nada se edita ni se borra, solo se recorta
     por el tope cuando se pasa de largo. */
  function registros(filtro) {
    filtro = filtro || {};
    const q = normalizar(filtro.q || "").trim();
    return (D().bitacora || []).concat(leerGuardadas(CLAVE_BITACORA))
      .filter(function (b) {
        if (filtro.portal && b.portal !== filtro.portal) return false;
        if (filtro.tipo && b.tipo !== filtro.tipo) return false;
        if (filtro.nivel && b.nivel !== filtro.nivel) return false;
        if (filtro.usuarioId && Number(b.actorId) !== Number(filtro.usuarioId)) return false;
        if (filtro.rol) {
          const p = b.actorId ? usuario(b.actorId) : null;
          if (filtro.rol === "SISTEMA") { if (b.actorId) return false; }
          else if (!p || p.rol !== filtro.rol) return false;
        }
        if (filtro.desdeTs && String(b.ts) <= String(filtro.desdeTs)) return false;
        if (q) {
          const p = b.actorId ? usuario(b.actorId) : null;
          const texto = normalizar((b.evento || "") + " " + (b.detalle || "") + " " + (b.recurso || "") +
            " " + (p ? p.codigo + " " + p.nombres + " " + p.apellidos : "sistema"));
          if (texto.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });
  }

  /* registrar({ portal, tipo, evento, actorId, recurso, detalle, nivel })
     La llaman las operaciones que cambian algo y el login. No lanza nunca:
     que la bitácora falle no puede tumbar la operación que la generó. */
  function registrar(entrada) {
    try {
      const lista = leerGuardadas(CLAVE_BITACORA);
      lista.push({
        id: (D().bitacora || []).concat(lista).reduce(function (m, b) { return Math.max(m, Number(b.id) || 0); }, 0) + 1,
        ts: new Date().toISOString(),
        portal: entrada.portal || null,
        tipo: entrada.tipo || "CAMBIO",
        evento: entrada.evento || "CAMBIO",
        actorId: entrada.actorId === undefined ? null : entrada.actorId,
        ip: entrada.ip || "este navegador",
        recurso: entrada.recurso || null,
        detalle: String(entrada.detalle || ""),
        nivel: entrada.nivel || "INFO"
      });
      if (lista.length > MAX_BITACORA) lista.splice(0, lista.length - MAX_BITACORA);
      escribirGuardadas(CLAVE_BITACORA, lista);
      avisar();
    } catch (e) { /* la bitácora nunca tumba la operación que la generó */ }
  }

  /* ---------- Salud del sistema ----------
     `GET /api/admin/estado`. Tres capas: los portales, el backend y las
     bases y servicios de los que depende. */
  const ESTADO_NODO = {
    OPERATIVO:  { texto: "Operativo",   clase: "nodo-ok" },
    DEGRADADO:  { texto: "Degradado",   clase: "nodo-tibio" },
    CAIDO:      { texto: "Caído",       clase: "nodo-mal" },
    APAGADO:    { texto: "Apagado",     clase: "nodo-frio" },
    SIN_DATOS:  { texto: "Sin reporte", clase: "nodo-frio" }
  };

  function estadoDelBot() {
    try { return window.UTPLabsBot.estado(); } catch (e) { return null; }
  }

  /* Los envíos que el bot no pudo entregar. Es lo que decide el nodo del
     correo: si hay algo en cuarentena o fallido, el correo no está bien por
     más que el servidor conteste. */
  function enviosConProblema() {
    const e = estadoDelBot();
    if (!e) return [];
    return (e.cola || []).filter(function (x) { return x.estado === "CUARENTENA" || x.estado === "FALLIDO"; });
  }

  function saludDelSistema() {
    const bot = estadoDelBot();
    /* Los portales los reporta la tarea SALUD_PORTALES cada 30 segundos. Con
       el bot pausado esa tarea no corre, así que no hay reporte: decirlo es
       más honesto que pintarlos verdes por inercia. */
    const tareaSalud = bot ? (bot.tareas || []).find(function (t) { return t.codigo === "SALUD_PORTALES"; }) : null;
    const hayReporte = !!(bot && bot.activo && tareaSalud && tareaSalud.activa);

    const portales = Object.keys(PORTALES).map(function (p) {
      return {
        codigo: p, nombre: PORTALES[p].nombre, detalle: PORTALES[p].sub,
        estado: hayReporte ? "OPERATIVO" : "SIN_DATOS",
        nota: hayReporte ? null : "La tarea SALUD_PORTALES no está corriendo."
      };
    });

    const backend = (D().servicios || []).filter(function (s) { return s.capa === "BACKEND"; })
      .map(function (s) {
        return { codigo: s.codigo, nombre: s.nombre, detalle: s.detalle, estado: s.estado,
          nota: s.latencia ? s.latencia + " ms de respuesta" : null };
      });

    const datos = (D().servicios || []).filter(function (s) { return s.capa === "DATOS"; })
      .map(function (s) {
        return { codigo: s.codigo, nombre: s.nombre, detalle: s.detalle, estado: s.estado,
          nota: s.latencia ? s.latencia + " ms de respuesta" : null };
      });

    const fallidos = enviosConProblema();
    /* Lo que dice el servicio de correo del servidor (comun/correo.js): si
       tiene la contraseña SMTP y a cuántos alumnos les escribe de verdad. */
    const real = M() ? M().estado() : null;
    const conServicio = !!(real && real.ok);
    datos.push({
      codigo: "CORREO", nombre: "Correo saliente", detalle: "notificaciones@notificaciones.example.org · simulación local",
      estado: fallidos.length ? "DEGRADADO" : conServicio && !real.activo ? "APAGADO" : "OPERATIVO",
      nota: fallidos.length
        ? fallidos.length + (fallidos.length === 1 ? " envío sin entregar" : " envíos sin entregar") + " en la cola del bot"
        : !conServicio ? "Sin envíos trabados"
          : real.pausado ? "Envíos en pausa"
            : !real.activo ? "Sin contraseña SMTP"
              : real.destinatarios.length + " alumnos con correo real"
    });

    const ia = configIA();
    datos.push({
      codigo: "IA", nombre: "Servicio de IA", detalle: ia.modelo + " · la clave vive en el servidor",
      estado: ia.activo ? "OPERATIVO" : "APAGADO",
      nota: ia.activo ? "Chatbot encendido, versión " + ia.version : "El chatbot está apagado desde este portal."
    });

    return [
      { codigo: "PORTALES", titulo: "Portales", nota: "lo que ve la gente", nodos: portales },
      { codigo: "BACKEND", titulo: "Backend", nota: "la API que atiende a los ocho", nodos: backend },
      { codigo: "DATOS", titulo: "Datos y servicios", nota: "de lo que depende el backend", nodos: datos }
    ];
  }

  /* ---------- Incidencias de falla del sistema ----------
     Las que reportan los usuarios. Las de `datos.js` son las de antes; las
     que abre un alumno por el canal «Falla del sistema» se materializan acá
     la primera vez que alguien las mira, para que la bandeja y la mensajería
     no cuenten cosas distintas. */
  function guardarIncidencia(inc) {
    return guardarEnColeccion(CLAVE_INCIDENCIAS, D().incidencias, inc);
  }

  function incidencias() {
    const lista = D().incidencias || [];
    /* Un hilo de falla abierto por un alumno es una incidencia: si todavía
       no la tiene, se crea ahora con el texto del primer mensaje. */
    C().hilosDeCanal("ALUMNO_ADMIN_FALLA").forEach(function (h) {
      const ya = lista.find(function (x) { return x.hiloId === h.id; });
      const primero = h.mensajes.find(function (m) { return m.emisor !== "SISTEMA"; });
      const estadoPorHilo = h.estado === "CERRADA" ? "RESUELTA" : "ABIERTA";
      if (ya) {
        /* Cerrar el hilo cierra la incidencia, salvo que alguien ya la haya
           movido a mano. */
        if (h.estado === "CERRADA" && ya.estado !== "RESUELTA" && !ya.tocadaAMano) {
          guardarIncidencia(Object.assign({}, ya, { estado: "RESUELTA" }));
        }
        return;
      }
      guardarIncidencia({
        id: lista.reduce(function (m, x) { return Math.max(m, Number(x.id) || 0); }, 100) + 1,
        tipo: "FALLA_SISTEMA", destino: "ADMIN", hiloId: h.id,
        reservaId: h.referencia && h.referencia.tipo === "RESERVA" ? h.referencia.id : null,
        materialId: null, reportadaPor: h.abiertaPor,
        descripcion: primero ? primero.texto : "Falla reportada desde el portal del alumno.",
        estado: estadoPorHilo, ts: h.abiertaEn
      });
    });
    return (D().incidencias || []).filter(function (x) { return x.tipo === "FALLA_SISTEMA"; })
      .sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
  }

  const ORDEN_INCIDENCIA = { ABIERTA: 0, EN_ATENCION: 1, RESUELTA: 2 };

  /* Cambiar el estado de una incidencia, y de paso escalarla a
     infraestructura, que no es un estado: es una nota de que el arreglo se
     fue fuera de la web. El comentario es obligatorio en los dos casos. */
  function atenderIncidencia(id, datos, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    const inc = (D().incidencias || []).find(function (x) { return x.id === Number(id); });
    if (!inc) return falla("REFERENCIA_REQUERIDA", "Esa incidencia no existe.");

    const estadoNuevo = datos && datos.estado;
    if (ORDEN_INCIDENCIA[estadoNuevo] === undefined) {
      return falla("MOTIVO_REQUERIDO", "Elige si queda en atención o resuelta.");
    }
    if (inc.estado === "RESUELTA" && estadoNuevo !== "RESUELTA") {
      return falla("SIN_PERMISO", "La incidencia N.º " + inc.id + " ya está resuelta: no se reabre desde acá.");
    }
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) {
      return falla("COMENTARIO_OBLIGATORIO", "Escribe qué se hizo: queda en la incidencia y en los registros.");
    }
    const escalar = !!(datos && datos.escalar);

    const cambios = {
      estado: estadoNuevo, tocadaAMano: true,
      atencion: { en: new Date().toISOString(), por: u.id, comentario: comentario }
    };
    if (escalar) {
      cambios.escalada = { en: new Date().toISOString(), por: u.id, comentario: comentario };
    }
    guardarIncidencia(Object.assign({}, inc, cambios));

    /* Si vino de un hilo, al alumno se le contesta por ahí: no se cierra un
       trámite sin decirle nada a quien lo abrió. */
    const h = inc.hiloId ? C().hilo(inc.hiloId) : null;
    if (h && h.estado === "ABIERTA") {
      C().responder(h.id, u, comentario + (escalar
        ? " (La solución pide tocar el servidor: queda escalada al administrador de infraestructura.)" : ""));
      marcarHiloVisto(C().hilo(h.id), u.id);
      if (estadoNuevo === "RESUELTA") C().cerrar(h.id, u, "RESUELTO");
    }

    registrar({
      portal: "admin", tipo: "CAMBIO",
      evento: escalar ? "INCIDENCIA_ESCALADA" : estadoNuevo === "RESUELTA" ? "INCIDENCIA_RESUELTA" : "INCIDENCIA_EN_ATENCION",
      actorId: u.id, recurso: "incidencia/" + inc.id, detalle: comentario,
      nivel: escalar ? "AVISO" : "INFO"
    });
    avisar();
    return { ok: true, incidencia: (D().incidencias || []).find(function (x) { return x.id === Number(id); }) };
  }

  /* ---------- Roles ----------
     `PUT /api/admin/roles/{rol}/permisos`. Acá se cambia lo que trae el rol
     por defecto, que es distinto de lo que el SAE hace en una persona: eso
     va a `usuario_permiso` y sigue mandando por encima de esto. */
  function rolPermisoGuardado() {
    try { return JSON.parse(localStorage.getItem(CLAVE_ROL_PERMISO) || "null"); } catch (e) { return null; }
  }
  function permisosBaseDeRol(rol) {
    const guardado = rolPermisoGuardado();
    if (guardado && guardado[rol]) return guardado[rol];
    return (D().rolPermiso && D().rolPermiso[rol]) || [];
  }

  function cuentasConRol(rol) {
    return D().usuarios.filter(function (p) { return p.rol === rol; });
  }
  /* Cuántas personas de ese rol tienen al menos un permiso distinto del que
     trae el rol. Es lo que hay que mirar antes de cambiar la base. */
  function excepcionesDeRol(rol) {
    const todos = leerObjeto(CLAVE_PERMISOS);
    return cuentasConRol(rol).filter(function (p) {
      const a = todos[p.id];
      return a && Object.keys(a).length;
    }).length;
  }

  function guardarPermisosDeRol(rol, cambios, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    if (!(D().rolPermiso && D().rolPermiso[rol])) return falla("REFERENCIA_REQUERIDA", "Ese rol no existe.");
    if (rol === "ADMIN") {
      return falla("SIN_PERMISO", "El administrador tiene todos los permisos por definición. " +
        "Quitárselos lo dejaría sin poder devolvérselos, así que ese rol no se edita.");
    }
    const catalogo = D().permisos || [];
    const base = permisosBaseDeRol(rol).slice();
    const previos = base.slice();
    const codigos = Object.keys(cambios || {});

    for (let i = 0; i < codigos.length; i++) {
      const codigo = codigos[i];
      const def = catalogo.find(function (x) { return x.codigo === codigo; });
      if (!def) return falla("REFERENCIA_REQUERIDA", "El permiso " + codigo + " no existe.");
      const quiere = cambios[codigo] === true;
      const i2 = base.indexOf(codigo);
      if (quiere && i2 === -1) base.push(codigo);
      if (!quiere && i2 !== -1) base.splice(i2, 1);
    }

    const guardado = rolPermisoGuardado() || {};
    guardado[rol] = base;
    try { localStorage.setItem(CLAVE_ROL_PERMISO, JSON.stringify(guardado)); } catch (e) {}
    D().rolPermiso[rol] = base;

    const concedidos = base.filter(function (c) { return previos.indexOf(c) === -1; });
    const quitados = previos.filter(function (c) { return base.indexOf(c) === -1; });
    registrar({
      portal: "admin", tipo: "CAMBIO", evento: "ROL_PERMISOS", actorId: u.id, recurso: "rol/" + rol,
      detalle: "Permisos del rol " + rol + ": " + (concedidos.length ? "+" + concedidos.join(", ") : "") +
        (concedidos.length && quitados.length ? " · " : "") + (quitados.length ? "−" + quitados.join(", ") : "") + "."
    });
    avisar();
    return { ok: true, rol: rol, concedidos: concedidos, quitados: quitados };
  }

  /* `POST /api/admin/cuentas` — la creación de cuentas de administrador, que
     solo existe en este portal. El SAE no la tiene, y no es un olvido: es la
     línea que separa a quien administra cuentas de quien administra el
     sistema. Nace sin contraseña, como todas. */
  function crearCuentaAdmin(datos, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    datos = datos || {};
    const nombres = String(datos.nombres || "").trim();
    const apellidos = String(datos.apellidos || "").trim();
    if (nombres.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe el nombre de la persona.");
    if (apellidos.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe los apellidos de la persona.");
    const correo = String(datos.correo || "").trim().toLowerCase();
    if (!/^[a-z0-9._-]+@personal\.example\.org$/.test(correo)) {
      return falla("DATO_INVALIDO", "El correo del personal es institucional y termina en @personal.example.org.");
    }
    if (D().usuarios.some(function (p) { return (p.correo || "").toLowerCase() === correo; })) {
      return falla("CODIGO_DUPLICADO", "Ya hay una cuenta con el correo " + correo + ".");
    }

    const nuevo = {
      id: nuevoUsuarioId(), codigo: siguienteCodigoDeRol("ADMIN"), clave: null,
      nombres: nombres, apellidos: apellidos, correo: correo, rol: "ADMIN", activo: false,
      intentosFallidos: 0, bloqueadoHasta: null, claveCambiadaEn: null,
      creadoEn: new Date().toISOString(), creadoPor: u.id
    };
    guardarUsuario(nuevo);
    const enlace = registrarEnlace(nuevo.id, "ACTIVACION", u.id);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ENLACE_ACTIVACION", nuevo.id, null);
    registrar({
      portal: "admin", tipo: "CAMBIO", evento: "CUENTA_ADMIN_CREADA", actorId: u.id,
      recurso: "usuario/" + nuevo.id, nivel: "AVISO",
      detalle: "Cuenta de administrador " + nuevo.codigo + " creada para " + nombres + " " + apellidos + "."
    });
    avisar();
    return { ok: true, usuario: nuevo, enlace: enlace };
  }

  /* ---------- Chatbot de IA ----------
     `GET/PUT /api/admin/ia`. La clave del servicio no está acá ni pasa por
     el cliente: vive en el servidor, en un archivo que solo lee root, y el
     servicio utplabs-ia la usa para hablar con Gemini. Guardar no pisa lo
     anterior, crea una versión nueva, y por eso se puede volver atrás. */
  function leerIA() {
    try {
      const crudo = JSON.parse(localStorage.getItem(CLAVE_IA) || "null");
      if (crudo && crudo.config) return migrarIA(crudo);
    } catch (e) {}
    return { config: Object.assign({}, D().configIA), versiones: (D().versionesIA || []).slice() };
  }

  /* Un navegador que guardó la configuración antes de que el chatbot se
     conectara a Gemini tiene una versión sin las funciones nuevas y con un
     modelo dado de baja. La versión de la semilla que trae `migracion` se
     agrega una sola vez como versión nueva, sin borrar las anteriores, igual
     que si el administrador la hubiera guardado. */
  function migrarIA(estado) {
    const semilla = D().configIA;
    if (!semilla || !semilla.migracion) return estado;
    const ya = (estado.versiones || []).some(function (v) { return v.migracion === semilla.migracion; });
    if (ya) return estado;
    const nueva = Object.assign({}, semilla, {
      version: (estado.versiones || []).reduce(function (m, v) { return Math.max(m, Number(v.version) || 0); }, 0) + 1
    });
    estado.config = nueva;
    estado.versiones = [Object.assign({}, nueva)].concat(estado.versiones || []);
    escribirIA(estado);
    return estado;
  }
  function escribirIA(estado) {
    try { localStorage.setItem(CLAVE_IA, JSON.stringify(estado)); } catch (e) {}
  }
  function configIA() { return leerIA().config; }
  function versionesIA() { return leerIA().versiones; }
  function funcionIA(codigo) {
    return (D().funcionesIA || []).find(function (f) { return f.codigo === codigo; }) || null;
  }
  function funcionIAActiva(codigo) {
    const c = configIA();
    return !!c.activo && (c.funciones || []).indexOf(codigo) !== -1;
  }

  function validarIA(cambios) {
    const bienvenida = String(cambios.bienvenida || "").trim();
    if (bienvenida.length < 10) return "La bienvenida es lo primero que lee el alumno: escribe al menos una frase.";
    if (bienvenida.length > 200) return "La bienvenida no puede pasar de 200 caracteres.";
    const instruccion = String(cambios.instruccion || "").trim();
    if (instruccion.length < 40) return "La instrucción de sistema es lo que evita que el modelo invente: escríbela completa.";
    if (instruccion.length > 4000) return "La instrucción de sistema no puede pasar de 4000 caracteres.";
    if (MODELOS_IA.indexOf(cambios.modelo) === -1) return "Ese modelo no está en la lista.";
    const t = Number(cambios.temperatura);
    if (!(t >= 0 && t <= TEMPERATURA_MAX)) return "La temperatura va de 0 a " + TEMPERATURA_MAX + ".";
    if (!entero(Number(cambios.limiteMensajesDia), 1, 500)) return "El límite de mensajes por día va de 1 a 500.";
    const funciones = cambios.funciones || [];
    for (let i = 0; i < funciones.length; i++) {
      if (!funcionIA(funciones[i])) return "La función " + funciones[i] + " no existe.";
    }
    return null;
  }

  function guardarConfigIA(cambios, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    const mal = validarIA(cambios || {});
    if (mal) return falla("DATO_INVALIDO", mal);
    const nota = String((cambios && cambios.nota) || "").trim();
    if (!nota) return falla("COMENTARIO_OBLIGATORIO", "Escribe qué cambiaste y por qué: es lo que se lee en el historial.");

    const estado = leerIA();
    const nueva = {
      version: estado.versiones.reduce(function (m, v) { return Math.max(m, Number(v.version) || 0); }, 0) + 1,
      activo: cambios.activo !== false,
      modelo: cambios.modelo,
      temperatura: Math.round(Number(cambios.temperatura) * 10) / 10,
      limiteMensajesDia: Number(cambios.limiteMensajesDia),
      bienvenida: String(cambios.bienvenida).trim(),
      instruccion: String(cambios.instruccion).trim(),
      funciones: (cambios.funciones || []).slice(),
      editadaPor: u.id, editadaEn: new Date().toISOString(), nota: nota
    };
    estado.config = nueva;
    estado.versiones.unshift(Object.assign({}, nueva));
    escribirIA(estado);
    registrar({
      portal: "admin", tipo: "CAMBIO", evento: "IA_CONFIGURADA", actorId: u.id,
      recurso: "ia/" + nueva.version,
      detalle: "Configuración del chatbot guardada en la versión " + nueva.version + ". " + nota
    });
    avisar();
    return { ok: true, config: nueva };
  }

  /* `POST /api/admin/ia/versiones/{version}/restaurar`. Volver atrás no
     borra nada: copia la vieja en una versión nueva, para que el historial
     siga contando todo lo que pasó. */
  function restaurarVersionIA(version, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    const estado = leerIA();
    const vieja = estado.versiones.find(function (v) { return Number(v.version) === Number(version); });
    if (!vieja) return falla("REFERENCIA_REQUERIDA", "Esa versión no existe.");
    if (Number(vieja.version) === Number(estado.config.version)) {
      return falla("SIN_PERMISO", "La versión " + vieja.version + " es la que está vigente.");
    }
    const nueva = Object.assign({}, vieja, {
      version: estado.versiones.reduce(function (m, v) { return Math.max(m, Number(v.version) || 0); }, 0) + 1,
      editadaPor: u.id, editadaEn: new Date().toISOString(),
      nota: "Vuelta a la versión " + vieja.version + "."
    });
    estado.config = nueva;
    estado.versiones.unshift(Object.assign({}, nueva));
    escribirIA(estado);
    registrar({
      portal: "admin", tipo: "CAMBIO", evento: "IA_RESTAURADA", actorId: u.id,
      recurso: "ia/" + nueva.version, nivel: "AVISO",
      detalle: "Se volvió a la versión " + vieja.version + ", guardada como la " + nueva.version + "."
    });
    avisar();
    return { ok: true, config: nueva, desde: vieja.version };
  }

  /* El tope de mensajes por alumno al día, que es lo único de esta
     configuración que el alumno siente. Se cuenta por día y por persona. */
  function claveUsoIA(alumnoId) {
    return String(alumnoId) + ":" + new Date().toISOString().slice(0, 10);
  }
  function mensajesIADeHoy(alumnoId) {
    return Number(leerObjeto(CLAVE_IA_USO)[claveUsoIA(alumnoId)] || 0);
  }
  function registrarMensajeIA(alumnoId) {
    const c = configIA();
    const usados = mensajesIADeHoy(alumnoId);
    if (usados >= c.limiteMensajesDia) {
      return falla("DEMASIADOS_MENSAJES", "Llegaste al tope de " + c.limiteMensajesDia +
        " mensajes al asistente por día. Vuelve mañana o usa los filtros de Laboratorios.");
    }
    const todo = leerObjeto(CLAVE_IA_USO);
    todo[claveUsoIA(alumnoId)] = usados + 1;
    escribirObjeto(CLAVE_IA_USO, todo);
    return { ok: true, usados: usados + 1, quedan: c.limiteMensajesDia - usados - 1 };
  }

  /* ---------- Mensajería del administrador ----------
     `GET /api/admin/mensajes?rol=&usuario=`. Devuelve todas las
     conversaciones del sistema; leerlas es el poder que el administrador
     tiene y nadie le puede quitar, así que abrir una ajena queda anotado. */
  function conversacionesTodas(filtro) {
    filtro = filtro || {};
    const q = normalizar(filtro.q || "").trim();
    return C().hilos().filter(function (h) {
      if (filtro.canal && h.canal !== filtro.canal) return false;
      if (filtro.usuarioId && h.participantes.indexOf(Number(filtro.usuarioId)) === -1) return false;
      if (filtro.rol) {
        const hay = h.participantes.some(function (id) {
          const p = usuario(id);
          return p && p.rol === filtro.rol;
        });
        if (!hay) return false;
      }
      if (filtro.estado && h.estado !== filtro.estado) return false;
      if (q) {
        const gente = h.participantes.map(function (id) { return nombre(id); }).join(" ");
        const texto = normalizar(gente + " " + tituloHilo(h) + " " +
          h.mensajes.map(function (m) { return m.texto; }).join(" "));
        if (texto.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return C().ultimoTs(b).localeCompare(C().ultimoTs(a)); });
  }

  /* Se llama una vez por hilo y por sesión: abrir el mismo hilo tres veces
     seguidas no tiene por qué dejar tres renglones iguales. */
  const leidasAnotadas = {};
  function registrarLecturaAjena(h, u) {
    if (!h || !u || u.rol !== "ADMIN") return false;
    if (h.participantes.indexOf(u.id) !== -1) return false;
    if (leidasAnotadas[h.id]) return false;
    leidasAnotadas[h.id] = true;
    const gente = h.participantes.map(function (id) {
      const p = usuario(id);
      return p ? p.codigo : String(id);
    }).join(" y ");
    registrar({
      portal: "admin", tipo: "LECTURA", evento: "CONVERSACION_AJENA", actorId: u.id,
      recurso: "conversacion/" + h.id, nivel: "AVISO",
      detalle: "Abrió la conversación " + tituloHilo(h) + " entre " + gente + ", en la que no participa."
    });
    return true;
  }

  /* ---------- Alertas del bot ----------
     Lo que el administrador tiene que ver sin abrir el otro portal. */
  function alertasDelBot() {
    const e = estadoDelBot();
    if (!e) return [];
    const alertas = [];
    const haceUnaHora = Date.now() - 3600000;

    if (!e.activo) {
      const min = window.UTPLabsBot.minutosPausado();
      alertas.push({ nivel: min >= 60 ? "ERROR" : "AVISO", icono: "fa-circle-pause",
        texto: "Bot pausado" + (min ? " hace " + duracion(min) : "") + "." });
    }
    const fallidas = (e.bitacora || []).filter(function (b) {
      return b.resultado === "FALLIDO" && new Date(b.ts).getTime() >= haceUnaHora;
    });
    if (fallidas.length) {
      alertas.push({ nivel: "ERROR", icono: "fa-triangle-exclamation",
        texto: fallidas.length + (fallidas.length === 1 ? " falla" : " fallas") + " en la última hora." });
    }
    const cuarentena = (e.cola || []).filter(function (x) { return x.estado === "CUARENTENA"; });
    if (cuarentena.length) {
      alertas.push({ nivel: "ERROR", icono: "fa-envelope-circle-check",
        texto: cuarentena.length + (cuarentena.length === 1 ? " correo en cuarentena." : " correos en cuarentena.") });
    }
    const apagadas = (e.tareas || []).filter(function (t) { return !t.activa; });
    if (apagadas.length) {
      alertas.push({ nivel: "AVISO", icono: "fa-toggle-off",
        texto: apagadas.length + (apagadas.length === 1 ? " tarea está apagada" : " tareas están apagadas") +
          ": " + apagadas.map(function (t) { return t.codigo; }).join(", ") + "." });
    }
    (e.reglas || []).filter(function (r) { return r.activa && r.disparos >= 10; }).forEach(function (r) {
      alertas.push({ nivel: "AVISO", icono: "fa-shuffle",
        texto: "Regla «" + r.nombre + "»: " + r.disparos + " disparos." });
    });
    return alertas;
  }

  function resumenDelBot() {
    const e = estadoDelBot();
    if (!e) return null;
    const haceUnaHora = Date.now() - 3600000;
    return {
      activo: e.activo,
      pausadoEn: e.pausadoEn, pausadoPor: e.pausadoPor, motivoPausa: e.motivoPausa,
      minutosPausado: window.UTPLabsBot.minutosPausado(),
      tareasActivas: (e.tareas || []).filter(function (t) { return t.activa; }).length,
      tareasTotal: (e.tareas || []).length,
      fallidasUltimaHora: (e.bitacora || []).filter(function (b) {
        return b.resultado === "FALLIDO" && new Date(b.ts).getTime() >= haceUnaHora;
      }).length,
      enCola: (e.cola || []).filter(function (x) { return x.estado === "PENDIENTE"; }).length,
      cuarentena: (e.cola || []).filter(function (x) { return x.estado === "CUARENTENA"; }).length,
      fallidosCola: (e.cola || []).filter(function (x) { return x.estado === "FALLIDO"; }).length,
      ultimas: (e.bitacora || []).slice(0, 5)
    };
  }

  /* El interruptor general, que es lo único que se toca desde este portal.
     La contraseña la pide la pantalla. */
  function alternarBot(prender, motivo, u) {
    const no = sinPermisoAdmin(u);
    if (no) return no;
    if (!window.UTPLabsBot) return falla("SIN_PERMISO", "El bot no está disponible.");
    if (prender) {
      window.UTPLabsBot.reanudar();
      registrar({ portal: "admin", tipo: "CAMBIO", evento: "BOT_REANUDADO", actorId: u.id,
        recurso: "bot", nivel: "AVISO", detalle: "El bot volvió a correr." });
    } else {
      const texto = String(motivo || "").trim();
      if (!texto) return falla("COMENTARIO_OBLIGATORIO", "Escribe por qué se pausa: mientras esté pausado, ningún aviso sale del sistema.");
      window.UTPLabsBot.pausar(u, texto);
      registrar({ portal: "admin", tipo: "CAMBIO", evento: "BOT_PAUSADO", actorId: u.id,
        recurso: "bot", nivel: "ERROR", detalle: "Bot pausado: " + texto });
    }
    avisar();
    return { ok: true, activo: !!prender };
  }

  /* =======================================================================
     24. Validación institucional del alumno
     -----------------------------------------------------------------------
     Tener una cuenta en UTPLabs no prueba que alguien sea alumno. La cuenta
     la puede haber creado el SAE a mano, en un apuro y con buena intención.
     Lo que prueba que alguien es alumno es figurar en el **padrón** que
     publica la universidad cada ciclo, que es un dato de afuera, como el
     Almacén UTP.

     De ahí salen los cuatro estados. Los tres primeros son filas del
     padrón; el cuarto es la ausencia de fila, y es el que importa:

       VALIDADO    figura y está matriculado.
       EN_PROCESO  figura, pero la matrícula está en trámite o no terminó de
                   sincronizar. Entra al portal; todavía no reserva.
       RETIRADO    figura y se retiró del ciclo.
       NO_FIGURA   no figura. Es el alumno fantasma: una cuenta de alumno
                   sin nada detrás que la respalde.

     Esta función no decide nada por su cuenta: solo dice qué sabe el padrón.
     Quién entra y quién reserva lo decide `accesoDeAlumno()`, más abajo, que
     junta esto con la deuda y con la asignación del rol.
     ======================================================================= */
  const VALIDACION = {
    VALIDADO:   { texto: "Validado por el padrón", clase: "estado-ok" },
    EN_PROCESO: { texto: "Matrícula en proceso",   clase: "estado-espera" },
    RETIRADO:   { texto: "Retirado del ciclo",     clase: "estado-alto" },
    NO_FIGURA:  { texto: "No figura en el padrón", clase: "estado-alto" },
    NO_APLICA:  { texto: "No aplica",              clase: "estado-neutro" }
  };

  function padronDe(codigo) {
    const c = String(codigo || "").trim().toUpperCase();
    return (D().padron || []).find(function (f) { return String(f.codigo).toUpperCase() === c; }) || null;
  }

  /* ---------- La carrera y los laboratorios que le tocan ----------
     La carrera es dato de la universidad: sale del padrón. Solo la cuenta
     que el SAE creó a mano por fuera del padrón la lleva en la propia
     cuenta, la que el SAE escribió al crearla. Sin carrera no se reserva
     nada: no hay forma de saber qué laboratorios le corresponden. */
  function carrera(codigo) {
    return (D().carreras || []).find(function (c) { return c.codigo === codigo; }) || null;
  }
  function carreraDe(u) {
    if (!u) return null;
    const fila = padronDe(u.codigo);
    return carrera((fila && fila.carrera) || u.carrera);
  }
  function tiposDeCarrera(u) {
    const c = carreraDe(u);
    return c ? c.laboratorios.slice() : [];
  }
  function usaTipo(u, tipoId) {
    return tiposDeCarrera(u).indexOf(Number(tipoId)) !== -1;
  }
  /* El motivo dicho para el alumno, o null si puede. `quien` cambia la
     frase cuando se habla de un compañero y no de uno mismo. */
  function motivoCarrera(u, tipoId, quien) {
    if (usaTipo(u, tipoId)) return null;
    const t = D().tiposLaboratorio.find(function (x) { return x.id === Number(tipoId); });
    const c = carreraDe(u);
    const sujeto = quien || "Tu carrera";
    if (!c) return (quien ? quien + " no tiene" : "No tienes") + " carrera registrada en el padrón: el SAE tiene que completarla.";
    return sujeto + " (" + c.nombre + ") no usa el laboratorio de " + (t ? t.nombre : "ese tipo") + ".";
  }

  /* validacionDe(usuario) → { estado, fila, texto, detalle }
     `detalle` es lo que se le muestra a una persona, no un código. */
  function validacionDe(p) {
    if (!p || p.rol !== "ALUMNO") {
      return { estado: "NO_APLICA", fila: null,
        detalle: "La validación del padrón es de los alumnos. El personal se da de alta a mano, y así corresponde." };
    }
    const fila = padronDe(p.codigo);
    if (!fila) {
      return { estado: "NO_FIGURA", fila: null,
        detalle: "Fuera del padrón " + D().ciclo.codigo + "." };
    }
    if (fila.estado === "RETIRADO") {
      return { estado: "RETIRADO", fila: fila,
        detalle: "Retirado en el " + D().ciclo.codigo + "." };
    }
    if (fila.estado === "EN_PROCESO") {
      return { estado: "EN_PROCESO", fila: fila,
        detalle: "Matrícula en trámite." };
    }
    return { estado: "VALIDADO", fila: fila,
      detalle: "Matriculado en el " + D().ciclo.codigo + "." };
  }

  /* Una cuenta de alumno que no figura en el padrón. El nombre es el que usa
     el equipo para hablar del problema, así que se queda. */
  function esFantasma(p) { return validacionDe(p).estado === "NO_FIGURA"; }

  /* =======================================================================
     25. Cómo se asignó el rol, y quién lo validó
     -----------------------------------------------------------------------
     `usuario.creado_por` decía quién hizo la cuenta, pero no cómo se le dio
     el rol, y son dos preguntas distintas. Un alumno que entró con la carga
     del padrón tiene el rol respaldado por la universidad. Uno al que el SAE
     se lo puso a mano, no: hay que poder distinguirlos y, sobre todo, poder
     revisarlos.

     La regla del 26/09 es esta: **crear el rol no alcanza para entrar al
     laboratorio.** Una asignación manual de rol de alumno nace sin validar,
     y hasta que coordinación la confirme, la cuenta entra al portal pero no
     reserva. Si coordinación la revoca, la cuenta queda sin rol.
     ======================================================================= */
  function asignacionDe(p) {
    return (p && p.asignacionRol) || { origen: "PADRON", validada: true, por: null, en: null };
  }
  function rolManual(p) { return asignacionDe(p).origen === "MANUAL"; }
  function rolValidado(p) { return asignacionDe(p).validada !== false; }

  /* Las que coordinación tiene que mirar: rol de alumno puesto a mano y sin
     validar, o cuenta de alumno que no figura en el padrón. Las dos cosas
     suelen ir juntas, y por eso una misma lista las junta: lo que hay que
     revisar es la cuenta, no el motivo por el que salió en la lista. */
  function asignacionesPorRevisar() {
    return D().usuarios.filter(function (p) {
      if (p.rol !== "ALUMNO") return false;
      const v = validacionDe(p).estado;
      return !rolValidado(p) || v === "NO_FIGURA" || v === "EN_PROCESO";
    }).map(function (p) {
      return { usuario: p, validacion: validacionDe(p), asignacion: asignacionDe(p) };
    }).sort(function (a, b) {
      /* Primero lo más grave: el que no figura, después el que espera. */
      const peso = { NO_FIGURA: 0, RETIRADO: 1, EN_PROCESO: 2, VALIDADO: 3 };
      return (peso[a.validacion.estado] - peso[b.validacion.estado]) ||
        String(b.asignacion.en || "").localeCompare(String(a.asignacion.en || ""));
    });
  }

  /* validarAsignacion(id, { decision, comentario }, u)
     CONFIRMAR deja el rol validado; REVOCAR se lo quita y la cuenta queda en
     SIN_ROL, como cualquier rol quitado, con su motivo y su firma.

     No se puede confirmar un rol de alumno de alguien que no figura en el
     padrón: sería exactamente el agujero que esta pantalla existe para
     tapar. Primero el padrón, después el rol. */
  function validarAsignacion(id, datos, u) {
    if (!u || ["COORDINADOR", "ADMIN"].indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "Las asignaciones de rol las revisa coordinación o administración. " +
        "El SAE las crea, pero no se las valida a sí mismo.");
    }
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    if (p.rol !== "ALUMNO") return falla("SIN_PERMISO", "Esta revisión es de los roles de alumno.");
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) {
      return falla("COMENTARIO_OBLIGATORIO", "Escribe en qué te basaste: queda en la cuenta y en los registros.");
    }
    const v = validacionDe(p);

    if ((datos && datos.decision) === "REVOCAR") {
      guardarUsuario(Object.assign(p, {
        rol: "SIN_ROL", activo: false, rolAnterior: "ALUMNO",
        rolQuitado: { en: new Date().toISOString(), por: u.id, motivo: comentario },
        asignacionRol: Object.assign({}, asignacionDe(p), {
          validada: false, revocadaPor: u.id, revocadaEn: new Date().toISOString(), revocacion: comentario
        })
      }));
      cerrarSesionesDe(p.id);
      registrar({ portal: u.rol === "ADMIN" ? "admin" : "coordinador", tipo: "CAMBIO", evento: "ROL_REVOCADO",
        actorId: u.id, recurso: "usuario/" + p.id, nivel: "AVISO",
        detalle: "Rol de alumno revocado a " + p.codigo + " (" + v.estado + "): " + comentario });
      avisar();
      return { ok: true, usuario: p, decision: "REVOCAR" };
    }

    if (v.estado === "NO_FIGURA") {
      return falla("ALUMNO_NO_VALIDADO", p.codigo + " no figura en el padrón del ciclo. " +
        "No se puede validar un rol de alumno sin respaldo del padrón: si la matrícula existe, hay que " +
        "cargarla primero; si no existe, lo que corresponde es revocar el rol.");
    }
    if (v.estado === "RETIRADO") {
      return falla("MATRICULA_NO_VIGENTE", p.codigo + " figura retirado del ciclo: no hay rol de alumno que validar.");
    }
    guardarUsuario(Object.assign(p, {
      asignacionRol: Object.assign({}, asignacionDe(p), {
        validada: true, validadaPor: u.id, validadaEn: new Date().toISOString(), validacion: comentario
      })
    }));
    registrar({ portal: u.rol === "ADMIN" ? "admin" : "coordinador", tipo: "CAMBIO", evento: "ROL_VALIDADO",
      actorId: u.id, recurso: "usuario/" + p.id,
      detalle: "Rol de alumno de " + p.codigo + " validado contra el padrón: " + comentario });
    avisar();
    return { ok: true, usuario: p, decision: "CONFIRMAR", validacion: v };
  }

  /* ---------- La creación excepcional de un rol de alumno ----------
     Los alumnos entran con la carga del padrón y no de a uno: eso es lo
     normal y `crearCuenta()` lo sigue rechazando. Pero pasa que a alguien no
     le aparece la matrícula el día que tiene práctica, y el SAE necesita
     poder resolverlo sin esperar la próxima carga.

     Esta es esa puerta, y está hecha para que no se pueda usar a escondidas:

       · la cuenta nace **sin validar**, así que entra al portal pero no
         reserva, y si no figura en el padrón no entra;
       · queda escrito quién la creó, cuándo y con qué motivo;
       · a coordinación le llega un mensaje en el momento, por el canal que
         ya existe entre los dos, para que la revise;
       · y `validarAsignacion()` no la puede confirmar mientras el padrón no
         la respalde.

     O sea: el SAE puede crear el rol, pero crear el rol no le abre el
     laboratorio a nadie. Eso es exactamente lo que pide el requisito. */
  function crearCuentaAlumnoExcepcional(datos, u) {
    const no = sinPermisoSae(u);
    if (no) return no;
    datos = datos || {};
    const codigo = String(datos.codigo || "").trim().toUpperCase();
    if (!/^U\d{8}$/.test(codigo)) {
      return falla("DATO_INVALIDO", "El código de alumno va con la letra U y ocho dígitos, como U99999999.");
    }
    if (D().usuarios.some(function (p) { return String(p.codigo).toUpperCase() === codigo; })) {
      return falla("CODIGO_DUPLICADO", "Ya hay una cuenta con el código " + codigo + ".");
    }
    const nombres = String(datos.nombres || "").trim();
    const apellidos = String(datos.apellidos || "").trim();
    if (nombres.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe el nombre de la persona.");
    if (apellidos.length < 2) return falla("COMENTARIO_OBLIGATORIO", "Escribe los apellidos de la persona.");
    const correo = String(datos.correo || "").trim().toLowerCase() || codigo.toLowerCase() + "@alumno.example.org";
    if (!/^[a-z0-9._-]+@alumno\.example\.org$/.test(correo)) {
      return falla("DATO_INVALIDO", "El correo de un alumno termina en @alumno.example.org.");
    }
    if (D().usuarios.some(function (p) { return (p.correo || "").toLowerCase() === correo; })) {
      return falla("CODIGO_DUPLICADO", "Ya hay una cuenta con el correo " + correo + ".");
    }
    /* La carrera la dice el padrón si la persona figura; si no, la que
       eligió el SAE, que tiene que ser una de las de la universidad. */
    const filaCarrera = padronDe(codigo);
    const codigoCarrera = (filaCarrera && filaCarrera.carrera) || String(datos.carrera || "");
    if (!carrera(codigoCarrera)) {
      return falla("DATO_INVALIDO", "Elige la carrera del alumno: sin ella no puede reservar ningún laboratorio.");
    }
    const motivo = String(datos.motivo || "").trim();
    if (motivo.length < 15) {
      return falla("COMENTARIO_OBLIGATORIO", "Escribe por qué se crea esta cuenta por fuera del padrón. " +
        "Coordinación lo va a leer para decidir si la valida, así que tiene que alcanzar para entender el caso.");
    }

    const fila = padronDe(codigo);
    const ahora = new Date().toISOString();
    const nuevo = {
      id: nuevoUsuarioId(), codigo: codigo, clave: null,
      nombres: nombres, apellidos: apellidos, correo: correo, rol: "ALUMNO", activo: false,
      carrera: codigoCarrera,
      /* La matrícula sale del padrón, no de lo que diga quien crea la
         cuenta: si el padrón no lo tiene, no está matriculado, y punto. */
      matriculado: !!fila && fila.estado === "MATRICULADO",
      intentosFallidos: 0, bloqueadoHasta: null, claveCambiadaEn: null,
      creadoEn: ahora, creadoPor: u.id,
      asignacionRol: {
        origen: "MANUAL", por: u.id, en: ahora, validada: false,
        validadaPor: null, validadaEn: null, motivo: motivo
      }
    };
    guardarUsuario(nuevo);
    const enlace = registrarEnlace(nuevo.id, "ACTIVACION", u.id);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ENLACE_ACTIVACION", nuevo.id, null);

    /* A coordinación, en el momento. No es un aviso de cortesía: es lo que
       convierte la excepción en algo revisable. */
    const coord = D().usuarios.find(function (p) { return p.rol === "COORDINADOR" && p.activo; });
    if (coord && C()) {
      const v = validacionDe(nuevo);
      const envio = C().mensajeAutomatico("COORDINADOR_SAE",
        "Cuenta de alumno creada por fuera del padrón: " + codigo + ", " + nombres + " " + apellidos + ". " +
        (v.estado === "NO_FIGURA"
          ? "No figura en el padrón del ciclo " + D().ciclo.codigo + ", así que no puede entrar al portal."
          : "El padrón lo tiene como " + (VALIDACION[v.estado] || {}).texto + ".") +
        " El rol queda sin validar y no puede reservar hasta que lo revises en Estudiantes → Validación institucional. " +
        "Motivo que dio el SAE: «" + motivo + "»",
        { tipo: "CUENTA", id: nuevo.id }, [coord.id, u.id]);
      if (envio.ok) marcarHiloVisto(envio.hilo, u.id);
    }
    registrar({ portal: "sae", tipo: "CAMBIO", evento: "ROL_ALUMNO_MANUAL", actorId: u.id,
      recurso: "usuario/" + nuevo.id, nivel: "AVISO",
      detalle: "Rol de alumno asignado a mano a " + codigo + " por fuera del padrón. Sin validar. Motivo: " + motivo });
    avisar();
    return { ok: true, usuario: nuevo, enlace: enlace, validacion: validacionDe(nuevo) };
  }

  /* ---------- Con qué rol puede volver una cuenta ----------
     Reactivar no es promover. Una cuenta de alumno vuelve como alumno y nada
     más: ofrecerle «Coordinación de laboratorios» a la cuenta de un alumno
     convierte la pantalla de reactivar en un ascenso escondido, que es el
     último sitio donde alguien lo iría a buscar. Y al revés, una cuenta del
     personal no vuelve como alumno: el rol de alumno lo respalda el padrón,
     no una reactivación.

     Dentro del personal sí se puede cambiar —un encargado que vuelve como
     coordinación es un caso real— y hasta dónde llega esa lista depende de
     quién reactiva: el SAE solo da los roles que crea, administración todos.

     La lista la usan las dos pantallas que reactivan (el SAE y el
     administrador) y la comprueba `reactivarCuenta()`, porque que el
     desplegable no ofrezca una opción no es la protección. */
  function rolesParaReactivar(p, u) {
    const antes = (p && (p.rolAnterior || p.rol)) || "";
    const personal = (u && u.rol === "ADMIN")
      ? ORDEN_ROL.filter(function (r) { return r !== "SIN_ROL" && r !== "ALUMNO"; })
      : ROLES_QUE_CREA_EL_SAE.slice();
    if (antes === "ALUMNO") return ["ALUMNO"];
    /* Sin rastro de qué era la cuenta no se adivina: se ofrecen los dos lados
       y quien reactiva elige, que es el único caso en que hay algo que elegir. */
    if (!antes || antes === "SIN_ROL") return personal.concat(["ALUMNO"]);
    return personal.indexOf(antes) === -1 ? [antes] : personal;
  }

  /* Volver a poner en pie una cuenta inactiva: la que perdió el rol, la que
     se dio de baja o la que nunca se activó. Es lo que el documento pide
     como «reactivar una cuenta desde la gestión de roles».

     No revive nada por su cuenta: si la cuenta no tiene contraseña, lo que
     sale es el enlace de activación, porque el SAE no escribe contraseñas. */
  function reactivarCuenta(id, datos, u) {
    const rolActor = sinPermisoSae(u);
    if (rolActor) return rolActor;
    const p = usuario(id);
    if (!p) return falla("REFERENCIA_REQUERIDA", "Esa cuenta no existe.");
    const no = sinPermisoSae(u, p);
    if (no) return no;
    const rol = String((datos && datos.rol) || p.rolAnterior || p.rol || "");
    if (p.rol !== "SIN_ROL" && p.activo) {
      return falla("SIN_PERMISO", "La cuenta de " + nombre(p.id) + " ya está activa: no hay nada que reactivar.");
    }
    if (rol === "SIN_ROL" || !rol) {
      return falla("MOTIVO_REQUERIDO", "Elige con qué rol vuelve la cuenta.");
    }
    if (rol === "ADMIN" && u.rol !== "ADMIN") {
      return falla("SIN_PERMISO", "Una cuenta de administrador solo la reactiva otro administrador.");
    }
    /* Reactivar no cruza los dos lados: ni un alumno vuelve como personal ni
       el personal como alumno. La pantalla ya ofrece solo lo que corresponde;
       esto es lo que lo hace cierto aunque la petición venga armada a mano. */
    if (rolesParaReactivar(p, u).indexOf(rol) === -1) {
      return falla("SIN_PERMISO", (p.rolAnterior || p.rol) === "ALUMNO"
        ? "La cuenta de " + nombre(p.id) + " es de un alumno: solo puede volver como alumno. " +
          "Un rol del personal se crea aparte, no se da reactivando una cuenta."
        : "Con ese rol no puede volver esta cuenta. Reactivar devuelve el rol que tenía, " +
          "o otro del personal si quien reactiva lo puede dar.");
    }
    if (rol === "ALUMNO" && validacionDe(Object.assign({}, p, { rol: "ALUMNO" })).estado === "NO_FIGURA") {
      return falla("ALUMNO_NO_VALIDADO", p.codigo + " no figura en el padrón del ciclo: no se puede " +
        "devolverle el rol de alumno hasta que la matrícula esté cargada.");
    }
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) return falla("COMENTARIO_OBLIGATORIO", "Escribe por qué se reactiva: queda anotado en la cuenta.");

    const teniaClave = !!p.clave;
    guardarUsuario(Object.assign(p, {
      rol: rol, activo: teniaClave, rolAnterior: null, rolQuitado: null,
      intentosFallidos: 0, bloqueadoHasta: null,
      reactivacion: { en: new Date().toISOString(), por: u.id, comentario: comentario, rol: rol },
      /* Volver a dar un rol es asignarlo otra vez: si es de alumno y se hace
         a mano, nace sin validar, como cualquier otra asignación manual. */
      asignacionRol: {
        origen: "MANUAL", por: u.id, en: new Date().toISOString(),
        validada: rol !== "ALUMNO", validadaPor: rol !== "ALUMNO" ? u.id : null,
        validadaEn: rol !== "ALUMNO" ? new Date().toISOString() : null,
        motivo: "Reactivación: " + comentario
      }
    }));
    const enlace = teniaClave ? null : registrarEnlace(p.id, "ACTIVACION", u.id);
    registrar({ portal: u.rol === "ADMIN" ? "admin" : "sae", tipo: "CAMBIO", evento: "CUENTA_REACTIVADA",
      actorId: u.id, recurso: "usuario/" + p.id, nivel: "AVISO",
      detalle: "Cuenta " + p.codigo + " reactivada como " + rol + ": " + comentario });
    notificar(p.id, "Tu cuenta volvió a estar activa",
      "El " + (u.rol === "ADMIN" ? "administrador" : "SAE") + " reactivó tu cuenta como " + (ROLES[rol] || rol) + ". " +
      (teniaClave ? "Puedes entrar con tu contraseña de siempre." : "Te mandamos el enlace para crear tu contraseña."));
    if (rol === "ALUMNO" && M()) M().cuentaReactivada(p, u.rol, teniaClave, comentario);
    avisar();
    return { ok: true, usuario: p, enlace: enlace, rol: rol };
  }

  /* =======================================================================
     26. Deudas de los alumnos y acceso a los laboratorios
     -----------------------------------------------------------------------
     El pendiente 6 del README preguntaba si una deuda sin pagar impide
     reservar. La respuesta que quedó no es sí ni no: **la deuda existe
     siempre y el bloqueo lo decide coordinación**, deuda por deuda.

     Es a propósito. Un matraz de 32 soles que se rompió sin mala intención
     no puede dejar a un alumno sin sus prácticas del ciclo; una sanción por
     no responder, sí. La deuda es el hecho, `bloqueaAcceso` es la decisión,
     y la decisión lleva nombre, fecha y motivo, porque es lo que el alumno
     va a leer cuando no pueda reservar.

     Las deudas de los reportes de daño no se escriben a mano: salen del
     reporte. `sincronizarDeudas()` las crea cuando el SAE notifica y las
     cierra cuando marca pagado o exonerado, así que el estado del cobro y el
     de la deuda no se pueden contradecir.
     ======================================================================= */
  const CLAVE_DEUDAS = "utplabs_deudas_nuevas";

  const ORIGEN_DEUDA = {
    REPORTE_DANO: "Reporte de daño",
    SANCION: "Sanción",
    OTRO: "Registrada por coordinación"
  };

  function deudas() {
    return (D().deudas || []).slice().sort(function (a, b) {
      return String(b.creadaEn).localeCompare(String(a.creadaEn));
    });
  }
  function deuda(id) { return (D().deudas || []).find(function (x) { return x.id === Number(id); }) || null; }
  function guardarDeuda(x) { return guardarEnColeccion(CLAVE_DEUDAS, D().deudas, x); }
  function nuevaDeudaId() {
    return (D().deudas || []).reduce(function (m, x) { return Math.max(m, Number(x.id) || 0); }, 0) + 1;
  }

  function deudasDe(alumnoId) {
    return deudas().filter(function (x) { return x.alumnoId === Number(alumnoId); });
  }
  function deudasPendientesDe(alumnoId) {
    return deudasDe(alumnoId).filter(function (x) { return x.estado === "PENDIENTE"; });
  }
  /* La que le cierra el acceso, si hay alguna. Una deuda pagada o exonerada
     no bloquea aunque nadie haya vuelto a tocar el interruptor: el estado
     manda sobre la decisión vieja. */
  function deudaBloqueante(alumnoId) {
    return deudasPendientesDe(alumnoId).find(function (x) { return x.bloqueaAcceso === true; }) || null;
  }
  function totalPendienteDe(alumnoId) {
    return redondear(deudasPendientesDe(alumnoId).reduce(function (t, x) { return t + saldoDeuda(x); }, 0));
  }

  /* Los alumnos que tienen algo pendiente, para la pantalla de coordinación.
     Van primero los bloqueados, que son los que piden una decisión. */
  function alumnosConDeuda() {
    const porAlumno = {};
    deudas().forEach(function (x) {
      (porAlumno[x.alumnoId] = porAlumno[x.alumnoId] || []).push(x);
    });
    return Object.keys(porAlumno).map(function (id) {
      const p = usuario(id);
      const lista = porAlumno[id];
      return {
        usuario: p, deudas: lista,
        pendientes: lista.filter(function (x) { return x.estado === "PENDIENTE"; }),
        total: totalPendienteDe(id),
        bloqueante: deudaBloqueante(id)
      };
    }).filter(function (x) { return !!x.usuario; })
      .sort(function (a, b) {
        if (!!a.bloqueante !== !!b.bloqueante) return a.bloqueante ? -1 : 1;
        return b.total - a.total;
      });
  }

  /* Cada reporte notificado y sin cerrar tiene su deuda; cada reporte
     cerrado la deja cerrada. Corre al arrancar y con el reloj del sistema,
     y solo escribe cuando algo cambió de verdad. */
  /* La deuda de un reporte, sea la del daño o la de su sanción. Es una sola:
     la sanción no agrega una deuda nueva, escala la que ya estaba. Si se
     buscara solo por `origen`, un reporte sancionado terminaría con dos
     deudas por el mismo material y el alumno debería dos veces lo mismo. */
  function deudaDeReporte(reporteId) {
    return deudas().find(function (x) {
      return Number(x.reporteId) === Number(reporteId) &&
        (x.origen === "REPORTE_DANO" || x.origen === "SANCION");
    }) || null;
  }

  function sincronizarDeudas() {
    if (!D() || !D().deudas) return;
    let cambios = 0;
    (D().reportesDano || []).forEach(function (rep) {
      const ya = deudaDeReporte(rep.id);
      const cerrado = rep.estado === "PAGADO" || rep.estado === "EXONERADO";

      if (!ya) {
        if (rep.estado !== "NOTIFICADO") return;
        const r = reserva(rep.reservaId);
        guardarDeuda({
          id: nuevaDeudaId(), alumnoId: rep.alumnoId, origen: "REPORTE_DANO", reporteId: rep.id,
          concepto: "Daño registrado en " + (r ? r.codigo : "una reserva") + " · reporte N.º " + rep.id,
          monto: redondear(rep.total), estado: "PENDIENTE", bloqueaAcceso: false,
          creadaEn: rep.notificadoEn || new Date().toISOString(), creadaPor: rep.notificadoPor || null,
          motivoBloqueo: null, bloqueadaPor: null, bloqueadaEn: null, nota: null
        });
        cambios++;
        return;
      }
      const estadoNuevo = rep.estado === "PAGADO" ? "PAGADA" : rep.estado === "EXONERADO" ? "EXONERADA" : "PENDIENTE";
      if (cerrado && ya.estado !== estadoNuevo) {
        guardarDeuda(Object.assign({}, ya, {
          estado: estadoNuevo, cerradaEn: rep.cerradoEn || new Date().toISOString(),
          cerradaPor: rep.cerradoPor || null, bloqueaAcceso: false
        }));
        cambios++;
      }
    });
    /* Lo tercero que no se puede contradecir con el reporte es su hilo. Un
       cobro pagado o exonerado con la conversación todavía ABIERTA es lo que
       el SAE veía en su bandeja, y además dejaba al alumno contestando un
       trámite terminado. Se repara acá y no solo en `cerrarCobro()` para que
       también valga sobre lo que ya quedó en ese estado. */
    if (C()) {
      (D().reportesDano || []).forEach(function (rep) {
        if (rep.estado !== "PAGADO" && rep.estado !== "EXONERADO") return;
        const h = hiloDeReporte(rep.id);
        if (!h || h.estado === "CERRADA") return;
        C().cerrarPorReferencia(h.id, rep.estado === "PAGADO" ? "RESUELTO" : "NO_PROCEDE");
        cambios++;
      });
    }
    if (cambios) avisar();
    return cambios;
  }

  /* POST de coordinación: una deuda que no sale de un reporte. Sirve para lo
     que viene de antes del sistema —una deuda del ciclo pasado— y para lo
     que no es un daño. */
  function registrarDeuda(datos, u) {
    if (!u || ["COORDINADOR", "ADMIN"].indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "Las deudas las registra coordinación.");
    }
    const p = usuario(datos && datos.alumnoId);
    if (!p || p.rol !== "ALUMNO") return falla("REFERENCIA_REQUERIDA", "Elige al alumno.");
    const concepto = String((datos && datos.concepto) || "").trim();
    if (concepto.length < 5) return falla("COMENTARIO_OBLIGATORIO", "Escribe de qué es la deuda: el alumno la va a leer así.");
    const monto = aSoles(datos.monto);
    if (isNaN(monto) || monto <= 0 || monto > 100000) {
      return falla("FUERA_DE_RANGO", "El monto va entre S/ 0.01 y S/ 100000.00, con dos decimales como máximo.");
    }
    const bloquea = datos.bloqueaAcceso === true;
    const motivo = String((datos && datos.motivoBloqueo) || "").trim();
    if (bloquea && !motivo) {
      return falla("MOTIVO_REQUERIDO", "Si la deuda le cierra el acceso, el motivo es obligatorio: es lo que el alumno lee en su portal.");
    }
    const nueva = guardarDeuda({
      id: nuevaDeudaId(), alumnoId: p.id, origen: "OTRO", reporteId: null,
      concepto: concepto, monto: monto, estado: "PENDIENTE", bloqueaAcceso: bloquea,
      creadaEn: new Date().toISOString(), creadaPor: u.id,
      motivoBloqueo: bloquea ? motivo : null,
      bloqueadaPor: bloquea ? u.id : null, bloqueadaEn: bloquea ? new Date().toISOString() : null, nota: null
    });
    registrar({ portal: "coordinador", tipo: "CAMBIO", evento: "DEUDA_REGISTRADA", actorId: u.id,
      recurso: "deuda/" + nueva.id, nivel: bloquea ? "AVISO" : "INFO",
      detalle: "Deuda de " + soles(monto) + " registrada a " + p.codigo + ": " + concepto +
        (bloquea ? " · le cierra el acceso" : "") });
    if (bloquea) avisarRestriccion(p, nueva);
    avisar();
    return { ok: true, deuda: nueva };
  }

  /* El interruptor del acceso. Es la decisión que pide el requisito: la
     coordinación mira la deuda y dice si le cierra el laboratorio o no. */
  function cambiarBloqueoDeuda(id, datos, u) {
    if (!u || ["COORDINADOR", "ADMIN"].indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "El acceso a los laboratorios lo decide coordinación.");
    }
    const x = deuda(id);
    if (!x) return falla("REFERENCIA_REQUERIDA", "Esa deuda no existe.");
    if (x.estado !== "PENDIENTE") {
      return falla("SIN_PERMISO", "La deuda figura como " + (x.estado === "PAGADA" ? "pagada" : "exonerada") +
        ": ya no puede cerrarle el acceso a nadie.");
    }
    const bloquea = !!(datos && datos.bloquea);
    if (bloquea === !!x.bloqueaAcceso) return falla("FUERA_DE_RANGO", "No cambia nada.");
    const motivo = String((datos && datos.motivo) || "").trim();
    if (!motivo) {
      return falla("MOTIVO_REQUERIDO", bloquea
        ? "Escribe por qué esta deuda le cierra el acceso: es lo que el alumno va a leer cuando no pueda reservar."
        : "Escribe por qué se le devuelve el acceso: queda en el registro de la deuda.");
    }
    const p = usuario(x.alumnoId);
    const guardada = guardarDeuda(Object.assign({}, x, {
      bloqueaAcceso: bloquea,
      motivoBloqueo: bloquea ? motivo : null,
      bloqueadaPor: bloquea ? u.id : x.bloqueadaPor,
      bloqueadaEn: bloquea ? new Date().toISOString() : x.bloqueadaEn,
      liberadaPor: bloquea ? null : u.id,
      liberadaEn: bloquea ? null : new Date().toISOString(),
      liberacion: bloquea ? null : motivo
    }));
    registrar({ portal: "coordinador", tipo: "CAMBIO",
      evento: bloquea ? "ACCESO_RESTRINGIDO" : "ACCESO_DEVUELTO", actorId: u.id,
      recurso: "deuda/" + x.id, nivel: bloquea ? "AVISO" : "INFO",
      detalle: (p ? p.codigo : "Alumno " + x.alumnoId) + ": la deuda de " + soles(x.monto) +
        (bloquea ? " le cierra el acceso a los laboratorios. " : " ya no le cierra el acceso. ") + motivo });
    if (p) {
      if (bloquea) avisarRestriccion(p, guardada);
      else {
        notificar(p.id, "Ya puedes volver a reservar",
          "Coordinación levantó la restricción de tu deuda de " + soles(x.monto) + ". " + motivo, "ACCESO");
        if (M()) M().accesoDevuelto(p, x, motivo);
      }
    }
    avisar();
    return { ok: true, deuda: guardada };
  }

  function avisarRestriccion(p, x) {
    notificar(p.id, "No puedes reservar laboratorios",
      "Tienes una deuda pendiente de " + soles(saldoDeuda(x)) + " (" + x.concepto + ") y coordinación decidió que te " +
      "cierra el acceso a los laboratorios. Motivo: " + (x.motivoBloqueo || "—") +
      ". Se levanta al pagar en caja de la universidad o si el SAE la exonera.", "ACCESO");
    if (M()) M().accesoRestringido(p, x, saldoDeuda(x));
  }

  /* El SAE cierra una deuda cuando caja confirma el pago, o la exonera. Las
     de los reportes se cierran solas desde el cobro; esta es para las que
     registró coordinación a mano. */
  function cerrarDeuda(id, datos, u) {
    if (!u || ROLES_SAE.indexOf(u.rol) === -1) return falla("SIN_PERMISO", "Las deudas las cierra el SAE.");
    const x = deuda(id);
    if (!x) return falla("REFERENCIA_REQUERIDA", "Esa deuda no existe.");
    if (x.estado !== "PENDIENTE") {
      return falla("SIN_PERMISO", "Esa deuda ya figura como " + (x.estado === "PAGADA" ? "pagada" : "exonerada") + ".");
    }
    if (x.origen === "REPORTE_DANO") {
      return falla("SIN_PERMISO", "Esta deuda sale del reporte de daño N.º " + x.reporteId +
        ". Se cierra desde el cobro, en Mensajería, para que el reporte y la deuda digan lo mismo.");
    }
    const estadoNuevo = (datos && datos.estado) === "EXONERADA" ? "EXONERADA" : "PAGADA";
    if (estadoNuevo === "PAGADA" && METODOS_PAGO.indexOf(datos && datos.metodo) === -1) {
      return falla("DATO_INVALIDO", "Elige con qué pagó en caja: " + METODOS_PAGO.join(", ") + ".");
    }
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) {
      return falla("COMENTARIO_OBLIGATORIO", estadoNuevo === "PAGADA"
        ? "Escribe con qué comprobante de caja se confirma el pago."
        : "Escribe por qué se exonera la deuda.");
    }
    const guardada = guardarDeuda(Object.assign({}, x, {
      estado: estadoNuevo, bloqueaAcceso: false,
      cerradaEn: new Date().toISOString(), cerradaPor: u.id, cierreComentario: comentario,
      metodoPago: estadoNuevo === "PAGADA" ? datos.metodo : null
    }));
    const p = usuario(x.alumnoId);
    if (p) {
      notificar(p.id, estadoNuevo === "PAGADA" ? "Deuda pagada" : "Deuda exonerada",
        "Tu deuda de " + soles(x.monto) + " (" + x.concepto + ") quedó " +
        (estadoNuevo === "PAGADA" ? "pagada" : "exonerada") + ". " + comentario +
        (x.bloqueaAcceso ? " Con esto recuperas el acceso a los laboratorios." : ""));
      if (M()) M().deudaCerrada(p, x, estadoNuevo, comentario, !!x.bloqueaAcceso);
    }
    registrar({ portal: "sae", tipo: "CAMBIO", evento: "DEUDA_CERRADA", actorId: u.id,
      recurso: "deuda/" + x.id, detalle: "Deuda de " + soles(x.monto) + " de " + (p ? p.codigo : x.alumnoId) +
        " marcada como " + estadoNuevo.toLowerCase() + ". " + comentario });
    avisar();
    return { ok: true, deuda: guardada };
  }

  /* ---------- El acceso de un alumno, en un solo lugar ----------
     Junta las cuatro cosas que pueden cerrarle el laboratorio a alguien:
     la cuenta, la matrícula, la validación del padrón y la deuda. Devuelve
     todos los motivos y no solo el primero, porque un alumno fantasma con
     deuda tiene dos problemas y le sirve saber los dos.

       nivel  OK           puede reservar.
              RESTRINGIDO  entra al portal, no reserva.
              SIN_ACCESO   no debería ni entrar.

     Todas las pantallas que preguntan «¿puede reservar?» preguntan acá, y
     por eso no hay dos respuestas distintas en dos portales. */
  function accesoDeAlumno(p) {
    if (!p || p.rol !== "ALUMNO") return { ok: true, nivel: "OK", bloqueos: [] };
    const bloqueos = [];
    const v = validacionDe(p);

    if (!p.activo) {
      bloqueos.push({ codigo: "CUENTA_NO_ACTIVADA", nivel: "SIN_ACCESO", titulo: "La cuenta no está activada",
        detalle: "Todavía no creó su contraseña con el enlace que le mandó el SAE.",
        queHacer: "Pedirle al SAE que reenvíe el enlace de activación." });
    }
    /* Una cuenta bloqueada por intentos fallidos no puede ni entrar, así que
       tampoco puede reservar. Se listaba aparte del acceso y quedaba una
       contradicción a la vista: «Bloqueada» en una columna y «Puede
       reservar» en la de al lado. Es el único bloqueo que se suelta solo. */
    if (cuentaBloqueada(p)) {
      const min = minutosDeBloqueo(p);
      bloqueos.push({ codigo: "CUENTA_BLOQUEADA", nivel: "SIN_ACCESO", titulo: "La cuenta está bloqueada",
        detalle: "Quedó bloqueada por " + INTENTOS_PARA_BLOQUEO + " intentos fallidos y no puede entrar al portal.",
        queHacer: "Se suelta sola en " + min + (min === 1 ? " minuto" : " minutos") + ", o el SAE la desbloquea." });
    }
    if (v.estado === "NO_FIGURA") {
      bloqueos.push({ codigo: "ALUMNO_NO_VALIDADO", nivel: "SIN_ACCESO", titulo: "No figura en el padrón del ciclo",
        detalle: v.detalle,
        queHacer: "El SAE tiene que cargar su matrícula del padrón. Si no es alumno, coordinación le revoca el rol." });
    }
    if (v.estado === "RETIRADO" || (v.estado !== "NO_FIGURA" && !p.matriculado)) {
      bloqueos.push({ codigo: "MATRICULA_NO_VIGENTE", nivel: "SIN_ACCESO", titulo: "Sin matrícula vigente",
        detalle: "No figura matriculado en el ciclo " + D().ciclo.codigo + ".",
        queHacer: "Regularizar la matrícula en la universidad; después el SAE vuelve a cargar el padrón." });
    }
    if (v.estado === "EN_PROCESO") {
      bloqueos.push({ codigo: "VALIDACION_PENDIENTE", nivel: "RESTRINGIDO", titulo: "Matrícula en proceso",
        detalle: v.detalle,
        queHacer: "Esperar a que el padrón la confirme. El SAE puede volver a cargarlo para adelantarlo." });
    }
    if (!rolValidado(p)) {
      const a = asignacionDe(p);
      bloqueos.push({ codigo: "ROL_NO_VALIDADO", nivel: "RESTRINGIDO", titulo: "El rol de alumno no está validado",
        detalle: "El rol se asignó a mano" + (a.por ? " (" + nombre(a.por) + ")" : "") +
          " y coordinación todavía no lo revisó. Tener el rol no alcanza para entrar al laboratorio.",
        queHacer: "Coordinación lo confirma o lo revoca en Estudiantes → Validación institucional." });
    }
    const x = deudaBloqueante(p.id);
    if (x) {
      bloqueos.push({ codigo: "DEUDA_PENDIENTE", nivel: "RESTRINGIDO", titulo: "Deuda pendiente de " + soles(saldoDeuda(x)),
        detalle: x.concepto + ". " + (x.motivoBloqueo || ""),
        queHacer: "Pagar en caja de la universidad. Si no está de acuerdo, responder en el hilo del SAE.",
        deuda: x });
    }
    const sinAcceso = bloqueos.some(function (b) { return b.nivel === "SIN_ACCESO"; });
    return {
      ok: bloqueos.length === 0,
      nivel: sinAcceso ? "SIN_ACCESO" : bloqueos.length ? "RESTRINGIDO" : "OK",
      bloqueos: bloqueos, validacion: v
    };
  }

  function puedeReservar(p) { return accesoDeAlumno(p).ok; }

  /* El motivo dicho en una línea, para una tabla o una tostada. */
  function motivoSinAcceso(p) {
    const a = accesoDeAlumno(p);
    return a.ok ? null : a.bloqueos.map(function (b) { return b.titulo; }).join(" · ");
  }

  /* =======================================================================
     27. Plazo de descargo y sanciones
     -----------------------------------------------------------------------
     Un daño no es una sanción. Entre los dos va el plazo que el alumno tiene
     para explicarse ante el SAE, y ese plazo empieza cuando se le notifica,
     no cuando ocurrió el daño: antes de la notificación el alumno no sabe
     nada y no se le puede reprochar el silencio.

     La sanción solo se puede iniciar con el plazo vencido y sin descargo.
     Si respondió —aunque sea para discutir el monto—, el camino es el cobro
     y no la sanción. Eso no lo decide la pantalla: lo revisa
     `iniciarSancion()`.
     ======================================================================= */
  const PLAZO_DESCARGO_DIAS = 5;
  const DIA_MS = 24 * 3600 * 1000;

  function plazoVenceDe(rep) {
    if (!rep || !rep.notificadoEn) return null;
    if (rep.plazoVence) return new Date(rep.plazoVence);
    return new Date(new Date(rep.notificadoEn).getTime() + PLAZO_DESCARGO_DIAS * DIA_MS);
  }

  /* SIN_NOTIFICAR     el SAE todavía no le dijo nada: el plazo no corre.
     EN_PLAZO          corriendo, sin respuesta.
     RESPONDIDO        presentó su descargo dentro del plazo.
     RESPONDIDO_TARDE  respondió, pero después de que el plazo venciera.
     VENCIDO           se acabó y no respondió.

     Los dos últimos habilitan la sanción, y esa es la corrección: antes
     cualquier descargo devolvía RESPONDIDO, así que un alumno al que se le
     había vencido el plazo pulsaba «Presentar mi descargo» y la sanción
     quedaba bloqueada para siempre —justo lo que la sanción existe para
     castigar—. Además el expediente se contradecía solo: decía «Respondió»
     en verde al lado de «dejó pasar los cinco días sin responder».

     Llegar tarde sigue valiendo, y por eso la pantalla lo invita: el descargo
     se guarda, se lee y el SAE lo tiene delante al decidir. Lo que ya no hace
     es borrar el silencio que hubo durante los cinco días. */
  function estadoPlazo(rep) {
    if (!rep || !rep.notificadoEn) return "SIN_NOTIFICAR";
    if (rep.descargo) return rep.descargo.dentroDePlazo === false ? "RESPONDIDO_TARDE" : "RESPONDIDO";
    const vence = plazoVenceDe(rep);
    return vence && Date.now() > vence.getTime() ? "VENCIDO" : "EN_PLAZO";
  }
  /* Los estados que dejan iniciar una sanción: nadie respondió a tiempo. */
  function plazoHabilitaSancion(rep) {
    const e = estadoPlazo(rep);
    return e === "VENCIDO" || e === "RESPONDIDO_TARDE";
  }
  const PLAZO_TEXTO = {
    SIN_NOTIFICAR:    { texto: "Sin notificar",  clase: "estado-neutro" },
    EN_PLAZO:         { texto: "En plazo",       clase: "estado-espera" },
    RESPONDIDO:       { texto: "Respondió",      clase: "estado-ok" },
    RESPONDIDO_TARDE: { texto: "Respondió tarde", clase: "estado-espera" },
    VENCIDO:          { texto: "Plazo vencido",  clase: "estado-alto" }
  };
  /* Cuánto queda, dicho como lo diría una persona. */
  function restaDePlazo(rep) {
    const vence = plazoVenceDe(rep);
    if (!vence) return null;
    const ms = vence.getTime() - Date.now();
    const horas = Math.round(Math.abs(ms) / 3600000);
    const texto = horas < 24 ? duracion(horas * 60)
      : Math.round(horas / 24) + (Math.round(horas / 24) === 1 ? " día" : " días");
    return { ms: ms, vencido: ms <= 0, texto: texto, vence: vence };
  }

  /* El descargo del alumno. Lo llama su portal, y también se registra solo
     cuando responde en el hilo del cobro: el alumno no tiene por qué saber
     que hay un trámite distinto de escribirle al SAE. */
  function registrarDescargo(reporteId, texto, u) {
    if (!u || u.rol !== "ALUMNO") return falla("SIN_PERMISO", "El descargo lo presenta el alumno del reporte.");
    const rep = reporteDano(reporteId);
    if (!rep) return falla("REFERENCIA_REQUERIDA", "Ese reporte no existe.");
    if (rep.alumnoId !== u.id) return falla("SIN_PERMISO", "Ese reporte no está a tu nombre.");
    if (!rep.notificadoEn) return falla("SIN_PERMISO", "Todavía no se te notificó este reporte.");
    if (rep.descargo) return falla("SIN_PERMISO", "Ya presentaste tu descargo el " + fechaLarga(rep.descargo.en) + ".");
    const cuerpo = String(texto || "").trim();
    if (cuerpo.length < 10) {
      return falla("COMENTARIO_OBLIGATORIO", "Cuenta qué pasó con tus palabras: es lo que el SAE va a leer para decidir.");
    }
    const vence = plazoVenceDe(rep);
    const dentro = !vence || Date.now() <= vence.getTime();
    const guardado = guardarReporteDano(Object.assign({}, rep, {
      descargo: { texto: cuerpo, en: new Date().toISOString(), dentroDePlazo: dentro }
    }));
    /* El descargo va también al hilo del cobro: es la conversación donde el
       SAE lo está esperando. */
    const h = hiloDeReporte(rep.id);
    if (h && h.estado === "ABIERTA") {
      const r = C().responder(h.id, u, cuerpo);
      if (r.ok) marcarHiloVisto(r.hilo, u.id);
    }
    const sae = usuario(rep.notificadoPor) || D().usuarios.find(function (x) { return x.rol === "SAE" && x.activo; });
    if (sae) {
      notificar(sae.id, "Descargo del reporte N.º " + rep.id,
        nombre(u.id) + " presentó su descargo " + (dentro ? "dentro del plazo" : "fuera del plazo") + ".");
    }
    registrar({ portal: "alumno", tipo: "CAMBIO", evento: "DESCARGO_PRESENTADO", actorId: u.id,
      recurso: "reporte/" + rep.id, nivel: dentro ? "INFO" : "AVISO",
      detalle: "Descargo del reporte N.º " + rep.id + (dentro ? " dentro del plazo." : " fuera del plazo.") });
    /* Además del acuse, apaga el recordatorio de «te queda un día». */
    if (M()) M().descargoRecibido(guardado, dentro);
    avisar();
    return { ok: true, reporte: guardado, dentroDePlazo: dentro };
  }

  /* La sanción. Solo con el plazo vencido y sin descargo, y solo el SAE, que
     es quien le dio el plazo. Si la sanción es de suspensión, deja una deuda
     que le cierra el acceso: es el único camino por el que el sistema
     bloquea a alguien sin que coordinación toque el interruptor a mano, y es
     porque el alumno ya tuvo sus cinco días para evitarlo. */
  function iniciarSancion(reporteId, datos, u) {
    if (!u || ROLES_SAE.indexOf(u.rol) === -1) return falla("SIN_PERMISO", "La sanción la inicia el SAE.");
    const rep = reporteDano(reporteId);
    if (!rep) return falla("REFERENCIA_REQUERIDA", "Ese reporte no existe.");
    if (rep.sancion && rep.sancion.estado !== "ANULADA") {
      return falla("SIN_PERMISO", "El reporte N.º " + rep.id + " ya tiene una sanción " +
        rep.sancion.estado.toLowerCase() + ".");
    }
    const estado = estadoPlazo(rep);
    if (estado === "SIN_NOTIFICAR") {
      return falla("SIN_PERMISO", "Primero hay que notificarle el reporte: el plazo no empezó a correr.");
    }
    if (estado === "RESPONDIDO") {
      return falla("SIN_PERMISO", "El alumno presentó su descargo el " + fechaLarga(rep.descargo.en) +
        ", dentro del plazo. Con descargo a tiempo no se sanciona por silencio: lo que sigue es resolver el cobro.");
    }
    if (estado === "EN_PLAZO") {
      const r = restaDePlazo(rep);
      return falla("PLAZO_VIGENTE", "El plazo vence el " + fechaLarga(plazoVenceDe(rep)) +
        (r ? ", en " + r.texto : "") + ". Hasta entonces el alumno puede responder.");
    }
    const tipo = String((datos && datos.tipo) || "");
    if ((D().motivos.SANCION || []).indexOf(tipo) === -1) return falla("MOTIVO_REQUERIDO", "Elige el tipo de sanción.");
    const comentario = String((datos && datos.comentario) || "").trim();
    if (!comentario) {
      return falla("COMENTARIO_OBLIGATORIO", "Escribe en qué se basa la sanción: el alumno la va a leer y coordinación la puede revisar.");
    }
    const p = usuario(rep.alumnoId);
    if (!p) return falla("DESTINATARIO_NO_RESUELTO", "El alumno del reporte ya no tiene cuenta.");

    const ahora = new Date().toISOString();
    const suspende = tipo === "Suspensión del acceso a laboratorios";
    /* La deuda no se duplica: la del daño ya existe desde que se notificó, y
       lo que hace la suspensión es escalarla —pasa a origen SANCION y empieza
       a cerrar el acceso—. Si por lo que sea no existiera, se crea. */
    let nuevaDeuda = null;
    if (suspende) {
      const motivoBloqueo = "Dejó vencer el plazo de descargo sin responder y la sanción quedó aplicada.";
      const previa = deudaDeReporte(rep.id);
      nuevaDeuda = previa && previa.estado === "PENDIENTE"
        ? guardarDeuda(Object.assign({}, previa, {
            origen: "SANCION", bloqueaAcceso: true, motivoBloqueo: motivoBloqueo,
            bloqueadaPor: u.id, bloqueadaEn: ahora,
            concepto: "Sanción por no responder al reporte de daño N.º " + rep.id +
              " · " + previa.concepto
          }))
        : guardarDeuda({
            id: nuevaDeudaId(), alumnoId: p.id, origen: "SANCION", reporteId: rep.id,
            concepto: "Sanción por no responder al reporte de daño N.º " + rep.id,
            monto: redondear(rep.total), estado: "PENDIENTE", bloqueaAcceso: true,
            creadaEn: ahora, creadaPor: u.id, motivoBloqueo: motivoBloqueo,
            bloqueadaPor: u.id, bloqueadaEn: ahora, nota: null
          });
    }
    const guardado = guardarReporteDano(Object.assign({}, rep, {
      sancion: {
        estado: "APLICADA", tipo: tipo, comentario: comentario,
        iniciadaPor: u.id, iniciadaEn: ahora, aplicadaPor: u.id, aplicadaEn: ahora,
        deudaId: nuevaDeuda ? nuevaDeuda.id : null
      }
    }));
    /* Al alumno se le dice por su hilo y por la campana; a coordinación, por
       el canal que ya existe con el SAE, porque es quien la puede revisar. */
    const h = hiloDeReporte(rep.id);
    const aviso = "Sanción aplicada: " + tipo.toLowerCase() + ". Se te notificó el " +
      fechaLarga(rep.notificadoEn) + " y el plazo venció el " + fechaLarga(plazoVenceDe(rep)) +
      " sin respuesta. " + comentario +
      (suspende ? " Queda sin acceso a los laboratorios hasta que la deuda se pague o se exonere." : "");
    if (h) {
      C().mensajeAutomatico("SAE_ALUMNO_COBRO", aviso, { tipo: "REPORTE_DANO", id: rep.id }, h.participantes);
      marcarHiloVisto(h, u.id);
    }
    notificar(p.id, "Sanción aplicada · reporte N.º " + rep.id, aviso, "SANCION");
    if (M()) M().sancionAplicada(rep, tipo, comentario, suspende, plazoVenceDe(rep));
    const coord = D().usuarios.find(function (x) { return x.rol === "COORDINADOR" && x.activo; });
    if (coord) {
      const envio = C().mensajeAutomatico("COORDINADOR_SAE",
        "Sanción aplicada a " + nombre(p.id) + " (" + p.codigo + ") por el reporte de daño N.º " + rep.id +
        ": " + tipo.toLowerCase() + ". Plazo vencido el " + fechaLarga(plazoVenceDe(rep)) + " sin descargo. " + comentario,
        { tipo: "REPORTE_DANO", id: rep.id }, [coord.id, u.id]);
      if (envio.ok) marcarHiloVisto(envio.hilo, u.id);
    }
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("SANCION_APLICADA", p.id, rep.id);
    registrar({ portal: "sae", tipo: "CAMBIO", evento: "SANCION_APLICADA", actorId: u.id,
      recurso: "reporte/" + rep.id, nivel: "AVISO",
      detalle: "Sanción a " + p.codigo + " por el reporte N.º " + rep.id + ": " + tipo + ". " + comentario });
    avisar();
    return { ok: true, reporte: guardado, deuda: nuevaDeuda };
  }

  /* Coordinación puede revisar una sanción y dejarla sin efecto: es la
     corrección que el requisito pide, y de paso libera la deuda que la
     sanción dejó. */
  function anularSancion(reporteId, comentario, u) {
    if (!u || ["COORDINADOR", "ADMIN"].indexOf(u.rol) === -1) {
      return falla("SIN_PERMISO", "Una sanción la deja sin efecto coordinación o administración.");
    }
    const rep = reporteDano(reporteId);
    if (!rep) return falla("REFERENCIA_REQUERIDA", "Ese reporte no existe.");
    if (!rep.sancion || rep.sancion.estado === "ANULADA") {
      return falla("SIN_PERMISO", "Ese reporte no tiene una sanción vigente.");
    }
    const texto = String(comentario || "").trim();
    if (!texto) return falla("COMENTARIO_OBLIGATORIO", "Escribe por qué se deja sin efecto: queda en el expediente.");

    const ahora = new Date().toISOString();
    const guardado = guardarReporteDano(Object.assign({}, rep, {
      sancion: Object.assign({}, rep.sancion, {
        estado: "ANULADA", anuladaPor: u.id, anuladaEn: ahora, anulacion: texto
      })
    }));
    const x = rep.sancion.deudaId ? deuda(rep.sancion.deudaId) : null;
    if (x && x.estado === "PENDIENTE") {
      guardarDeuda(Object.assign({}, x, {
        estado: "EXONERADA", bloqueaAcceso: false, cerradaEn: ahora, cerradaPor: u.id,
        cierreComentario: "Sanción dejada sin efecto: " + texto
      }));
    }
    const p = usuario(rep.alumnoId);
    if (p) {
      notificar(p.id, "Sanción dejada sin efecto",
        "Coordinación revisó la sanción del reporte N.º " + rep.id + " y la dejó sin efecto. " + texto +
        (x ? " Con esto recuperas el acceso a los laboratorios." : ""), "ACCESO");
      if (M()) M().sancionAnulada(rep, texto, !!x);
    }
    registrar({ portal: u.rol === "ADMIN" ? "admin" : "coordinador", tipo: "CAMBIO", evento: "SANCION_ANULADA",
      actorId: u.id, recurso: "reporte/" + rep.id, nivel: "AVISO",
      detalle: "Sanción del reporte N.º " + rep.id + " dejada sin efecto: " + texto });
    avisar();
    return { ok: true, reporte: guardado };
  }

  /* Los reportes que ya se pueden sancionar: notificados, sin que nadie
     respondiera dentro del plazo y sin sanción. Es la lista que el SAE tiene
     que mirar y el contador de su pestaña. Entra también el que respondió
     tarde: el descargo se lee, pero no borra el silencio de los cinco días. */
  function reportesSancionables() {
    return reportesDano().filter(function (rep) {
      return plazoHabilitaSancion(rep) && (!rep.sancion || rep.sancion.estado === "ANULADA") &&
        rep.estado !== "PAGADO" && rep.estado !== "EXONERADO";
    });
  }
  function sanciones() {
    return reportesDano().filter(function (rep) { return !!rep.sancion; });
  }

  /* ---------- El historial de un alumno ----------
     Todo lo que el sistema sabe de él en una sola respuesta: sus daños con
     su plazo y su descargo, sus sanciones, sus deudas y sus inasistencias.
     Lo usan coordinación y el SAE, que son los que tienen que decidir con
     esto a la vista y no de memoria. */
  function historialDeAlumno(alumnoId) {
    const id = Number(alumnoId);
    const reportes = reportesDano().filter(function (r) { return r.alumnoId === id; });
    const misReservas = reservas().filter(function (r) { return (r.integrantes || []).indexOf(id) !== -1; });
    return {
      usuario: usuario(id),
      acceso: accesoDeAlumno(usuario(id)),
      reportes: reportes,
      sanciones: reportes.filter(function (r) { return !!r.sancion; }),
      deudas: deudasDe(id),
      totalPendiente: totalPendienteDe(id),
      inasistencias: misReservas.filter(function (r) {
        return r.estado === "CANCELADA" && r.cancelacion && r.cancelacion.origen === "INASISTENCIA";
      }),
      elementosDanados: misReservas.reduce(function (a, r) {
        return a.concat(elementosDe(r).filter(function (l) {
          return l.responsableId === id && (l.estado === "ROTO" || l.estado === "DANADO_PARCIAL");
        }).map(function (l) { return { reserva: r, linea: l }; }));
      }, []),
      reservas: misReservas.length,
      cumplidas: misReservas.filter(function (r) { return r.estado === "CUMPLIDA"; }).length
    };
  }

  /* ---------- La ficha académica, dibujada una sola vez ----------
     fichaAcademica(alumnoId, { acciones }) → nodo
     El expediente completo de un alumno: su acceso y por qué, su validación
     en el padrón, cómo se le asignó el rol, sus deudas, sus daños con el
     plazo y el descargo de cada uno, sus sanciones y sus inasistencias.

     La usan coordinación y el SAE, que son los dos que deciden sobre un
     alumno. Está acá y no en cada portal por la misma razón que `vistaHilo`:
     si se escribiera dos veces, tarde o temprano una de las dos versiones se
     olvidaría de mostrar la sanción, y la decisión se tomaría sin verla. */
  function fichaAcademica(alumnoId, op) {
    op = op || {};
    const h = historialDeAlumno(alumnoId);
    const p = h.usuario;
    if (!p) return vacio("Esa cuenta ya no existe", "");
    const v = h.acceso.validacion || validacionDe(p);
    const a = asignacionDe(p);
    const defV = VALIDACION[v.estado] || VALIDACION.NO_APLICA;

    function bloque(titulo, nota, hijos) {
      return el("section", { clase: "mt-4" }, [
        el("div", { clase: "entre" }, [
          el("h4", { texto: titulo }),
          nota ? el("span", { clase: "mini", texto: nota }) : null
        ]),
        el("div", { clase: "mt-2" }, hijos)
      ]);
    }

    return el("div", {}, [
      /* 1. Lo primero: puede entrar al laboratorio o no, y por qué. */
      el("div", { clase: h.acceso.ok ? "aviso aviso-ok" : "aviso aviso-alto", estilo: "display:block" }, [
        el("div", { clase: "entre" }, [
          el("span", { clase: "fila-apretada" }, [
            icono(h.acceso.ok ? "fa-circle-check" : "fa-ban"),
            el("strong", { clase: "fuerte", texto: h.acceso.ok
              ? "Puede reservar laboratorios"
              : h.acceso.nivel === "SIN_ACCESO" ? "No debería entrar al portal" : "Entra al portal, no puede reservar" })
          ]),
          estado(h.acceso.ok ? "DISPONIBLE" : "BLOQUEADA", h.acceso.ok ? "Con acceso" : "Restringido")
        ]),
        h.acceso.ok ? null : el("ul", { clase: "lista-motivos mt-2" }, h.acceso.bloqueos.map(function (b) {
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("strong", { clase: "fuerte", texto: b.titulo }),
              el("div", { clase: "mini mt-1", texto: b.detalle })
            ]),
            el("span", { clase: "mini nowrap", texto: b.codigo })
          ]);
        }))
      ]),

      /* 2. Quién dice que es alumno, y quién le dio el rol. */
      el("dl", { clase: "ficha-datos mt-4" }, [
        el("dt", { texto: "Código" }), el("dd", {}, [el("code", { clase: "codigo", texto: p.codigo })]),
        el("dt", { texto: "Correo" }), el("dd", { texto: p.correo || "—" }),
        el("dt", { texto: "Padrón del ciclo" }),
        el("dd", {}, [
          el("span", { clase: "estado " + defV.clase, texto: defV.texto }),
          el("div", { clase: "mini mt-1", texto: v.detalle })
        ]),
        el("dt", { texto: "Rol de alumno" }),
        el("dd", {}, [
          el("span", { clase: "fila-apretada" }, [
            el("span", { clase: "etiqueta etiqueta-contorno",
              texto: a.origen === "MANUAL" ? "Asignado a mano" : "Carga del padrón" }),
            a.validada ? estado("ACTIVA", "Validado") : estado("SIN_ACTIVAR", "Sin validar")
          ]),
          el("div", { clase: "mini mt-1", texto:
            (a.por ? "Lo asignó " + nombre(a.por) : "Lo asignó el sistema") +
            (a.en ? " " + cuando(a.en) : "") +
            (a.validada && a.validadaPor ? " · validado por " + nombre(a.validadaPor) +
              (a.validadaEn ? " " + cuando(a.validadaEn) : "") : "") }),
          a.motivo ? el("div", { clase: "sutil mt-1", texto: "«" + a.motivo + "»" }) : null
        ]),
        el("dt", { texto: "Reservas" }),
        el("dd", { texto: h.reservas + " en total · " + h.cumplidas + " cumplidas · " +
          h.inasistencias.length + (h.inasistencias.length === 1 ? " inasistencia" : " inasistencias") })
      ]),

      /* 3. Deudas. */
      bloque("Deudas", h.deudas.length
        ? totalPendienteDe(p.id) > 0 ? "pendiente: " + soles(h.totalPendiente) : "nada pendiente"
        : null,
        h.deudas.length
          ? [el("ul", { clase: "lista-filas" }, h.deudas.map(function (x) {
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("span", { clase: "fila-apretada" }, [
                    el("strong", { clase: "fuerte", texto: soles(x.monto) }),
                    el("span", { clase: "etiqueta etiqueta-contorno", texto: ORIGEN_DEUDA[x.origen] || x.origen }),
                    x.estado === "PENDIENTE" && Number(x.abonado) > 0
                      ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Abonó " + soles(x.abonado) + " · saldo " + soles(saldoDeuda(x)) }) : null,
                    x.bloqueaAcceso && x.estado === "PENDIENTE"
                      ? el("span", { clase: "etiqueta etiqueta-critica", texto: "Cierra el acceso" }) : null
                  ]),
                  el("div", { clase: "mini mt-1", texto: x.concepto }),
                  x.bloqueaAcceso && x.motivoBloqueo
                    ? el("div", { clase: "sutil mt-1", texto: "«" + x.motivoBloqueo + "»" }) : null,
                  x.cierreComentario ? el("div", { clase: "mini mt-1", texto: x.cierreComentario }) : null
                ]),
                el("span", { clase: "fila-apretada" }, [
                  estado(x.estado === "PENDIENTE" ? "PENDIENTE" : x.estado === "PAGADA" ? "PAGADO" : "EXONERADO",
                    x.estado === "PENDIENTE" ? "Pendiente" : x.estado === "PAGADA" ? "Pagada" : "Exonerada"),
                  op.accionDeuda ? op.accionDeuda(x) : null
                ])
              ]);
            }))]
          : [el("p", { clase: "sutil", texto: "Sin deudas registradas." })]),

      /* 4. Daños, con su plazo y su sanción. Es el historial que pide el
            requisito: qué pasó, cuándo se le dijo, si respondió y qué se
            decidió. */
      bloque("Daños y sanciones", h.reportes.length
        ? h.sanciones.length + (h.sanciones.length === 1 ? " sanción" : " sanciones") : null,
        h.reportes.length
          ? [el("div", {}, h.reportes.map(function (rep) {
              const r = reserva(rep.reservaId);
              const est = estadoPlazo(rep);
              const defP = PLAZO_TEXTO[est];
              const s = rep.sancion;
              return el("article", { clase: "tarjeta mb-3" }, [
                el("div", { clase: "tarjeta-cabeza" }, [
                  el("div", {}, [
                    el("span", { clase: "etiqueta etiqueta-contorno", texto: "Reporte N.º " + rep.id }),
                    el("h4", { clase: "mt-2", texto: (r ? r.codigo + " · " : "") + soles(rep.total) })
                  ]),
                  estado(rep.estado)
                ]),
                el("ul", { clase: "lista-filas mt-2" }, [
                  ["Ocurrió", rep.incidenteEn ? fechaLarga(rep.incidenteEn) : (r ? fechaLarga(r.inicio) : "—")],
                  ["Se reportó", rep.creadoEn ? fechaLarga(rep.creadoEn) + " · " + nombre(rep.reportadoPor) : "—"],
                  ["Se le notificó", rep.notificadoEn ? fechaLarga(rep.notificadoEn) + " · " + nombre(rep.notificadoPor) : "todavía no"],
                  ["Plazo para responder", rep.notificadoEn ? fechaLarga(plazoVenceDe(rep)) : "no empezó a correr"],
                  ["Respondió", rep.descargo
                    ? fechaLarga(rep.descargo.en) + (rep.descargo.dentroDePlazo ? " · dentro del plazo" : " · fuera del plazo")
                    : est === "VENCIDO" ? "no respondió" : "todavía no"]
                ].map(function (par) {
                  return el("li", {}, [
                    el("span", { clase: "crece mini", texto: par[0] }),
                    el("span", { clase: "mini derecha", texto: par[1] })
                  ]);
                })),
                el("div", { clase: "fila-apretada mt-2" }, [
                  el("span", { clase: "estado " + defP.clase, texto: defP.texto }),
                  s ? el("span", { clase: "etiqueta " + (s.estado === "ANULADA" ? "etiqueta-contorno" : "etiqueta-critica"),
                    texto: s.estado === "ANULADA" ? "Sanción sin efecto" : "Sanción: " + s.tipo }) : null
                ]),
                rep.descargo ? el("p", { clase: "sutil mt-2", texto: "Descargo: «" + rep.descargo.texto + "»" }) : null,
                s ? el("p", { clase: "mini mt-2", texto: (s.estado === "ANULADA"
                  ? "Dejada sin efecto por " + nombre(s.anuladaPor) + " " + cuando(s.anuladaEn) + ": " + s.anulacion
                  : "Aplicada por " + nombre(s.aplicadaPor) + " " + cuando(s.aplicadaEn) + ": " + s.comentario) }) : null,
                op.accionReporte ? el("div", { clase: "fila mt-3" }, [].concat(op.accionReporte(rep)).filter(Boolean)) : null
              ]);
            }))]
          : [el("p", { clase: "sutil", texto: "Sin reportes de daño." })]),

      /* 5. Lo que volvió dañado a su nombre sin llegar a reporte. */
      h.elementosDanados.length
        ? bloque("Elementos que volvieron dañados", null,
            [el("ul", { clase: "lista-filas" }, h.elementosDanados.map(function (x) {
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("strong", { clase: "fuerte", texto: textoLinea({ equipamientoId: x.linea.equipamientoId, cantidad: x.linea.afectados || 1 }) }),
                  el("div", { clase: "mini mt-1", texto: x.reserva.codigo + " · " + fechaLarga(x.reserva.inicio) +
                    (x.linea.comentario ? " · «" + x.linea.comentario + "»" : "") })
                ]),
                estado(x.linea.estado)
              ]);
            }))])
        : null,

      /* 6. Inasistencias. */
      h.inasistencias.length
        ? bloque("Inasistencias", "suman a la regla de 3 días",
            [el("ul", { clase: "lista-filas" }, h.inasistencias.map(function (r) {
              const lab = laboratorio(r.laboratorioId);
              return el("li", {}, [
                el("span", { clase: "crece", texto: r.codigo + " · " + (lab ? lab.aula + " · " : "") + fechaLarga(r.inicio) }),
                estado("CANCELADA", "No se presentó")
              ]);
            }))])
        : null
    ]);
  }

  /* =======================================================================
     28. Caja del SAE: ingresos, egresos y su historia
     -----------------------------------------------------------------------
     La caja no es una tabla que alguien llena a mano: sale de lo que ya
     pasa en el sistema. Una compra aceptada es un ingreso por venta, y si
     después la boleta se anula, es además una devolución. Un cobro por daño
     se paga en uno o varios abonos, y cada abono es un ingreso. Una deuda
     que registró coordinación y se paga es un ingreso por otros servicios.
     Lo único que se escribe a mano son los abonos —el SAE los registra
     cuando caja le confirma el pago— y los egresos que no salen de una
     anulación: un gasto de caja o una devolución acordada.

     Dos reglas, las mismas de la bitácora:

       1. Nada se borra. Un abono mal registrado no desaparece: se corrige
          o se anula, y cada corrección guarda quién, cuándo, el valor
          anterior, el nuevo y el motivo. El registro original no se toca;
          las correcciones se aplican encima al leer.
       2. Las cifras salen de una sola lista. El tablero, la tabla, los
          reportes y la exportación leen `movimientosCaja()`, así que no
          pueden decir cosas distintas.

     El día que exista la API: `GET /api/sae/caja/movimientos`,
     `POST /api/sae/caja/abonos`, `POST /api/sae/caja/egresos` y
     `POST /api/sae/caja/correcciones`.
     ======================================================================= */
  const CLAVE_EGRESOS_CAJA = "utplabs_caja_egresos";
  const CLAVE_CORRECCIONES_CAJA = "utplabs_caja_correcciones";

  /* Con qué se paga en caja, y con qué en el portal de pagos de la
     universidad, que no recibe efectivo. */
  const METODOS_PAGO = ["Efectivo", "Tarjeta", "Yape", "Plin", "Transferencia"];
  const METODOS_PAGO_WEB = ["Tarjeta", "Yape", "Plin", "Transferencia"];

  /* El tipo de cada movimiento y el grupo con el que se suma en el tablero. */
  const TIPOS_CAJA = {
    VENTA:      { texto: "Venta de materiales", grupo: "VENTAS" },
    REPARACION: { texto: "Pago por reparación", grupo: "DANOS" },
    REPOSICION: { texto: "Pago por reposición", grupo: "DANOS" },
    SERVICIO:   { texto: "Otros servicios",     grupo: "SERVICIOS" },
    DEVOLUCION: { texto: "Devolución",          grupo: "EGRESOS" },
    GASTO:      { texto: "Gasto de caja",       grupo: "EGRESOS" }
  };

  /* INGRESO y EGRESO mueven plata. POR_COBRAR es un saldo que todavía no
     entró y SIN_COBRO uno que se exoneró: están en la historia para que se
     vean, pero no suman en ninguna cifra de caja. */
  const SENTIDOS_CAJA = { INGRESO: "Ingreso", EGRESO: "Egreso", POR_COBRAR: "Por cobrar", SIN_COBRO: "Sin cobro" };

  const CAMPOS_CORRECCION = { monto: "Monto", metodo: "Método de pago", comprobante: "Comprobante", estado: "Estado" };

  function cuatro(n) { return String(n).padStart(4, "0"); }
  function isoDe(x) { return x ? d(x).toISOString() : new Date().toISOString(); }
  function seMueve(m) { return (m.sentido === "INGRESO" || m.sentido === "EGRESO") && m.estado !== "ANULADO"; }

  function egresosCaja() {
    return (D().egresosCaja || []).concat(leerGuardadas(CLAVE_EGRESOS_CAJA));
  }

  /* Las de `datos.js` son la historia previa, como en los movimientos del
     almacén; las de la demo se suman. En orden de llegada, que es el orden
     en que se aplican. */
  function correccionesCaja(movimientoId) {
    return (D().correccionesCaja || []).concat(leerGuardadas(CLAVE_CORRECCIONES_CAJA))
      .filter(function (x) { return !movimientoId || x.movimientoId === movimientoId; })
      .sort(function (a, b) { return String(a.en).localeCompare(String(b.en)); });
  }

  function corregir(mov) {
    const lista = correccionesCaja(mov.id);
    lista.forEach(function (c) {
      if (c.campo === "monto") mov.monto = redondear(c.nuevo);
      else if (c.campo === "metodo") mov.metodo = c.nuevo;
      else if (c.campo === "comprobante") mov.comprobante = c.nuevo;
      else if (c.campo === "estado") mov.estado = c.nuevo;
    });
    mov.correcciones = lista;
    return mov;
  }

  /* Los abonos de un cobro, ya corregidos. El prefijo es el del número de
     transacción: DAN-0001 para el reporte 1, SRV-0003 para la deuda 3. */
  function abonosDe(obj, prefijo) {
    return (obj.pagos || []).map(function (p, i) {
      return corregir({ id: prefijo + "-" + (i + 1), indice: i, monto: redondear(p.monto), metodo: p.metodo,
        comprobante: p.comprobante, estado: "PAGADO", fecha: isoDe(p.en), registradoPor: p.por || null });
    });
  }

  /* Cuánto vale un cobro, cuánto entró y cuánto falta. De acá sale si está
     pendiente, parcial, pagado o cancelado. `ref` es { clase, id } con
     clase REPORTE o DEUDA. */
  function cobroCaja(ref) {
    const esReporte = ref.clase === "REPORTE";
    const obj = esReporte ? reporteDano(ref.id) : deuda(ref.id);
    if (!obj) return null;
    const prefijo = (esReporte ? "DAN-" : "SRV-") + cuatro(obj.id);
    const total = redondear(esReporte ? obj.total : obj.monto);
    const abonos = abonosDe(obj, prefijo);
    const abonado = redondear(abonos.filter(function (a) { return a.estado !== "ANULADO"; })
      .reduce(function (t, a) { return t + a.monto; }, 0));
    const pagado = esReporte ? obj.estado === "PAGADO" : obj.estado === "PAGADA";
    const exonerado = esReporte ? obj.estado === "EXONERADO" : obj.estado === "EXONERADA";
    const resto = redondear(Math.max(0, total - abonado));
    return {
      ref: { clase: ref.clase, id: obj.id }, objeto: obj, prefijo: prefijo, total: total, abonos: abonos,
      abonado: abonado, resto: resto,
      pagado: pagado ? total : abonado,
      saldo: pagado || exonerado ? 0 : resto,
      exonerado: exonerado ? resto : 0,
      estado: pagado ? "PAGADO" : exonerado ? "CANCELADO" : abonado > 0 ? "PARCIAL" : "PENDIENTE",
      abierto: !pagado && !exonerado,
      /* Un daño se cobra recién cuando el alumno lo sabe. */
      cobrable: esReporte ? obj.estado === "NOTIFICADO" : obj.estado === "PENDIENTE" && obj.origen === "OTRO"
    };
  }

  /* Las filas de un cobro: un ingreso por abono, y al final lo que queda.
     Si se cerró como pagado y faltaba algo, lo que faltaba entró ese día;
     si se exoneró, lo que faltaba queda como cancelado; si sigue abierto,
     el saldo va por cobrar. */
  function filasDeCobro(lista, cb, base, op) {
    let acumulado = 0;
    cb.abonos.forEach(function (a) {
      if (a.estado !== "ANULADO") acumulado = redondear(acumulado + a.monto);
      lista.push(Object.assign({}, base, a, {
        sentido: "INGRESO",
        estado: a.estado === "ANULADO" ? "ANULADO" : acumulado >= cb.total - 0.004 ? "PAGADO" : "PARCIAL",
        corregible: cb.abierto ? { monto: true, metodo: true, comprobante: true, anular: true } : { metodo: true, comprobante: true }
      }));
    });
    if (cb.estado === "PAGADO" && cb.resto > 0.004) {
      lista.push(corregir(Object.assign({}, base, {
        id: cb.prefijo + "-C", sentido: "INGRESO", fecha: isoDe(op.cierreEn), monto: cb.resto,
        metodo: op.metodoCierre || null, comprobante: op.cierreComentario || null, estado: "PAGADO",
        registradoPor: op.cierrePor || null, corregible: { metodo: true, comprobante: true }
      })));
    } else if (cb.estado === "CANCELADO" && cb.resto > 0.004) {
      lista.push(corregir(Object.assign({}, base, {
        id: cb.prefijo + "-X", sentido: "SIN_COBRO", fecha: isoDe(op.cierreEn), monto: cb.resto,
        metodo: null, comprobante: op.cierreComentario || null, estado: "CANCELADO",
        registradoPor: op.cierrePor || null, corregible: {}
      })));
    } else if (cb.abierto && cb.saldo > 0.004) {
      lista.push(Object.assign({}, base, {
        id: cb.prefijo + "-S", sentido: "POR_COBRAR", fecha: isoDe(op.pendienteDesde), monto: cb.saldo,
        metodo: null, comprobante: null, estado: cb.abonado > 0 ? "PARCIAL" : "PENDIENTE",
        registradoPor: null, corregible: {}, correcciones: [], nota: op.nota || null
      }));
    }
  }

  /* GET /api/sae/caja/movimientos — la historia completa, la más reciente
     primero. Cada fila: id (el número de transacción), tipo, sentido,
     fecha, alumnoId, concepto, items (material o servicio, cantidad,
     precio), monto, metodo, comprobante, estado, registradoPor,
     laboratorioId, reservaId, origen { clase, id }, corregible y
     correcciones. */
  function movimientosCaja() {
    const lista = [];
    function labDe(r) { return r ? r.laboratorioId : null; }

    /* 1. Ventas. Cada compra aceptada entró por el portal de pagos. Si la
          boleta se anuló después, la venta queda y al lado va su devolución:
          la plata entró y salió, y las dos cosas pasaron. */
    compras().forEach(function (c) {
      if (c.estado !== "ACEPTADA" && c.estado !== "ANULADA") return;
      const r = reserva(c.reservaId);
      const items = c.detalle.map(function (x) {
        const p = producto(x.productoId);
        return { productoId: x.productoId, nombre: p ? p.nombre : "Producto", codigo: p ? p.sku : "",
          cantidad: x.cantidad, precio: x.precio, total: redondear(x.cantidad * x.precio) };
      });
      const total = redondear(totalCompra(c));
      const fechaVenta = isoDe(c.resueltaEn || (r ? r.inicio : null));
      const base = {
        alumnoId: c.alumnoId, items: items, cantidad: items.reduce(function (t, x) { return t + x.cantidad; }, 0),
        laboratorioId: labDe(r), reservaId: c.reservaId, origen: { clase: "COMPRA", id: c.id }, cargo: total
      };
      lista.push(corregir(Object.assign({}, base, {
        id: "VTA-" + cuatro(c.id), tipo: "VENTA", sentido: "INGRESO", fecha: fechaVenta,
        concepto: "Boleta " + (c.boleta || "sin código") + (r ? " · " + r.codigo : ""),
        monto: total, metodo: c.metodo || null, comprobante: c.boleta || null,
        estado: c.estado === "ANULADA" ? "DEVUELTA" : "PAGADO", registradoPor: null,
        corregible: { metodo: true }
      })));
      if (c.estado === "ANULADA") {
        lista.push(corregir(Object.assign({}, base, {
          id: "DEV-" + cuatro(c.id), tipo: "DEVOLUCION", sentido: "EGRESO", fecha: isoDe(c.anuladaEn || fechaVenta),
          concepto: "Devolución de la boleta " + (c.boleta || "sin código") + " anulada",
          monto: total, metodo: c.metodo || null, comprobante: c.boleta ? "Anulación " + c.boleta : null,
          estado: "PAGADO", registradoPor: null, corregible: { metodo: true, comprobante: true }
        })));
      }
    });

    /* 2. Daños. Si en el reporte hay algo roto del todo es una reposición;
          si todo es reparable, una reparación. */
    reportesDano().forEach(function (rep) {
      const cb = cobroCaja({ clase: "REPORTE", id: rep.id });
      const r = reserva(rep.reservaId);
      const items = rep.detalle.map(function (x) {
        const m = material(x.materialId), p = m ? producto(m.productoId) : null;
        return { nombre: p ? p.nombre : "Material", codigo: m ? m.codigo : "", cantidad: 1,
          precio: redondear(x.monto), total: redondear(x.monto), detalle: TIPO_DANO[x.tipo] || "" };
      });
      filasDeCobro(lista, cb, {
        tipo: rep.detalle.some(function (x) { return x.tipo === "ROTO_TOTAL"; }) ? "REPOSICION" : "REPARACION",
        alumnoId: rep.alumnoId, items: items, cantidad: items.length, laboratorioId: labDe(r), reservaId: rep.reservaId,
        origen: { clase: "REPORTE", id: rep.id }, cargo: cb.total,
        concepto: "Reporte de daño N.º " + rep.id + (r ? " · " + r.codigo : "")
      }, {
        cierreEn: rep.cerradoEn, cierrePor: rep.cerradoPor, cierreComentario: rep.cierreComentario,
        metodoCierre: rep.metodoPago, pendienteDesde: rep.notificadoEn || rep.creadoEn,
        nota: rep.estado === "ENVIADO_SAE" ? "Todavía no se le notificó al alumno: no se le puede cobrar." : null
      });
    });

    /* 3. Otros servicios: las deudas que registró coordinación a mano. Las
          de daño y de sanción ya están arriba, en su reporte: contarlas acá
          sería cobrar dos veces lo mismo. */
    deudas().forEach(function (x) {
      if (x.origen !== "OTRO") return;
      const cb = cobroCaja({ clase: "DEUDA", id: x.id });
      filasDeCobro(lista, cb, {
        tipo: "SERVICIO", alumnoId: x.alumnoId,
        items: [{ nombre: x.concepto, codigo: "", cantidad: 1, precio: cb.total, total: cb.total }], cantidad: 1,
        laboratorioId: null, reservaId: null, origen: { clase: "DEUDA", id: x.id }, cargo: cb.total, concepto: x.concepto
      }, {
        cierreEn: x.cerradaEn, cierrePor: x.cerradaPor, cierreComentario: x.cierreComentario,
        metodoCierre: x.metodoPago, pendienteDesde: x.creadaEn
      });
    });

    /* 4. Egresos escritos a mano. */
    egresosCaja().forEach(function (g) {
      const m = corregir({
        id: "EGR-" + cuatro(g.id), tipo: g.tipo === "DEVOLUCION" ? "DEVOLUCION" : "GASTO", sentido: "EGRESO",
        fecha: isoDe(g.en), alumnoId: g.alumnoId || null, concepto: g.concepto, cantidad: 1,
        monto: redondear(g.monto), metodo: g.metodo, comprobante: g.comprobante, estado: "PAGADO",
        registradoPor: g.por || null, laboratorioId: null, reservaId: null, origen: { clase: "EGRESO", id: g.id },
        cargo: redondear(g.monto), corregible: { monto: true, metodo: true, comprobante: true, anular: true }
      });
      m.items = [{ nombre: g.concepto, codigo: "", cantidad: 1, precio: m.monto, total: m.monto }];
      lista.push(m);
    });

    return lista.sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
  }

  function movimientoCaja(id) {
    return movimientosCaja().find(function (m) { return m.id === id; }) || null;
  }

  /* Las cifras de un rango [desde, hasta). Las fechas pueden ir en null
     para no acotar. `porCobrar` no depende del rango: es lo que se debe hoy. */
  function resumenCaja(desde, hasta, lista) {
    lista = lista || movimientosCaja();
    const a = desde ? d(desde).getTime() : -Infinity;
    const b = hasta ? d(hasta).getTime() : Infinity;
    const r = { ingresos: 0, egresos: 0, ventas: 0, danos: 0, servicios: 0, transacciones: 0,
      unidadesVendidas: 0, valorVendido: 0, porCobrar: 0, movimientos: [] };
    lista.forEach(function (m) {
      if (m.sentido === "POR_COBRAR") r.porCobrar += m.monto;
      const t = d(m.fecha).getTime();
      if (t < a || t >= b) return;
      r.movimientos.push(m);
      if (!seMueve(m)) return;
      r.transacciones++;
      if (m.sentido === "INGRESO") {
        r.ingresos += m.monto;
        const grupo = TIPOS_CAJA[m.tipo].grupo;
        if (grupo === "VENTAS") r.ventas += m.monto;
        else if (grupo === "DANOS") r.danos += m.monto;
        else if (grupo === "SERVICIOS") r.servicios += m.monto;
        if (m.tipo === "VENTA") { r.unidadesVendidas += m.cantidad; r.valorVendido += m.monto; }
      } else {
        r.egresos += m.monto;
        /* Lo devuelto de una boleta anulada no se vendió. */
        if (m.tipo === "DEVOLUCION" && m.origen.clase === "COMPRA") { r.unidadesVendidas -= m.cantidad; r.valorVendido -= m.monto; }
      }
    });
    ["ingresos", "egresos", "ventas", "danos", "servicios", "valorVendido", "porCobrar"].forEach(function (k) { r[k] = redondear(r[k]); });
    r.saldo = redondear(r.ingresos - r.egresos);
    return r;
  }

  /* La deuda del alumno lleva lo abonado, para que el saldo que lee él y el
     que ve coordinación sean el de la caja y no el monto original. */
  function sincronizarAbonado(ref) {
    const cb = cobroCaja(ref);
    if (!cb) return;
    const x = ref.clase === "REPORTE" ? deudaDeReporte(ref.id) : cb.objeto;
    if (x && Number(x.abonado || 0) !== cb.abonado) guardarDeuda(Object.assign({}, deuda(x.id), { abonado: cb.abonado }));
  }
  function saldoDeuda(x) { return redondear(Math.max(0, Number(x.monto || 0) - Number(x.abonado || 0))); }

  function sinPermisoCaja(u) {
    return !u || ROLES_SAE.indexOf(u.rol) === -1 ? falla("SIN_PERMISO", "La caja es del SAE.") : null;
  }
  function validarMetodo(m) { return METODOS_PAGO.indexOf(m) !== -1; }
  function validarComprobante(t) { return String(t || "").trim().length >= 3; }

  /* Cuando un abono completa el cobro, el cobro se cierra como siempre:
     el reporte con su hilo, o la deuda. Así la caja y la mensajería no
     pueden decir cosas distintas. */
  function cerrarDesdeCaja(cb, metodo, comprobante, u) {
    const texto = "Pagado en caja" + (cb.abonos.length > 1 ? " en " + cb.abonos.length + " abonos" : "") +
      ". Último comprobante: " + comprobante + ".";
    return cb.ref.clase === "REPORTE"
      ? cerrarCobro(cb.ref.id, { estado: "PAGADO", comentario: texto, metodo: metodo }, u)
      : cerrarDeuda(cb.ref.id, { estado: "PAGADA", comentario: texto, metodo: metodo }, u);
  }

  /* El aviso del abono en el hilo de cobro, si el cobro tiene uno abierto. */
  function avisarAbonoEnHilo(cb, texto, u) {
    if (cb.ref.clase !== "REPORTE" || !C()) return;
    const h = hiloDeReporte(cb.ref.id);
    if (!h || h.estado === "CERRADA") return;
    C().mensajeAutomatico("SAE_ALUMNO_COBRO", texto, { tipo: "REPORTE_DANO", id: cb.ref.id }, h.participantes);
    marcarHiloVisto(h, u.id);
  }

  /* POST /api/sae/caja/abonos — un pago, completo o parcial, de un daño o
     de otro servicio. El monto no puede pasar del saldo, y un daño no se
     cobra antes de notificárselo al alumno. */
  function registrarAbonoCaja(ref, datos, u) {
    const sinPermiso = sinPermisoCaja(u);
    if (sinPermiso) return sinPermiso;
    const cb = ref ? cobroCaja(ref) : null;
    if (!cb) return falla("REFERENCIA_REQUERIDA", "Ese cobro no existe.");
    const obj = cb.objeto;
    const delCobro = ref.clase === "REPORTE" ? "del reporte N.º " + obj.id : "de la deuda «" + obj.concepto + "»";
    if (!cb.abierto) {
      return falla("HILO_CERRADO", "El cobro " + delCobro + " ya figura como " +
        (cb.estado === "PAGADO" ? "pagado" : "cancelado") + ": no admite más pagos.");
    }
    if (!cb.cobrable) {
      return falla("SIN_PERMISO", ref.clase === "REPORTE"
        ? "Primero hay que notificarle el monto al alumno, en Mensajería: no se cobra un daño que nunca se avisó."
        : "Esta deuda sale de un reporte de daño: el pago se registra en el reporte.");
    }
    const monto = aSoles(datos && datos.monto);
    if (isNaN(monto) || monto <= 0) return falla("FUERA_DE_RANGO", "Escribe el monto con números, mayor que cero y con dos decimales como máximo.");
    if (monto > cb.saldo + 0.004) return falla("FUERA_DE_RANGO", "El saldo es " + soles(cb.saldo) + ": no se cobra más de lo que se debe.");
    if (!validarMetodo(datos.metodo)) return falla("DATO_INVALIDO", "Elige con qué pagó: " + METODOS_PAGO.join(", ") + ".");
    const comprobante = String(datos.comprobante || "").trim();
    if (!validarComprobante(comprobante)) return falla("COMENTARIO_OBLIGATORIO", "Escribe el número de comprobante o de operación que dio caja.");

    const abono = { monto: monto, metodo: datos.metodo, comprobante: comprobante, en: new Date().toISOString(), por: u.id };
    const pagos = (obj.pagos || []).concat([abono]);
    if (ref.clase === "REPORTE") guardarReporteDano(Object.assign({}, obj, { pagos: pagos }));
    else guardarDeuda(Object.assign({}, obj, { pagos: pagos }));
    sincronizarAbonado(cb.ref);

    const despues = cobroCaja(cb.ref);
    const completo = despues.resto <= 0.004;
    registrar({ portal: "sae", tipo: "CAMBIO", evento: "CAJA_ABONO", actorId: u.id,
      recurso: (ref.clase === "REPORTE" ? "reporte-dano/" : "deuda/") + obj.id,
      detalle: "Abono de " + soles(monto) + " por " + datos.metodo + " (" + comprobante + ") al cobro " + delCobro +
        " de " + nombre(obj.alumnoId) + ". " + (completo ? "Cobro completo." : "Saldo: " + soles(despues.resto) + ".") });

    if (completo) {
      const cierre = cerrarDesdeCaja(despues, datos.metodo, comprobante, u);
      if (!cierre.ok) return cierre;
    } else {
      const texto = "Abono registrado en caja: " + soles(monto) + " por " + datos.metodo + " (" + comprobante + "). " +
        "Lleva pagado " + soles(despues.abonado) + " de " + soles(despues.total) + "; el saldo es " + soles(despues.resto) + ".";
      avisarAbonoEnHilo(despues, texto, u);
      notificar(obj.alumnoId, "Abono registrado", texto);
      if (M()) M().abonoRegistrado(obj.alumnoId, delCobro, abono, despues);
    }
    avisar();
    return { ok: true, completo: completo, cobro: cobroCaja(cb.ref) };
  }

  /* POST /api/sae/caja/egresos — un gasto de caja o una devolución que no
     sale de una boleta anulada (esas se registran solas). */
  function registrarEgresoCaja(datos, u) {
    const sinPermiso = sinPermisoCaja(u);
    if (sinPermiso) return sinPermiso;
    datos = datos || {};
    const tipo = datos.tipo === "DEVOLUCION" ? "DEVOLUCION" : "GASTO";
    const concepto = String(datos.concepto || "").trim();
    if (concepto.length < 5) return falla("COMENTARIO_OBLIGATORIO", "Escribe en qué se usó la plata: queda en la historia de caja.");
    const monto = aSoles(datos.monto);
    if (isNaN(monto) || monto <= 0 || monto > 100000) return falla("FUERA_DE_RANGO", "El monto va entre S/ 0.01 y S/ 100000.00, con dos decimales como máximo.");
    if (!validarMetodo(datos.metodo)) return falla("DATO_INVALIDO", "Elige cómo salió la plata: " + METODOS_PAGO.join(", ") + ".");
    const comprobante = String(datos.comprobante || "").trim();
    if (!validarComprobante(comprobante)) return falla("COMENTARIO_OBLIGATORIO", "Escribe el número del comprobante del egreso.");
    let alumnoId = null;
    if (tipo === "DEVOLUCION") {
      const p = usuario(datos.alumnoId);
      if (!p || p.rol !== "ALUMNO") return falla("REFERENCIA_REQUERIDA", "Una devolución va a un alumno: elige a quién.");
      alumnoId = p.id;
    }
    const lista = leerGuardadas(CLAVE_EGRESOS_CAJA);
    const nuevo = {
      id: egresosCaja().reduce(function (m, g) { return Math.max(m, Number(g.id) || 0); }, 0) + 1,
      tipo: tipo, concepto: concepto, monto: monto, metodo: datos.metodo, comprobante: comprobante,
      alumnoId: alumnoId, en: new Date().toISOString(), por: u.id
    };
    lista.push(nuevo);
    escribirGuardadas(CLAVE_EGRESOS_CAJA, lista);
    registrar({ portal: "sae", tipo: "CAMBIO", evento: "CAJA_EGRESO", actorId: u.id, recurso: "caja/egreso/" + nuevo.id,
      detalle: TIPOS_CAJA[tipo].texto + " de " + soles(monto) + " por " + datos.metodo + " (" + comprobante + "): " + concepto +
        (alumnoId ? " · " + nombre(alumnoId) : "") });
    avisar();
    return { ok: true, egreso: nuevo, movimiento: movimientoCaja("EGR-" + cuatro(nuevo.id)) };
  }

  /* POST /api/sae/caja/correcciones — cambia el método, el comprobante o
     el monto de un movimiento, o lo anula. Lo que se puede tocar depende de
     la fila (`corregible`): una venta solo su método, porque el monto lo
     fijó la boleta; un abono de un cobro ya cerrado, tampoco su monto,
     porque el cierre ya se le avisó al alumno. Si hubo un error ahí, se
     corrige con un egreso. */
  function corregirMovimientoCaja(id, cambios, motivo, u) {
    const sinPermiso = sinPermisoCaja(u);
    if (sinPermiso) return sinPermiso;
    const m = movimientoCaja(id);
    if (!m) return falla("REFERENCIA_REQUERIDA", "Ese movimiento no existe.");
    if (m.estado === "ANULADO") return falla("SIN_PERMISO", "El movimiento " + m.id + " está anulado: ya no se corrige.");
    const puede = m.corregible || {};
    const texto = String(motivo || "").trim();
    if (texto.length < 5) return falla("MOTIVO_REQUERIDO", "Escribe por qué se corrige: queda en el registro de correcciones.");
    cambios = cambios || {};

    const nuevas = [];
    function anotar(campo, anterior, nuevo) {
      nuevas.push({ movimientoId: m.id, campo: campo, anterior: anterior, nuevo: nuevo, motivo: texto,
        por: u.id, en: new Date().toISOString() });
    }
    if (cambios.anular) {
      if (!puede.anular) return falla("SIN_PERMISO", "Este movimiento no se anula: corrige sus datos o registra un egreso.");
      anotar("estado", m.estado, "ANULADO");
    } else {
      if (cambios.metodo !== undefined && cambios.metodo !== m.metodo) {
        if (!puede.metodo) return falla("SIN_PERMISO", "El método de pago de este movimiento no se corrige.");
        if (!validarMetodo(cambios.metodo)) return falla("DATO_INVALIDO", "Elige un método de pago de la lista.");
        anotar("metodo", m.metodo, cambios.metodo);
      }
      if (cambios.comprobante !== undefined && String(cambios.comprobante).trim() !== (m.comprobante || "")) {
        if (!puede.comprobante) return falla("SIN_PERMISO", "El comprobante de este movimiento no se corrige.");
        if (!validarComprobante(cambios.comprobante)) return falla("COMENTARIO_OBLIGATORIO", "El comprobante tiene que tener al menos 3 caracteres.");
        anotar("comprobante", m.comprobante, String(cambios.comprobante).trim());
      }
      if (cambios.monto !== undefined && String(cambios.monto).trim() !== "") {
        const nuevo = aSoles(cambios.monto);
        if (nuevo !== m.monto) {
          if (!puede.monto) return falla("SIN_PERMISO", "El monto de este movimiento no se corrige: si hubo un error, registra un egreso.");
          if (isNaN(nuevo) || nuevo <= 0) return falla("FUERA_DE_RANGO", "El monto corregido tiene que ser mayor que cero, con dos decimales como máximo.");
          if (m.origen.clase === "REPORTE" || m.origen.clase === "DEUDA") {
            const cb = cobroCaja(m.origen);
            if (nuevo > m.monto + cb.saldo + 0.004) {
              return falla("FUERA_DE_RANGO", "Con ese monto se cobraría más de lo que se debe: el máximo es " + soles(m.monto + cb.saldo) + ".");
            }
          }
          anotar("monto", m.monto, nuevo);
        }
      }
    }
    if (!nuevas.length) return falla("DATO_INVALIDO", "No cambia nada.");

    const lista = leerGuardadas(CLAVE_CORRECCIONES_CAJA);
    const base = correccionesCaja().reduce(function (mx, c) { return Math.max(mx, Number(c.id) || 0); }, 0);
    nuevas.forEach(function (c, i) { lista.push(Object.assign({ id: base + i + 1 }, c)); });
    escribirGuardadas(CLAVE_CORRECCIONES_CAJA, lista);

    registrar({ portal: "sae", tipo: "CAMBIO", evento: "CAJA_CORRECCION", actorId: u.id, nivel: "AVISO",
      recurso: "caja/" + m.id,
      detalle: m.id + ": " + nuevas.map(function (c) {
        return CAMPOS_CORRECCION[c.campo] + " " + (c.anterior === null || c.anterior === undefined ? "—" : c.anterior) + " → " + c.nuevo;
      }).join("; ") + ". Motivo: " + texto });

    /* Si se corrigió un abono, el saldo del cobro cambia: la deuda del
       alumno se pone al día, y si con eso el cobro quedó completo, se
       cierra como cualquier otro. */
    if (m.origen.clase === "REPORTE" || m.origen.clase === "DEUDA") {
      sincronizarAbonado(m.origen);
      const cb = cobroCaja(m.origen);
      if (cb.abierto && cb.cobrable && cb.resto <= 0.004 && cb.abonado > 0) {
        const ultimo = cb.abonos.filter(function (a) { return a.estado !== "ANULADO"; }).pop();
        const cierre = cerrarDesdeCaja(cb, ultimo.metodo, ultimo.comprobante, u);
        if (!cierre.ok) return cierre;
      }
    }
    avisar();
    return { ok: true, movimiento: movimientoCaja(m.id), correcciones: nuevas };
  }

  /* =======================================================================
     15. La burbuja de chat del personal
     -----------------------------------------------------------------------
     burbujaChat(usuario, { canales }) — abajo a la derecha, en todas las
     páginas del portal, con el contador de no leídos.

     Las pestañas no se escriben a mano: salen de los canales que la matriz
     le da a ese rol (`canalesDe`). Si entre dos roles no hay canal —el
     encargado y el SAE—, esa pestaña no existe y no se dibuja, ni siquiera
     apagada. `canales` deja elegir un subconjunto: el SAE, por ejemplo,
     lleva las bandejas de alumnos en su vista completa y no en la burbuja.

     Canal abierto: una conversación por cada persona del otro rol, que nace
     con el primer mensaje. Canal guiado o dirigido: la lista de hilos que le
     tocan, y quien atiende un hilo guiado lo puede cerrar con resultado. */
  const ROL_PESTANA = { COORDINADOR: "Coordinación", ADMIN: "Administración", SAE: "SAE",
    ENCARGADO: "Encargados", ALUMNO: "Alumnos" };

  function burbujaChat(yo, op) {
    op = op || {};
    const canales = C().canalesDe(yo.rol).filter(c => !op.canales || op.canales.indexOf(c.codigo) !== -1);

    const pestanas = canales.map(function (c) {
      return c.nivel === "ABIERTO"
        ? { id: c.codigo, canal: c, titulo: ROL_PESTANA[c.otroRol] || c.otroRol }
        : { id: c.codigo, canal: c, titulo: c.titulo };
    });

    let activa = pestanas.length ? pestanas[0].id : null;
    let hiloAbierto = null;      // id del hilo mostrado en una pestaña con lista
    let contraparte = null;      // id de la persona elegida en un canal abierto con varias

    const punto = el("span", { clase: "punto-aviso", hidden: true });
    const boton = el("button", { clase: "burbuja-boton", type: "button", "aria-expanded": "false",
      "aria-controls": "burbujaChat", "aria-label": "Abrir el chat" }, [icono("fa-comments"), punto]);
    const barra = el("div", { clase: "burbuja-pestanas", role: "tablist", "aria-label": "Conversaciones" });
    const cuerpo = el("div", { clase: "burbuja-cuerpo" });
    const caja = el("div", { clase: "burbuja-caja burbuja-chat", id: "burbujaChat", hidden: true, role: "dialog", "aria-label": "Chat" }, [
      el("div", { clase: "burbuja-caja-cabeza" }, [
        el("div", {}, [
          el("strong", { texto: "Chat" }),
          el("div", { clase: "mini", estilo: "color:#a8a8a8", texto: "Solo los canales permitidos" })
        ]),
        el("button", { clase: "btn btn-fantasma btn-chico", type: "button", texto: "Cerrar", estilo: "color:#fff",
          onclick: function () { alternar(false); } })
      ]),
      barra,
      cuerpo
    ]);

    function hilosDePestana(p) {
      return C().hilosDe(yo.id).filter(h => h.canal === p.canal.codigo);
    }
    function noLeidosPestana(p) {
      return hilosDePestana(p).reduce((n, h) => n + noLeidosEnHilo(h, yo.id), 0);
    }
    function contrapartes(p) {
      return D().usuarios.filter(x => x.rol === p.canal.otroRol && x.activo);
    }

    function pintarBarra() {
      vaciar(barra);
      pestanas.forEach(function (p) {
        const n = noLeidosPestana(p);
        barra.appendChild(el("button", {
          clase: "burbuja-pestana" + (p.id === activa ? " activa" : ""), type: "button", role: "tab",
          "aria-selected": p.id === activa ? "true" : "false",
          onclick: function () { activa = p.id; hiloAbierto = null; contraparte = null; pintar(); }
        }, [p.titulo, n ? el("span", { clase: "punto-aviso" }, [String(n), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null]));
      });
    }

    function volver(texto, accion) {
      return el("button", { clase: "enlace burbuja-volver", type: "button", onclick: accion },
        [icono("fa-arrow-left"), document.createTextNode(" " + texto)]);
    }

    /* Una conversación de canal abierto con una persona: la que existe, o
       el formulario para escribir el primer mensaje. */
    function conversacionCon(p, otroId, conVolver) {
      const h = C().conversacionEntre(p.canal.codigo, yo.id, otroId);
      if (h) {
        marcarHiloVisto(h, yo.id);
        return [
          conVolver ? volver("Todas", function () { contraparte = null; pintar(); }) : null,
          vistaHilo(h, yo, { alCambiar: pintar })
        ];
      }
      const texto = el("textarea", { id: "burbujaPrimero", rows: "3", placeholder: "Escribe el primer mensaje" });
      const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
      return [
        conVolver ? volver("Todas", function () { contraparte = null; pintar(); }) : null,
        el("div", { clase: "burbuja-nuevo" }, [
          vacio("Todavía no hay conversación",
            "Escríbele para empezar."),
          el("form", { clase: "pila", estilo: "gap:var(--e2)", novalidate: true, onsubmit: function (ev) {
            ev.preventDefault();
            const r = C().abrirConversacion(yo, p.canal.codigo, otroId, texto.value);
            if (!r.ok) { error.hidden = false; error.textContent = textoError(r); return; }
            marcarHiloVisto(r.hilo, yo.id);
            pintar();
          } }, [
            el("label", { clase: "sr-solo", for: texto.id, texto: "Primer mensaje" }),
            texto, error,
            el("button", { clase: "btn btn-primario btn-chico", type: "submit", texto: "Enviar" })
          ])
        ])
      ];
    }

    function itemHilo(h, alElegir) {
      const n = noLeidosEnHilo(h, yo.id);
      const otro = h.participantes.find(x => x !== yo.id);
      const ultimo = h.mensajes[h.mensajes.length - 1];
      const ref = h.referencia && h.referencia.tipo === "RESERVA" ? reserva(h.referencia.id) : null;
      return el("button", { clase: "hilo" + (h.estado === "CERRADA" ? " hilo-cerrado" : ""), type: "button", onclick: alElegir }, [
        el("span", { clase: "hilo-linea" }, [
          el("span", { clase: "hilo-titulo", texto: typeof otro === "number" ? nombre(otro) : tituloHilo(h) }),
          el("span", { clase: "fila-apretada" }, [
            n ? el("span", { clase: "punto-aviso" }, [String(n), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null,
            h.estado === "CERRADA" ? estado(h.resultado || "CERRADA") : null
          ])
        ]),
        el("span", { clase: "mini", texto: (ref ? ref.codigo + " · " : "") + cuando(C().ultimoTs(h)) }),
        ultimo ? el("span", { clase: "hilo-resumen", texto: ultimo.texto }) : null
      ]);
    }

    function pintarCuerpo() {
      const p = pestanas.find(x => x.id === activa);
      if (!p) { poner(cuerpo, vacio("Sin canales", "Sin chats en este portal.")); return; }

      if (p.canal.nivel === "ABIERTO") {
        const personas = contrapartes(p);
        if (personas.length === 1) { poner(cuerpo, conversacionCon(p, personas[0].id, false)); return; }
        if (contraparte) { poner(cuerpo, conversacionCon(p, contraparte, true)); return; }
        poner(cuerpo, personas.length
          ? [el("div", { clase: "mensajeria-lista" }, personas.map(function (x) {
              const h = C().conversacionEntre(p.canal.codigo, yo.id, x.id);
              return h ? itemHilo(h, function () { contraparte = x.id; pintar(); })
                : el("button", { clase: "hilo", type: "button", onclick: function () { contraparte = x.id; pintar(); } }, [
                    el("span", { clase: "hilo-titulo", texto: nombre(x.id) }),
                    el("span", { clase: "mini", texto: "Sin mensajes todavía" })
                  ]);
            }))]
          : [vacio("No hay nadie con ese rol", "Nadie activo en este canal.")]);
        return;
      }

      /* Guiado o dirigido: lista de hilos, abiertos primero. */
      const hilos = hilosDePestana(p).sort(function (a, b) {
        if (a.estado !== b.estado) return a.estado === "ABIERTA" ? -1 : 1;
        return C().ultimoTs(b).localeCompare(C().ultimoTs(a));
      });
      const h = hiloAbierto ? hilos.find(x => x.id === hiloAbierto) : null;
      if (h) {
        marcarHiloVisto(h, yo.id);
        poner(cuerpo, [
          volver("Todos los hilos", function () { hiloAbierto = null; pintar(); }),
          vistaHilo(h, yo, {
            puedeCerrar: C().puedeCerrar(h, yo),
            alCambiar: pintar
          })
        ]);
        return;
      }
      poner(cuerpo, hilos.length
        ? [el("div", { clase: "mensajeria-lista" }, hilos.map(function (x) {
            return itemHilo(x, function () { hiloAbierto = x.id; pintar(); });
          }))]
        : [vacio("Sin hilos", "Aquí verás tus hilos.")]);
    }

    function pintarContador() {
      const n = pestanas.reduce((t, p) => t + noLeidosPestana(p), 0);
      punto.hidden = n <= 0;
      punto.textContent = n > 9 ? "9+" : String(n);
      boton.setAttribute("aria-label", n ? "Abrir el chat, " + n + " sin leer" : "Abrir el chat");
    }

    /* El cuerpo va primero: abrir una conversación la marca como leída, y
       las pestañas y el botón tienen que mostrar la cuenta ya descontada. */
    function pintar() {
      if (!caja.hidden) {
        pintarCuerpo();
        pintarBarra();
      }
      pintarContador();
    }

    function alternar(abrir) {
      caja.hidden = !abrir;
      boton.setAttribute("aria-expanded", abrir ? "true" : "false");
      if (abrir) { pintar(); const f = caja.querySelector("textarea, button.burbuja-pestana"); if (f) f.focus(); }
    }

    boton.addEventListener("click", function () { alternar(caja.hidden); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !caja.hidden && !document.querySelector(".modal-fondo")) { alternar(false); boton.focus(); }
    });
    /* Con el chat abierto no se repinta en cada aviso: se perdería lo que
       uno está escribiendo. Solo el contador. */
    window.addEventListener("utplabs:avisos", pintarContador);
    pintarContador();

    return el("div", { clase: "burbuja" }, [caja, boton]);
  }

  /* Antes de que cualquier pantalla lea datos. */
  hidratar();
  relojDelSistema();
  setInterval(relojDelSistema, 60000);

  /* ======================================================================= */
  window.UI = {
    PORTALES: PORTALES, ROLES: ROLES, ESTADOS: ESTADOS,
    GRUPO_MIN: GRUPO_MIN, GRUPO_MAX: GRUPO_MAX, menuUsuario: menuUsuario,
    el: el, vaciar: vaciar, poner: poner, icono: icono, logo: logo, campo: campo,
    hh: hh, fecha: fecha, fechaLarga: fechaLarga, rango: rango, hace: hace,
    soles: soles, duracion: duracion, reloj: reloj, iniciales: iniciales,
    DIAS: DIAS, DIAS_CORTOS: DIAS_CORTOS, MESES: MESES,
    usuario: usuario, nombre: nombre, laboratorio: laboratorio, tipoDe: tipoDe,
    sede: sede, producto: producto, material: material, reserva: reserva,
    equipamientoDe: equipamientoDe, clasesDe: clasesDe, reservas: reservas, compras: compras,
    guardarReserva: guardarReserva, guardarCompra: guardarCompra, comprasDe: comprasDe,
    nuevaReservaId: nuevaReservaId, nuevaCompraId: nuevaCompraId,
    codigoReserva: codigoReserva, codigoBoleta: codigoBoleta,
    claseEn: claseEn, reservaEn: reservaEn, minutosDe: minutosDe, minutosEn: minutosEn,
    mantenimientoDe: mantenimientoDe, mantenimientoEn: mantenimientoEn,
    atiendeEl: atiendeEl, DIA_SIN_ATENCION: DIA_SIN_ATENCION,
    retirarBoleta: retirarBoleta, reemplazarMaterial: reemplazarMaterial,
    guardarInventarioDeAula: guardarInventarioDeAula,
    estado: estado, vacio: vacio, cargando: cargando, masInfo: masInfo, esqueleto: esqueleto, pendiente: pendiente,
    cancelacionPendiente: cancelacionPendiente, cancelacionRevertible: cancelacionRevertible,
    cancelarReservaAlumno: cancelarReservaAlumno,
    sesion: sesion, guardarSesion: guardarSesion, cerrarSesion: cerrarSesion,
    autenticar: autenticar, abrirPorSso: abrirPorSso, ssoVigente: ssoVigente,
    tostada: tostada, modal: modal, confirmarClave: confirmarClave,
    pintarLogin: pintarLogin, ayudaAcceso: ayudaAcceso, iniciarPortal: iniciarPortal,
    ERRORES: ERRORES, textoError: textoError, cuando: cuando, avisar: avisar,
    notificacionesDe: notificacionesDe, notificar: notificar, marcarNotificacionesLeidas: marcarNotificacionesLeidas,
    noLeidosEnHilo: noLeidosEnHilo, noLeidosDe: noLeidosDe, marcarHiloVisto: marcarHiloVisto,
    adjuntosDeHilo: adjuntosDeHilo, guardarAdjuntos: guardarAdjuntos, selectorAdjuntos: selectorAdjuntos,
    tituloHilo: tituloHilo, vistaHilo: vistaHilo, ROL_FIRMA: ROL_FIRMA,
    guardarMaterial: guardarMaterial, guardarProducto: guardarProducto, materialPorCodigo: materialPorCodigo,
    reservaPorCodigo: reservaPorCodigo, compraPorBoleta: compraPorBoleta,
    movimientos: movimientos, registrarMovimiento: registrarMovimiento, burbujaChat: burbujaChat,
    TOLERANCIA_MIN: TOLERANCIA_MIN, finDeTolerancia: finDeTolerancia, anfitrionMarcado: anfitrionMarcado,
    guardarLaboratorio: guardarLaboratorio, nuevoLaboratorioId: nuevoLaboratorioId, FOTO_POR_TIPO: FOTO_POR_TIPO,
    cierres: cierres, guardarCierre: guardarCierre, nuevoCierreId: nuevoCierreId, cierreEn: cierreEn,
    guardarCiclo: guardarCiclo, evaluaciones: evaluaciones, guardarEvaluacion: guardarEvaluacion,
    encargadosLibres: encargadosLibres, aprobarReserva: aprobarReserva, rechazarReserva: rechazarReserva,
    cancelarReserva: cancelarReserva, anularBoletas: anularBoletas, relojDelSistema: relojDelSistema,
    horarioSemanal: horarioSemanal, lunesDe: lunesDe, DIAS_LABORABLES: DIAS_LABORABLES,
    toleranciaVencida: toleranciaVencida, cancelarPorInasistencia: cancelarPorInasistencia,
    hoja: hoja, MAX_EVIDENCIAS: MAX_EVIDENCIAS, TIPO_DANO: TIPO_DANO,
    normalizar: normalizar, aSoles: aSoles, TIPOS_MOVIMIENTO: TIPOS_MOVIMIENTO, SECCION_POR_TIPO: SECCION_POR_TIPO,
    reservaEnCurso: reservaEnCurso, siguientesCodigos: siguientesCodigos, comprometidasDe: comprometidasDe,
    pedidosPendientes: pedidosPendientes, llegadaDePedido: llegadaDePedido, pedirAlAlmacenUtp: pedirAlAlmacenUtp,
    registrarIngreso: registrarIngreso, asignarMaterial: asignarMaterial, cambiarEstadoMaterial: cambiarEstadoMaterial,
    darDeBajaMaterial: darDeBajaMaterial, darDeBajaStock: darDeBajaStock, guardarEnCatalogo: guardarEnCatalogo,
    prestaElementos: prestaElementos, elemento: elemento, elementosPedibles: elementosPedibles, elementosDe: elementosDe,
    textoLinea: textoLinea, validarElementos: validarElementos, entregarElementos: entregarElementos,
    recibirTodoBien: recibirTodoBien, recibirElemento: recibirElemento, avisarDanoAlAlumno: avisarDanoAlAlumno,
    cerrarSala: cerrarSala,
    guardarAsistencia: guardarAsistencia, iniciarSala: iniciarSala, asistenciaEditable: asistenciaEditable,
    elementosDanados: elementosDanados, archivarElementoDanado: archivarElementoDanado,
    resultadoCompra: resultadoCompra, compra: compra, totalCompra: totalCompra, ventanaCompra: ventanaCompra,
    reportesDano: reportesDano, reporteDano: reporteDano, evidenciasDe: evidenciasDe,
    reporteDeMaterial: reporteDeMaterial, presentesDe: presentesDe, reservasConDano: reservasConDano,
    materialesDelAula: materialesDelAula, enviarReporteDano: enviarReporteDano, galeriaEvidencias: galeriaEvidencias,
    barraTope: barraTope,
    conectados: conectados, sesionesAbiertas: sesionesAbiertas, cerrarSesionesDe: cerrarSesionesDe,
    cuentas: cuentas, estadoCuenta: estadoCuenta, cuentaBloqueada: cuentaBloqueada, minutosDeBloqueo: minutosDeBloqueo,
    crearCuenta: crearCuenta, importarAlumnos: importarAlumnos, restablecerAcceso: restablecerAcceso,
    desbloquearCuenta: desbloquearCuenta, quitarRol: quitarRol, siguienteCodigoDeRol: siguienteCodigoDeRol,
    ROLES_QUE_CREA_EL_SAE: ROLES_QUE_CREA_EL_SAE, ORDEN_ROL: ORDEN_ROL,
    HORAS_ACTIVACION: HORAS_ACTIVACION, MINUTOS_RESTABLECER: MINUTOS_RESTABLECER, INTENTOS_PARA_BLOQUEO: INTENTOS_PARA_BLOQUEO,
    enlacesDe: enlacesDe, ultimoEnlace: ultimoEnlace, enlaceVigente: enlaceVigente,
    enlacePorToken: enlacePorToken, estadoEnlace: estadoEnlace, enlacesPendientes: enlacesPendientes,
    validarContrasena: validarContrasena, usarEnlace: usarEnlace,
    REGLAS_CONTRASENA: REGLAS_CONTRASENA, MIN_CLAVE: MIN_CLAVE, MAX_CLAVE: MAX_CLAVE,
    permisosDe: permisosDe, permisosDelRol: permisosDelRol, tienePermiso: tienePermiso, guardarPermisos: guardarPermisos,
    hiloDeReporte: hiloDeReporte, textoCobro: textoCobro, notificarCobro: notificarCobro, cerrarCobro: cerrarCobro,
    registros: registros, registrar: registrar, saludDelSistema: saludDelSistema, ESTADO_NODO: ESTADO_NODO,
    incidencias: incidencias, atenderIncidencia: atenderIncidencia,
    permisosBaseDeRol: permisosBaseDeRol, guardarPermisosDeRol: guardarPermisosDeRol,
    cuentasConRol: cuentasConRol, excepcionesDeRol: excepcionesDeRol, crearCuentaAdmin: crearCuentaAdmin,
    configIA: configIA, versionesIA: versionesIA, guardarConfigIA: guardarConfigIA, restaurarVersionIA: restaurarVersionIA,
    funcionIA: funcionIA, funcionIAActiva: funcionIAActiva, MODELOS_IA: MODELOS_IA, TEMPERATURA_MAX: TEMPERATURA_MAX,
    mensajesIADeHoy: mensajesIADeHoy, registrarMensajeIA: registrarMensajeIA,
    conversacionesTodas: conversacionesTodas, registrarLecturaAjena: registrarLecturaAjena,
    resumenDelBot: resumenDelBot, alertasDelBot: alertasDelBot, alternarBot: alternarBot,
    /* 26/09 · Validación institucional del alumno */
    VALIDACION: VALIDACION, padronDe: padronDe, validacionDe: validacionDe, esFantasma: esFantasma,
    /* 26/09 · Asignación de rol, su revisión y la reactivación de cuentas */
    asignacionDe: asignacionDe, rolManual: rolManual, rolValidado: rolValidado,
    asignacionesPorRevisar: asignacionesPorRevisar, validarAsignacion: validarAsignacion,
    reactivarCuenta: reactivarCuenta, rolesParaReactivar: rolesParaReactivar,
    crearCuentaAlumnoExcepcional: crearCuentaAlumnoExcepcional,
    textoPago: textoPago,
    carrera: carrera, carreraDe: carreraDe, tiposDeCarrera: tiposDeCarrera, usaTipo: usaTipo, motivoCarrera: motivoCarrera,
    /* 26/09 · Deudas y acceso a los laboratorios */
    ORIGEN_DEUDA: ORIGEN_DEUDA, deudas: deudas, deuda: deuda, deudasDe: deudasDe,
    deudasPendientesDe: deudasPendientesDe, deudaBloqueante: deudaBloqueante,
    totalPendienteDe: totalPendienteDe, alumnosConDeuda: alumnosConDeuda,
    registrarDeuda: registrarDeuda, cambiarBloqueoDeuda: cambiarBloqueoDeuda, cerrarDeuda: cerrarDeuda,
    sincronizarDeudas: sincronizarDeudas,
    accesoDeAlumno: accesoDeAlumno, puedeReservar: puedeReservar, motivoSinAcceso: motivoSinAcceso,
    /* 26/09 · Plazo de descargo y sanciones */
    PLAZO_DESCARGO_DIAS: PLAZO_DESCARGO_DIAS, PLAZO_TEXTO: PLAZO_TEXTO,
    plazoVenceDe: plazoVenceDe, estadoPlazo: estadoPlazo, restaDePlazo: restaDePlazo,
    plazoHabilitaSancion: plazoHabilitaSancion,
    registrarDescargo: registrarDescargo, iniciarSancion: iniciarSancion, anularSancion: anularSancion,
    reportesSancionables: reportesSancionables, sanciones: sanciones, historialDeAlumno: historialDeAlumno,
    fichaAcademica: fichaAcademica,
    /* 21/10 · Caja del SAE */
    METODOS_PAGO: METODOS_PAGO, METODOS_PAGO_WEB: METODOS_PAGO_WEB, TIPOS_CAJA: TIPOS_CAJA,
    SENTIDOS_CAJA: SENTIDOS_CAJA, CAMPOS_CORRECCION: CAMPOS_CORRECCION,
    movimientosCaja: movimientosCaja, movimientoCaja: movimientoCaja, resumenCaja: resumenCaja,
    cobroCaja: cobroCaja, correccionesCaja: correccionesCaja, seMueve: seMueve, saldoDeuda: saldoDeuda,
    registrarAbonoCaja: registrarAbonoCaja, registrarEgresoCaja: registrarEgresoCaja,
    corregirMovimientoCaja: corregirMovimientoCaja
  };
})();
