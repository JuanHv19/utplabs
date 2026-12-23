/* coordinador.labs.example.org · Portal de coordinación
   Aprueba las solicitudes y asigna al encargado. Con los alumnos no hay
   conversación: el Bizagi no la tiene y la API la rechaza.

   Bloque 8: Inicio con el buzón prioritario y Laboratorios con solicitudes,
             horario semanal, estados de las aulas y gestión (cierres, ciclo
             y registro de laboratorios nuevos).
   Bloque 9: Daños (reporte al SAE en un panel que sube desde abajo) y
             Mensajería tipo Messenger, más la burbuja flotante. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };
  const C = function () { return window.UTPLabsCanales; };

  function ms(f) { return new Date(f).getTime(); }
  function esHoy(f) { return new Date(f).toDateString() === new Date().toDateString(); }
  function iso(f) {
    const x = new Date(f);
    return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function soloFecha(valor, finDelDia) {
    if (!valor) return null;
    const f = new Date(valor + "T00:00:00");
    if (finDelDia) f.setHours(23, 59, 59, 999);
    return f;
  }

  /* El daño que el buzón mandó a reportar, para que Daños lo levante. */
  let danoPendiente = null;

  /* =======================================================================
     El buzón prioritario
     -----------------------------------------------------------------------
     No es una bandeja de mensajes: es la lista de lo que pide una decisión,
     armada desde el estado real de las reservas y los materiales. El
     mensaje automático que mandó el sistema se usa para saber quién avisó,
     cuándo y con qué comentario.
     ======================================================================= */

  /* El último mensaje del sistema, en los chats con los encargados, que
     cumple una condición. Devuelve el mensaje y el encargado del hilo. */
  function avisoDeSistema(coincide) {
    let mejor = null;
    C().hilosDeCanal("ENCARGADO_COORDINADOR").forEach(function (h) {
      h.mensajes.forEach(function (m) {
        if (m.emisor !== "SISTEMA" || !coincide(m)) return;
        if (!mejor || m.ts > mejor.mensaje.ts) {
          const enc = h.participantes.find(function (p) {
            const x = UI.usuario(p); return x && x.rol === "ENCARGADO";
          });
          mejor = { mensaje: m, encargadoId: enc || null };
        }
      });
    });
    return mejor;
  }

  function comentarioDe(texto) {
    const x = /Comentario(?: del encargado)?:\s*(.+)$/i.exec(texto || "");
    return x ? x[1].trim() : null;
  }

  function reportadoAlSae(m) {
    return (D().reportesDano || []).some(function (rep) {
      return rep.detalle.some(function (d) { return d.materialId === m.id; });
    });
  }

  function materialPendiente(m) {
    const danado = m.estado === "GASTADO" || m.estado === "ROTO" || m.visible === false;
    if (!danado || m.estado === "DE_BAJA" || reportadoAlSae(m)) return false;
    const rev = m.revisionCoordinador;
    return !rev || rev.estado !== m.estado || rev.visible !== m.visible || rev.decision === "INVESTIGANDO";
  }

  /* Un material que empeoró en Logística no trae aviso del encargado: trae
     el último cambio, con quién lo hizo y su comentario. Vale si es ese
     cambio el que lo dejó como está. */
  function cambioEnLogistica(m) {
    const c = m.ultimoCambio;
    return c && c.a && c.a.estado === m.estado && c.a.visible === m.visible ? c : null;
  }
  function deQuien(x) {
    if (x.aviso) return "De " + UI.nombre(x.aviso.encargadoId) + " · encargado · " + UI.cuando(x.aviso.mensaje.ts);
    const c = cambioEnLogistica(x.m);
    if (c) return "De " + UI.nombre(c.por) + " · " + (c.rol === "ADMIN" ? "administración" : "coordinación") + " en Logística · " + UI.cuando(c.en);
    return "Del inventario · sin aviso del encargado";
  }

  function avisoDeMaterial(m) {
    return avisoDeSistema(function (msg) {
      return (msg.referencia && msg.referencia.tipo === "MATERIAL" && Number(msg.referencia.id) === m.id) ||
        msg.texto.indexOf("Material " + m.codigo + " ") === 0;
    });
  }

  function cuandoDe(x) {
    if (x.aviso) return x.aviso.mensaje.ts;
    const c = cambioEnLogistica(x.m);
    return c ? c.en : null;
  }

  function itemsBuzon() {
    const cancelaciones = UI.reservas().filter(UI.cancelacionPendiente).map(function (r) {
      return { r: r, aviso: avisoDeSistema(function (msg) {
        return (msg.referencia && msg.referencia.tipo === "RESERVA" && Number(msg.referencia.id) === r.id && /^Cancelaci/.test(msg.texto)) ||
          msg.texto.indexOf("Cancelación de " + r.codigo) === 0;
      }) };
    });
    const candidatos = D().materiales.filter(materialPendiente).map(function (m) {
      return { m: m, aviso: avisoDeMaterial(m) };
    }).filter(function (x) { return x.m.laboratorioId !== null || x.aviso; });
    const inasistencias = UI.reservas().filter(function (r) {
      return r.estado === "CANCELADA" && r.cancelacion && r.cancelacion.origen === "INASISTENCIA" && !r.cancelacion.archivada;
    });
    const orden = function (a, b) { return String(b.cuando || "").localeCompare(String(a.cuando || "")); };
    return {
      /* Lo que un grupo pidió al reservar y devolvió dañado o roto. */
      elementos: UI.elementosDanados().map(function (x) { x.cuando = x.linea.recibidoEn; return x; }),
      cancelaciones: cancelaciones.map(function (x) { x.cuando = x.r.cancelacion.ts || (x.aviso && x.aviso.mensaje.ts); return x; }).sort(orden),
      materiales: candidatos.filter(function (x) { return x.m.visible !== false; })
        .map(function (x) { x.cuando = cuandoDe(x); return x; }).sort(orden),
      noVisibles: candidatos.filter(function (x) { return x.m.visible === false; })
        .map(function (x) { x.cuando = cuandoDe(x); return x; }).sort(orden),
      inasistencias: inasistencias.map(function (r) {
        return { r: r, cuando: r.cancelacion.ts || new Date(UI.finDeTolerancia(r)).toISOString() };
      }).sort(orden)
    };
  }

  function totalBuzon() {
    const b = itemsBuzon();
    return b.cancelaciones.length + b.materiales.length + b.elementos.length + b.noVisibles.length + b.inasistencias.length;
  }

  function enEspera() {
    return UI.reservas().filter(function (r) { return r.estado === "EN_ESPERA"; })
      .sort(function (a, b) { return ms(a.inicio) - ms(b.inicio); });
  }

  /* ---------- La tarjeta del buzón ---------- */
  function tarjetaBuzon(op) {
    return el("article", { clase: "tarjeta mb-3" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("div", { clase: "fila-apretada" }, [
            el("span", { clase: "etiqueta etiqueta-tinta", texto: "Prioritario" }),
            op.tipo ? el("span", { clase: "etiqueta etiqueta-contorno", texto: op.tipo }) : null
          ]),
          el("h3", { clase: "mt-2", texto: op.titulo })
        ]),
        op.estado
      ]),
      el("p", { clase: "mini", texto: op.de }),
      el("div", { clase: "filo mt-3" }, [
        op.motivo ? el("strong", { clase: "fuerte", texto: op.motivo }) : null,
        el("p", { clase: op.comentario ? "mt-1" : "mt-1 sutil", texto: op.comentario
          ? "«" + op.comentario + "»"
          : "Sin aviso del encargado." })
      ]),
      op.detalle ? el("p", { clase: "sutil mt-3", texto: op.detalle }) : null,
      op.nota || null,
      el("div", { clase: "fila mt-4" }, op.acciones)
    ]);
  }

  function pintarInicio(c, u, nav) {
    function repintar() { nav.ir("inicio"); }
    const b = itemsBuzon();
    const total = b.cancelaciones.length + b.materiales.length + b.elementos.length + b.noVisibles.length + b.inasistencias.length;
    const solicitudes = enEspera();

    /* El saludo pasa al titular. Era lo único que valía la pena del párrafo
       de abajo —el resto explicaba la pantalla a quien la abre todos los
       días—, y así la portada de coordinación saluda igual que la del
       encargado, la del SAE y la de administración. */
    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Hola, " + u.nombres + "." }));

    function metrica(n, texto) {
      return el("div", { clase: "metrica" }, [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
    }
    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(b.cancelaciones.length, "cancelaciones por revisar"),
      metrica(b.materiales.length + b.elementos.length, "materiales dañados"),
      metrica(b.noVisibles.length, "materiales no visibles"),
      metrica(b.inasistencias.length, "inasistencias")
    ]));

    if (solicitudes.length) {
      c.appendChild(el("div", { clase: "aviso aviso-espera mb-5" }, [
        UI.icono("fa-clipboard-check"),
        el("span", { clase: "crece", texto: solicitudes.length + (solicitudes.length === 1 ? " solicitud por aprobar." : " solicitudes por aprobar.") }),
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ver solicitudes",
          onclick: function () { subLab = "solicitudes"; nav.ir("laboratorios"); } })
      ]));
    }

    if (!total) {
      c.appendChild(el("div", { clase: "vacio" }, [
        el("div", { clase: "vacio-icono" }, [UI.icono("fa-inbox")]),
        el("h4", { texto: "Buzón al día" }),
        el("p", { clase: "sutil", texto: "Nada pendiente en el buzón." })
      ]));
      return;
    }

    function seccion(titulo, ayuda, tarjetas) {
      if (!tarjetas.length) return;
      c.appendChild(el("h3", { clase: "mt-5", texto: titulo + " · " + tarjetas.length }));
      c.appendChild(el("p", { clase: "sutil mt-1 mb-3", texto: ayuda }));
      tarjetas.forEach(function (t) { c.appendChild(t); });
    }

    const coord = u;

    /* ---- Cancelaciones de un encargado ---- */
    seccion("Cancelaciones de un encargado",
      "Sigue en pie hasta decidir.",
      b.cancelaciones.map(function (x) {
        const r = x.r, can = r.cancelacion, lab = UI.laboratorio(r.laboratorioId);
        const revertible = UI.cancelacionRevertible(r);
        return tarjetaBuzon({
          tipo: "Cancelación",
          titulo: "Cancelación de " + r.codigo,
          estado: revertible ? UI.estado("PENDIENTE", "Por revisar") : UI.estado("EN_CURSO", "Ya empezó"),
          de: "De " + UI.nombre(can.por) + " · encargado · " + (x.cuando ? UI.cuando(x.cuando) : "sin hora registrada"),
          motivo: can.motivo,
          comentario: can.comentario,
          detalle: lab.aula + " · " + UI.rango(r.inicio, r.fin) + " · anfitrión " + UI.nombre(r.anfitrionId) + " · " + r.integrantes.length + " integrantes",
          nota: revertible ? null : el("div", { clase: "aviso mt-3" }, [UI.icono("fa-clock"),
            el("span", { texto: "Ya empezó: solo confírmala." })]),
          acciones: [
            el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Confirmar la cancelación",
              onclick: function () { confirmarCancelacion(r, coord, repintar); } }),
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Revertir", disabled: !revertible,
              title: revertible ? "La reserva sigue en pie y se le avisa al encargado" : "La reserva ya empezó",
              onclick: function () { revertirCancelacion(r, coord, repintar); } })
          ]
        });
      }));

    /* ---- Materiales gastados o rotos ---- */
    seccion("Materiales gastados o rotos",
      "Desgaste no se cobra.",
      b.materiales.map(function (x) {
        const m = x.m, p = UI.producto(m.productoId);
        const lab = m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
        const reservaTexto = x.aviso ? (/RES-\d{6}/.exec(x.aviso.mensaje.texto) || [])[0] : null;
        return tarjetaBuzon({
          tipo: "Material",
          titulo: m.codigo + " · " + p.nombre,
          estado: UI.estado(m.estado),
          de: deQuien(x),
          comentario: x.aviso ? comentarioDe(x.aviso.mensaje.texto) : cambioEnLogistica(m) ? m.ultimoCambio.comentario : null,
          detalle: (lab ? "Aula " + lab.aula : "Ya volvió al almacén: lo reemplazaron") +
            (reservaTexto ? " · durante " + reservaTexto : "") + " · valor de reposición " + UI.soles(p.reposicion),
          acciones: [
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Registrar como desgaste",
              onclick: function () { registrarDesgaste(m, coord, repintar); } }),
            el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Reportar daño a SAE",
              onclick: function () {
                danoPendiente = { materialId: m.id, reservaCodigo: reservaTexto || null };
                nav.ir("danos");
              } })
          ]
        });
      }));

    /* ---- Elementos que un grupo devolvió dañados ---- */
    seccion("Elementos dañados por un grupo",
      "Devuelto mal por el grupo.",
      b.elementos.map(function (x) {
        const r = x.r, l = x.linea, lab = UI.laboratorio(r.laboratorioId);
        return tarjetaBuzon({
          tipo: "Elemento del grupo",
          titulo: UI.textoLinea({ equipamientoId: l.equipamientoId, cantidad: l.afectados || 1 }) + " · " + r.codigo,
          estado: UI.estado(l.estado),
          de: "De " + UI.nombre(l.recibidoPor) + " · encargado · " + (l.recibidoEn ? UI.cuando(l.recibidoEn) : "sin hora registrada"),
          comentario: l.comentario,
          detalle: "Aula " + lab.aula + " · " + UI.rango(r.inicio, r.fin) + " · a nombre de " + UI.nombre(l.responsableId),
          nota: el("div", { clase: "aviso mt-3" + (l.hiloId ? "" : " aviso-espera") }, [
            UI.icono(l.hiloId ? "fa-comments" : "fa-comment-slash"),
            el("span", { texto: l.hiloId
              ? "El alumno ya tiene su hilo con " + UI.nombre(r.encargadoId) + " y le llegó la notificación."
              : "Nadie le avisó al alumno todavía." })
          ]),
          acciones: [
            l.hiloId ? null : el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Avisar al alumno",
              onclick: function () { avisarAlAlumno(r, x.indice, coord, repintar); } }),
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Reportar daño a SAE",
              onclick: function () { danoPendiente = { materialId: null, reservaCodigo: r.codigo }; nav.ir("danos"); } }),
            el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Archivar",
              title: "Sale del buzón sin cobrar nada",
              onclick: function () {
                const res = UI.archivarElementoDanado(r, x.indice, coord);
                if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                UI.tostada("Daño de " + r.codigo + " archivado.", "ok");
                repintar();
              } })
          ]
        });
      }));

    /* ---- Materiales no visibles ---- */
    seccion("Materiales no visibles",
      "Pregunta al encargado.",
      b.noVisibles.map(function (x) {
        const m = x.m, p = UI.producto(m.productoId);
        const lab = m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
        const rev = m.revisionCoordinador;
        const investigando = rev && rev.decision === "INVESTIGANDO";
        return tarjetaBuzon({
          tipo: "Posible desaparición",
          titulo: m.codigo + " · " + p.nombre,
          estado: investigando ? UI.estado("EN_ATENCION", "Investigando") : UI.estado("NO_VISIBLE"),
          de: deQuien(x),
          comentario: x.aviso ? comentarioDe(x.aviso.mensaje.texto) : cambioEnLogistica(m) ? m.ultimoCambio.comentario : null,
          detalle: (lab ? "Aula " + lab.aula : "Almacén") + " · valor de reposición " + UI.soles(p.reposicion),
          nota: investigando ? el("div", { clase: "aviso mt-3" }, [UI.icono("fa-magnifying-glass"),
            el("span", { texto: "Preguntaste a " + UI.nombre(rev.encargadoId) + " " + UI.cuando(rev.en) + "." })]) : null,
          acciones: [
            investigando ? null : el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Investigar con el encargado",
              onclick: function () { investigar(m, x.aviso, coord, repintar); } }),
            el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Reportar a SAE",
              onclick: function () { danoPendiente = { materialId: m.id, reservaCodigo: null }; nav.ir("danos"); } })
          ]
        });
      }));

    /* ---- Inasistencias ---- */
    seccion("Inasistencias",
      "Canceladas por el sistema.",
      b.inasistencias.map(function (x) {
        const r = x.r, lab = UI.laboratorio(r.laboratorioId);
        return tarjetaBuzon({
          tipo: "Inasistencia",
          titulo: "Inasistencia en " + r.codigo,
          estado: UI.estado("CANCELADA", "Cancelada sola"),
          de: "Del sistema · tolerancia de 10 minutos · " + UI.cuando(x.cuando),
          motivo: r.cancelacion.motivo,
          comentario: r.cancelacion.comentario,
          detalle: lab.aula + " · " + UI.rango(r.inicio, r.fin) + " · anfitrión " + UI.nombre(r.anfitrionId) +
            (r.encargadoId ? " · encargado " + UI.nombre(r.encargadoId) : ""),
          acciones: [
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Archivar la constancia",
              onclick: function () {
                UI.guardarReserva(Object.assign({}, r, { cancelacion: Object.assign({}, r.cancelacion,
                  { archivada: { por: coord.id, en: new Date().toISOString() } }) }));
                UI.avisar();
                UI.tostada("Inasistencia de " + r.codigo + " archivada.", "ok");
                repintar();
              } })
          ]
        });
      }));
  }

  /* ---------- Acciones del buzón ---------- */

  /* Coordinación le abre al alumno el hilo del daño. No entra a la
     conversación —con el alumno no tiene canal—: el hilo es entre el
     encargado del aula y el alumno, y lo dice el aviso. */
  function avisarAlAlumno(r, indice, u, alTerminar) {
    const l = UI.elementosDe(r)[indice];
    UI.modal({
      antetitulo: "Avisar al alumno · " + r.codigo,
      titulo: "¿Abrirle el hilo a " + UI.nombre(l.responsableId) + "?",
      bajada: "Hilo entre " + UI.nombre(r.encargadoId) + " y el alumno.",
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Abrir el hilo", clase: "btn-primario", onclick: function () {
            const res = UI.avisarDanoAlAlumno(r, indice, u);
            if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return false; }
            UI.avisar();
            UI.tostada("Hilo abierto entre " + UI.nombre(r.encargadoId) + " y " + UI.nombre(l.responsableId) + ".", "ok");
            alTerminar();
          } }
      ]
    });
  }
  function confirmarCancelacion(r, u, alTerminar) {
    const lab = UI.laboratorio(r.laboratorioId);
    UI.modal({
      antetitulo: "Cancelación de un encargado",
      titulo: "¿Confirmar la cancelación de " + r.codigo + "?",
      bajada: "Se avisa a " + r.integrantes.length + " integrantes.",
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Confirmar", clase: "btn-peligro", onclick: function () {
            const fresca = UI.reserva(r.id);
            if (!UI.cancelacionPendiente(fresca)) { UI.tostada("Ya se revisó.", "mal"); alTerminar(); return; }
            UI.cancelarReserva(fresca,
              Object.assign({}, fresca.cancelacion, { revision: "CONFIRMADA", revisadaPor: u.id, revisadaEn: new Date().toISOString() }),
              "coordinación confirmó la cancelación del encargado. Motivo: " + fresca.cancelacion.motivo.toLowerCase() + ".",
              "Coordinación confirmó tu cancelación de " + fresca.codigo + " (" + lab.aula + ", " + UI.rango(fresca.inicio, fresca.fin) + "). Al grupo ya se le avisó.");
            if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("CANCELACION_CONFIRMADA", fresca.anfitrionId, fresca.id);
            UI.tostada(fresca.codigo + " cancelada.", "ok");
            alTerminar();
          } }
      ]
    });
  }

  function revertirCancelacion(r, u, alTerminar) {
    const lab = UI.laboratorio(r.laboratorioId);
    UI.modal({
      antetitulo: "Cancelación de un encargado",
      titulo: "¿Revertir la cancelación de " + r.codigo + "?",
      bajada: "La reserva sigue en pie.",
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Revertir", clase: "btn-primario", onclick: function () {
            const fresca = UI.reserva(r.id);
            if (!UI.cancelacionRevertible(fresca)) {
              UI.tostada("Ya no se puede revertir.", "mal");
              alTerminar(); return;
            }
            /* Con la cancelación pendiente el horario nunca se liberó, pero se
               revisa igual: es la regla del documento. */
            const otra = UI.reservaEn(fresca.laboratorioId, fresca.inicio, fresca.fin, fresca.id);
            if (otra) {
              UI.tostada(UI.textoError({ error: "RESERVA_SOLAPADA", mensaje: "No se puede revertir: " + otra.codigo + " ya tomó ese horario." }), "mal");
              return;
            }
            UI.guardarReserva(Object.assign({}, fresca, { cancelacion: Object.assign({}, fresca.cancelacion,
              { revision: "REVERTIDA", revisadaPor: u.id, revisadaEn: new Date().toISOString() }) }));
            const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR",
              "Coordinación revirtió tu cancelación de " + fresca.codigo + " (" + lab.aula + ", " + UI.rango(fresca.inicio, fresca.fin) + "): la reserva sigue en pie.",
              { tipo: "RESERVA", id: fresca.id }, [fresca.cancelacion.por, u.id]);
            if (envio.ok) UI.marcarHiloVisto(envio.hilo, u.id);
            if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("CANCELACION_REVERTIDA", fresca.cancelacion.por, fresca.id);
            UI.avisar();
            UI.tostada(fresca.codigo + " sigue en pie.", "ok");
            alTerminar();
          } }
      ]
    });
  }

  function registrarDesgaste(m, u, alTerminar) {
    const p = UI.producto(m.productoId);
    UI.modal({
      antetitulo: "Material " + m.codigo,
      titulo: "¿Registrar como desgaste?",
      bajada: p.nombre + " queda " + UI.ESTADOS[m.estado].texto.toLowerCase() + " por uso normal: no se le cobra a nadie y queda para renovar en el cierre del ciclo.",
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Registrar desgaste", clase: "btn-primario", onclick: function () {
            UI.guardarMaterial(Object.assign({}, m, { revisionCoordinador: {
              decision: "DESGASTE", estado: m.estado, visible: m.visible, por: u.id, en: new Date().toISOString() } }));
            UI.avisar();
            UI.tostada(m.codigo + " registrado como desgaste. No hay cobro.", "ok");
            alTerminar();
          } }
      ]
    });
  }

  function investigar(m, aviso, u, alTerminar) {
    const p = UI.producto(m.productoId);
    const lab = m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
    const encargados = D().usuarios.filter(function (x) { return x.rol === "ENCARGADO" && x.activo; });
    const sugerido = aviso && aviso.encargadoId ? aviso.encargadoId
      : (UI.reservas().filter(function (r) { return lab && r.laboratorioId === lab.id && r.encargadoId; })
          .sort(function (a, b) { return ms(b.inicio) - ms(a.inicio); })[0] || {}).encargadoId;
    const selEnc = el("select", { id: "invEncargado" }, encargados.map(function (x) {
      return el("option", { value: String(x.id), texto: x.nombres + " " + x.apellidos, selected: x.id === sugerido });
    }));
    const texto = el("textarea", { id: "invTexto", rows: "3", placeholder: "Escribe la pregunta para el encargado" });
    texto.value = "¿Encontraste el " + m.codigo + " (" + p.nombre + ")" + (lab ? " del aula " + lab.aula : "") + "? En el inventario figura como no visible.";
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Posible desaparición",
      titulo: "Preguntarle al encargado",
      bajada: "Queda como «investigando».",
      cuerpo: [UI.campo(selEnc, { etiqueta: "Encargado" }), UI.campo(texto, { etiqueta: "Mensaje" }), error],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Enviar y marcar investigando", clase: "btn-primario", onclick: function () {
            const r = C().abrirConversacion(u, "ENCARGADO_COORDINADOR", Number(selEnc.value), texto.value);
            if (!r.ok) { error.hidden = false; error.textContent = UI.textoError(r); return false; }
            UI.marcarHiloVisto(r.hilo, u.id);
            UI.guardarMaterial(Object.assign({}, m, { revisionCoordinador: {
              decision: "INVESTIGANDO", estado: m.estado, visible: m.visible, encargadoId: Number(selEnc.value),
              por: u.id, en: new Date().toISOString() } }));
            UI.avisar();
            UI.tostada("Pregunta enviada a " + UI.nombre(Number(selEnc.value)) + ".", "ok");
            alTerminar();
          } }
      ]
    });
  }

  /* =======================================================================
     Apartado: Laboratorios
     ======================================================================= */
  let subLab = "solicitudes";
  const vistaHorario = { tipoId: 1, semana: 0 };

  function pintarLaboratorios(c, u, nav) {
    function repintar() { nav.ir("laboratorios"); }

    c.appendChild(el("span", { clase: "antetitulo", texto: "Laboratorios" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Solicitudes y aulas" }));

    const n = enEspera().length;
    const SUBS = [
      { id: "solicitudes", texto: "Solicitudes" + (n ? " · " + n : "") },
      { id: "horario", texto: "Horario semanal" },
      { id: "estados", texto: "Estados de las aulas" },
      { id: "gestion", texto: "Gestión" }
    ];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === subLab ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === subLab ? "true" : "false", texto: s.texto,
        onclick: function () { subLab = s.id; repintar(); } });
    })));
    const caja = el("div", { clase: "mt-4" });
    c.appendChild(caja);

    ({ solicitudes: solicitudes, horario: horario, estados: estadosAulas, gestion: gestion })[subLab](caja, u, repintar);
  }

  /* ---------- 1. Solicitudes ---------- */
  function solicitudes(caja, u, repintar) {
    const lista = enEspera();
    const revisadasHoy = UI.reservas().filter(function (r) {
      return (r.estado === "APROBADA" || r.estado === "RECHAZADA") && r.revisadaEn && esHoy(r.revisadaEn);
    }).sort(function (a, b) { return String(b.revisadaEn).localeCompare(String(a.revisadaEn)); });

    const nodos = [
      el("div", { clase: "aviso mb-4" }, [UI.icono("fa-clock"),
        el("span", { texto: "Elige encargado al aprobar." })])
    ];

    if (!lista.length) {
      nodos.push(UI.vacio("No hay solicitudes en espera",
        "Aquí verás las solicitudes."));
    }

    lista.forEach(function (r) {
      const lab = UI.laboratorio(r.laboratorioId), tipo = UI.tipoDe(lab);
      const libres = UI.encargadosLibres(r);
      const falta = ms(r.inicio) - Date.now();
      const boletas = UI.comprasDe(r.id);
      const selEnc = el("select", { id: "enc" + r.id, disabled: !libres.length },
        libres.length
          ? [el("option", { value: "", texto: "Elige al encargado" })].concat(libres.map(function (e) {
              return el("option", { value: String(e.id), texto: e.nombres + " " + e.apellidos });
            }))
          : [el("option", { value: "", texto: "No hay encargados libres a esa hora" })]);
      const aprobar = el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Aprobar", disabled: true,
        onclick: function () {
          const res = UI.aprobarReserva(r, Number(selEnc.value), u.id);
          if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); repintar(); return; }
          UI.tostada(r.codigo + " aprobada. " + UI.nombre(Number(selEnc.value)) + " la supervisa y se avisó al grupo.", "ok");
          repintar();
        } });
      selEnc.addEventListener("change", function () { aprobar.disabled = !selEnc.value; });

      nodos.push(el("article", { clase: "tarjeta mb-3" }, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", {}, [
            el("code", { clase: "codigo", texto: r.codigo }),
            el("h3", { clase: "mt-2", texto: lab.aula + " · " + tipo.nombre }),
            el("p", { clase: "mini", texto: lab.nombre + " · " + UI.sede(lab.sedeId).nombre })
          ]),
          UI.estado("EN_ESPERA", "Por aprobar")
        ]),
        el("p", { clase: "fuerte", texto: UI.rango(r.inicio, r.fin) }),
        el("p", { clase: falta < 2 * 3600000 ? "campo-error" : "mini",
          texto: "Empieza en " + UI.duracion(Math.max(1, Math.round(falta / 60000))) + (falta < 2 * 3600000 ? ": si no la revisas antes, se rechaza sola." : ".") }),
        el("div", { clase: "fila-apretada mt-2" }, [
          el("span", { clase: "etiqueta etiqueta-contorno", texto: "Anfitrión " + UI.nombre(r.anfitrionId) }),
          el("span", { clase: "etiqueta etiqueta-contorno", texto: r.integrantes.length + " integrantes" }),
          el("span", { clase: "etiqueta etiqueta-contorno", texto: r.canal === "CHATBOT" ? "Por el chatbot" : "Por la web" }),
          boletas.length ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Boleta " + boletas[0].boleta }) : null
        ]),
        el("details", { clase: "tarjeta desplegable mt-3" }, [
          el("summary", {}, [el("span", { clase: "fuerte", texto: "Integrantes" })]),
          el("div", { clase: "desplegable-cuerpo" }, [
            el("ul", { clase: "lista-filas" }, r.integrantes.map(function (id) {
              return el("li", {}, [el("span", { clase: "crece", texto: UI.nombre(id) }),
                el("code", { clase: "codigo", texto: (UI.usuario(id) || {}).codigo })]);
            }))
          ])
        ]),
        el("div", { clase: "mt-3" }, [
          UI.campo(selEnc, { etiqueta: "Encargado que va a supervisar",
            ayuda: libres.length
              ? libres.length + (libres.length === 1 ? " libre" : " libres") + " de " + UI.hh(r.inicio) + " a " + UI.hh(r.fin) + "."
              : "Todos tienen otra aula asignada a esa hora. Recházala con «Falta de encargado disponible»." })
        ]),
        el("div", { clase: "fila" }, [
          aprobar,
          el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Rechazar",
            onclick: function () { rechazar(r, u, repintar); } })
        ])
      ]));
    });

    if (revisadasHoy.length) {
      nodos.push(el("details", { clase: "tarjeta desplegable mt-5" }, [
        el("summary", {}, [el("span", { clase: "fuerte", texto: "Revisadas hoy · " + revisadasHoy.length })]),
        el("div", { clase: "desplegable-cuerpo" }, [
          el("ul", { clase: "lista-filas" }, revisadasHoy.map(function (r) {
            const lab = UI.laboratorio(r.laboratorioId);
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: r.codigo + " · " + lab.aula }),
                el("div", { clase: "mini", texto: r.estado === "RECHAZADA"
                  ? (r.revisadaPor ? "Rechazada por " + UI.nombre(r.revisadaPor) : "Rechazada sola") + ": " + r.motivoRechazo
                  : "Aprobada · la supervisa " + UI.nombre(r.encargadoId) })
              ]),
              UI.estado(r.estado)
            ]);
          }))
        ])
      ]));
    }

    UI.poner(caja, nodos);
  }

  function rechazar(r, u, alTerminar) {
    const motivos = D().motivos.RECHAZO.filter(function (m) { return m !== "Sin revisión a tiempo"; });
    const selMotivo = el("select", { id: "rzMotivo" }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(motivos.map(function (m) { return el("option", { value: m, texto: m }); })));
    const comentario = el("textarea", { id: "rzComentario", rows: "3", placeholder: "Explica el motivo al grupo" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Rechazar " + r.codigo,
      titulo: "¿Por qué se rechaza?",
      bajada: "El grupo recibe el motivo.",
      cuerpo: [
        UI.campo(selMotivo, { etiqueta: "Motivo" }),
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Obligatorio con «Otro»." }),
        error
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Rechazar la solicitud", clase: "btn-peligro", onclick: function () {
            error.hidden = true;
            if (!selMotivo.value) { error.hidden = false; error.textContent = UI.textoError({ error: "MOTIVO_REQUERIDO" }); selMotivo.focus(); return false; }
            if (selMotivo.value === "Otro" && !comentario.value.trim()) {
              error.hidden = false;
              error.textContent = UI.textoError({ error: "COMENTARIO_OBLIGATORIO", mensaje: "Con el motivo «Otro», el comentario es obligatorio: el grupo tiene que saber por qué." });
              comentario.focus(); return false;
            }
            const fresca = UI.reserva(r.id);
            if (!fresca || fresca.estado !== "EN_ESPERA") { UI.tostada("Ya no está en espera.", "mal"); alTerminar(); return; }
            UI.rechazarReserva(fresca, selMotivo.value, comentario.value.trim(), u.id);
            UI.tostada(r.codigo + " rechazada. Se avisó al grupo.", "ok");
            alTerminar();
          } }
      ]
    });
  }

  /* ---------- 2. Horario semanal por tipo ---------- */
  function horario(caja, u, repintar) {
    const selTipo = el("select", { id: "hsTipo" }, D().tiposLaboratorio.map(function (t) {
      return el("option", { value: String(t.id), texto: t.nombre, selected: t.id === vistaHorario.tipoId });
    }));
    const lunes = UI.lunesDe(new Date());
    const selSemana = el("select", { id: "hsSemana" }, [0, 1].map(function (i) {
      const l = new Date(lunes); l.setDate(l.getDate() + 7 * i);
      const s = new Date(l); s.setDate(s.getDate() + 5);
      return el("option", { value: String(i), selected: i === vistaHorario.semana,
        texto: (i === 0 ? "Esta semana" : "La próxima") + " · " + UI.fecha(l) + " al " + UI.fecha(s) });
    }));
    selTipo.addEventListener("change", function () { vistaHorario.tipoId = Number(selTipo.value); repintar(); });
    selSemana.addEventListener("change", function () { vistaHorario.semana = Number(selSemana.value); repintar(); });

    const semana = new Date(lunes); semana.setDate(semana.getDate() + 7 * vistaHorario.semana);
    const aulas = D().laboratorios.filter(function (l) { return l.tipoId === vistaHorario.tipoId; });
    const tipo = D().tiposLaboratorio.find(function (t) { return t.id === vistaHorario.tipoId; });

    UI.poner(caja, [
      el("div", { clase: "filtros" }, [
        UI.campo(selTipo, { etiqueta: "Tipo de laboratorio" }),
        UI.campo(selSemana, { etiqueta: "Semana" })
      ]),
      el("p", { clase: "sutil mb-4", texto: tipo.nombre + ": " + aulas.length + (aulas.length === 1 ? " aula." : " aulas.") })
    ].concat(aulas.length ? aulas.map(function (lab) {
      const mant = UI.mantenimientoDe(lab);
      return el("section", { clase: "panel mb-4" }, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", {}, [
            el("h3", { texto: lab.aula + " · " + lab.nombre }),
            el("p", { clase: "mini", texto: UI.sede(lab.sedeId).nombre + " · atiende de " + lab.apertura + " a " + lab.cierre +
              (mant ? " · mantenimiento de " + mant.inicio + " a " + mant.fin : "") +
              " · hasta " + lab.capacidad + " personas" })
          ]),
          UI.estado(lab.estado)
        ]),
        UI.horarioSemanal(lab, {
          semana: semana, conEspera: true,
          etiquetaReserva: function (r) {
            return [r.codigo, { EN_ESPERA: "Por aprobar", APROBADA: "Aprobada", EN_CURSO: "En curso" }[r.estado] || r.estado];
          }
        })
      ]);
    }) : [UI.vacio("Este tipo no tiene aulas", "Regístralas en Gestión.")]));
  }

  /* ---------- 3. Estados de las aulas ---------- */
  function estadosAulas(caja, u, repintar) {
    const OPCIONES = [["DISPONIBLE", "Disponible"], ["EN_MANTENIMIENTO", "En mantenimiento"], ["EN_DESUSO", "En desuso"]];
    const ahora = Date.now();

    const filas = D().laboratorios.map(function (lab) {
      const tipo = UI.tipoDe(lab);
      const futuras = UI.reservas().filter(function (r) {
        return r.laboratorioId === lab.id && (r.estado === "APROBADA" || r.estado === "EN_ESPERA") && ms(r.inicio) > ahora;
      });
      const cierre = UI.cierres().find(function (x) { return x.laboratorioId === lab.id && !x.reabiertoEn && (!x.hasta || x.hasta > new Date()); });
      const id = "est" + lab.id;
      const sel = el("select", { id: id, estilo: "width:auto;min-width:170px" }, OPCIONES.map(function (o) {
        return el("option", { value: o[0], texto: o[1], selected: o[0] === lab.estado });
      }));
      const aplicar = el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Cambiar", disabled: true,
        onclick: function () {
          const nuevo = sel.value;
          const nombreNuevo = OPCIONES.find(function (o) { return o[0] === nuevo; })[1];
          UI.confirmarClave({
            usuario: u, codigoAula: lab.aula, boton: "Cambiar el estado",
            titulo: "Cambiar " + lab.aula + " a " + nombreNuevo.toLowerCase(),
            detalle: lab.aula + " pasa de " + UI.ESTADOS[lab.estado].texto.toLowerCase() + " a " + nombreNuevo.toLowerCase() + "." +
              (nuevo !== "DISPONIBLE" && futuras.length
                ? " Tiene " + futuras.length + (futuras.length === 1 ? " reserva futura" : " reservas futuras") + ": cambiar el estado no las cancela. Para eso, cierra el laboratorio en Gestión."
                : "") +
              (nuevo === "EN_DESUSO" ? " El alumno lo va a ver como «No disponible»." : "")
          }, function () {
            UI.guardarLaboratorio(Object.assign({}, lab, { estado: nuevo }));
            UI.avisar();
            UI.tostada(lab.aula + " quedó " + nombreNuevo.toLowerCase() + ".", "ok");
            repintar();
          });
        } });
      sel.addEventListener("change", function () { aplicar.disabled = sel.value === lab.estado; });

      return el("tr", {}, [
        el("td", { "data-etiqueta": "Aula" }, [el("div", {}, [
          el("strong", { clase: "fuerte", texto: lab.aula }),
          el("div", { clase: "mini", texto: lab.nombre })
        ])]),
        el("td", { "data-etiqueta": "Tipo y sede", texto: tipo.nombre + " · " + UI.sede(lab.sedeId).nombre }),
        el("td", { "data-etiqueta": "Estado" }, [el("div", { clase: "pila", estilo: "gap:4px;align-items:flex-start" }, [
          UI.estado(lab.estado),
          cierre ? el("span", { clase: "mini", texto: "Cerrado " + (cierre.hasta ? "hasta el " + UI.fecha(cierre.hasta) : "sin fecha de fin") }) : null
        ])]),
        el("td", { "data-etiqueta": "Reservas futuras", clase: "mono", texto: String(futuras.length) }),
        el("td", { "data-etiqueta": "Cambiar a" }, [el("div", { clase: "fila-apretada" }, [
          el("label", { clase: "sr-solo", for: id, texto: "Nuevo estado de " + lab.aula }), sel, aplicar
        ])])
      ]);
    });

    UI.poner(caja, [
      el("div", { clase: "aviso mb-4" }, [UI.icono("fa-shield-halved"),
        el("span", { texto: "Pide código y contraseña." })]),
      el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("thead", {}, [el("tr", {}, ["Aula", "Tipo y sede", "Estado", "Reservas futuras", "Cambiar a"].map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
        el("tbody", {}, filas)
      ])])
    ]);
  }

  /* ---------- 4. Gestión ---------- */
  /* Gestión se repinta en su lugar y no con `nav.ir()`, que vuelve arriba
     de la página: verificar nueve materiales uno por uno no puede mandar al
     coordinador al principio en cada selección. Se conservan los
     desplegables abiertos y el foco. */
  function gestion(caja, u) {
    function pintarGestion() {
      const abiertos = {};
      Array.prototype.forEach.call(caja.querySelectorAll("details[id]"), function (d) { abiertos[d.id] = d.open; });
      const foco = document.activeElement && document.activeElement.id;
      UI.poner(caja, [
        desplegable("gsCerrar", "Cerrar un laboratorio", "Con o sin fecha de fin.", cerrarLaboratorio(u, pintarGestion), true),
        desplegable("gsCiclo", "Ciclo " + D().ciclo.codigo, "Abre y cierra el ciclo.", ciclo(u, pintarGestion), false),
        desplegable("gsRegistrar", "Registrar un laboratorio nuevo", "Nace en desuso hasta que se evalúa.", registrarLaboratorio(u, pintarGestion), false)
      ]);
      Object.keys(abiertos).forEach(function (id) {
        const d = document.getElementById(id);
        if (d) d.open = abiertos[id];
      });
      if (foco && document.getElementById(foco)) document.getElementById(foco).focus({ preventScroll: true });
    }
    pintarGestion();
  }

  function desplegable(id, titulo, bajada, cuerpo, abierto) {
    return el("details", { clase: "tarjeta desplegable mb-3", id: id, open: abierto }, [
      el("summary", {}, [el("div", {}, [el("strong", { clase: "fuerte", texto: titulo }), el("div", { clase: "mini", texto: bajada })])]),
      el("div", { clase: "desplegable-cuerpo" }, [cuerpo])
    ]);
  }

  /* ---- Cerrar un laboratorio ---- */
  function cerrarLaboratorio(u, repintar) {
    const hoy = iso(new Date());
    const selLab = el("select", { id: "clLab" }, D().laboratorios.map(function (l) {
      return el("option", { value: String(l.id), texto: l.aula + " · " + l.nombre });
    }));
    const selMotivo = el("select", { id: "clMotivo" }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(D().motivos.CIERRE.map(function (m) { return el("option", { value: m, texto: m }); })));
    const selEstado = el("select", { id: "clEstado" }, [
      el("option", { value: "EN_MANTENIMIENTO", texto: "En mantenimiento" }),
      el("option", { value: "EN_DESUSO", texto: "En desuso" })
    ]);
    const comentario = el("textarea", { id: "clComentario", rows: "2", placeholder: "Explica qué pasó y qué se va a hacer" });
    const sinFecha = el("input", { type: "radio", name: "clRango", id: "clSinFecha", value: "sin", checked: true });
    const conFecha = el("input", { type: "radio", name: "clRango", id: "clConFecha", value: "con" });
    const desde = el("input", { type: "date", id: "clDesde", min: hoy, value: hoy });
    const hasta = el("input", { type: "date", id: "clHasta", min: hoy });
    const cajaFechas = el("div", { clase: "campos-2", hidden: true }, [
      UI.campo(desde, { etiqueta: "Desde", ayuda: "Incluye todo ese día." }),
      UI.campo(hasta, { etiqueta: "Hasta", ayuda: "Incluye todo ese día." })
    ]);
    const vista = el("div", { clase: "mt-3" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    function rango() {
      if (sinFecha.checked) return { desde: new Date(), hasta: null };
      return { desde: soloFecha(desde.value), hasta: soloFecha(hasta.value, true) };
    }

    function afectadas() {
      const lab = Number(selLab.value), rg = rango();
      if (!rg.desde) return [];
      return UI.reservas().filter(function (r) {
        return r.laboratorioId === lab && (r.estado === "APROBADA" || r.estado === "EN_ESPERA") &&
          ms(r.inicio) >= rg.desde.getTime() && (!rg.hasta || ms(r.inicio) <= rg.hasta.getTime());
      }).sort(function (a, b) { return ms(a.inicio) - ms(b.inicio); });
    }

    function pintarVista() {
      cajaFechas.hidden = !conFecha.checked;
      const lista = afectadas();
      UI.poner(vista, lista.length
        ? el("div", { clase: "aviso aviso-espera", estilo: "display:block" }, [
            el("strong", { clase: "fuerte", texto: lista.length + (lista.length === 1 ? " reserva se cancela" : " reservas se cancelan") + " y se avisa a sus grupos y encargados:" }),
            el("ul", { clase: "lista-filas mt-2" }, lista.map(function (r) {
              return el("li", {}, [
                el("span", { clase: "crece", texto: r.codigo + " · " + UI.rango(r.inicio, r.fin) }),
                el("span", { clase: "mini", texto: (r.estado === "EN_ESPERA" ? "en espera, se rechaza" : "encargado " + UI.nombre(r.encargadoId)) })
              ]);
            }))
          ])
        : el("p", { clase: "sutil", texto: "Nada que cancelar ahí." }));
    }
    [selLab, sinFecha, conFecha, desde, hasta].forEach(function (x) { x.addEventListener("change", pintarVista); });
    pintarVista();

    const vigentes = UI.cierres().filter(function (x) { return !x.reabiertoEn && (!x.hasta || x.hasta > new Date()); });

    return el("div", {}, [
      el("div", { clase: "campos-2" }, [
        UI.campo(selLab, { etiqueta: "Laboratorio" }),
        UI.campo(selMotivo, { etiqueta: "Motivo" })
      ]),
      el("div", { clase: "campos-2" }, [
        UI.campo(selEstado, { etiqueta: "Estado mientras está cerrado", ayuda: "Se ve «No disponible»." }),
        el("fieldset", { clase: "campo" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Hasta cuándo" }),
          el("label", { clase: "radio", for: "clSinFecha" }, [sinFecha, document.createTextNode(" Sin fecha de fin: se cancelan todas las reservas futuras")]),
          el("label", { clase: "radio", for: "clConFecha" }, [conFecha, document.createTextNode(" Con fechas: solo las del rango")])
        ])
      ]),
      cajaFechas,
      UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Obligatorio. Lo leen todos." }),
      vista,
      error,
      el("div", { clase: "fila mt-3" }, [
        el("button", { clase: "btn btn-peligro", type: "button", texto: "Cerrar el laboratorio", onclick: function () {
          error.hidden = true;
          const lab = UI.laboratorio(selLab.value);
          const rg = rango();
          function mal(t, codigo) { error.hidden = false; error.textContent = UI.textoError({ error: codigo || "COMENTARIO_OBLIGATORIO", mensaje: t }); }
          if (!selMotivo.value) return mal("Elige un motivo de la lista.", "MOTIVO_REQUERIDO");
          if (!comentario.value.trim()) return mal("El comentario es obligatorio: los grupos afectados lo van a leer.");
          if (conFecha.checked && (!rg.desde || !rg.hasta)) return mal("Con fechas, pon desde y hasta.", "FUERA_DE_RANGO");
          if (conFecha.checked && rg.hasta < rg.desde) return mal("La fecha final no puede ser anterior a la inicial.", "FUERA_DE_RANGO");
          const lista = afectadas();

          UI.confirmarClave({
            usuario: u, codigoAula: lab.aula, boton: "Cerrar el laboratorio",
            titulo: "Cerrar " + lab.aula,
            detalle: lab.aula + " queda " + (selEstado.value === "EN_DESUSO" ? "en desuso" : "en mantenimiento") + " " +
              (rg.hasta ? "del " + UI.fecha(rg.desde) + " al " + UI.fecha(rg.hasta) : "sin fecha de fin") + ". " +
              (lista.length ? (lista.length === 1 ? "Se cancela 1 reserva." : "Se cancelan " + lista.length + " reservas.") : "No se cancela ninguna reserva.")
          }, function () {
            const cierre = UI.guardarCierre({
              id: UI.nuevoCierreId(), laboratorioId: lab.id, motivo: selMotivo.value, comentario: comentario.value.trim(),
              desde: rg.desde, hasta: rg.hasta, estadoAplicado: selEstado.value, estadoAnterior: lab.estado,
              creadoPor: u.id, creadoEn: new Date().toISOString(), reabiertoEn: null
            });
            if (rg.desde.getTime() <= Date.now()) UI.guardarLaboratorio(Object.assign({}, lab, { estado: selEstado.value }));

            const texto = "coordinación cerró el laboratorio " + (rg.hasta ? "hasta el " + UI.fechaLarga(rg.hasta) : "sin fecha de fin") +
              ". Motivo: " + selMotivo.value.toLowerCase() + " — " + comentario.value.trim();
            lista.forEach(function (r) {
              if (r.estado === "EN_ESPERA") {
                UI.rechazarReserva(r, "Laboratorio en mantenimiento o cerrado", comentario.value.trim(), u.id);
              } else {
                UI.cancelarReserva(r,
                  { origen: "CIERRE_LABORATORIO", motivo: selMotivo.value, comentario: comentario.value.trim(), por: u.id, ts: new Date().toISOString() },
                  texto + ".",
                  "Coordinación cerró el aula " + lab.aula + " (" + selMotivo.value.toLowerCase() + "). Tu reserva " + r.codigo + " del " + UI.fechaLarga(r.inicio) + " quedó cancelada y el grupo ya fue avisado.");
              }
            });
            if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("LABORATORIO_CERRADO", u.id, lab.id);
            UI.tostada(lab.aula + " cerrado. " + (lista.length ? (lista.length === 1 ? "1 reserva cancelada y avisada." : lista.length + " reservas canceladas y avisadas.") : "No había reservas en ese rango."), "ok");
            repintar();
            return cierre;
          });
        } })
      ]),

      el("h4", { clase: "mt-5 mb-2", texto: "Cierres vigentes" }),
      vigentes.length
        ? el("ul", { clase: "lista-filas" }, vigentes.map(function (x) {
            const lab = UI.laboratorio(x.laboratorioId);
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: lab.aula + " · " + x.motivo }),
                el("div", { clase: "mini", texto: (x.hasta ? "Del " + UI.fecha(x.desde) + " al " + UI.fecha(x.hasta) : "Desde el " + UI.fecha(x.desde) + ", sin fecha de fin") +
                  " · lo cerró " + UI.nombre(x.creadoPor) })
              ]),
              el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Reabrir", onclick: function () {
                UI.confirmarClave({ usuario: u, codigoAula: lab.aula, boton: "Reabrir", titulo: "Reabrir " + lab.aula,
                  detalle: lab.aula + " vuelve a quedar disponible para reservar. Las reservas que se cancelaron al cerrarlo no vuelven." }, function () {
                  UI.guardarCierre(Object.assign({}, x, { reabiertoEn: new Date().toISOString(), reabiertoPor: u.id }));
                  UI.guardarLaboratorio(Object.assign({}, UI.laboratorio(lab.id), { estado: "DISPONIBLE" }));
                  UI.tostada(lab.aula + " reabierto: queda disponible.", "ok");
                  repintar();
                });
              } })
            ]);
          }))
        : el("p", { clase: "sutil", texto: "Sin laboratorios cerrados." })
    ]);
  }

  /* ---- El ciclo: apertura y cierre ---- */
  const VERIFICACION = [["", "Sin verificar"], ["BUEN_ESTADO", "Buen estado"], ["GASTADO", "Gastado"], ["ROTO", "Roto"], ["FALTANTE", "Faltante"], ["OBSOLETO", "Obsoleto"]];
  const ACCION_PENDIENTE = { GASTADO: "RENOVAR", ROTO: "REPONER", FALTANTE: "REPONER", OBSOLETO: "DAR_DE_BAJA" };
  const ACCIONES = [["RENOVAR", "Renovar"], ["REPONER", "Reponer"], ["DAR_DE_BAJA", "Dar de baja"], ["NINGUNA", "Dejar así"]];

  function barraAvance(hechos, total, texto) {
    const pct = total ? Math.round((hechos / total) * 100) : 100;
    return el("div", { clase: "avance" + (pct === 100 ? " avance-completo" : "") }, [
      el("div", { clase: "avance-cabeza" }, [el("span", { texto: texto }), el("strong", { clase: "fuerte mono", texto: pct + " %" })]),
      el("div", { clase: "avance-barra", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100",
        "aria-valuenow": String(pct), "aria-label": texto }, [
        el("div", { clase: "avance-relleno", estilo: "width:" + pct + "%" })
      ])
    ]);
  }

  function ciclo(u, repintar) {
    const cic = D().ciclo;
    const cabecera = el("div", { clase: "entre mb-4" }, [
      el("div", {}, [
        el("h3", { texto: "Ciclo " + cic.codigo }),
        el("p", { clase: "mini", texto: "Del " + UI.fechaLarga(cic.inicio) + " al " + UI.fechaLarga(cic.fin) })
      ]),
      UI.estado(cic.estado)
    ]);
    return el("div", {}, [cabecera, cic.estado === "CERRADO" ? aperturaSiguiente(u, repintar) : cicloAbierto(u, repintar)]);
  }

  function cicloAbierto(u, repintar) {
    const cic = D().ciclo;
    const nodos = [];

    /* Apertura: los laboratorios de `datos.js` ya se evaluaron al empezar el
       ciclo. Quedan por evaluar los que se registraron después. */
    const porEvaluar = D().laboratorios.filter(function (l) {
      return l.creadoEn && !UI.evaluaciones({ ciclo: cic.codigo, tipo: "APERTURA", laboratorioId: l.id }).length;
    });
    nodos.push(el("h4", { clase: "mb-2", texto: "Apertura" }));
    nodos.push(el("p", { clase: "sutil mb-3", texto: "Apertura " + cic.codigo + " publicada." }));
    nodos.push(porEvaluar.length
      ? el("ul", { clase: "lista-filas mb-4" }, porEvaluar.map(function (l) {
          return el("li", {}, [
            el("span", { clase: "crece" }, [el("strong", { clase: "fuerte", texto: l.aula + " · " + l.nombre }),
              el("div", { clase: "mini", texto: "Registrado " + UI.cuando(l.creadoEn) + " por " + UI.nombre(l.creadoPor) })]),
            UI.estado(l.estado),
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Evaluar",
              onclick: function () { evaluarLaboratorio(l, u, repintar); } })
          ]);
        }))
      : el("p", { clase: "mini mb-4", texto: "Nada pendiente de evaluar." }));

    /* Cierre: verificar todos los materiales de todas las aulas. */
    const materiales = D().materiales.filter(function (m) { return m.laboratorioId !== null && m.estado !== "DE_BAJA"; });
    const verif = {};
    UI.evaluaciones({ ciclo: cic.codigo, tipo: "CIERRE" }).forEach(function (e) { Object.assign(verif, e.materiales || {}); });
    const hechos = materiales.filter(function (m) { return verif[m.id]; }).length;
    const completo = hechos === materiales.length;
    const ahora = Date.now();
    const vigentes = UI.reservas().filter(function (r) {
      return (r.estado === "APROBADA" || r.estado === "EN_ESPERA") && ms(r.inicio) > ahora;
    });

    nodos.push(el("h4", { clase: "mb-2", texto: "Cierre" }));
    nodos.push(el("p", { clase: "sutil mb-3", texto: "Verifica cada material." }));
    nodos.push(barraAvance(hechos, materiales.length, hechos + " de " + materiales.length + " materiales verificados"));

    const porLab = {};
    materiales.forEach(function (m) { (porLab[m.laboratorioId] = porLab[m.laboratorioId] || []).push(m); });
    Object.keys(porLab).forEach(function (labId) {
      const lab = UI.laboratorio(labId);
      const lista = porLab[labId];
      const n = lista.filter(function (m) { return verif[m.id]; }).length;
      nodos.push(el("details", { clase: "tarjeta desplegable mt-3", id: "vfLab" + lab.id }, [
        el("summary", {}, [
          el("strong", { clase: "fuerte", texto: lab.aula + " · " + lab.nombre }),
          el("span", { clase: "mini", texto: n + " de " + lista.length }),
          n === lista.length ? UI.estado("RESUELTO", "Verificado") : UI.estado("PENDIENTE", "Falta")
        ]),
        el("div", { clase: "desplegable-cuerpo" }, [
          el("ul", { clase: "lista-filas" }, lista.map(function (m) {
            const id = "vf" + m.id;
            const sel = el("select", { id: id, estilo: "width:auto;min-width:150px" }, VERIFICACION.map(function (o) {
              return el("option", { value: o[0], texto: o[1], selected: (verif[m.id] || "") === o[0] });
            }));
            sel.addEventListener("change", function () {
              const previa = UI.evaluaciones({ ciclo: cic.codigo, tipo: "CIERRE", laboratorioId: lab.id })[0];
              const mats = Object.assign({}, previa ? previa.materiales : {});
              if (sel.value) mats[m.id] = sel.value; else delete mats[m.id];
              UI.guardarEvaluacion({ ciclo: cic.codigo, tipo: "CIERRE", laboratorioId: lab.id, materiales: mats,
                por: u.id, en: new Date().toISOString() });
              repintar();
            });
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: UI.producto(m.productoId).nombre }),
                el("div", { clase: "mini" }, [el("code", { clase: "codigo", texto: m.codigo }), document.createTextNode(" · hoy figura " + UI.ESTADOS[m.estado].texto.toLowerCase() + (m.visible ? "" : " y no visible"))])
              ]),
              el("span", { clase: "fila-apretada" }, [el("label", { clase: "sr-solo", for: id, texto: "Verificación de " + m.codigo }), sel])
            ]);
          }))
        ])
      ]));
    });

    nodos.push(el("div", { clase: "mt-4" }, [
      vigentes.length && completo
        ? el("div", { clase: "aviso aviso-espera mb-3" }, [UI.icono("fa-triangle-exclamation"),
            el("span", { texto: vigentes.length + (vigentes.length === 1 ? " reserva se cancelará." : " reservas se cancelarán.") })])
        : null,
      el("button", { clase: "btn btn-peligro", type: "button", texto: "Cerrar el ciclo " + cic.codigo, disabled: !completo,
        "aria-describedby": "razonCierre", onclick: function () { cerrarCiclo(u, verif, vigentes, repintar); } }),
      el("p", { clase: completo ? "sutil mt-2" : "campo-error mt-2", id: "razonCierre", role: "status",
        texto: completo ? "Verificación completa: ya se puede cerrar." : "No se puede cerrar: faltan " + (materiales.length - hechos) + " materiales por verificar." })
    ]));

    return el("div", {}, nodos);
  }

  function evaluarLaboratorio(lab, u, repintar) {
    const apto = el("input", { type: "radio", name: "evRes", id: "evApto", value: "APTO", checked: true });
    const noApto = el("input", { type: "radio", name: "evRes", id: "evNoApto", value: "NO_APTO" });
    const selEstado = el("select", { id: "evEstado" }, [
      el("option", { value: "EN_MANTENIMIENTO", texto: "En mantenimiento" }), el("option", { value: "EN_DESUSO", texto: "En desuso" })]);
    const motivo = el("textarea", { id: "evMotivo", rows: "2", placeholder: "Explica por qué no queda apto" });
    const cajaNo = el("div", { hidden: true }, [UI.campo(selEstado, { etiqueta: "Queda" }), UI.campo(motivo, { etiqueta: "Motivo", ayuda: "Obligatorio si no es apto." })]);
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
    [apto, noApto].forEach(function (x) { x.addEventListener("change", function () { cajaNo.hidden = apto.checked; }); });

    UI.modal({
      antetitulo: "Evaluación de apertura · ciclo " + D().ciclo.codigo,
      titulo: "Evaluar " + lab.aula,
      bajada: "Apto: queda disponible.",
      cuerpo: [
        el("fieldset", { clase: "campo" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Resultado" }),
          el("label", { clase: "radio", for: "evApto" }, [apto, document.createTextNode(" Apto")]),
          el("label", { clase: "radio", for: "evNoApto" }, [noApto, document.createTextNode(" No apto")])
        ]),
        cajaNo, error
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Guardar la evaluación", clase: "btn-primario", onclick: function (cerrar) {
            if (noApto.checked && !motivo.value.trim()) {
              error.hidden = false; error.textContent = UI.textoError({ error: "COMENTARIO_OBLIGATORIO", mensaje: "Si no queda apto, el motivo es obligatorio." });
              return false;
            }
            cerrar();
            UI.confirmarClave({ usuario: u, titulo: "Evaluar " + lab.aula, detalle: "Se guarda la evaluación y " + lab.aula + " pasa a " + (apto.checked ? "disponible." : selEstado.selectedOptions[0].text.toLowerCase() + ".") }, function () {
              const estadoFinal = apto.checked ? "DISPONIBLE" : selEstado.value;
              UI.guardarEvaluacion({ ciclo: D().ciclo.codigo, tipo: "APERTURA", laboratorioId: lab.id,
                resultado: apto.checked ? "APTO" : "NO_APTO", estadoAplicado: estadoFinal, motivo: motivo.value.trim(),
                por: u.id, en: new Date().toISOString() });
              UI.guardarLaboratorio(Object.assign({}, UI.laboratorio(lab.id), { estado: estadoFinal }));
              UI.tostada(lab.aula + (apto.checked ? " quedó apto y disponible." : " no quedó apto."), "ok");
              repintar();
            });
            return false;
          } }
      ]
    });
  }

  function cerrarCiclo(u, verif, vigentes, repintar) {
    const cic = D().ciclo;
    UI.confirmarClave({
      usuario: u, siempre: true, boton: "Cerrar el ciclo",
      titulo: "Cerrar el ciclo " + cic.codigo,
      detalle: "No se puede deshacer. " + (vigentes.length ? "Se cancelan o rechazan " + vigentes.length + " reservas vigentes y se avisa a sus grupos. " : "") +
        "El estado de cada material queda como lo verificaste, y lo dañado pasa como pendiente a la próxima apertura."
    }, function () {
      const ahoraIso = new Date().toISOString();
      vigentes.forEach(function (r) {
        const fresca = UI.reserva(r.id);
        if (fresca.estado === "EN_ESPERA") {
          UI.rechazarReserva(fresca, "Ciclo cerrado", "El ciclo " + cic.codigo + " se cerró.", u.id);
        } else if (fresca.estado === "APROBADA") {
          UI.cancelarReserva(fresca, { origen: "CIERRE_CICLO", motivo: "Cierre del ciclo " + cic.codigo, comentario: "", por: u.id, ts: ahoraIso },
            "el ciclo " + cic.codigo + " se cerró.",
            "El ciclo " + cic.codigo + " se cerró: tu reserva " + fresca.codigo + " quedó cancelada.");
        }
      });
      Object.keys(verif).forEach(function (id) {
        const m = UI.material(id), v = verif[id];
        if (!m) return;
        if (v === "FALTANTE") UI.guardarMaterial(Object.assign({}, m, { visible: false }));
        else if (v !== "OBSOLETO") UI.guardarMaterial(Object.assign({}, m, { estado: v }));
      });
      UI.guardarCiclo({ estado: "CERRADO", cerradoEn: ahoraIso, cerradoPor: u.id });
      UI.tostada("Ciclo " + cic.codigo + " cerrado.", "ok");
      repintar();
    });
  }

  /* Borrador de la apertura del ciclo siguiente: vive en memoria hasta que
     se publica, porque el código del ciclo puede cambiar mientras tanto. */
  const borradorApertura = { codigo: "", inicio: "", fin: "", labs: {} };

  function aperturaSiguiente(u, repintar) {
    const anterior = D().ciclo;
    const verif = {};
    UI.evaluaciones({ ciclo: anterior.codigo, tipo: "CIERRE" }).forEach(function (e) { Object.assign(verif, e.materiales || {}); });
    const labs = D().laboratorios;
    const evaluados = labs.filter(function (l) { return borradorApertura.labs[l.id] && borradorApertura.labs[l.id].resultado; }).length;

    const codigo = el("input", { type: "text", id: "apCodigo", placeholder: "Ingresa el código del ciclo", value: borradorApertura.codigo });
    const inicio = el("input", { type: "date", id: "apInicio", value: borradorApertura.inicio });
    const fin = el("input", { type: "date", id: "apFin", value: borradorApertura.fin });
    codigo.addEventListener("input", function () { borradorApertura.codigo = codigo.value.trim(); });
    inicio.addEventListener("change", function () { borradorApertura.inicio = inicio.value; });
    fin.addEventListener("change", function () { borradorApertura.fin = fin.value; });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    const filas = labs.map(function (lab) {
      const b = borradorApertura.labs[lab.id] = borradorApertura.labs[lab.id] || { resultado: "", estado: "EN_MANTENIMIENTO", motivo: "", acciones: {} };
      const pendientes = D().materiales.filter(function (m) { return m.laboratorioId === lab.id && verif[m.id] && verif[m.id] !== "BUEN_ESTADO"; });
      const nombreRadio = "apRes" + lab.id;
      const apto = el("input", { type: "radio", name: nombreRadio, id: nombreRadio + "a", checked: b.resultado === "APTO" });
      const noApto = el("input", { type: "radio", name: nombreRadio, id: nombreRadio + "n", checked: b.resultado === "NO_APTO" });
      apto.addEventListener("change", function () { b.resultado = "APTO"; repintar(); });
      noApto.addEventListener("change", function () { b.resultado = "NO_APTO"; repintar(); });

      return el("details", { clase: "tarjeta desplegable mt-3", id: "apLab" + lab.id, open: !b.resultado }, [
        el("summary", {}, [
          el("strong", { clase: "fuerte", texto: lab.aula + " · " + lab.nombre }),
          pendientes.length ? el("span", { clase: "mini", texto: pendientes.length + " materiales pendientes" }) : null,
          b.resultado ? UI.estado(b.resultado) : UI.estado("PENDIENTE", "Sin evaluar")
        ]),
        el("div", { clase: "desplegable-cuerpo" }, [
          pendientes.length
            ? el("ul", { clase: "lista-filas mb-3" }, pendientes.map(function (m) {
                const id = "apAcc" + m.id;
                const valor = b.acciones[m.id] || ACCION_PENDIENTE[verif[m.id]] || "NINGUNA";
                b.acciones[m.id] = valor;
                const sel = el("select", { id: id, estilo: "width:auto;min-width:140px" }, ACCIONES.map(function (o) {
                  return el("option", { value: o[0], texto: o[1], selected: o[0] === valor });
                }));
                sel.addEventListener("change", function () { b.acciones[m.id] = sel.value; });
                return el("li", {}, [
                  el("span", { clase: "crece" }, [el("strong", { clase: "fuerte", texto: UI.producto(m.productoId).nombre }),
                    el("div", { clase: "mini" }, [el("code", { clase: "codigo", texto: m.codigo }), document.createTextNode(" · al cerrar salió " + UI.ESTADOS[verif[m.id]].texto.toLowerCase())])]),
                  el("span", { clase: "fila-apretada" }, [el("label", { clase: "sr-solo", for: id, texto: "Acción para " + m.codigo }), sel])
                ]);
              }))
            : el("p", { clase: "mini mb-3", texto: "Sin pendientes anteriores." }),
          el("fieldset", { clase: "campo" }, [
            el("legend", { clase: "etiqueta-campo", texto: "¿Queda apto?" }),
            el("label", { clase: "radio", for: apto.id }, [apto, document.createTextNode(" Apto: pasa a disponible")]),
            el("label", { clase: "radio", for: noApto.id }, [noApto, document.createTextNode(" No apto")])
          ]),
          b.resultado === "NO_APTO" ? el("div", { clase: "campos-2" }, [
            (function () {
              const s = el("select", { id: "apEst" + lab.id }, [["EN_MANTENIMIENTO", "En mantenimiento"], ["EN_DESUSO", "En desuso"]].map(function (o) {
                return el("option", { value: o[0], texto: o[1], selected: b.estado === o[0] });
              }));
              s.addEventListener("change", function () { b.estado = s.value; });
              return UI.campo(s, { etiqueta: "Queda" });
            })(),
            (function () {
              const t = el("input", { type: "text", id: "apMot" + lab.id, placeholder: "Ingresa el motivo", value: b.motivo });
              t.addEventListener("input", function () { b.motivo = t.value; });
              return UI.campo(t, { etiqueta: "Motivo", ayuda: "Obligatorio." });
            })()
          ]) : null
        ])
      ]);
    });

    return el("div", {}, [
      el("div", { clase: "aviso mb-4" }, [UI.icono("fa-door-open"),
        el("span", { texto: "Evalúa cada aula primero." })]),
      el("div", { clase: "campos-2" }, [
        UI.campo(codigo, { etiqueta: "Código del ciclo", ayuda: "Ejemplo: 2027-1." }),
        el("div", { clase: "campos-2" }, [UI.campo(inicio, { etiqueta: "Inicio" }), UI.campo(fin, { etiqueta: "Fin" })])
      ]),
      barraAvance(evaluados, labs.length, evaluados + " de " + labs.length + " laboratorios evaluados")
    ].concat(filas).concat([
      error,
      el("div", { clase: "fila mt-4" }, [
        el("button", { clase: "btn btn-primario", type: "button", texto: "Publicar la apertura", disabled: evaluados < labs.length,
          "aria-describedby": "razonApertura", onclick: function () {
            error.hidden = true;
            function mal(t) { error.hidden = false; error.textContent = t; }
            if (!/^\d{4}-[0-2]$/.test(borradorApertura.codigo)) return mal("El código del ciclo va como 2027-1: el año, un guion y 0, 1 o 2.");
            if (borradorApertura.codigo === anterior.codigo) return mal("Ese es el código del ciclo que se cerró.");
            const ini = soloFecha(borradorApertura.inicio), fn = soloFecha(borradorApertura.fin, true);
            if (!ini || !fn || fn <= ini) return mal(UI.textoError({ error: "FUERA_DEL_CICLO", mensaje: "Pon el inicio y el fin del ciclo; el fin va después del inicio." }));
            const sinMotivo = labs.find(function (l) { const b = borradorApertura.labs[l.id]; return b.resultado === "NO_APTO" && !b.motivo.trim(); });
            if (sinMotivo) return mal("Falta el motivo de " + sinMotivo.aula + ", que no quedó apto.");
            publicarApertura(u, verif, ini, fn, repintar);
          } }),
        el("p", { clase: evaluados < labs.length ? "campo-error" : "sutil", id: "razonApertura", role: "status",
          texto: evaluados < labs.length ? "Faltan " + (labs.length - evaluados) + " laboratorios por evaluar." : "Todos evaluados: ya se puede publicar." })
      ])
    ]));
  }

  function publicarApertura(u, verif, inicio, fin, repintar) {
    const anterior = D().ciclo;
    const codigo = borradorApertura.codigo;
    UI.confirmarClave({ usuario: u, siempre: true, boton: "Publicar", titulo: "Abrir el ciclo " + codigo,
      detalle: "Se aplican las evaluaciones, el ciclo " + codigo + " queda abierto para reservas y se avisa a los encargados que el inventario está actualizado." }, function () {
      const ahoraIso = new Date().toISOString();
      D().laboratorios.slice().forEach(function (lab) {
        const b = borradorApertura.labs[lab.id];
        Object.keys(b.acciones).forEach(function (id) {
          const m = UI.material(id);
          if (!m) return;
          const acc = b.acciones[id];
          if (acc === "DAR_DE_BAJA") UI.guardarMaterial(Object.assign({}, m, { estado: "DE_BAJA", laboratorioId: null, reservado: false }));
          else if (acc === "RENOVAR" || acc === "REPONER") UI.guardarMaterial(Object.assign({}, m, { estado: "BUEN_ESTADO", visible: true, revisionCoordinador: null }));
        });
        const estadoFinal = b.resultado === "APTO" ? "DISPONIBLE" : b.estado;
        UI.guardarEvaluacion({ ciclo: codigo, tipo: "APERTURA", laboratorioId: lab.id, resultado: b.resultado,
          estadoAplicado: estadoFinal, motivo: b.motivo, acciones: b.acciones, por: u.id, en: ahoraIso });
        UI.guardarLaboratorio(Object.assign({}, lab, { estado: estadoFinal }));
      });
      UI.guardarCiclo({ id: anterior.id + 1, codigo: codigo, inicio: inicio, fin: fin, estado: "ABIERTO",
        abiertoEn: ahoraIso, abiertoPor: u.id, cerradoEn: null, cerradoPor: null });

      D().usuarios.filter(function (x) { return x.rol === "ENCARGADO" && x.activo; }).forEach(function (enc) {
        const envio = C().mensajeAutomatico("ENCARGADO_COORDINADOR",
          "Apertura del ciclo " + codigo + " publicada: el inventario de las aulas ya está actualizado. Revísalo antes de tu primera reserva.",
          { tipo: "CICLO", id: anterior.id + 1 }, [enc.id, u.id]);
        if (envio.ok) UI.marcarHiloVisto(envio.hilo, u.id);
      });
      if (window.UTPLabsBot) {
        window.UTPLabsBot.registrarEvento("PUBLICAR_CICLO", u.id, anterior.id + 1);
        window.UTPLabsBot.registrarEvento("AVISO_INVENTARIO", u.id, anterior.id + 1);
      }
      borradorApertura.codigo = ""; borradorApertura.inicio = ""; borradorApertura.fin = ""; borradorApertura.labs = {};
      UI.tostada("Ciclo " + codigo + " abierto.", "ok");
      repintar();
    });
  }

  /* ---- Registrar un laboratorio nuevo ---- */
  function registrarLaboratorio(u, repintar) {
    const selSede = el("select", { id: "rlSede" }, D().sedes.map(function (s) { return el("option", { value: String(s.id), texto: s.nombre }); }));
    const aula = el("input", { type: "text", id: "rlAula", autocomplete: "off", placeholder: "Ingresa el código del aula" });
    const nombre = el("input", { type: "text", id: "rlNombre", placeholder: "Ingresa el nombre del laboratorio" });
    const selTipo = el("select", { id: "rlTipo" }, D().tiposLaboratorio.map(function (t) {
      return el("option", { value: String(t.id), texto: t.nombre + " · " + (t.modalidad === "BLOQUE_FIJO" ? "bloque fijo" : "por horas") });
    }));
    const capacidad = el("input", { type: "number", id: "rlCapacidad", min: "3", max: "60", placeholder: "Ingresa la capacidad" });
    const abre = el("input", { type: "time", id: "rlAbre", value: "07:00" });
    const cierra = el("input", { type: "time", id: "rlCierra", value: "21:00" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    return el("div", {}, [
      el("div", { clase: "campos-2" }, [
        UI.campo(selSede, { etiqueta: "Sede" }),
        UI.campo(selTipo, { etiqueta: "Tipo", ayuda: "Define la modalidad." })
      ]),
      el("div", { clase: "campos-2" }, [
        UI.campo(aula, { etiqueta: "Código del aula", ayuda: "Ejemplo: A-203." }),
        UI.campo(nombre, { etiqueta: "Nombre", ayuda: "Ejemplo: Química III." })
      ]),
      el("div", { clase: "campos-2" }, [
        UI.campo(capacidad, { etiqueta: "Capacidad", ayuda: "Entre 3 y 60 personas." }),
        el("div", { clase: "campos-2" }, [
          UI.campo(abre, { etiqueta: "Abre" }),
          UI.campo(cierra, { etiqueta: "Cierra", ayuda: "Que quepa el bloque mayor." })
        ])
      ]),
      error,
      el("button", { clase: "btn btn-primario", type: "button", texto: "Registrar el laboratorio", onclick: function () {
        error.hidden = true;
        function mal(t) { error.hidden = false; error.textContent = t; }
        const codigo = aula.value.trim().toUpperCase();
        const tipo = D().tiposLaboratorio.find(function (t) { return t.id === Number(selTipo.value); });
        const cap = Number(capacidad.value);
        const minAbre = UI.minutosDe(abre.value || "00:00"), minCierra = UI.minutosDe(cierra.value || "00:00");
        if (!/^[A-Z]-\d{3}$/.test(codigo)) return mal("El código del aula va como A-203: una letra, un guion y tres dígitos.");
        if (D().laboratorios.some(function (l) { return l.aula.toUpperCase() === codigo; })) return mal("Ya hay un laboratorio con el aula " + codigo + ".");
        if (!nombre.value.trim()) return mal("Escribe el nombre del laboratorio.");
        if (!cap || cap < 3 || cap > 60 || Math.floor(cap) !== cap) return mal(UI.textoError({ error: "CAPACIDAD_EXCEDIDA", mensaje: "La capacidad va entre 3 y 60 personas: el grupo mínimo es de tres." }));
        if (minCierra - minAbre < Math.max.apply(null, tipo.bloques)) return mal("De " + abre.value + " a " + cierra.value + " no entra un bloque de " + UI.duracion(Math.max.apply(null, tipo.bloques)) + ".");

        UI.confirmarClave({ usuario: u, boton: "Registrar", titulo: "Registrar " + codigo,
          detalle: codigo + " nace en desuso: no se puede reservar hasta que lo evalúes en la sección del ciclo." }, function () {
          const nuevo = UI.guardarLaboratorio({
            id: UI.nuevoLaboratorioId(), sedeId: Number(selSede.value), tipoId: tipo.id, aula: codigo,
            nombre: nombre.value.trim(), capacidad: cap, apertura: abre.value, cierre: cierra.value,
            estado: "EN_DESUSO", img: UI.FOTO_POR_TIPO[tipo.id], creadoEn: new Date().toISOString(), creadoPor: u.id
          });
          UI.tostada(nuevo.aula + " registrado en desuso. Evalúalo en el ciclo para que quede disponible.", "ok");
          repintar();
        });
      } })
    ]);
  }

  /* =======================================================================
     Estudiantes
     -----------------------------------------------------------------------
     Dos pantallas que responden la misma pregunta desde dos lados: **quién
     puede entrar al laboratorio y por qué**.

     Deudas de estudiantes: quién debe, cuánto, y si esa deuda le cierra el
     acceso. El bloqueo no es automático y eso es a propósito: un matraz roto
     sin mala intención no puede costarle el ciclo a nadie, y una sanción por
     no responder sí. La decisión es de coordinación, y lleva su nombre.

     Validación institucional: las cuentas de alumno que no tienen el
     respaldo del padrón. Tener rol de alumno en UTPLabs no prueba que
     alguien sea alumno de la universidad, y acá es donde eso se revisa y se
     corrige.
     ======================================================================= */
  let subEst = "deudas";

  function metricaEst(n, texto) {
    return el("div", { clase: "metrica" }, [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
  }

  function pintarEstudiantes(c, u, nav) {
    function repintar() { nav.ir("estudiantes"); }

    c.appendChild(el("span", { clase: "antetitulo", texto: "Estudiantes" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Acceso a los laboratorios" }));

    const conDeuda = UI.alumnosConDeuda();
    const bloqueados = conDeuda.filter(function (x) { return !!x.bloqueante; });
    const porRevisar = UI.asignacionesPorRevisar();
    const sinRespaldo = porRevisar.filter(function (x) { return x.validacion.estado === "NO_FIGURA"; });

    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metricaEst(bloqueados.length, bloqueados.length === 1 ? "alumno sin acceso por deuda" : "alumnos sin acceso por deuda"),
      metricaEst(conDeuda.filter(function (x) { return x.pendientes.length; }).length, "con deuda pendiente"),
      metricaEst(porRevisar.length, "cuentas por validar"),
      metricaEst(sinRespaldo.length, sinRespaldo.length === 1 ? "no figura en el padrón" : "no figuran en el padrón")
    ]));

    const SUBS = [
      { id: "deudas", texto: "Deudas de estudiantes" + (bloqueados.length ? " · " + bloqueados.length : "") },
      { id: "validacion", texto: "Validación institucional" + (porRevisar.length ? " · " + porRevisar.length : "") }
    ];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === subEst ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === subEst ? "true" : "false", texto: s.texto,
        onclick: function () { subEst = s.id; repintar(); } });
    })));
    const caja = el("div", { clase: "mt-4" });
    c.appendChild(caja);
    (subEst === "deudas" ? tabDeudas : tabValidacion)(caja, u, repintar, nav);
  }

  /* ---------- La ficha de un alumno ----------
     El expediente entero en un panel que sube desde abajo: su acceso, su
     validación, sus deudas con el interruptor de cada una, y sus daños con
     el plazo, el descargo y la sanción. Lo dibuja `UI.fichaAcademica()`, que
     es la misma pieza que usa el SAE: si cada portal la escribiera por su
     cuenta, uno de los dos terminaría decidiendo sin ver la sanción. */
  function abrirFichaAlumno(id, u, repintar) {
    let hoja = null;
    function tras() { if (hoja) hoja.cerrar(); repintar(); }
    const p = UI.usuario(id);

    const ficha = UI.fichaAcademica(id, {
      accionDeuda: function (x) {
        if (x.estado !== "PENDIENTE") return null;
        return el("button", {
          clase: x.bloqueaAcceso ? "btn btn-contorno btn-chico" : "btn btn-peligro btn-chico", type: "button",
          texto: x.bloqueaAcceso ? "Devolver el acceso" : "Cerrar el acceso",
          onclick: function () { abrirBloqueo(x, u, tras); }
        });
      },
      accionReporte: function (rep) {
        const s = rep.sancion;
        if (!s || s.estado === "ANULADA") return null;
        return el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Dejar la sanción sin efecto",
          onclick: function () { abrirAnularSancion(rep, u, tras); } });
      }
    });

    hoja = UI.hoja({
      antetitulo: "Ficha del estudiante",
      titulo: UI.nombre(id) + " · " + (p ? p.codigo : ""),
      bajada: "Todo sobre este alumno.",
      cuerpo: [ficha],
      pie: [
        el("span", { clase: "mini", texto: "El acceso lo decides tú." }),
        el("button", { clase: "btn btn-linea", type: "button", texto: "Cerrar", onclick: function () { hoja.cerrar(); } })
      ]
    });
  }

  /* ---------- El interruptor del acceso ----------
     Pide el motivo por escrito siempre, en los dos sentidos. Al cerrar,
     porque es lo que el alumno va a leer en su portal cuando no pueda
     reservar; al abrir, porque hay que poder explicar después por qué se le
     devolvió el acceso a alguien que debía. */
  function abrirBloqueo(x, u, alTerminar) {
    const cerrar = !x.bloqueaAcceso;
    const p = UI.usuario(x.alumnoId);
    const motivos = D().motivos.DEUDA || [];
    const sel = el("select", { id: "bqMotivo" }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(motivos.map(function (m) { return el("option", { value: m, texto: m }); })));
    const texto = el("textarea", { id: "bqTexto", rows: "3",
      placeholder: cerrar ? "Explica por qué esta deuda le cierra el acceso" : "Explica por qué se le devuelve el acceso" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Deuda de " + UI.soles(x.monto),
      titulo: cerrar ? "Cerrarle el acceso a " + UI.nombre(x.alumnoId) : "Devolverle el acceso a " + UI.nombre(x.alumnoId),
      bajada: cerrar
        ? "No va a poder pedir reservas nuevas ni entrar en el grupo de otro hasta que la deuda se pague o se exonere. Las reservas que ya tiene aprobadas siguen en pie."
        : "Vuelve a poder reservar, aunque la deuda siga pendiente. Queda anotado que fuiste tú quien la levantó.",
      cuerpo: [
        el("div", { clase: "aviso mb-3" }, [UI.icono("fa-file-invoice-dollar"),
          el("span", { texto: x.concepto + " · " + (UI.ORIGEN_DEUDA[x.origen] || x.origen) })]),
        cerrar ? UI.campo(sel, { etiqueta: "Motivo", ayuda: "Queda en el registro." }) : null,
        UI.campo(texto, { etiqueta: cerrar ? "Qué va a leer el alumno" : "Motivo",
          ayuda: cerrar
            ? "Obligatorio. Aparece en su portal, debajo del aviso de que no puede reservar. Sé concreto: es lo único que va a tener para entender qué hacer."
            : "Obligatorio. Ejemplo: presentó el comprobante de pago en coordinación." }),
        error
      ].filter(Boolean),
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: cerrar ? "Cerrar el acceso" : "Devolver el acceso", clase: cerrar ? "btn-peligro" : "btn-primario",
          onclick: function (cerrarModal) {
            error.hidden = true;
            if (cerrar && !sel.value) {
              error.hidden = false; error.textContent = UI.textoError({ error: "MOTIVO_REQUERIDO" });
              return false;
            }
            const motivo = (cerrar ? sel.value + ". " : "") + texto.value.trim();
            UI.confirmarClave({
              usuario: u, boton: cerrar ? "Cerrar el acceso" : "Devolver el acceso",
              titulo: cerrar ? "Cerrarle el acceso" : "Devolverle el acceso",
              detalle: cerrar
                ? UI.nombre(x.alumnoId) + " deja de poder reservar hasta que la deuda de " + UI.soles(x.monto) + " se resuelva."
                : UI.nombre(x.alumnoId) + " vuelve a poder reservar con la deuda todavía pendiente."
            }, function () {
              const res = UI.cambiarBloqueoDeuda(x.id, { bloquea: cerrar, motivo: motivo }, u);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
              cerrarModal();
              UI.tostada(cerrar
                ? UI.nombre(x.alumnoId) + " no puede reservar hasta que resuelva la deuda. Ya se le avisó."
                : UI.nombre(x.alumnoId) + " vuelve a poder reservar.", "ok");
              if (alTerminar) alTerminar();
            });
            return false;
          } }
      ]
    });
  }

  function abrirAnularSancion(rep, u, alTerminar) {
    const texto = el("textarea", { id: "anTexto", rows: "3", placeholder: "Explica por qué se deja sin efecto" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
    UI.modal({
      antetitulo: "Reporte N.º " + rep.id,
      titulo: "Dejar la sanción sin efecto",
      bajada: "Corrige una sanción errada.",
      cuerpo: [
        el("div", { clase: "aviso mb-3" }, [UI.icono("fa-gavel"),
          el("span", { texto: rep.sancion.tipo + " · aplicada " + UI.cuando(rep.sancion.aplicadaEn) +
            " por " + UI.nombre(rep.sancion.aplicadaPor) })]),
        UI.campo(texto, { etiqueta: "Motivo", ayuda: "Obligatorio. Se le avisa." }),
        error
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Dejar sin efecto", clase: "btn-primario", onclick: function (cerrarModal) {
            error.hidden = true;
            UI.confirmarClave({ usuario: u, boton: "Dejar sin efecto", titulo: "Dejar la sanción sin efecto",
              detalle: "La sanción del reporte N.º " + rep.id + " queda sin efecto y su deuda se exonera." }, function () {
              const res = UI.anularSancion(rep.id, texto.value, u);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
              cerrarModal();
              UI.tostada("Sanción sin efecto.", "ok");
              if (alTerminar) alTerminar();
            });
            return false;
          } }
      ]
    });
  }

  /* ---------- Sub-pestaña 1 · Deudas de estudiantes ---------- */
  const filtroDeuda = { q: "", estado: "" };

  function tabDeudas(caja, u, repintar) {
    const busca = el("input", { type: "search", id: "dqBusca", placeholder: "Busca por nombre o código", value: filtroDeuda.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: Salinas." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    const selEstado = el("select", { id: "dqEstado" }, [["", "Todos"], ["BLOQUEADOS", "Solo los que no pueden reservar"],
      ["PENDIENTE", "Con deuda pendiente"], ["CERRADAS", "Solo deudas ya resueltas"]]
      .map(function (o) { return el("option", { value: o[0], texto: o[1] }); }));
    selEstado.value = filtroDeuda.estado;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const resultados = el("div", {});

    UI.poner(caja, [
      el("div", { clase: "aviso mb-4", estilo: "display:block" }, [
        el("span", { clase: "fila-apretada" }, [UI.icono("fa-scale-balanced"),
          el("strong", { clase: "fuerte", texto: "El acceso lo decides tú." })]),
        el("p", { clase: "mini mt-2", texto: "Tú decides si bloquea." }),
        el("p", { clase: "mini mt-1", texto: "Las de daño se crean solas." })
      ]),
      el("div", { clase: "fila mb-4" }, [
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { abrirRegistrarDeuda(u, repintar); } },
          [UI.icono("fa-plus"), document.createTextNode(" Registrar una deuda")])
      ]),
      el("div", { clase: "filtros" }, [campoBusca, UI.campo(selEstado, { etiqueta: "Mostrar" })]),
      conteo,
      resultados
    ]);

    function pintar() {
      filtroDeuda.q = busca.value; filtroDeuda.estado = selEstado.value;
      const q = UI.normalizar(filtroDeuda.q.trim());
      const lista = UI.alumnosConDeuda().filter(function (x) {
        if (filtroDeuda.estado === "BLOQUEADOS" && !x.bloqueante) return false;
        if (filtroDeuda.estado === "PENDIENTE" && !x.pendientes.length) return false;
        if (filtroDeuda.estado === "CERRADAS" && x.pendientes.length) return false;
        if (q && UI.normalizar(x.usuario.codigo + " " + UI.nombre(x.usuario.id)).indexOf(q) === -1) return false;
        return true;
      });
      const bloq = lista.filter(function (x) { return !!x.bloqueante; }).length;
      conteo.textContent = lista.length + (lista.length === 1 ? " estudiante" : " estudiantes") +
        (bloq ? ", " + bloq + " sin poder reservar." : ".");

      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Ningún estudiante coincide",
          UI.deudas().length ? "Prueba otra palabra." :
            "Aún no hay deudas.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Quitar los filtros",
            onclick: function () { busca.value = ""; selEstado.value = ""; pintar(); } })));
        return;
      }

      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Estudiantes con deudas. El nombre abre su ficha." }),
        el("thead", {}, [el("tr", {}, ["Estudiante", "Deudas", "Pendiente", "Acceso", "Qué se le dijo"]
          .map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
        el("tbody", {}, lista.map(function (x) {
          const p = x.usuario;
          return el("tr", { clase: x.bloqueante ? "fila-marcada" : null }, [
            el("td", { "data-etiqueta": "Estudiante" }, [el("div", { clase: "fila-apretada" }, [
              el("span", { clase: "avatar", "aria-hidden": "true", texto: UI.iniciales(p) }),
              el("div", {}, [
                el("button", { clase: "enlace fuerte", type: "button", texto: UI.nombre(p.id),
                  "aria-label": "Abrir la ficha de " + UI.nombre(p.id),
                  onclick: function () { abrirFichaAlumno(p.id, u, repintar); } }),
                el("div", {}, [el("code", { clase: "codigo", texto: p.codigo })])
              ])
            ])]),
            el("td", { "data-etiqueta": "Deudas" }, [el("div", {}, [
              el("span", { texto: x.pendientes.length + " pendiente" + (x.pendientes.length === 1 ? "" : "s") }),
              el("div", { clase: "mini", texto: x.deudas.length + " en total · " +
                x.deudas.map(function (d) { return UI.ORIGEN_DEUDA[d.origen]; })
                  .filter(function (t, i, a) { return a.indexOf(t) === i; }).join(", ") })
            ])]),
            el("td", { "data-etiqueta": "Pendiente", clase: "mono nowrap", texto: UI.soles(x.total) }),
            el("td", { "data-etiqueta": "Acceso" }, [x.bloqueante
              ? UI.estado("BLOQUEADA", "No puede reservar")
              : UI.estado("DISPONIBLE", "Puede reservar")]),
            el("td", { "data-etiqueta": "Qué se le dijo" }, [x.bloqueante
              ? el("div", {}, [
                  el("span", { clase: "mini", texto: x.bloqueante.motivoBloqueo || "—" }),
                  el("div", { clase: "mini", texto: (x.bloqueante.bloqueadaPor ? UI.nombre(x.bloqueante.bloqueadaPor) : "—") +
                    (x.bloqueante.bloqueadaEn ? " · " + UI.cuando(x.bloqueante.bloqueadaEn) : "") })
                ])
              : el("span", { clase: "mini", texto: "No le cierra el acceso." })])
          ]);
        }))
      ])]));
    }

    busca.addEventListener("input", pintar);
    selEstado.addEventListener("change", pintar);
    pintar();
  }

  function abrirRegistrarDeuda(u, alTerminar) {
    const alumnos = D().usuarios.filter(function (p) { return p.rol === "ALUMNO"; })
      .sort(function (a, b) { return a.codigo.localeCompare(b.codigo); });
    const sel = el("select", { id: "rdAlumno" }, [el("option", { value: "", texto: "Elige al estudiante" })]
      .concat(alumnos.map(function (p) { return el("option", { value: String(p.id), texto: p.codigo + " · " + UI.nombre(p.id) }); })));
    const concepto = el("input", { type: "text", id: "rdConcepto", autocomplete: "off", placeholder: "Escribe de qué es la deuda" });
    const monto = el("input", { type: "text", id: "rdMonto", inputmode: "decimal", autocomplete: "off", placeholder: "Escribe el monto" });
    const bloquea = el("input", { type: "checkbox", id: "rdBloquea" });
    const motivo = el("textarea", { id: "rdMotivo", rows: "2", placeholder: "Explica por qué le cierra el acceso" });
    const campoMotivo = UI.campo(motivo, { etiqueta: "Qué va a leer el alumno",
      ayuda: "Obligatorio si bloquea." });
    campoMotivo.hidden = true;
    bloquea.addEventListener("change", function () { campoMotivo.hidden = !bloquea.checked; });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Deudas de estudiantes",
      titulo: "Registrar una deuda",
      bajada: "Deudas que no son daños.",
      cuerpo: [
        UI.campo(sel, { etiqueta: "Estudiante" }),
        UI.campo(concepto, { etiqueta: "Concepto", ayuda: "El alumno lo lee tal cual." }),
        UI.campo(monto, { etiqueta: "Monto (S/)", ayuda: "Ejemplo: 38.00." }),
        el("label", { clase: "check", for: bloquea.id }, [bloquea,
          document.createTextNode(" Esta deuda le cierra el acceso a los laboratorios")]),
        campoMotivo,
        error
      ],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Registrar la deuda", clase: "btn-primario", onclick: function (cerrarModal) {
            error.hidden = true;
            const datos = { alumnoId: sel.value, concepto: concepto.value, monto: monto.value,
              bloqueaAcceso: bloquea.checked, motivoBloqueo: motivo.value };
            UI.confirmarClave({ usuario: u, boton: "Registrar", titulo: "Registrar la deuda",
              detalle: "Queda a nombre del estudiante" + (bloquea.checked ? " y le cierra el acceso a los laboratorios." : ".") },
              function () {
                const res = UI.registrarDeuda(datos, u);
                if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
                cerrarModal();
                UI.tostada("Deuda registrada" + (bloquea.checked ? ". El estudiante ya no puede reservar." : "."), "ok");
                if (alTerminar) alTerminar();
              });
            return false;
          } }
      ]
    });
  }

  /* ---------- Sub-pestaña 2 · Validación institucional ---------- */
  function tabValidacion(caja, u, repintar) {
    const lista = UI.asignacionesPorRevisar();
    const nodos = [
      el("div", { clase: "aviso mb-4", estilo: "display:block" }, [
        el("span", { clase: "fila-apretada" }, [UI.icono("fa-user-check"),
          el("strong", { clase: "fuerte", texto: "Cuenta no es matrícula." })]),
        el("p", { clase: "mini mt-2", texto: "Valida contra el padrón." }),
        el("p", { clase: "mini mt-1", texto: "Sin validar no reserva." })
      ])
    ];

    if (!lista.length) {
      nodos.push(el("div", { clase: "vacio" }, [
        el("div", { clase: "vacio-icono" }, [UI.icono("fa-clipboard-check")]),
        el("h4", { texto: "No hay nada por validar" }),
        el("p", { clase: "sutil", texto: "Todo validado en el " + D().ciclo.codigo + "." })
      ]));
      UI.poner(caja, nodos);
      return;
    }

    lista.forEach(function (x) {
      const p = x.usuario, v = x.validacion, a = x.asignacion;
      const def = UI.VALIDACION[v.estado];
      const grave = v.estado === "NO_FIGURA";
      /* Confirmar solo tiene sentido si hay algo que confirmar: con el rol
         ya validado y la matrícula en trámite, lo que falta es el padrón, y
         eso no lo arregla coordinación. */
      const puedeConfirmar = !a.validada && v.estado !== "NO_FIGURA" && v.estado !== "RETIRADO";

      nodos.push(el("article", { clase: "tarjeta mb-3" }, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", { clase: "fila-apretada" }, [
            el("span", { clase: "avatar", "aria-hidden": "true", texto: UI.iniciales(p) }),
            el("div", {}, [
              el("div", { clase: "fila-apretada" }, [
                el("h3", { texto: UI.nombre(p.id) }),
                el("code", { clase: "codigo", texto: p.codigo })
              ]),
              el("p", { clase: "mini mt-1", texto: p.correo })
            ])
          ]),
          el("span", { clase: "estado " + def.clase, texto: def.texto })
        ]),

        el("div", { clase: "filo mt-3" }, [
          el("strong", { clase: "fuerte", texto: grave ? "No figura en el padrón del ciclo" : "Qué dice el padrón" }),
          el("p", { clase: "mt-1", texto: v.detalle })
        ]),

        el("dl", { clase: "ficha-datos mt-3" }, [
          el("dt", { texto: "Rol de alumno" }),
          el("dd", {}, [
            el("span", { clase: "fila-apretada" }, [
              el("span", { clase: "etiqueta etiqueta-contorno",
                texto: a.origen === "MANUAL" ? "Asignado a mano" : "Carga del padrón" }),
              a.validada ? UI.estado("ACTIVA", "Validado") : UI.estado("SIN_ACTIVAR", "Sin validar")
            ]),
            el("div", { clase: "mini mt-1", texto: (a.por ? "Lo asignó " + UI.nombre(a.por) : "Lo asignó el sistema") +
              (a.en ? " · " + UI.cuando(a.en) : "") })
          ]),
          a.motivo ? el("dt", { texto: "Con qué motivo" }) : null,
          a.motivo ? el("dd", { texto: "«" + a.motivo + "»" }) : null,
          el("dt", { texto: "Acceso hoy" }),
          el("dd", {}, [(function () {
            const acc = UI.accesoDeAlumno(p);
            return acc.ok ? UI.estado("DISPONIBLE", "Puede reservar")
              : el("div", {}, [
                  UI.estado("BLOQUEADA", acc.nivel === "SIN_ACCESO" ? "No entra al portal" : "Entra, no reserva"),
                  el("div", { clase: "mini mt-1", texto: acc.bloqueos.map(function (b) { return b.titulo; }).join(" · ") })
                ]);
          })()])
        ].filter(Boolean)),

        el("div", { clase: "aviso mt-3" + (grave ? " aviso-alto" : " aviso-espera") }, [
          UI.icono(grave ? "fa-triangle-exclamation" : "fa-circle-info"),
          el("span", { texto: grave
            ? "Si no existe, revócalo."
            : v.estado === "EN_PROCESO"
              ? "Se libera al confirmarse."
              : "Asignado a mano: revísalo." })
        ]),

        el("div", { clase: "fila mt-4" }, [
          puedeConfirmar
            ? el("button", { clase: "btn btn-primario btn-chico", type: "button",
                onclick: function () { abrirValidacion(p, "CONFIRMAR", u, repintar); } },
                [UI.icono("fa-circle-check"), document.createTextNode(" Confirmar el rol")])
            : null,
          el("button", { clase: "btn btn-peligro btn-chico", type: "button",
            onclick: function () { abrirValidacion(p, "REVOCAR", u, repintar); } },
            [UI.icono("fa-user-slash"), document.createTextNode(" Revocar el rol")]),
          el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Ver la ficha",
            onclick: function () { abrirFichaAlumno(p.id, u, repintar); } })
        ])
      ]));
    });

    UI.poner(caja, nodos);
  }

  function abrirValidacion(p, decision, u, alTerminar) {
    const revocar = decision === "REVOCAR";
    const texto = el("textarea", { id: "vlTexto", rows: "3",
      placeholder: revocar ? "Explica por qué se le quita el rol" : "Escribe en qué te basaste para confirmarlo" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
    const v = UI.validacionDe(p);

    UI.modal({
      antetitulo: "Validación institucional",
      titulo: revocar ? "Revocar el rol de " + UI.nombre(p.id) : "Confirmar el rol de " + UI.nombre(p.id),
      bajada: revocar
        ? "La cuenta queda sin rol y no entra a ningún portal. No se borra: sus reservas y sus mensajes siguen firmados con su nombre."
        : "El rol queda validado y el alumno puede reservar, si no tiene nada más pendiente.",
      cuerpo: [
        el("div", { clase: "aviso mb-3" }, [UI.icono("fa-id-card"),
          el("span", { texto: p.codigo + " · " + (UI.VALIDACION[v.estado] || {}).texto + ". " + v.detalle })]),
        UI.campo(texto, { etiqueta: revocar ? "Motivo" : "En qué te basaste",
          ayuda: "Obligatorio." }),
        error
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: revocar ? "Revocar el rol" : "Confirmar el rol", clase: revocar ? "btn-peligro" : "btn-primario",
          onclick: function (cerrarModal) {
            error.hidden = true;
            UI.confirmarClave({
              usuario: u, boton: revocar ? "Revocar" : "Confirmar",
              titulo: revocar ? "Revocar el rol" : "Confirmar el rol",
              detalle: revocar
                ? UI.nombre(p.id) + " deja de entrar a cualquier portal desde este momento."
                : UI.nombre(p.id) + " queda con el rol validado."
            }, function () {
              const res = UI.validarAsignacion(p.id, { decision: decision, comentario: texto.value }, u);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
              cerrarModal();
              UI.tostada(revocar
                ? "Rol revocado: " + UI.nombre(p.id) + "."
                : "Rol validado: " + UI.nombre(p.id) + ".", "ok");
              if (alTerminar) alTerminar();
            });
            return false;
          } }
      ]
    });
  }

  /* =======================================================================
     Daños
     -----------------------------------------------------------------------
     Lo que coordinación ya le reportó al SAE y el panel que sube desde abajo
     para reportar un daño nuevo. Si se llega desde el buzón con un material
     elegido, el panel se abre solo con ese material cargado.
     ======================================================================= */

  /* El borrador vive mientras el portal esté abierto: cerrar el panel sin
     enviar no pierde lo escrito ni las fotos elegidas. */
  let borradorDano = null;
  let claveItem = 1;

  function responsablePorDefecto(r) {
    const presentes = UI.presentesDe(r);
    return presentes.indexOf(r.anfitrionId) !== -1 ? r.anfitrionId : null;
  }

  /* Un material que llega del buzón trae el tipo sugerido por su estado:
     roto o no visible se cobra entero; gastado, como daño parcial. Se
     puede cambiar. Uno agregado a mano empieza sin tipo. */
  function itemDano(m) {
    const entero = m && (m.estado === "ROTO" || m.visible === false);
    return { clave: claveItem++, codigo: m ? m.codigo : "", tipo: m ? (entero ? "ROTO_TOTAL" : "DANO_PARCIAL") : null,
      monto: "", comentario: "" };
  }

  function tomarPendiente() {
    if (!danoPendiente) return;
    const m = UI.material(danoPendiente.materialId);
    const r = danoPendiente.reservaCodigo ? UI.reservaPorCodigo(danoPendiente.reservaCodigo) : null;
    danoPendiente = null;
    if (!borradorDano) borradorDano = { reservaId: null, alumnoId: null, items: [], fotos: [], intentado: false };
    const b = borradorDano;
    if (!b.reservaId && r && UI.presentesDe(r).length) { b.reservaId = r.id; b.alumnoId = responsablePorDefecto(r); }
    /* Un renglón vacío no se queda al lado del que llega del buzón. */
    b.items = b.items.filter(function (x) { return x.codigo.trim() || x.comentario.trim(); });
    if (m && !b.items.some(function (x) { return x.codigo.toUpperCase() === m.codigo; })) b.items.push(itemDano(m));
    if (!b.items.length) b.items.push(itemDano(null));
  }

  function aMonto(texto) {
    const t = String(texto || "").trim().replace(",", ".");
    return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }

  /* Revisa un renglón contra la reserva elegida y el resto del borrador.
     Devuelve el material encontrado y el error de cada campo. */
  function revisarItem(item, r, b) {
    const x = { m: null, p: null, codigo: null, tipo: null, monto: null, comentario: null, valor: 0 };
    const codigo = item.codigo.trim().toUpperCase();
    if (!codigo) x.codigo = "Ingresa el código del material.";
    else {
      x.m = UI.materialPorCodigo(codigo);
      if (!x.m) x.codigo = "No hay un material con el código " + codigo + ".";
      else {
        x.p = UI.producto(x.m.productoId);
        const previo = UI.reporteDeMaterial(x.m.id);
        const repetido = b.items.some(function (o) { return o.clave < item.clave && o.codigo.trim().toUpperCase() === codigo; });
        if (r && !UI.materialesDelAula(r.laboratorioId).some(function (o) { return o.id === x.m.id; })) {
          x.codigo = codigo + " no es del aula " + UI.laboratorio(r.laboratorioId).aula + ".";
        } else if (previo) {
          x.codigo = codigo + " ya está en el reporte N.º " + previo.id + ": un material se cobra una sola vez.";
        } else if (repetido) {
          x.codigo = codigo + " ya está más arriba en este reporte.";
        }
      }
    }
    if (!item.tipo) x.tipo = "Elige si quedó roto o dañado parcialmente.";
    if (x.p) x.valor = x.p.reposicion;
    if (item.tipo === "ROTO_TOTAL") {
      if (!x.p) x.monto = "El monto sale del valor de reposición: primero el código.";
    } else {
      const n = aMonto(item.monto);
      if (!String(item.monto).trim()) x.monto = "Ingresa el costo de reparación.";
      else if (isNaN(n)) x.monto = "Escribe el monto con números, como 35.50.";
      else if (n <= 0) x.monto = "El monto tiene que ser mayor que cero.";
      else if (x.p && n > x.p.reposicion) x.monto = UI.textoError({ error: "MONTO_EXCEDE_VALOR" }) + " Este vale " + UI.soles(x.p.reposicion) + ".";
    }
    if (!item.comentario.trim()) x.comentario = "Escribe el comentario: es obligatorio.";
    return x;
  }

  function montoDe(item, x) {
    if (item.tipo === "ROTO_TOTAL") return x.p ? x.p.reposicion : 0;
    const n = aMonto(item.monto);
    return !isNaN(n) && n > 0 && (!x.p || n <= x.p.reposicion) ? n : 0;
  }

  function abrirHojaDano(u, nav) {
    if (!borradorDano) borradorDano = { reservaId: null, alumnoId: null, items: [itemDano(null)], fotos: [], intentado: false };
    const b = borradorDano;
    let enviado = false;

    const selector = UI.selectorAdjuntos({ id: "dnFotos", max: UI.MAX_EVIDENCIAS, donde: "este reporte",
      boton: "Agregar fotos", iniciales: b.fotos });
    const zonaReserva = el("section", { clase: "pila", estilo: "gap:var(--e3)", "aria-labelledby": "dnT1" });
    const zonaMateriales = el("section", { clase: "pila", estilo: "gap:var(--e3)", "aria-labelledby": "dnT2" });
    const lista = el("datalist", { id: "dnMateriales" });
    const errorGeneral = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });
    const total = el("div", { "aria-live": "polite" });
    const enviar = el("button", { clase: "btn btn-primario", type: "button" }, [UI.icono("fa-paper-plane"), document.createTextNode(" Enviar al SAE")]);

    function reservaElegida() { return b.reservaId ? UI.reserva(b.reservaId) : null; }

    /* ---- 1. Reserva y responsable ---- */
    function pintarReserva() {
      const r = reservaElegida();
      const opciones = UI.reservasConDano();
      const labSugerido = (function () {
        const conCodigo = b.items.map(function (i) { return UI.materialPorCodigo(i.codigo); }).filter(Boolean)[0];
        return conCodigo ? conCodigo.laboratorioId : null;
      })();
      function opcion(x) {
        return el("option", { value: String(x.id), selected: x.id === b.reservaId,
          texto: x.codigo + " · " + UI.laboratorio(x.laboratorioId).aula + " · " + UI.rango(x.inicio, x.fin) });
      }
      const enAula = labSugerido ? opciones.filter(function (x) { return x.laboratorioId === labSugerido; }) : [];
      const otras = opciones.filter(function (x) { return enAula.indexOf(x) === -1; });
      const sel = el("select", { id: "dnReserva" }, [el("option", { value: "", texto: "Elige la reserva" })].concat(
        enAula.length
          ? [el("optgroup", { label: "En el aula " + UI.laboratorio(labSugerido).aula }, enAula.map(opcion)),
             el("optgroup", { label: "Otras aulas" }, otras.map(opcion))]
          : opciones.map(opcion)));
      sel.addEventListener("change", function () {
        const nueva = sel.value ? UI.reserva(Number(sel.value)) : null;
        b.reservaId = nueva ? nueva.id : null;
        b.alumnoId = nueva ? responsablePorDefecto(nueva) : null;
        pintarReserva();
        pintarMateriales();
        document.getElementById("dnReserva").focus();
      });

      const nodos = [
        el("h4", { id: "dnT1", texto: "1. Reserva y alumno responsable" }),
        UI.campo(sel, { etiqueta: "Reserva", clase: b.intentado && !r ? "con-error" : "",
          ayuda: "Ejemplo: RES-000104." }),
        b.intentado && !r ? el("p", { clase: "campo-error", texto: "Elige la reserva en la que pasó el daño." }) : null
      ];

      if (r) {
        const presentes = UI.presentesDe(r);
        const ausentes = r.integrantes.filter(function (id) { return presentes.indexOf(id) === -1; });
        const grupo = el("fieldset", { clase: "campo" + (b.intentado && !b.alumnoId ? " con-error" : "") }, [
          el("legend", { clase: "etiqueta-campo", texto: "Alumno responsable" })
        ].concat(presentes.map(function (id) {
          const al = UI.usuario(id);
          const radio = el("input", { type: "radio", name: "dnResponsable", value: String(id), checked: id === b.alumnoId });
          radio.addEventListener("change", function () { b.alumnoId = id; pintarReserva(); });
          return el("label", { clase: "radio" }, [radio,
            el("span", {}, [
              el("span", { clase: "fuerte", texto: UI.nombre(id) }),
              el("span", { clase: "mini", texto: " · " + al.codigo + (id === r.anfitrionId ? " · anfitrión" : " · integrante") })
            ])]);
        })).concat([
          el("span", { clase: "campo-ayuda", texto: presentes.indexOf(r.anfitrionId) !== -1
            ? "Por defecto, el anfitrión. Puedes elegir a otro integrante que estuvo presente."
            : "El anfitrión no figura presente en la asistencia: elige al integrante que corresponde." }),
          ausentes.length ? el("span", { clase: "campo-ayuda", texto: "Ausentes: " + ausentes.map(UI.nombre).join(", ") + "." }) : null,
          b.intentado && !b.alumnoId ? el("p", { clase: "campo-error", texto: "Elige al alumno responsable." }) : null
        ]));
        nodos.push(grupo);
      }
      UI.poner(zonaReserva, nodos);
    }

    /* ---- 2. Materiales ---- */
    function pintarMateriales() {
      const r = reservaElegida();
      UI.vaciar(lista);
      if (r) {
        UI.materialesDelAula(r.laboratorioId).filter(function (m) { return !UI.reporteDeMaterial(m.id); })
          .forEach(function (m) {
            lista.appendChild(el("option", { value: m.codigo, label: UI.producto(m.productoId).nombre + " · " + UI.ESTADOS[m.estado].texto.toLowerCase() }));
          });
      }

      const nodos = [
        el("h4", { id: "dnT2", texto: "2. Materiales afectados" }),
        lista
      ];
      b.items.forEach(function (item, i) { nodos.push(renglon(item, i, r)); });
      nodos.push(el("div", {}, [
        el("button", { clase: "btn btn-linea btn-chico", type: "button", onclick: function () {
          const nuevo = itemDano(null);
          b.items.push(nuevo);
          pintarMateriales();
          document.getElementById("dnCodigo" + nuevo.clave).focus();
        } }, [UI.icono("fa-plus"), document.createTextNode(" Agregar otro material")])
      ]));
      UI.poner(zonaMateriales, nodos);
      pintarTotal();
    }

    function renglon(item, i, r) {
      const k = item.clave;
      const codigo = el("input", { type: "text", id: "dnCodigo" + k, list: "dnMateriales", autocomplete: "off",
        placeholder: "Ingresa el código del material", value: item.codigo });
      const ficha = el("div", { clase: "dano-ficha", "aria-live": "polite" });
      const ayudaCodigo = r
        ? "Ejemplo: MAT-0102. Tiene que ser del aula " + UI.laboratorio(r.laboratorioId).aula + "."
        : "Ejemplo: MAT-0102. Con la reserva elegida se comprueba que sea de esa aula.";
      const campoCodigo = UI.campo(codigo, { etiqueta: "Código del material", ayuda: ayudaCodigo });
      const errCodigo = el("p", { clase: "campo-error", hidden: true });
      campoCodigo.appendChild(errCodigo);

      const nombreTipo = "dnTipo" + k;
      const roto = el("input", { type: "radio", name: nombreTipo, value: "ROTO_TOTAL", checked: item.tipo === "ROTO_TOTAL" });
      const parcial = el("input", { type: "radio", name: nombreTipo, value: "DANO_PARCIAL", checked: item.tipo === "DANO_PARCIAL" });
      const errTipo = el("p", { clase: "campo-error", hidden: true });
      const campoTipo = el("fieldset", { clase: "campo" }, [
        el("legend", { clase: "etiqueta-campo", texto: "Tipo de daño" }),
        el("div", { clase: "opciones-fila" }, [
          el("label", { clase: "radio" }, [roto, document.createTextNode(" Roto completamente")]),
          el("label", { clase: "radio" }, [parcial, document.createTextNode(" Dañado parcialmente")])
        ]),
        errTipo
      ]);

      const monto = el("input", { type: "text", id: "dnMonto" + k, inputmode: "decimal", autocomplete: "off",
        placeholder: "Ingresa el costo de reparación" });
      const ayudaMonto = el("span", { clase: "campo-ayuda" });
      const errMonto = el("p", { clase: "campo-error", hidden: true });
      const campoMonto = el("div", { clase: "campo" }, [
        el("label", { for: monto.id, texto: "Monto (S/)" }), monto, ayudaMonto, errMonto
      ]);

      const comentario = el("textarea", { id: "dnComentario" + k, rows: "2", placeholder: "Describe qué le pasó al material" });
      comentario.value = item.comentario;
      const campoComentario = UI.campo(comentario, { etiqueta: "Comentario", clase: "dano-ancho",
        ayuda: "Obligatorio." });
      const errComentario = el("p", { clase: "campo-error", hidden: true });
      campoComentario.appendChild(errComentario);

      function marcar(campo, error, texto, mostrar) {
        const ver = !!texto && mostrar;
        campo.classList.toggle("con-error", ver);
        error.hidden = !ver;
        error.textContent = ver ? texto : "";
      }

      /* Se repinta en su lugar, sin reconstruir el renglón, para no perder
         el foco mientras se escribe. El monto que pasa el valor se marca en
         el acto; lo que falta, recién al intentar enviar. */
      function refrescar() {
        const x = revisarItem(item, r, b);
        UI.vaciar(ficha);
        if (x.m && x.p) {
          const lab = x.m.laboratorioId ? UI.laboratorio(x.m.laboratorioId) : null;
          ficha.hidden = false;
          ficha.appendChild(el("strong", { clase: "fuerte", texto: x.p.nombre }));
          ficha.appendChild(el("span", { texto: " · valor de reposición " + UI.soles(x.p.reposicion) + " · " +
            UI.ESTADOS[x.m.estado].texto.toLowerCase() + (x.m.visible === false ? ", no visible" : "") +
            (lab ? " · aula " + lab.aula : " · ya en el almacén, reemplazado") }));
        } else {
          ficha.hidden = true;
        }
        const codigoEscrito = !!item.codigo.trim();
        marcar(campoCodigo, errCodigo, x.codigo, b.intentado || (codigoEscrito && !!x.m) || (codigoEscrito && item.codigo.trim().length >= 8));
        marcar(campoTipo, errTipo, x.tipo, b.intentado);

        if (item.tipo === "ROTO_TOTAL") {
          monto.readOnly = true;
          monto.value = x.p ? x.p.reposicion.toFixed(2) : "";
          monto.placeholder = "Sale del valor de reposición";
          ayudaMonto.textContent = "Roto completamente: se cobra el valor de reposición" + (x.p ? ", " + UI.soles(x.p.reposicion) + "." : ".");
        } else {
          monto.readOnly = false;
          if (monto.value !== item.monto) monto.value = item.monto;
          monto.placeholder = "Ingresa el costo de reparación";
          ayudaMonto.textContent = x.p
            ? "Hasta " + UI.soles(x.p.reposicion) + ", el valor de reposición. Ejemplo: 35.50."
            : "No puede pasar el valor del material. Ejemplo: 35.50.";
        }
        const excede = item.tipo !== "ROTO_TOTAL" && x.p && aMonto(item.monto) > x.p.reposicion;
        marcar(campoMonto, errMonto, x.monto, b.intentado || excede);
        monto.setAttribute("aria-invalid", x.monto && (b.intentado || excede) ? "true" : "false");
        marcar(campoComentario, errComentario, x.comentario, b.intentado);
        pintarTotal();
      }

      codigo.addEventListener("input", function () {
        item.codigo = codigo.value;
        refrescar();
        /* Cambia el aula sugerida en la lista de reservas si todavía no se eligió. */
        if (!b.reservaId) pintarReserva();
      });
      [roto, parcial].forEach(function (radio) {
        radio.addEventListener("change", function () {
          if (item.tipo === "ROTO_TOTAL" && radio.value === "DANO_PARCIAL") item.monto = "";
          item.tipo = radio.value;
          refrescar();
        });
      });
      monto.addEventListener("input", function () { if (!monto.readOnly) { item.monto = monto.value; refrescar(); } });
      comentario.addEventListener("input", function () { item.comentario = comentario.value; refrescar(); });

      const caja = el("div", { clase: "dano-item" }, [
        el("div", { clase: "dano-item-cabeza" }, [
          el("strong", { clase: "fuerte", texto: "Material " + (i + 1) }),
          b.items.length > 1 ? el("button", { clase: "enlace", type: "button", texto: "Quitar",
            "aria-label": "Quitar el material " + (i + 1),
            onclick: function () {
              b.items = b.items.filter(function (o) { return o.clave !== k; });
              pintarMateriales();
              const siguiente = zonaMateriales.querySelector(".dano-item input");
              if (siguiente) siguiente.focus();
            } }) : null
        ]),
        el("div", { clase: "dano-rejilla" }, [
          el("div", {}, [campoCodigo, ficha]),
          campoTipo,
          campoMonto,
          el("div", { clase: "dano-hueco", "aria-hidden": "true" }),
          campoComentario
        ])
      ]);
      refrescar();
      return caja;
    }

    function pintarTotal() {
      const r = reservaElegida();
      let suma = 0, listos = 0, errores = !r || !b.alumnoId;
      b.items.forEach(function (item) {
        const x = revisarItem(item, r, b);
        const n = montoDe(item, x);
        if (n > 0) { suma += n; listos++; }
        if (x.codigo || x.tipo || x.monto || x.comentario) errores = true;
      });
      /* El aviso general se va solo cuando ya no queda nada marcado. */
      if (!errores && errorGeneral.dataset.campos) { errorGeneral.hidden = true; delete errorGeneral.dataset.campos; }
      UI.poner(total, [
        el("span", { clase: "etiqueta-campo", texto: "Total a cobrar" }),
        el("div", { clase: "fila-apretada" }, [
          el("span", { clase: "cifra-chica", texto: UI.soles(suma) }),
          el("span", { clase: "mini", texto: listos + " de " + b.items.length + (b.items.length === 1 ? " material con monto" : " materiales con monto") })
        ])
      ]);
    }

    /* ---- 3. Fotos ---- */
    const zonaFotos = el("section", { clase: "pila", estilo: "gap:var(--e2)", "aria-labelledby": "dnT3" }, [
      el("h4", { id: "dnT3", texto: "3. Fotos de evidencia" }),
      el("p", { clase: "campo-ayuda", texto: "JPG o PNG, hasta " + UI.MAX_EVIDENCIAS + " fotos." }),
      selector.previa,
      selector.control,
      selector.error
    ]);

    enviar.addEventListener("click", function () {
      b.intentado = true;
      errorGeneral.hidden = true;
      pintarReserva();
      pintarMateriales();
      const r = reservaElegida();
      const revisiones = b.items.map(function (item) { return revisarItem(item, r, b); });
      const conError = !r || !b.alumnoId || revisiones.some(function (x) { return x.codigo || x.tipo || x.monto || x.comentario; });
      if (conError) {
        errorGeneral.hidden = false;
        errorGeneral.dataset.campos = "1";
        errorGeneral.textContent = "Revisa los campos marcados antes de enviar.";
        const primero = hojaDano.cuerpo.querySelector(".con-error input, .con-error select, .con-error textarea");
        if (primero) primero.focus();
        return;
      }
      const detalle = b.items.map(function (item, i) {
        const x = revisiones[i];
        return { materialId: x.m.id, tipo: item.tipo, monto: montoDe(item, x), comentario: item.comentario.trim() };
      });
      const suma = detalle.reduce(function (t, d) { return t + d.monto; }, 0);
      const fotos = selector.obtener();
      UI.confirmarClave({ usuario: u, boton: "Enviar al SAE", titulo: "Enviar el reporte al SAE",
        detalle: "Se reporta a " + UI.nombre(b.alumnoId) + " por " + UI.soles(suma) + " (" + detalle.length +
          (detalle.length === 1 ? " material" : " materiales") + ", " + (fotos.length === 1 ? "1 foto" : fotos.length + " fotos") +
          "). El SAE es quien se lo notifica." }, function () {
        const res = UI.enviarReporteDano({ reservaId: r.id, alumnoId: b.alumnoId, detalle: detalle, evidencias: fotos }, u);
        if (!res.ok) {
          delete errorGeneral.dataset.campos;
          errorGeneral.hidden = false;
          errorGeneral.textContent = UI.textoError(res);
          errorGeneral.focus();
          return;
        }
        enviado = true;
        borradorDano = null;
        hojaDano.cerrar();
        UI.tostada("Reporte N.º " + res.reporte.id + " enviado al SAE" +
          (res.fotosGuardadas ? "." : ". El navegador no tuvo espacio para las fotos: salió sin ellas."), res.fotosGuardadas ? "ok" : "mal");
        nav.ir("danos");
      });
    });

    const hojaDano = UI.hoja({
      antetitulo: "Reporte de daño",
      titulo: "Reportar daño a SAE",
      bajada: "Le llega al SAE por chat.",
      cuerpo: [zonaReserva, zonaMateriales, zonaFotos, errorGeneral],
      pie: [
        total,
        el("div", { clase: "fila-apretada" }, [
          el("button", { clase: "btn btn-linea", type: "button", texto: "Cerrar", onclick: function () { hojaDano.cerrar(); } }),
          enviar
        ])
      ],
      alCerrar: function () {
        if (enviado || !borradorDano) return;
        borradorDano.fotos = selector.obtener();
        nav.ir("danos");
      }
    });
    pintarReserva();
    pintarMateriales();
    const foco = hojaDano.cuerpo.querySelector(b.reservaId ? ".dano-item textarea, .dano-item input" : "#dnReserva");
    if (foco) foco.focus({ preventScroll: true });
  }

  function borradorVacio(b) {
    return !b.reservaId && !b.fotos.length && b.items.every(function (x) { return !x.codigo.trim() && !x.comentario.trim() && !String(x.monto).trim(); });
  }

  function pintarDanos(c, u, nav) {
    const abrirAhora = !!danoPendiente;
    tomarPendiente();
    const reportes = UI.reportesDano();

    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Daños" }));

    const conBorrador = borradorDano && !borradorVacio(borradorDano);
    if (!conBorrador) {
      c.appendChild(el("div", { clase: "fila mb-4" }, [
        el("button", { clase: "btn btn-primario", type: "button", onclick: function () { abrirHojaDano(u, nav); } },
          [UI.icono("fa-plus"), document.createTextNode(" Reportar un daño")])
      ]));
    } else if (!abrirAhora) {
      const r = borradorDano.reservaId ? UI.reserva(borradorDano.reservaId) : null;
      const codigos = borradorDano.items.map(function (x) { return x.codigo.trim().toUpperCase(); }).filter(Boolean);
      c.appendChild(el("div", { clase: "aviso aviso-espera mb-4" }, [
        UI.icono("fa-file-pen"),
        el("span", { clase: "crece", texto: "Borrador sin enviar." }),
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Retomar", onclick: function () { abrirHojaDano(u, nav); } }),
        el("button", { clase: "enlace", type: "button", texto: "Descartar", onclick: function () {
          borradorDano = null;
          UI.tostada("Borrador descartado.", "ok");
          nav.ir("danos");
        } })
      ]));
    }

    const cuenta = function (estados) { return reportes.filter(function (x) { return estados.indexOf(x.estado) !== -1; }).length; };
    function metrica(n, texto) {
      return el("div", { clase: "metrica" }, [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
    }
    c.appendChild(el("div", { clase: "metricas mb-5" }, [
      metrica(cuenta(["ENVIADO_SAE"]), "sin notificar"),
      metrica(cuenta(["NOTIFICADO"]), "notificados, por pagar"),
      metrica(cuenta(["PAGADO", "EXONERADO"]), "pagados o exonerados")
    ]));

    if (!reportes.length) {
      c.appendChild(UI.vacio("Sin reportes todavía", "Aquí verás los reportes."));
    } else {
      c.appendChild(el("h3", { clase: "mb-3", texto: "Reportes enviados · " + reportes.length }));
      reportes.forEach(function (rep) { c.appendChild(tarjetaReporte(rep, nav)); });
    }

    if (abrirAhora) abrirHojaDano(u, nav);
  }

  function tarjetaReporte(rep, nav) {
    const r = UI.reserva(rep.reservaId);
    const lab = r ? UI.laboratorio(r.laboratorioId) : null;
    const alumno = UI.usuario(rep.alumnoId);
    const galeria = UI.galeriaEvidencias(rep.id);
    const sae = D().usuarios.find(function (x) { return x.rol === "SAE" && x.activo; });
    return el("article", { clase: "tarjeta mb-3" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("span", { clase: "etiqueta etiqueta-contorno", texto: "Reporte N.º " + rep.id }),
          el("h3", { clase: "mt-2", texto: r ? r.codigo + " · aula " + lab.aula : "Reserva " + rep.reservaId })
        ]),
        UI.estado(rep.estado)
      ]),
      el("p", { clase: "mini", texto: (r ? UI.rango(r.inicio, r.fin) + " · " : "") + "enviado " +
        (rep.creadoEn ? UI.cuando(rep.creadoEn) : "") + " por " + UI.nombre(rep.reportadoPor) }),
      /* El plazo de descargo, que es lo que decide si esto termina en cobro
         o en sanción. Coordinación no lo maneja —el plazo lo abre el SAE al
         notificar—, pero sí tiene que verlo: es lo que explica por qué un
         alumno terminó sancionado, y es lo que ella puede revisar. */
      (function () {
        const est = UI.estadoPlazo(rep);
        const def = UI.PLAZO_TEXTO[est];
        const s = rep.sancion;
        return el("div", { clase: "fila-apretada mt-2" }, [
          el("span", { clase: "estado " + def.clase, texto: def.texto }),
          est === "EN_PLAZO" && UI.restaDePlazo(rep)
            ? el("span", { clase: "mini", texto: "quedan " + UI.restaDePlazo(rep).texto }) : null,
          est === "RESPONDIDO"
            ? el("span", { clase: "mini", texto: rep.descargo.dentroDePlazo ? "dentro del plazo" : "fuera del plazo" }) : null,
          s ? el("span", { clase: "etiqueta " + (s.estado === "ANULADA" ? "etiqueta-contorno" : "etiqueta-critica"),
            texto: s.estado === "ANULADA" ? "Sanción sin efecto" : "Sanción aplicada" }) : null
        ]);
      })(),
      el("p", { clase: "mt-3", texto: "Responsable: " + UI.nombre(rep.alumnoId) + (alumno ? " (" + alumno.codigo + ")" : "") +
        (r && r.anfitrionId === rep.alumnoId ? ", anfitrión" : ", integrante presente") }),
      el("ul", { clase: "lista-filas mt-3" }, rep.detalle.map(function (d) {
        const m = UI.material(d.materialId), p = m ? UI.producto(m.productoId) : null;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: p ? p.nombre : "Material" }),
            el("div", { clase: "mini", texto: (m ? m.codigo + " · " : "") + UI.TIPO_DANO[d.tipo] }),
            el("div", { clase: "sutil mt-1", texto: "«" + d.comentario + "»" })
          ]),
          el("span", { clase: "mono nowrap", texto: UI.soles(d.monto) })
        ]);
      })),
      el("div", { clase: "entre mt-3" }, [
        el("strong", { clase: "fuerte", texto: "Total" }),
        el("span", { clase: "cifra-chica", texto: UI.soles(rep.total) })
      ]),
      galeria
        ? el("div", { clase: "mt-3" }, [el("span", { clase: "etiqueta-campo", texto: "Evidencia" }), galeria])
        : el("p", { clase: "mini mt-3", texto: "Sin fotos de evidencia." }),
      sae ? el("div", { clase: "fila mt-4" }, [
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
          chatElegido = { canal: "COORDINADOR_SAE", otroId: sae.id };
          nav.ir("mensajeria");
        } }, [UI.icono("fa-comments"), document.createTextNode(" Ver la conversación con el SAE")])
      ]) : null
    ]);
  }

  /* =======================================================================
     Mensajería
     -----------------------------------------------------------------------
     Vista completa tipo Messenger con las personas que la matriz de canales
     le da a coordinación: cada encargado, el SAE y el administrador. Sale de
     `canalesDe("COORDINADOR")`, así que con los alumnos no hay fila, ni
     grupo, ni botón deshabilitado: no se dibuja nada.
     ======================================================================= */
  let chatElegido = null;   // { canal, otroId }
  let mensajeriaViva = null; // repinta la vista abierta cuando llega algo

  const GRUPO_ROL = { ENCARGADO: "Encargados", SAE: "SAE", ADMIN: "Administración" };
  const ROL_LARGO = { ENCARGADO: "Encargado del aula", SAE: "Gestor SAE", ADMIN: "Soporte técnico" };

  function gruposDeChat(u) {
    return C().canalesDe(u.rol)
      .filter(function (c) { return c.nivel === "ABIERTO" && c.otroRol !== "ALUMNO"; })
      .map(function (c) {
        const personas = D().usuarios.filter(function (x) {
          return x.rol === c.otroRol && (x.activo || C().conversacionEntre(c.codigo, u.id, x.id));
        }).map(function (x) {
          return { canal: c, persona: x, hilo: C().conversacionEntre(c.codigo, u.id, x.id) };
        }).sort(function (a, b) {
          if (a.hilo && b.hilo) return C().ultimoTs(b.hilo).localeCompare(C().ultimoTs(a.hilo));
          if (a.hilo || b.hilo) return a.hilo ? -1 : 1;
          return UI.nombre(a.persona.id).localeCompare(UI.nombre(b.persona.id));
        });
        return { canal: c, titulo: GRUPO_ROL[c.otroRol] || c.titulo, personas: personas };
      })
      .filter(function (g) { return g.personas.length; });
  }

  function pintarMensajeria(c, u) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Mensajería" }));

    const escritorio = window.matchMedia("(min-width: 900px)");
    const lista = el("div", { clase: "mensajeria-lista", role: "navigation", "aria-label": "Conversaciones" });
    const panel = el("div", { clase: "mensajeria-panel" });
    const vista = el("div", { clase: "mensajeria", id: "coordMensajeria" }, [lista, panel]);
    c.appendChild(vista);

    /* En escritorio se abre la conversación más reciente; en celular se
       empieza por la lista. */
    const grupos = gruposDeChat(u);
    if (chatElegido && !grupos.some(function (g) { return g.personas.some(function (p) { return p.canal.codigo === chatElegido.canal && p.persona.id === chatElegido.otroId; }); })) {
      chatElegido = null;
    }
    if (!chatElegido && escritorio.matches) {
      const recientes = [];
      grupos.forEach(function (g) { g.personas.forEach(function (p) { if (p.hilo) recientes.push(p); }); });
      recientes.sort(function (a, b) { return C().ultimoTs(b.hilo).localeCompare(C().ultimoTs(a.hilo)); });
      const primero = recientes[0] || (grupos[0] && grupos[0].personas[0]);
      if (primero) chatElegido = { canal: primero.canal.codigo, otroId: primero.persona.id };
    }

    let mostrados = -1;

    function pintarLista() {
      UI.vaciar(lista);
      gruposDeChat(u).forEach(function (g) {
        lista.appendChild(el("div", { clase: "hilo-grupo", texto: g.titulo + " · " + g.personas.length }));
        g.personas.forEach(function (p) {
          const h = p.hilo;
          const activo = chatElegido && chatElegido.canal === p.canal.codigo && chatElegido.otroId === p.persona.id;
          const n = h ? UI.noLeidosEnHilo(h, u.id) : 0;
          const ultimo = h ? h.mensajes.slice().sort(function (a, b) { return String(a.ts).localeCompare(String(b.ts)); }).pop() : null;
          const autor = !ultimo ? "" : ultimo.emisor === "SISTEMA" ? "Bot: " : ultimo.emisor === u.id ? "Tú: " : "";
          lista.appendChild(el("button", {
            clase: "hilo hilo-persona" + (activo ? " activo" : ""), type: "button",
            dataset: { chat: p.canal.codigo + ":" + p.persona.id },
            "aria-current": activo ? "true" : null,
            onclick: function () {
              chatElegido = { canal: p.canal.codigo, otroId: p.persona.id };
              pintarTodo();
              const campo = panel.querySelector("textarea");
              if (campo && escritorio.matches) campo.focus({ preventScroll: true });
              else { const t = panel.querySelector("h3"); if (t) { t.setAttribute("tabindex", "-1"); t.focus(); } }
            }
          }, [
            el("span", { clase: "avatar" + (p.persona.rol === "ENCARGADO" ? "" : " avatar-rojo"), "aria-hidden": "true", texto: UI.iniciales(p.persona) }),
            el("span", { clase: "hilo-texto" }, [
              el("span", { clase: "hilo-linea" }, [
                el("span", { clase: "hilo-titulo", texto: UI.nombre(p.persona.id) }),
                el("span", { clase: "fila-apretada" }, [
                  n ? el("span", { clase: "punto-aviso" }, [String(n), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null,
                  h ? el("span", { clase: "mini nowrap", texto: UI.cuando(C().ultimoTs(h)) }) : null
                ])
              ]),
              el("span", { clase: "mini", texto: (ROL_LARGO[p.persona.rol] || p.persona.rol) + (p.persona.activo ? "" : " · cuenta inactiva") }),
              el("span", { clase: "hilo-resumen", texto: ultimo ? autor + ultimo.texto : "Sin mensajes todavía" })
            ])
          ]));
        });
      });
    }

    function pintarPanel() {
      vista.classList.toggle("viendo-hilo", !!chatElegido);
      if (!chatElegido) {
        UI.poner(panel, UI.vacio("Elige una conversación", "Elige a una persona."));
        mostrados = -1;
        return;
      }
      const otro = UI.usuario(chatElegido.otroId);
      const h = C().conversacionEntre(chatElegido.canal, u.id, otro.id);
      /* En celular, al volver, el foco regresa a la persona de la que se venía. */
      function volver() {
        const antes = chatElegido;
        chatElegido = null;
        pintarTodo();
        const fila = lista.querySelector('[data-chat="' + antes.canal + ":" + antes.otroId + '"]');
        if (fila) fila.focus();
      }

      if (h) {
        /* Leerla baja el contador de la pestaña y el de la burbuja.
           `marcarHiloVisto` avisa, y ese aviso vuelve a `mensajeriaViva`: por
           eso `mostrados` se anota antes y solo se marca si había algo sin
           leer. Al revés, cada aviso repintaba y volvía a avisar sin fin. */
        mostrados = h.mensajes.length;
        if (UI.noLeidosEnHilo(h, u.id)) UI.marcarHiloVisto(h, u.id);
        UI.poner(panel, UI.vistaHilo(h, u, {
          titulo: UI.nombre(otro.id),
          alVolver: volver,
          soloLectura: otro.activo ? null : "La cuenta de " + UI.nombre(otro.id) + " está inactiva: la conversación queda de consulta.",
          alCambiar: function () { pintarTodo(); UI.avisar(); }
        }));
        return;
      }

      /* Sin conversación: el canal existe igual y empieza con el primer mensaje. */
      mostrados = 0;
      const texto = el("textarea", { id: "coordPrimero", rows: "2", placeholder: "Escribe el primer mensaje" });
      const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
      UI.poner(panel, el("div", { clase: "conversacion" }, [
        el("div", { clase: "conversacion-cabeza" }, [
          el("button", { clase: "btn btn-fantasma btn-chico solo-movil mb-2", type: "button", onclick: volver },
            [UI.icono("fa-arrow-left"), document.createTextNode(" Volver a la lista")]),
          el("h3", { texto: UI.nombre(otro.id) }),
          el("p", { clase: "mini", texto: ROL_LARGO[otro.rol] || otro.rol }),
          el("div", { clase: "fila-apretada mt-2" }, [el("span", { clase: "etiqueta etiqueta-contorno", texto: "Canal abierto" })])
        ]),
        el("div", { clase: "conversacion-cuerpo" }, [
          UI.vacio("Todavía no hay conversación", "Escríbele para empezar.")
        ]),
        el("div", { clase: "conversacion-pie" }, [
          el("form", { clase: "pila crece", estilo: "gap:var(--e2)", novalidate: true, onsubmit: function (ev) {
            ev.preventDefault();
            const r = C().abrirConversacion(u, chatElegido.canal, otro.id, texto.value);
            if (!r.ok) { error.hidden = false; error.textContent = UI.textoError(r); return; }
            UI.marcarHiloVisto(r.hilo, u.id);
            pintarTodo();
            UI.avisar();
          } }, [
            el("label", { clase: "sr-solo", for: texto.id, texto: "Primer mensaje para " + UI.nombre(otro.id) }),
            texto, error,
            el("div", { clase: "entre" }, [el("span", {}), el("button", { clase: "btn btn-primario btn-chico", type: "submit" },
              [UI.icono("fa-paper-plane"), document.createTextNode(" Enviar")])])
          ])
        ])
      ]));
    }

    function pintarTodo() { pintarPanel(); pintarLista(); }
    pintarTodo();

    /* Llega un mensaje de otra pestaña o del sistema: la lista se repinta
       siempre y la conversación, si trae mensajes nuevos. Lo que se estaba
       escribiendo pasa a la conversación repintada con el foco y el cursor
       donde estaban. Solo se espera si hay imágenes elegidas sin enviar,
       que no se pueden trasladar. */
    mensajeriaViva = function () {
      if (!vista.isConnected) { mensajeriaViva = null; return; }
      const h = chatElegido ? C().conversacionEntre(chatElegido.canal, u.id, chatElegido.otroId) : null;
      const cantidad = h ? h.mensajes.length : 0;
      if (chatElegido && cantidad !== mostrados && !panel.querySelector(".adjuntos-previa .adjunto-miniatura")) {
        const campo = panel.querySelector("textarea");
        const texto = campo ? campo.value : "";
        const conFoco = !!campo && document.activeElement === campo;
        const cursor = campo ? campo.selectionStart : 0;
        pintarPanel();
        const nuevo = panel.querySelector("textarea");
        if (nuevo && texto) nuevo.value = texto;
        if (nuevo && conFoco) { nuevo.focus({ preventScroll: true }); nuevo.setSelectionRange(cursor, cursor); }
      }
      pintarLista();
    };
  }

  window.addEventListener("utplabs:avisos", function () { if (mensajeriaViva) mensajeriaViva(); });

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  const yo = UI.sesion("coordinador");

  /* La burbuja del chat está en todas las pestañas menos en Mensajería,
     que ya es la vista completa: dos ventanas de la misma conversación
     abiertas a la vez no se enterarían una de la otra mientras se escribe. */
  const burbuja = yo ? UI.burbujaChat(yo) : null;
  function conBurbuja(id, pintar) {
    return function (c, u, nav) {
      if (burbuja) burbuja.hidden = id === "mensajeria";
      if (id !== "mensajeria") mensajeriaViva = null;
      pintar(c, u, nav);
    };
  }

  const config = {
    portal: "coordinador",
    acciones: yo ? [
      el("button", { clase: "btn btn-linea btn-chico", type: "button", title: "Se abre por SSO, sin volver a iniciar sesión",
        onclick: function () { UI.abrirPorSso("logistica", "coordinador", yo); location.href = "../logistica/index.html"; } },
        [UI.icono("fa-boxes-stacked"), el("span", { clase: "accion-texto", texto: " Logística" })])
    ] : [],
    apartados: [
      { id: "inicio", nombre: "Inicio", icono: "fa-inbox", pintar: pintarInicio, contador: function () { return totalBuzon(); } },
      { id: "laboratorios", nombre: "Laboratorios", icono: "fa-clipboard-check", pintar: pintarLaboratorios,
        contador: function () { return enEspera().length; } },

      { id: "danos", nombre: "Daños", icono: "fa-triangle-exclamation", pintar: pintarDanos },
      /* Estudiantes va antes de Mensajería porque es una pantalla de
         decisión y no de conversación: lo que se resuelve acá es quién entra
         al laboratorio. El contador cuenta las dos cosas que piden una
         decisión —accesos cerrados y cuentas por validar—, no los avisos. */
      { id: "estudiantes", nombre: "Estudiantes", icono: "fa-user-check", pintar: pintarEstudiantes,
        contador: function () {
          return UI.alumnosConDeuda().filter(function (x) { return !!x.bloqueante; }).length +
            UI.asignacionesPorRevisar().length;
        },
        contadorTexto: function (n) { return n === 1 ? "caso por revisar" : "casos por revisar"; } },
      { id: "mensajeria", nombre: "Mensajería", icono: "fa-comments", pintar: pintarMensajeria,
        contador: function (u) { return UI.noLeidosDe(u.id); } }
    ]
  };
  config.apartados.forEach(function (ap) { ap.pintar = conBurbuja(ap.id, ap.pintar); });
  UI.iniciarPortal(config);
  if (burbuja) document.body.appendChild(burbuja);

})();
