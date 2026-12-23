/* UTPLabs · Correo de verdad
   ------------------------------------------------------------------
   Los avisos importantes salen también por correo, desde
   notificaciones@notificaciones.example.org (simulación local). Solo les llegan a los alumnos
   del equipo: son los únicos de la demo con un correo @alumno.example.org que
   existe; los demás códigos son inventados.

   Este archivo junta los datos de cada evento y se los pasa al servicio del
   servidor (`/demo-mensajes/enviar`, `servicio externo`). El que
   decide es el servicio: a quién (solo los códigos de su lista), qué dice
   (la plantilla es suya) y cuántos (topes por alumno y por día, y el mismo
   aviso no sale dos veces). Acá no hay direcciones ni textos de correo:
   solo datos con la forma que el servicio espera.

   Cada función se llama desde la operación que causa el aviso —aprobar,
   rechazar, cobrar—, al lado del `notificar()` de la campana. Si el
   servicio no responde o no tiene la contraseña, no pasa nada: la campana,
   el bot y la bitácora siguen como siempre, y la operación no se entera.

   En la PC (`servidor-local.ps1`) el servicio corre en modo «archivo»: cada
   correo queda en una carpeta en vez de salir. El día que exista la API,
   esto se borra: el backend manda el correo en la misma transacción que
   cambia el estado. */
(function () {
  "use strict";

  const RUTA = "/demo-mensajes/";
  const SIN_SERVICIO = { ok: false, activo: false, destinatarios: [] };
  let estado = null;
  let listo = null;

  function D() { return window.UTPLabsDatos; }

  /* ---------- ¿Hay correo? ----------
     Se pregunta una vez al cargar. Mientras no llega la respuesta, los
     avisos esperan; si no hay servicio, se descartan sin ruido. */
  function cargarEstado() {
    if (!/^https?:$/.test(location.protocol) || !window.fetch) {
      estado = SIN_SERVICIO;
      listo = Promise.resolve(estado);
      return listo;
    }
    listo = fetch(RUTA + "estado", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (e) { estado = e && e.ok ? e : SIN_SERVICIO; return estado; })
      .catch(function () { estado = SIN_SERVICIO; return estado; });
    return listo;
  }
  cargarEstado();

  /* ---------- Personas y códigos ---------- */
  function persona(x) {
    if (x && typeof x === "object") return x;
    return ((D() && D().usuarios) || []).find(function (u) { return u.id === Number(x); }) || null;
  }
  function nombreDe(x) { const p = persona(x); return p ? p.nombres + " " + p.apellidos : "—"; }

  /* Solo alumnos con un código de la forma U########. El servicio vuelve a
     filtrar contra su lista; esto ahorra pedidos que de todos modos no
     saldrían. */
  function codigos(lista) {
    const vistos = [];
    (lista || []).forEach(function (x) {
      const p = persona(x);
      const c = p && p.rol === "ALUMNO" ? String(p.codigo || "").toUpperCase() : "";
      if (/^U\d{8}$/.test(c) && vistos.indexOf(c) === -1) vistos.push(c);
    });
    return vistos;
  }

  function iso(x) {
    const f = x instanceof Date ? x : new Date(x);
    return isNaN(f.getTime()) ? null : f.toISOString();
  }

  /* «Chrome en Windows». Nada más fino que eso: el correo de inicio de
     sesión tiene que servir para reconocer el aparato, no para rastrearlo. */
  function navegador() {
    const ua = navigator.userAgent || "";
    const nav = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
      : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navegador";
    const so = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iPhone o iPad"
      : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
    return so ? nav + " en " + so : nav;
  }

  /* ---------- El envío ----------
     `keepalive` porque varios avisos salen justo antes de un cambio de
     página (iniciar sesión recarga): sin eso, el navegador cortaría el
     pedido a mitad de camino. */
  /* `omitir`: personas del grupo a las que no se les manda este correo (quien
     canceló no se avisa a sí mismo). Van igual al servicio, porque una
     cancelación también apaga sus recordatorios. */
  function enviar(evento, para, datos, omitir) {
    const lista = codigos(para);
    if (!lista.length) return;
    const sinAviso = codigos(omitir || []);
    function salir(e) {
      if (!e || !e.activo) return;
      const destino = lista.filter(function (c) { return (e.destinatarios || []).indexOf(c) !== -1; });
      if (!destino.length) return;
      const cuerpo = { evento: evento, para: destino, datos: datos };
      if (sinAviso.length) cuerpo.omitir = sinAviso;
      fetch(RUTA + "enviar", {
        method: "POST", credentials: "same-origin", keepalive: true, cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo)
      }).then(function (r) { return r.json().catch(function () { return null; }); })
        .then(function (res) { anotarEnLaCola(evento, res); })
        .catch(function () { /* sin servicio: la campana ya avisó */ });
    }
    if (estado) salir(estado); else listo.then(salir);
  }

  /* Cada correo que el servicio aceptó aparece en la cola del bot
     (Automatización → Cola) marcado como real, con su estado de verdad. */
  function anotarEnLaCola(evento, res) {
    if (!res || !res.ok || !window.UTPLabsBot || !window.UTPLabsBot.anotarCorreo) return;
    (res.envios || []).forEach(function (x) {
      window.UTPLabsBot.anotarCorreo({ envioId: x.id, evento: evento,
        destinatario: String(x.para).toLowerCase() + "@alumno.example.org", estado: x.estado });
    });
  }

  /* Un error armando los datos no puede romper la operación que avisa: el
     correo es un efecto lateral, la reserva ya se aprobó. */
  function seguro(fn) {
    return function () {
      try { return fn.apply(null, arguments); } catch (e) { return undefined; }
    };
  }

  /* ---------- Los datos de cada cosa ---------- */
  function laboratorio(id) { return ((D() && D().laboratorios) || []).find(function (l) { return l.id === Number(id); }) || null; }
  function tipoDe(lab) { return lab ? (D().tiposLaboratorio || []).find(function (t) { return t.id === lab.tipoId; }) || null : null; }
  function elemento(id) { return (D().equipamiento || []).find(function (e) { return e.id === Number(id); }) || null; }
  function producto(id) { return (D().productos || []).find(function (p) { return p.id === Number(id); }) || null; }
  function material(id) { return (D().materiales || []).find(function (m) { return m.id === Number(id); }) || null; }
  function reserva(id) { return (D().reservas || []).find(function (r) { return r.id === Number(id); }) || null; }
  function soles(n) { return "S/ " + Number(n || 0).toFixed(2); }
  function linea(l) { const e = elemento(l.equipamientoId); return (e ? e.nombre : "Elemento") + " × " + l.cantidad; }

  function datosReserva(r) {
    const lab = laboratorio(r.laboratorioId);
    const tipo = tipoDe(lab);
    const anfitrion = persona(r.anfitrionId);
    return {
      reserva: r.codigo,
      laboratorio: tipo ? tipo.nombre : "Laboratorio",
      aula: lab ? lab.aula : "—",
      inicio: iso(r.inicio), fin: iso(r.fin),
      anfitrion: nombreDe(r.anfitrionId),
      anfitrionCodigo: anfitrion ? anfitrion.codigo : null,
      integrantes: (r.integrantes || []).map(nombreDe),
      elementos: (r.elementos || []).map(linea),
      encargado: r.encargadoId ? nombreDe(r.encargadoId) : null
    };
  }

  function detalleCompra(c) {
    return (c.detalle || []).map(function (x) {
      const p = producto(x.productoId);
      return (p ? p.nombre : "Producto") + " × " + x.cantidad + " · " + soles(x.cantidad * x.precio);
    });
  }

  function detalleReporte(rep) {
    const tipos = (window.UI && window.UI.TIPO_DANO) || {};
    return (rep.detalle || []).map(function (x) {
      const m = material(x.materialId), p = m ? producto(m.productoId) : null;
      return (p ? p.nombre : "Material") + (m ? " (" + m.codigo + ")" : "") +
        (tipos[x.tipo] ? ", " + tipos[x.tipo] : "") + ": " + soles(x.monto);
    });
  }

  const ROL_TEXTO = { ENCARGADO: "encargado del aula", SAE: "SAE", COORDINADOR: "coordinación",
    ADMIN: "soporte técnico", ALUMNO: "alumno" };

  function tituloHilo(h) {
    const canal = window.UTPLabsCanales && window.UTPLabsCanales.porCodigo(h.canal);
    return canal ? canal.titulo : "Mensajes";
  }
  function referenciaHilo(h) {
    if (!h.referencia) return null;
    if (h.referencia.tipo === "RESERVA") { const r = reserva(h.referencia.id); return r ? r.codigo : null; }
    if (h.referencia.tipo === "REPORTE_DANO") return "el reporte N.º " + h.referencia.id;
    return null;
  }

  /* ---------- Los eventos ---------- */
  window.UTPLabsCorreo = {
    estado: function () { return estado; },
    listo: function () { return listo; },

    /* Cuenta y seguridad */
    inicioSesion: seguro(function (u, portal) {
      enviar("INICIO_SESION", [u], { portal: portal, cuando: iso(new Date()), navegador: navegador() });
    }),
    cuentaBloqueada: seguro(function (u, intentos, minutos) {
      enviar("CUENTA_BLOQUEADA", [u], { intentos: intentos, minutos: minutos, hasta: iso(u.bloqueadoHasta) });
    }),
    cuentaDesbloqueada: seguro(function (u) {
      enviar("CUENTA_DESBLOQUEADA", [u], { cuando: iso(new Date()) });
    }),
    enlaceAcceso: seguro(function (u, enlace) {
      if (!enlace || !enlace.token) return;
      enviar("ENLACE_ACCESO", [u], { tipo: enlace.tipo, token: enlace.token, vence: iso(enlace.expiraEn) });
    }),
    cuentaActivada: seguro(function (u, tipo, sesiones) {
      enviar("CUENTA_ACTIVADA", [u], { tipo: tipo, sesiones: sesiones || 0 });
    }),
    cuentaReactivada: seguro(function (u, rolActor, conClave, comentario) {
      enviar("CUENTA_REACTIVADA", [u], { por: rolActor === "ADMIN" ? "ADMIN" : "SAE", conClave: !!conClave,
        comentario: comentario || null });
    }),
    matriculaNoVigente: seguro(function (u, ciclo) {
      enviar("MATRICULA_NO_VIGENTE", [u], { ciclo: ciclo });
    }),

    /* Reservas */
    reservaEnviada: seguro(function (r) { enviar("RESERVA_ENVIADA", r.integrantes, datosReserva(r)); }),
    reservaAprobada: seguro(function (r) { enviar("RESERVA_APROBADA", r.integrantes, datosReserva(r)); }),
    reservaRechazada: seguro(function (r, motivo, comentario, automatico, boletaAnulada) {
      enviar("RESERVA_RECHAZADA", r.integrantes, Object.assign(datosReserva(r), {
        motivo: motivo, comentario: comentario || null, automatico: !!automatico, boletaAnulada: !!boletaAnulada }));
    }),
    /* `sinAvisar` es quien canceló: a él no le llega, como en la campana, pero
       su recordatorio de «empieza en 2 horas» se apaga igual que el de los demás. */
    reservaCancelada: seguro(function (r, detalle, boletaAnulada, sinAvisar) {
      enviar("RESERVA_CANCELADA", r.integrantes,
        Object.assign(datosReserva(r), { detalle: detalle, boletaAnulada: !!boletaAnulada }),
        sinAvisar ? [sinAvisar] : null);
    }),
    reservaInasistencia: seguro(function (r, boletaAnulada) {
      enviar("RESERVA_INASISTENCIA", r.integrantes, Object.assign(datosReserva(r), { boletaAnulada: !!boletaAnulada }));
    }),
    reservaCumplida: seguro(function (r) { enviar("RESERVA_CUMPLIDA", r.integrantes, datosReserva(r)); }),

    /* Compras */
    compra: seguro(function (c, r) {
      const total = (c.detalle || []).reduce(function (s, x) { return s + x.cantidad * x.precio; }, 0);
      if (c.estado === "ACEPTADA") {
        enviar("COMPRA_ACEPTADA", [c.alumnoId], { boleta: c.boleta, reserva: r.codigo, items: detalleCompra(c),
          total: total, pago: c.pago && window.UI ? window.UI.textoPago(c.pago) : (c.metodo || null) });
      } else {
        enviar("COMPRA_RECHAZADA", [c.alumnoId], { compra: c.id, reserva: r.codigo, items: detalleCompra(c),
          total: total, motivo: c.motivoRechazo || "Sin motivo", comentario: c.comentarioRechazo || null });
      }
    }),

    /* Daños, cobros y su hilo */
    danoRegistrado: seguro(function (r, l, hilo) {
      const lab = laboratorio(r.laboratorioId);
      const e = elemento(l.equipamientoId);
      enviar("DANO_REGISTRADO", [l.responsableId], { reserva: r.codigo, aula: lab ? lab.aula : "—",
        inicio: iso(r.inicio), elemento: e ? e.nombre : "Elemento", estado: l.estado,
        cantidad: l.afectados || 1, encargado: nombreDe(r.encargadoId), hilo: hilo.id });
    }),
    cobroDano: seguro(function (rep) {
      const r = reserva(rep.reservaId);
      const lab = r ? laboratorio(r.laboratorioId) : null;
      enviar("COBRO_DANO", [rep.alumnoId], { reporte: rep.id, reserva: r ? r.codigo : null, aula: lab ? lab.aula : null,
        items: detalleReporte(rep), total: rep.total, plazo: iso(rep.plazoVence) });
    }),
    descargoRecibido: seguro(function (rep, dentro) {
      enviar("DESCARGO_RECIBIDO", [rep.alumnoId], { reporte: rep.id, dentroDePlazo: !!dentro });
    }),
    cobroCerrado: seguro(function (rep, estadoNuevo, comentario) {
      enviar("COBRO_CERRADO", [rep.alumnoId], { reporte: rep.id, total: rep.total, estado: estadoNuevo,
        comentario: comentario || null });
    }),
    sancionAplicada: seguro(function (rep, tipo, comentario, suspende, vencio) {
      enviar("SANCION_APLICADA", [rep.alumnoId], { reporte: rep.id, tipo: tipo, comentario: comentario,
        suspende: !!suspende, vencio: vencio ? iso(vencio) : null });
    }),
    sancionAnulada: seguro(function (rep, comentario, recupera) {
      enviar("SANCION_ANULADA", [rep.alumnoId], { reporte: rep.id, comentario: comentario, recupera: !!recupera });
    }),

    /* Un mensaje del personal en un hilo donde está el alumno. Lo que el
       alumno escribe no le llega a nadie por correo: el personal lo ve en su
       portal. Los mensajes automáticos tampoco: ya salen con su propio
       correo (el cobro, la sanción). */
    hiloRespuesta: seguro(function (h, autor, mensaje) {
      if (!autor || autor.rol === "ALUMNO" || !mensaje) return;
      const alumnos = (h.participantes || []).filter(function (id) { return id !== autor.id; });
      enviar("HILO_RESPUESTA", alumnos, { hilo: h.id, titulo: tituloHilo(h), autor: nombreDe(autor),
        rol: ROL_TEXTO[autor.rol] || "UTPLabs", extracto: mensaje.texto, ts: iso(mensaje.ts),
        referencia: referenciaHilo(h) });
    }),
    hiloCerrado: seguro(function (h, autor) {
      const alumnos = (h.participantes || []).filter(function (id) { return !autor || id !== autor.id; });
      enviar("HILO_CERRADO", alumnos, { hilo: h.id, titulo: tituloHilo(h), resultado: h.resultado,
        por: autor ? nombreDe(autor) : null });
    }),

    /* Deudas y acceso */
    accesoRestringido: seguro(function (p, x, saldo) {
      enviar("ACCESO_RESTRINGIDO", [p], { deuda: x.id, monto: saldo === undefined ? x.monto : saldo,
        concepto: x.concepto, motivo: x.motivoBloqueo || "Sin motivo" });
    }),
    accesoDevuelto: seguro(function (p, x, motivo) {
      enviar("ACCESO_DEVUELTO", [p], { deuda: x.id, monto: x.monto, motivo: motivo });
    }),
    deudaCerrada: seguro(function (p, x, estadoNuevo, comentario, recupera) {
      enviar("DEUDA_CERRADA", [p], { deuda: x.id, monto: x.monto, concepto: x.concepto, estado: estadoNuevo,
        comentario: comentario || null, recupera: !!recupera });
    }),
    abonoRegistrado: seguro(function (alumnoId, delCobro, abono, cobro) {
      enviar("ABONO_REGISTRADO", [alumnoId], { cobro: delCobro, monto: abono.monto, metodo: abono.metodo,
        comprobante: abono.comprobante, abonado: cobro.abonado, total: cobro.total, saldo: cobro.resto });
    }),

    /* Para la cola de Automatización: en qué quedó cada envío real. */
    refrescar: function (ids) {
      ids = (ids || []).filter(function (x) { return /^[a-f0-9]{16}$/.test(x); }).slice(0, 50);
      if (!ids.length || !window.fetch) return Promise.resolve([]);
      return fetch(RUTA + "envios?ids=" + ids.join(","), { credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (res) { return (res && res.envios) || []; })
        .catch(function () { return []; });
    },
    sacarDeCuarentena: function (id) {
      return fetch(RUTA + "reintentar", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id })
      }).then(function (r) { return r.json().catch(function () { return null; }); })
        .catch(function () { return null; });
    }
  };
})();
