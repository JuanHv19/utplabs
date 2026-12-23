/* automatizacion.labs.example.org · Consola del bot
   Es el carril "Sistema UTPLabs (automático)" del Bizagi, con consola. No es
   el chatbot de IA: no conversa, no usa modelo de lenguaje y no decide nada
   que no esté escrito en una regla. Entra el administrador con sus mismas
   credenciales, escribiéndolas de nuevo: no hay SSO desde admin.

   Bloque 13: Tablero, Tareas, Reglas, Plantillas, Cola, Ensayo, Bitácora e
   Identidad. Todo lo que cambia algo vive en `comun/bot.js`, con sus
   validaciones; esta pantalla arma el formulario, pide la contraseña cuando
   toca y muestra el rechazo. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };
  const B = function () { return window.UTPLabsBot; };

  const ROLES = ["ALUMNO", "ENCARGADO", "COORDINADOR", "SAE", "ADMIN"];
  const ROL_LARGO = {
    ALUMNO: "Alumnos", ENCARGADO: "Encargados de laboratorio", COORDINADOR: "Coordinación",
    SAE: "Gestor SAE", ADMIN: "Administración web"
  };
  const CANAL_TEXTO = { CHAT: "Chat", CORREO: "Correo", CAMPANA: "Campana" };
  const TIPO_REGLA_TEXTO = {
    ESCALAMIENTO: "Escalamiento", SUPLENCIA: "Suplencia", HORARIO: "Horario",
    AGRUPACION: "Agrupación", COPIA: "Copia"
  };
  const TIPO_REGLA_AYUDA = {
    ESCALAMIENTO: "Repite el aviso a otro rol cuando el primero no lo atiende a tiempo.",
    SUPLENCIA: "Si el destinatario no puede recibirlo, el aviso va a otro rol.",
    HORARIO: "Retiene el chat fuera del horario de atención y deja salir solo el correo.",
    AGRUPACION: "Junta varios avisos iguales al mismo destinatario en un solo mensaje.",
    COPIA: "Manda una copia del aviso a otro rol, sin quitárselo al original."
  };

  /* El parrafo de introduccion se fue: describia la pantalla a quien ya
     sabe para que sirve. Los portales del personal no se explican solos,
     se usan todos los dias. */
  function cabecera(c, titulo) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: titulo }));
  }
  function aviso(icono, texto, clase) {
    return el("div", { clase: "aviso" + (clase ? " " + clase : "") },
      [UI.icono(icono), el("span", { clase: "crece", texto: texto })]);
  }
  function metrica(n, texto) {
    return el("div", { clase: "metrica" },
      [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
  }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function datos(pares) {
    return el("dl", { clase: "ficha-datos" }, pares.filter(Boolean).reduce(function (a, par) {
      a.push(el("dt", { texto: par[0] }));
      a.push(el("dd", {}, [].concat(par[1])));
      return a;
    }, []));
  }
  /* Los milisegundos dichos como los diría una persona. */
  function tardanza(ms) {
    if (!ms) return "—";
    return ms < 1000 ? ms + " ms" : (Math.round(ms / 100) / 10) + " s";
  }
  /* El nombre legible de una tarea: el de la caja del Bizagi si está
     dibujada, y si no, la nota que explica de dónde salió. El código va
     aparte, en su etiqueta de monoespaciada. */
  function nombreTarea(t) {
    return t ? (t.bizagi || t.nota || t.codigo) : "—";
  }
  function nombreEvento(codigo) {
    return nombreTarea(B().tarea(codigo)) === "—" ? codigo : nombreTarea(B().tarea(codigo));
  }
  /* Minutos de una cadencia escrita como "30 s", "1 min" o "5 min". */
  function cadenciaEnMinutos(cada) {
    const m = String(cada || "").match(/^(\d+)\s*(s|min|h)$/);
    if (!m) return null;
    const n = Number(m[1]);
    return m[2] === "s" ? n / 60 : m[2] === "h" ? n * 60 : n;
  }
  /* Una tarea del reloj está atrasada si lleva más del triple de su cadencia
     sin correr. El triple y no el doble para no gritar por un segundo de
     diferencia en un proceso que corre cada 30 segundos. */
  function estaAtrasada(t) {
    const cada = cadenciaEnMinutos(t && t.cada);
    if (!cada || !t.ultimaCorrida) return false;
    return (Date.now() - new Date(t.ultimaCorrida).getTime()) / 60000 > cada * 3;
  }

  /* El mismo recorrido de los otros portales: valida en pantalla, pide la
     contraseña, llama a la operación de `bot.js` y, si esa rechaza, el error
     sale en el mismo modal con lo escrito intacto. */
  function formularioCambio(op, u) {
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });
    const modal = UI.modal({
      antetitulo: op.antetitulo, titulo: op.titulo, bajada: op.bajada, ancho: op.ancho,
      cuerpo: [].concat(op.cuerpo, [error]),
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: op.boton, clase: op.clase || "btn-primario", onclick: function () {
            error.hidden = true;
            const dd = op.validar();
            if (typeof dd === "string") {
              error.hidden = false; error.textContent = dd; error.focus();
              return false;
            }
            function aplicar() {
              const res = op.aplicar(dd);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
              modal.cerrar();
              UI.tostada(op.exito(res, dd), "ok");
              if (op.alTerminar) op.alTerminar(res);
            }
            if (op.confirmar === false) { aplicar(); return false; }
            const conf = op.confirmar(dd);
            UI.confirmarClave({ usuario: u, titulo: conf.titulo, detalle: conf.detalle,
              boton: op.boton, palabra: conf.palabra }, aplicar);
            return false;
          } }
      ]
    });
    return modal;
  }

  /* =======================================================================
     Apartado: Tablero
     -----------------------------------------------------------------------
     Los números salen de la bitácora y de la cola, no de contadores aparte:
     si el tablero dijera una cosa y la bitácora otra, la bitácora tendría
     razón y el tablero sobraría.

     El freno de mano pide la contraseña y además escribir PAUSAR. Pausar el
     bot detiene también las tareas críticas —una reserva sin anfitrión a los
     diez minutos no se cancela sola—, así que tiene que costar dos segundos
     más que apretar un botón.
     ======================================================================= */
  function frenoDeMano(u, alTerminar) {
    const r = B().resumenTablero();
    if (r.activo) {
      const motivo = el("textarea", { id: "tbMotivo", rows: "3", placeholder: "Escribe por qué se pausa" });
      formularioCambio({
        antetitulo: "Freno de mano", titulo: "Pausar todo el bot",
        bajada: "Los avisos esperan en cola.",
        boton: "Pausar el bot", clase: "btn-peligro",
        cuerpo: [
          aviso("fa-triangle-exclamation", r.criticas + " críticas también paran.",
            "aviso-alto mb-3"),
          UI.campo(motivo, { etiqueta: "Motivo",
            ayuda: "Ejemplo: mantenimiento." })
        ],
        validar: function () {
          if (!motivo.value.trim()) return "Escribe por qué se pausa: es lo que va a leer quien lo encuentre pausado.";
          return { motivo: motivo.value.trim() };
        },
        confirmar: function () {
          return {
            titulo: "Pausar todo el bot",
            detalle: "Ningún aviso del sistema va a salir hasta que lo reanudes, incluidas las tareas críticas.",
            palabra: {
              valor: "PAUSAR", etiqueta: "Escribe PAUSAR",
              placeholder: "Escribe la palabra PAUSAR",
              ayuda: "En mayúsculas.",
              error: "Tienes que escribir la palabra PAUSAR."
            }
          };
        },
        aplicar: function (dd) {
          B().pausar(u, dd.motivo);
          UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "BOT_PAUSADO", actorId: u.id,
            recurso: "bot", nivel: "ERROR", detalle: "Bot pausado desde la consola: " + dd.motivo });
          UI.avisar();
          return { ok: true };
        },
        exito: function () { return "Bot pausado. Los avisos se acumulan en la cola."; },
        alTerminar: alTerminar
      }, u);
      return;
    }
    UI.confirmarClave({
      usuario: u, titulo: "Reanudar el bot",
      detalle: "Los avisos vuelven a salir y la cola se empieza a vaciar" +
        (r.enCola ? ": hay " + plural(r.enCola, "envío esperando", "envíos esperando") + "." : "."),
      boton: "Reanudar"
    }, function () {
      B().reanudar();
      UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "BOT_REANUDADO", actorId: u.id,
        recurso: "bot", nivel: "AVISO", detalle: "El bot volvió a correr." });
      UI.avisar();
      UI.tostada("El bot volvió a correr.", "ok");
      if (alTerminar) alTerminar();
    });
  }

  function pintarTablero(c, u, nav) {
    function repintar() { nav.ir("tablero"); }
    const r = B().resumenTablero();

    cabecera(c, "Tablero");

    /* ---------- Semáforo ---------- */
    c.appendChild(el("section", { clase: r.activo ? "panel" : "panel panel-tinta" }, [
      el("div", { clase: "entre" }, [
        el("div", { clase: "crece" }, [
          el("span", { clase: "antetitulo", texto: "Semáforo" }),
          el("h3", { clase: "mt-2", texto: r.activo ? "El bot está corriendo" : "El bot está pausado" }),
          el("p", { clase: "mini mt-2", texto: r.activo
            ? r.tareasActivas + " de " + r.tareasTotal + " tareas activas · " +
              plural(r.reglasActivas, "regla activa", "reglas activas") + " de " + r.reglasTotal
            : "Lo pausó " + (r.pausadoPor || "—") + " " + UI.cuando(r.pausadoEn) +
              (r.motivoPausa ? ". Motivo: «" + r.motivoPausa + "»" : ".") })
        ]),
        r.activo ? UI.estado("ACTIVA", "Corriendo") : UI.estado("BLOQUEADA", "Pausado")
      ]),
      /* Pausado, lo que importa es cuánto lleva así: olvidarse de reanudarlo
         sería peor que la falla que lo llevó a pausarse. */
      !r.activo
        ? el("div", { clase: "mt-4" }, [
            el("div", { clase: "contador contador-grande" + (r.minutosPausado >= 60 ? " contador-urgente" : ""),
              role: "status", texto: r.minutosPausado ? UI.duracion(r.minutosPausado) : "recién" }),
            el("p", { clase: "mini mt-2", texto: r.minutosPausado
              ? "lleva pausado, y en ese tiempo no salió ningún aviso del sistema."
              : "acaba de pausarse. Desde ahora no sale ningún aviso del sistema." })
          ])
        : null,
      el("div", { clase: "fila mt-4" }, [
        el("button", { clase: r.activo ? "btn btn-peligro" : "btn btn-primario", type: "button",
          onclick: function () { frenoDeMano(u, repintar); } },
          [UI.icono(r.activo ? "fa-circle-pause" : "fa-circle-play"),
           document.createTextNode(r.activo ? " Pausar todo el bot" : " Reanudar el bot")]),
        r.activo ? el("span", { clase: "mini", texto: "Pide contraseña y PAUSAR." }) : null
      ])
    ]));

    /* ---------- Contadores ---------- */
    c.appendChild(el("h3", { clase: "mt-5 mb-1", texto: "La última hora" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Lo corrido en 60 minutos." }));
    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(r.corridasUltimaHora, "corridas en la última hora"),
      metrica(r.bien, "terminaron bien"),
      metrica(r.fallidas, "fallaron"),
      metrica(r.omitidas + r.redirigidas + r.agrupadas, "redirigidas u omitidas")
    ]));

    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(r.enCola, "mensajes y correos en cola"),
      metrica(r.fallidosCola, "fallidos, por reintentar"),
      metrica(r.cuarentena, "en cuarentena"),
      metrica(r.apagadas.length, "tareas apagadas")
    ]));

    if (r.fallidas || r.cuarentena) {
      c.appendChild(aviso("fa-triangle-exclamation",
        (r.fallidas ? plural(r.fallidas, "falla", "fallas") + " en 1 h. " : "") +
        (r.cuarentena ? plural(r.cuarentena, "envío", "envíos") + " en cuarentena." : ""),
        "aviso-alto mb-4"));
    }
    if (r.apagadas.length) {
      c.appendChild(aviso("fa-toggle-off", "Apagadas: " + r.apagadas.map(function (t) { return t.codigo; }).join(", ") + ".",
        "aviso-espera mb-4"));
    }

    /* ---------- Tiempos ---------- */
    c.appendChild(el("div", { clase: "rejilla rejilla-2 mb-4" }, [
      el("article", { clase: "tarjeta" }, [
        el("span", { clase: "antetitulo", texto: "La que más se demora" }),
        el("h4", { clase: "mt-2", texto: nombreTarea(r.masLenta) }),
        r.masLenta ? el("div", { clase: "mini mt-1" }, [el("code", { clase: "codigo", texto: r.masLenta.codigo })]) : null,
        r.masLenta ? el("p", { clase: "cifra-chica mt-2", texto: tardanza(r.masLenta.duracion) }) : null,
        el("p", { clase: "mini", texto: "tardó en su última corrida." })
      ]),
      el("article", { clase: "tarjeta" }, [
        el("span", { clase: "antetitulo", texto: "La que hace más rato que no corre" }),
        el("h4", { clase: "mt-2", texto: nombreTarea(r.dormida) }),
        r.dormida ? el("div", { clase: "mini mt-1" }, [el("code", { clase: "codigo", texto: r.dormida.codigo })]) : null,
        r.dormida ? el("p", { clase: "cifra-chica mt-2", texto: UI.hace(r.dormida.ultimaCorrida) }) : null,
        r.dormida
          ? el("p", { clase: "mini", texto: "Cada " + r.dormida.cada + ": " +
              (estaAtrasada(r.dormida) ? "atrasada." : "al día.") })
          : el("p", { clase: "mini", texto: "Solo las del reloj." })
      ])
    ]));

    /* ---------- Hace cuánto corrió cada una ---------- */
    c.appendChild(el("h3", { clase: "mt-5 mb-1", texto: "Hace cuánto corrió cada tarea" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Primero las del reloj." }));
    const porReloj = B().estado().tareas.filter(function (t) { return t.disparador === "RELOJ"; });
    const porEvento = B().estado().tareas.filter(function (t) { return t.disparador === "EVENTO"; })
      .sort(function (a, b) { return new Date(b.ultimaCorrida || 0) - new Date(a.ultimaCorrida || 0); });

    [["Del reloj", porReloj], ["Por evento", porEvento]].forEach(function (par) {
      c.appendChild(el("h4", { clase: "mt-3 mb-2", texto: par[0] }));
      c.appendChild(el("ul", { clase: "lista-filas" }, par[1].map(function (t) {
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("span", { clase: "fila-apretada" }, [
              el("code", { clase: "codigo", texto: t.codigo }),
              t.critica ? el("span", { clase: "etiqueta etiqueta-critica", texto: "Crítica" }) : null,
              !t.activa ? UI.estado("INACTIVA", "Apagada") : null
            ]),
            el("div", { clase: "mini mt-1", texto: (t.bizagi || t.nota || "—") +
              (t.cada ? " · cada " + t.cada : "") })
          ]),
          el("span", { clase: "fila-apretada" }, [
            t.ultimoResultado ? UI.estado(t.ultimoResultado) : el("span", { clase: "mini", texto: "Nunca corrió" }),
            el("span", { clase: "mini nowrap", texto: t.ultimaCorrida ? UI.hace(t.ultimaCorrida) : "—" })
          ])
        ]);
      })));
    });
  }

  /* =======================================================================
     Apartado: Tareas
     -----------------------------------------------------------------------
     Las del carril automático del Bizagi y los procesos programados. Las
     críticas van con el interruptor deshabilitado y la razón escrita al
     lado, no escondidas: esconderlas haría creer que no existen, y son
     justamente las que alguien va a querer apagar cuando algo falle.
     ======================================================================= */
  const filtroTareas = { grupo: "", estado: "", q: "" };

  function correrTareaAhora(t, u, alTerminar) {
    UI.confirmarClave({
      usuario: u, titulo: "Correr «" + nombreTarea(t) + "» ahora",
      detalle: "Se fuerza una corrida sin esperar al reloj. Lo que la tarea haga, lo hace de verdad: " +
        "no es un ensayo.",
      boton: "Correr ahora"
    }, function () {
      const res = B().correrTarea(t.codigo);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
      UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "TAREA_CORRIDA", actorId: u.id,
        recurso: "tarea/" + t.codigo, detalle: "Corrida forzada a mano de " + t.codigo + "." });
      UI.avisar();
      UI.tostada("«" + nombreTarea(t) + "» corrió.", "ok");
      if (alTerminar) alTerminar();
    });
  }

  function alternarTareaConClave(t, u, alTerminar) {
    /* La pantalla no ofrece apagar una crítica, pero si alguien fuerza el
       interruptor igual se llama a la operación y `bot.js` responde
       TAREA_CRITICA. Que el control esté deshabilitado no es la protección. */
    if (t.critica && t.activa) {
      const res = B().alternarTarea(t.codigo);
      UI.tostada(UI.textoError(res), "mal");
      if (alTerminar) alTerminar();
      return;
    }
    UI.confirmarClave({
      usuario: u, titulo: t.activa ? "Apagar la tarea" : "Prender la tarea",
      detalle: t.activa
        ? "«" + nombreTarea(t) + "» deja de correr. Su aviso no va a salir hasta que la vuelvas a prender."
        : "«" + nombreTarea(t) + "» vuelve a correr con su disparador de siempre.",
      boton: t.activa ? "Apagar" : "Prender"
    }, function () {
      const res = B().alternarTarea(t.codigo);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); if (alTerminar) alTerminar(); return; }
      UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: res.tarea.activa ? "TAREA_PRENDIDA" : "TAREA_APAGADA",
        actorId: u.id, recurso: "tarea/" + t.codigo, nivel: res.tarea.activa ? "INFO" : "AVISO",
        detalle: (res.tarea.activa ? "Tarea prendida: " : "Tarea apagada: ") + t.codigo + "." });
      UI.avisar();
      UI.tostada(res.tarea.activa ? "Tarea prendida." : "Tarea apagada.", "ok");
      if (alTerminar) alTerminar();
    });
  }

  function pintarTareas(c, u, nav) {
    function repintar() { nav.ir("tareas"); }

    cabecera(c, "Tareas");

    const todas = B().estado().tareas;
    const criticas = todas.filter(function (t) { return t.critica; });
    c.appendChild(aviso("fa-lock", plural(criticas.length, "crítica, bloqueada.", "críticas, bloqueadas."),
      "mb-4"));

    const busca = el("input", { type: "search", id: "tqBusca", placeholder: "Busca por nombre o código", value: filtroTareas.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: boleta." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const grupos = todas.map(function (t) { return t.grupo; })
      .filter(function (g, i, a) { return a.indexOf(g) === i; });
    const selGrupo = el("select", { id: "tqGrupo" }, [el("option", { value: "", texto: "Todos los grupos" })]
      .concat(grupos.map(function (g) { return el("option", { value: g, texto: g }); })));
    const selEstado = el("select", { id: "tqEstado" }, [["", "Todas"], ["activa", "Activas"], ["apagada", "Apagadas"],
      ["critica", "Críticas"], ["fallida", "Con la última corrida fallida"]]
      .map(function (o) { return el("option", { value: o[0], texto: o[1] }); }));
    selGrupo.value = filtroTareas.grupo; selEstado.value = filtroTareas.estado;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });
    const salida = el("div", {});

    c.appendChild(el("div", { clase: "filtros" }, [campoBusca,
      UI.campo(selGrupo, { etiqueta: "Grupo" }), UI.campo(selEstado, { etiqueta: "Estado" })]));
    c.appendChild(el("div", { clase: "entre mb-3" }, [conteo, limpiar]));
    c.appendChild(salida);

    function pasa(t) {
      if (filtroTareas.grupo && t.grupo !== filtroTareas.grupo) return false;
      if (filtroTareas.estado === "activa" && !t.activa) return false;
      if (filtroTareas.estado === "apagada" && t.activa) return false;
      if (filtroTareas.estado === "critica" && !t.critica) return false;
      if (filtroTareas.estado === "fallida" && t.ultimoResultado !== "FALLIDO") return false;
      if (filtroTareas.q) {
        const texto = UI.normalizar(t.codigo + " " + (t.bizagi || "") + " " + (t.nota || "") + " " + t.grupo);
        if (texto.indexOf(UI.normalizar(filtroTareas.q.trim())) === -1) return false;
      }
      return true;
    }

    function pintar() {
      filtroTareas.q = busca.value; filtroTareas.grupo = selGrupo.value; filtroTareas.estado = selEstado.value;
      const lista = B().estado().tareas.filter(pasa);
      const filtrando = !!(filtroTareas.q || filtroTareas.grupo || filtroTareas.estado);
      conteo.textContent = plural(lista.length, "tarea", "tareas") + (filtrando ? " con estos filtros." : " en total.");
      limpiar.hidden = !filtrando;

      if (!lista.length) {
        UI.poner(salida, UI.vacio("Ninguna tarea coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros", onclick: function () { limpiar.click(); } })));
        return;
      }

      UI.poner(salida, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Tareas del bot, " + plural(lista.length, "tarea", "tareas") + "." }),
        el("thead", {}, [el("tr", {}, ["Tarea", "Disparador", "Horario", "Reintentos", "Última corrida", "Estado", "Acciones"]
          .map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
        el("tbody", {}, lista.map(function (t) {
          const casilla = el("input", { type: "checkbox", id: "tq" + t.codigo, checked: t.activa,
            disabled: t.critica,
            "aria-label": (t.activa ? "Apagar" : "Prender") + " " + nombreTarea(t),
            onchange: function () {
              casilla.checked = t.activa;   /* manda el estado real, no el clic */
              alternarTareaConClave(t, u, pintar);
            } });
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Tarea" }, [el("div", {}, [
              el("strong", { clase: "fuerte", texto: nombreTarea(t) }),
              el("div", { clase: "fila-apretada mt-1" }, [
                el("code", { clase: "codigo", texto: t.codigo }),
                el("span", { clase: "etiqueta etiqueta-contorno", texto: t.grupo })
              ]),
              t.bizagi ? null : el("div", { clase: "mini mt-1", texto: "No está en el Bizagi." })
            ])]),
            el("td", { "data-etiqueta": "Disparador" }, [el("div", {}, [
              el("span", { texto: t.disparador === "RELOJ" ? "Reloj" : "Evento" }),
              t.cada ? el("div", { clase: "mini", texto: "cada " + t.cada }) : null
            ])]),
            el("td", { "data-etiqueta": "Horario" }, [el("span", { clase: "mini", texto: t.horario })]),
            el("td", { "data-etiqueta": "Reintentos" }, [el("span", { clase: "mono", texto: String(t.reintentos) })]),
            el("td", { "data-etiqueta": "Última corrida" }, [el("div", {}, [
              el("span", { clase: "mini", texto: t.ultimaCorrida ? UI.hace(t.ultimaCorrida) : "Nunca corrió" }),
              t.ultimoResultado ? el("div", { clase: "mt-1" }, [UI.estado(t.ultimoResultado)]) : null,
              t.duracion ? el("div", { clase: "mini", texto: "tardó " + tardanza(t.duracion) }) : null
            ])]),
            el("td", { "data-etiqueta": "Estado" }, [el("div", {}, [
              el("label", { clase: "interruptor" }, [casilla]),
              t.critica
                ? el("div", { clase: "mini mt-1" }, [
                    el("span", { clase: "etiqueta etiqueta-critica", texto: "Crítica" }),
                    el("div", { clase: "mini mt-1", texto: "No se apaga: es del Bizagi." })
                  ])
                : el("div", { clase: "mini mt-1", texto: t.activa ? "Activa" : "Apagada" })
            ])]),
            el("td", { "data-etiqueta": "Acciones" }, [
              el("button", { clase: "btn btn-linea btn-chico", type: "button", disabled: !t.activa,
                title: t.activa ? null : "Una tarea apagada no se puede correr",
                onclick: function () { correrTareaAhora(t, u, pintar); } },
                [UI.icono("fa-play"), document.createTextNode(" Correr")])
            ])
          ]);
        }))
      ])]));
    }

    limpiar.onclick = function () {
      filtroTareas.q = ""; filtroTareas.grupo = ""; filtroTareas.estado = "";
      busca.value = ""; selGrupo.value = ""; selEstado.value = "";
      pintar(); busca.focus();
    };
    busca.addEventListener("input", pintar);
    selGrupo.addEventListener("change", pintar);
    selEstado.addEventListener("change", pintar);
    pintar();
  }

  /* =======================================================================
     Apartado: Reglas
     -----------------------------------------------------------------------
     El corazón del portal. Corren en orden y la primera que calza manda, así
     que el orden se puede cambiar arrastrando. Arrastrar no alcanza: con
     teclado no se arrastra nada, así que cada fila lleva además sus dos
     flechas y anuncia el cambio.

     Una regla no puede abrir un canal que la mensajería tiene cerrado. Se
     comprueba al guardarla, que es cuando todavía se puede arreglar.
     ======================================================================= */
  function formularioRegla(regla, u, alTerminar) {
    const esNueva = !regla;
    const nombre = el("input", { type: "text", id: "rgNombre", autocomplete: "off",
      placeholder: "Escribe un nombre corto y claro" });
    const selTipo = el("select", { id: "rgTipo" }, [el("option", { value: "", texto: "Elige el tipo" })]
      .concat(B().TIPOS_REGLA.map(function (t) { return el("option", { value: t, texto: TIPO_REGLA_TEXTO[t] }); })));
    const evento = el("input", { type: "text", id: "rgEvento", autocomplete: "off",
      placeholder: "Escribe el código del evento, o * para todos" });
    const condicion = el("textarea", { id: "rgCondicion", rows: "2", placeholder: "Escribe cuándo se aplica" });
    const accion = el("textarea", { id: "rgAccion", rows: "2", placeholder: "Escribe qué hace cuando se aplica" });
    const selOrigen = el("select", { id: "rgOrigen" }, [el("option", { value: "", texto: "Elige el rol" })]
      .concat(ROLES.map(function (r) { return el("option", { value: r, texto: ROL_LARGO[r] }); })));
    const selDestino = el("select", { id: "rgDestino" }, [el("option", { value: "", texto: "Elige el rol" })]
      .concat(ROLES.map(function (r) { return el("option", { value: r, texto: ROL_LARGO[r] }); })));
    const nota = el("input", { type: "text", id: "rgNota", autocomplete: "off",
      placeholder: "Escribe una nota, si hace falta" });

    if (regla) {
      nombre.value = regla.nombre; selTipo.value = regla.tipo; evento.value = regla.evento || "*";
      condicion.value = regla.condicion; accion.value = regla.accion;
      selOrigen.value = regla.origenRol || ""; selDestino.value = regla.destinoRol || "";
      nota.value = regla.nota || "";
    }

    const ayudaTipo = el("p", { clase: "campo-ayuda" });
    const cajaRoles = el("div", {});
    const avisoCanal = el("div", {});

    /* El canal se comprueba mientras se elige, no solo al guardar: llegar al
       botón para que te digan que no se podía es perder el viaje. */
    function revisarCanal() {
      UI.vaciar(avisoCanal);
      const redirige = B().TIPOS_QUE_REDIRIGEN.indexOf(selTipo.value) !== -1;
      cajaRoles.hidden = !redirige;
      if (!redirige || !selOrigen.value || !selDestino.value) return;
      if (selOrigen.value === selDestino.value) {
        avisoCanal.appendChild(aviso("fa-ban", "Origen y destino iguales.", "aviso-alto mt-2"));
        return;
      }
      const r = B().validarDestinoRegla(selOrigen.value, selDestino.value);
      avisoCanal.appendChild(r.ok
        ? aviso("fa-circle-check", "Canal «" + r.canal.titulo + "»: se puede guardar.", "aviso-ok mt-2")
        : aviso("fa-ban", r.mensaje + " Elige otro destino.", "aviso-alto mt-2"));
    }
    selTipo.addEventListener("change", function () {
      ayudaTipo.textContent = TIPO_REGLA_AYUDA[selTipo.value] || "";
      revisarCanal();
    });
    selOrigen.addEventListener("change", revisarCanal);
    selDestino.addEventListener("change", revisarCanal);

    UI.poner(cajaRoles, [
      el("div", { clase: "campos-2" }, [
        UI.campo(selOrigen, { etiqueta: "Rol de origen", ayuda: "De quién es el aviso." }),
        UI.campo(selDestino, { etiqueta: "Rol de destino", ayuda: "A quién le llega." })
      ]),
      avisoCanal
    ]);
    cajaRoles.hidden = B().TIPOS_QUE_REDIRIGEN.indexOf(selTipo.value) === -1;
    ayudaTipo.textContent = TIPO_REGLA_AYUDA[selTipo.value] || "";
    revisarCanal();

    const eventos = B().estado().tareas.map(function (t) { return t.codigo; });

    formularioCambio({
      antetitulo: esNueva ? "Reglas" : "Regla N.º " + regla.id + " · versión " + regla.version,
      titulo: esNueva ? "Crear una regla" : "Editar la regla",
      bajada: "Manda la primera que calza.",
      boton: esNueva ? "Crear la regla" : "Guardar la regla", ancho: true,
      cuerpo: [
        UI.campo(nombre, { etiqueta: "Nombre", ayuda: "Ejemplo: escalar el buzón." }),
        el("div", {}, [UI.campo(selTipo, { etiqueta: "Tipo" }), ayudaTipo]),
        UI.campo(evento, { etiqueta: "Evento", ayuda: "Código o *. Ejemplo: " + eventos[0] + "." }),
        UI.campo(condicion, { etiqueta: "Condición", ayuda: "Ejemplo: sin leer 30 min." }),
        UI.campo(accion, { etiqueta: "Acción", ayuda: "Ejemplo: repetir el aviso." }),
        cajaRoles,
        UI.campo(nota, { etiqueta: "Nota", ayuda: "Opcional." })
      ],
      validar: function () {
        if (!nombre.value.trim()) return "Ponle un nombre a la regla: es lo que se lee en la lista.";
        if (!selTipo.value) return "Elige el tipo de regla.";
        if (!condicion.value.trim()) return "Escribe la condición: cuándo tiene que aplicarse.";
        if (!accion.value.trim()) return "Escribe la acción: qué hace la regla cuando calza.";
        return {
          id: regla ? regla.id : null, nombre: nombre.value, tipo: selTipo.value,
          evento: evento.value, condicion: condicion.value, accion: accion.value,
          origenRol: selOrigen.value || null, destinoRol: selDestino.value || null,
          nota: nota.value
        };
      },
      confirmar: function (dd) {
        return { titulo: esNueva ? "Crear la regla" : "Guardar la regla",
          detalle: esNueva
            ? "«" + dd.nombre.trim() + "» va a empezar a evaluarse al final de la lista."
            : "«" + dd.nombre.trim() + "» pasa a la versión " + ((Number(regla.version) || 1) + 1) + ". La anterior queda en el historial." };
      },
      aplicar: function (dd) {
        const res = B().guardarRegla(dd, u);
        if (res.ok) {
          UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: esNueva ? "REGLA_CREADA" : "REGLA_EDITADA",
            actorId: u.id, recurso: "regla/" + res.regla.id,
            detalle: (esNueva ? "Regla creada: " : "Regla editada: ") + "«" + res.regla.nombre + "», versión " + res.regla.version + "." });
          UI.avisar();
        }
        return res;
      },
      exito: function (res) { return esNueva ? "Regla creada." : "Regla guardada en la versión " + res.regla.version + "."; },
      alTerminar: alTerminar
    }, u);
  }

  function historialDeRegla(regla) {
    const versiones = B().versionesDeRegla(regla.id);
    UI.modal({
      antetitulo: "Regla N.º " + regla.id, titulo: "Historial de «" + regla.nombre + "»", ancho: true,
      cuerpo: [
        el("p", { clase: "sutil mb-3", texto: "Versión vigente: " + regla.version + "." }),
        versiones.length
          ? el("ul", { clase: "lista-filas" }, versiones.map(function (v) {
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("span", { clase: "fila-apretada" }, [
                    el("strong", { clase: "fuerte", texto: "Versión " + v.version }),
                    el("span", { clase: "etiqueta etiqueta-contorno", texto: TIPO_REGLA_TEXTO[v.datos.tipo] || v.datos.tipo })
                  ]),
                  el("div", { clase: "mini mt-1", texto: v.datos.nombre }),
                  el("div", { clase: "mini", texto: v.datos.condicion + " → " + v.datos.accion }),
                  v.datos.origenRol ? el("div", { clase: "mini", texto: "De " + v.datos.origenRol + " a " + v.datos.destinoRol }) : null
                ]),
                el("span", { clase: "mini nowrap derecha" }, [
                  el("div", { texto: UI.cuando(v.en) }),
                  el("div", { texto: v.por }),
                  el("div", { texto: v.nota })
                ])
              ]);
            }))
          : UI.vacio("Sin historial todavía", "Sin cambios aún.")
      ]
    });
  }

  function pintarReglas(c, u, nav) {
    function repintar() { nav.ir("reglas"); }

    cabecera(c, "Reglas de envío y redirección");

    c.appendChild(aviso("fa-diagram-project", "No abre canales cerrados.", "mb-4"));

    c.appendChild(el("div", { clase: "fila mb-4" }, [
      el("button", { clase: "btn btn-primario btn-chico", type: "button",
        onclick: function () { formularioRegla(null, u, repintar); } },
        [UI.icono("fa-plus"), document.createTextNode(" Crear una regla")])
    ]));

    const lista = el("ul", { clase: "lista-filas", role: "list" });
    const anuncio = el("p", { clase: "sr-solo", role: "status", "aria-live": "polite" });
    c.appendChild(anuncio);
    c.appendChild(lista);

    let arrastrada = null;

    function mover(regla, delta) {
      const res = B().moverRegla(regla.id, delta);
      if (!res.ok) return;
      UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "REGLA_REORDENADA", actorId: u.id,
        recurso: "regla/" + regla.id, detalle: "«" + regla.nombre + "» pasó al orden " + regla.orden + "." });
      UI.avisar();
      pintar();
      anuncio.textContent = "«" + regla.nombre + "» quedó en la posición " + regla.orden + " de " + B().reglas().length + ".";
      const fila = lista.querySelector('[data-regla="' + regla.id + '"]');
      const boton = fila ? fila.querySelector(delta < 0 ? ".regla-subir" : ".regla-bajar") : null;
      if (boton && !boton.disabled) boton.focus();
      else if (fila) { const otro = fila.querySelector("button"); if (otro) otro.focus(); }
    }

    function pintar() {
      const reglas = B().reglas();
      UI.vaciar(lista);
      reglas.forEach(function (r, i) {
        const casilla = el("input", { type: "checkbox", checked: r.activa,
          "aria-label": (r.activa ? "Apagar" : "Prender") + " la regla " + r.nombre,
          onchange: function () {
            casilla.checked = r.activa;
            UI.confirmarClave({
              usuario: u, titulo: r.activa ? "Apagar la regla" : "Prender la regla",
              detalle: r.activa
                ? "«" + r.nombre + "» deja de evaluarse. Los avisos que redirigía van a salir por su camino normal."
                : "«" + r.nombre + "» vuelve a evaluarse en el orden " + r.orden + ".",
              boton: r.activa ? "Apagar" : "Prender"
            }, function () {
              const res = B().alternarRegla(r.id);
              if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
              UI.registrar({ portal: "automatizacion", tipo: "CAMBIO",
                evento: res.regla.activa ? "REGLA_PRENDIDA" : "REGLA_APAGADA", actorId: u.id,
                recurso: "regla/" + r.id, nivel: res.regla.activa ? "INFO" : "AVISO",
                detalle: (res.regla.activa ? "Regla prendida: " : "Regla apagada: ") + "«" + r.nombre + "»." });
              UI.avisar();
              pintar();
            });
          } });

        const fila = el("li", {
          clase: r.activa ? "" : "solo-lectura",
          draggable: "true", dataset: { regla: String(r.id) },
          ondragstart: function (ev) {
            arrastrada = r.id;
            fila.classList.add("fila-marcada");
            try { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", String(r.id)); } catch (e) {}
          },
          ondragend: function () { arrastrada = null; fila.classList.remove("fila-marcada"); },
          ondragover: function (ev) { if (arrastrada && arrastrada !== r.id) ev.preventDefault(); },
          ondrop: function (ev) {
            ev.preventDefault();
            if (!arrastrada || arrastrada === r.id) return;
            const desde = reglas.findIndex(function (x) { return x.id === arrastrada; });
            const hasta = i;
            const suelta = reglas[desde];
            const paso = desde < hasta ? 1 : -1;
            for (let k = desde; k !== hasta; k += paso) B().moverRegla(suelta.id, paso);
            UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "REGLA_REORDENADA", actorId: u.id,
              recurso: "regla/" + suelta.id, detalle: "«" + suelta.nombre + "» se movió al orden " + (hasta + 1) + " arrastrándola." });
            UI.avisar();
            arrastrada = null;
            pintar();
            anuncio.textContent = "«" + suelta.nombre + "» quedó en la posición " + (hasta + 1) + ".";
          }
        }, [
          el("span", { clase: "mini nowrap", "aria-hidden": "true", title: "Arrastra para cambiar el orden" },
            [UI.icono("fa-grip-vertical")]),
          el("span", { clase: "cifra-chica nowrap", texto: String(r.orden) }),
          el("span", { clase: "crece" }, [
            el("span", { clase: "fila-apretada" }, [
              el("strong", { clase: "fuerte", texto: r.nombre }),
              el("span", { clase: "etiqueta etiqueta-contorno", texto: TIPO_REGLA_TEXTO[r.tipo] || r.tipo }),
              r.activa ? UI.estado("ACTIVA", "Activa") : UI.estado("INACTIVA", "Apagada")
            ]),
            el("div", { clase: "mini mt-1", texto: "Si " + r.condicion + ", entonces " + r.accion + "." }),
            el("div", { clase: "fila-apretada mt-1" }, [
              el("span", { clase: "mini", texto: "Evento: " }),
              el("code", { clase: "codigo", texto: r.evento || "*" }),
              r.destinoRol
                ? el("span", { clase: "mini", texto: "· de " + r.origenRol + " a " + r.destinoRol })
                : el("span", { clase: "mini", texto: "· no cambia de destinatario" }),
              el("span", { clase: "mini", texto: "· versión " + r.version })
            ]),
            r.nota ? el("div", { clase: "sutil mt-1", texto: "«" + r.nota + "»" }) : null,
            el("div", { clase: "mini mt-1", texto: r.disparos
              ? "Se disparó " + plural(r.disparos, "vez", "veces") + "."
              : "Todavía no se disparó." })
          ]),
          el("span", { clase: "fila-apretada" }, [
            el("span", { clase: "pila", estilo: "gap:2px" }, [
              el("button", { clase: "btn btn-fantasma btn-chico regla-subir", type: "button", disabled: i === 0,
                "aria-label": "Subir «" + r.nombre + "»", onclick: function () { mover(r, -1); } }, [UI.icono("fa-chevron-up")]),
              el("button", { clase: "btn btn-fantasma btn-chico regla-bajar", type: "button", disabled: i === reglas.length - 1,
                "aria-label": "Bajar «" + r.nombre + "»", onclick: function () { mover(r, 1); } }, [UI.icono("fa-chevron-down")])
            ]),
            el("label", { clase: "interruptor" }, [casilla]),
            el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Historial",
              onclick: function () { historialDeRegla(r); } }),
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Editar",
              onclick: function () { formularioRegla(r, u, pintar); } }),
            el("button", { clase: "btn btn-fantasma btn-chico", type: "button", "aria-label": "Borrar «" + r.nombre + "»",
              onclick: function () {
                UI.confirmarClave({
                  usuario: u, titulo: "Borrar la regla",
                  detalle: "«" + r.nombre + "» deja de existir. El historial de sus versiones se queda, pero la regla no vuelve.",
                  boton: "Borrar"
                }, function () {
                  const res = B().borrarRegla(r.id, u);
                  if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                  UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "REGLA_BORRADA", actorId: u.id,
                    recurso: "regla/" + r.id, nivel: "AVISO", detalle: "Regla borrada: «" + r.nombre + "»." });
                  UI.avisar();
                  UI.tostada("Regla borrada.", "ok");
                  pintar();
                });
              } }, [UI.icono("fa-trash")])
          ])
        ]);
        lista.appendChild(fila);
      });
    }
    pintar();

    c.appendChild(el("p", { clase: "mini mt-3", texto: "Arrastra o usa las flechas." }));
  }

  /* =======================================================================
     Apartado: Plantillas
     -----------------------------------------------------------------------
     El texto de cada aviso, con la lista de variables y la vista previa al
     costado. Versionado con vuelta atrás, igual que la configuración de la
     IA: guardar no pisa, agrega.
     ======================================================================= */
  let plantillaElegida = null;

  function pintarPlantillas(c, u, nav) {
    function repintar() { nav.ir("plantillas"); }

    cabecera(c, "Plantillas");

    const todas = B().plantillas();
    if (!plantillaElegida || !todas.some(function (p) { return p.evento === plantillaElegida; })) {
      plantillaElegida = todas[0] ? todas[0].evento : null;
    }
    if (!plantillaElegida) {
      c.appendChild(UI.vacio("No hay plantillas", "Aún no hay textos."));
      return;
    }

    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, todas.map(function (p) {
      return el("button", {
        clase: "sub-pestana" + (p.evento === plantillaElegida ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": p.evento === plantillaElegida ? "true" : "false",
        texto: CANAL_TEXTO[p.canal] + " · " + p.evento,
        onclick: function () { plantillaElegida = p.evento; repintar(); }
      });
    })));

    const p = B().plantilla(plantillaElegida);
    const asunto = el("input", { type: "text", id: "plAsunto", autocomplete: "off",
      placeholder: "Escribe el asunto del correo" });
    asunto.value = p.asunto || "";
    const cuerpo = el("textarea", { id: "plCuerpo", rows: "12", placeholder: "Escribe el texto del mensaje" });
    cuerpo.value = p.cuerpo;
    const nota = el("input", { type: "text", id: "plNota", autocomplete: "off",
      placeholder: "Escribe qué cambiaste y por qué" });

    const previaAsunto = el("p", { clase: "fuerte" });
    const previaCuerpo = el("div", { clase: "mensaje-texto", estilo: "white-space:pre-wrap" });
    const alumnoPrueba = D().usuarios.find(function (x) { return x.rol === "ALUMNO" && x.activo; });

    function repintarPrevia() {
      const id = B().estado().identidad;
      previaAsunto.textContent = p.canal === "CORREO"
        ? B().rellenar(asunto.value, alumnoPrueba, id)
        : "(" + CANAL_TEXTO[p.canal] + ": sin asunto)";
      previaCuerpo.textContent = B().rellenar(cuerpo.value, alumnoPrueba, id);
    }
    asunto.addEventListener("input", repintarPrevia);
    cuerpo.addEventListener("input", repintarPrevia);

    /* Las variables no se escriben de memoria: se aprietan y se insertan
       donde estaba el cursor. Escribir {{aula}} donde no hay aula es el
       error más fácil de cometer acá. */
    function insertar(v) {
      const campo = document.activeElement === asunto ? asunto : cuerpo;
      const marca = "{{" + v + "}}";
      const i = campo.selectionStart === undefined ? campo.value.length : campo.selectionStart;
      const j = campo.selectionEnd === undefined ? i : campo.selectionEnd;
      campo.value = campo.value.slice(0, i) + marca + campo.value.slice(j);
      campo.focus();
      campo.setSelectionRange(i + marca.length, i + marca.length);
      repintarPrevia();
    }

    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });

    const editor = el("section", { clase: "panel" }, [
      el("div", { clase: "entre mb-3" }, [
        el("div", {}, [
          el("h3", { texto: nombreEvento(p.evento) }),
          el("p", { clase: "mini mt-1" }, [
            el("code", { clase: "codigo", texto: p.evento }),
            document.createTextNode(" · " + CANAL_TEXTO[p.canal] + " · versión " + p.version)
          ])
        ]),
        el("span", { clase: "etiqueta etiqueta-contorno", texto: CANAL_TEXTO[p.canal] })
      ]),
      p.editadaEn
        ? el("p", { clase: "mini mb-3", texto: "Última edición " + UI.cuando(p.editadaEn) + " por " + p.editadaPor +
            (p.nota ? ": «" + p.nota + "»" : ".") })
        : el("p", { clase: "mini mb-3", texto: "Sin cambios aún." }),
      p.canal === "CORREO" ? UI.campo(asunto, { etiqueta: "Asunto", ayuda: "Se lee en la bandeja." }) : null,
      UI.campo(cuerpo, { etiqueta: "Cuerpo del mensaje", ayuda: "Variables entre {{llaves}}." }),
      el("div", { clase: "mt-3" }, [
        el("span", { clase: "etiqueta-campo", texto: "Variables disponibles" }),
        el("p", { clase: "mini mb-2", texto: "Tócalas para insertarlas." }),
        el("div", { clase: "fila-apretada" }, B().VARIABLES_PLANTILLA.map(function (v) {
          return el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "{{" + v + "}}",
            onclick: function () { insertar(v); } });
        }))
      ]),
      UI.campo(nota, { clase: "mt-4", etiqueta: "Qué cambiaste",
        ayuda: "Obligatorio." }),
      error,
      el("div", { clase: "fila mt-3" }, [
        el("button", { clase: "btn btn-primario", type: "button", onclick: function () {
          error.hidden = true;
          const dd = { asunto: asunto.value, cuerpo: cuerpo.value, nota: nota.value };
          UI.confirmarClave({
            usuario: u, titulo: "Guardar la plantilla",
            detalle: "Se guarda como la versión " + (p.version + 1) + " y empieza a usarse en el próximo aviso de " + p.evento + ".",
            boton: "Guardar"
          }, function () {
            const res = B().guardarPlantilla(p.evento, dd, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
            UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "PLANTILLA_GUARDADA", actorId: u.id,
              recurso: "plantilla/" + p.evento, detalle: "Plantilla de " + p.evento + " guardada en la versión " + res.plantilla.version + ". " + dd.nota.trim() });
            UI.avisar();
            UI.tostada("Guardada como versión " + res.plantilla.version + ".", "ok");
            repintar();
          });
        } }, [UI.icono("fa-floppy-disk"), document.createTextNode(" Guardar la plantilla")]),
        el("button", { clase: "btn btn-linea", type: "button", texto: "Descartar los cambios", onclick: repintar })
      ])
    ].filter(Boolean));

    const previa = el("aside", { clase: "panel" }, [
      el("span", { clase: "antetitulo", texto: "Vista previa" }),
      el("h4", { clase: "mt-2", texto: "Cómo le llegaría" }),
      el("p", { clase: "mini mt-1 mb-3", texto: "Datos de " + UI.nombre(alumnoPrueba.id) + ". No se envía." }),
      el("div", { clase: "conversacion", estilo: "border-radius:var(--r-tarjeta)" }, [
        el("div", { clase: "conversacion-cabeza" }, [
          el("span", { clase: "etiqueta etiqueta-bot" }, [UI.icono(B().estado().identidad.avatar),
            document.createTextNode(" " + B().estado().identidad.nombre)]),
          previaAsunto
        ]),
        el("div", { clase: "conversacion-cuerpo" }, [previaCuerpo])
      ])
    ]);

    const caja = el("div", { clase: "rejilla-lateral mt-4" }, [editor, previa]);
    c.appendChild(caja);
    repintarPrevia();

    /* ---------- Historial ---------- */
    const versiones = B().versionesDePlantilla(p.evento);
    c.appendChild(el("h3", { clase: "mt-5 mb-1", texto: "Historial de la plantilla" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Cada cambio es una versión." }));
    c.appendChild(versiones.length
      ? el("ul", { clase: "lista-filas" }, versiones.map(function (v) {
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("strong", { clase: "fuerte", texto: "Versión " + v.version }),
              el("div", { clase: "mini", texto: UI.cuando(v.en) + " · " + v.por + " · " + v.nota }),
              el("div", { clase: "sutil mt-1", texto: v.cuerpo.slice(0, 140) + (v.cuerpo.length > 140 ? "…" : "") })
            ]),
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Volver a esta",
              onclick: function () {
                UI.confirmarClave({
                  usuario: u, titulo: "Volver a la versión " + v.version,
                  detalle: "El texto de ahora se reemplaza por el de la versión " + v.version +
                    ". No se borra nada: la vuelta se guarda como una versión nueva.",
                  boton: "Volver a esa versión"
                }, function () {
                  const res = B().restaurarPlantilla(p.evento, v.version, u);
                  if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                  UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "PLANTILLA_RESTAURADA", actorId: u.id,
                    recurso: "plantilla/" + p.evento, nivel: "AVISO",
                    detalle: "Se volvió a la versión " + v.version + " de " + p.evento + ", guardada como la " + res.plantilla.version + "." });
                  UI.avisar();
                  UI.tostada("Se volvió a la versión " + v.version + ".", "ok");
                  repintar();
                });
              } })
          ]);
        }))
      : el("p", { clase: "sutil", texto: "Sin versiones anteriores." }));
  }

  /* =======================================================================
     Apartado: Cola
     -----------------------------------------------------------------------
     Lo que está por salir y lo que falló. Cinco intentos y a cuarentena: el
     reintento manual gasta uno de esos cinco como cualquier otro, porque
     apretar el botón una sexta vez no vacía un buzón lleno.
     ======================================================================= */
  let filtroCola = "";

  function pintarCola(c, u, nav) {
    function repintar() { nav.ir("cola"); }

    cabecera(c, "Cola de envíos");

    /* Los correos reales (comun/correo.js) traen su estado del servidor: se
       pregunta por los que todavía no terminaron y, si alguno cambió, se
       vuelve a pintar. Si no cambió nada, no se repinta, y no hay bucle. */
    const vivos = B().cola().filter(function (x) { return x.real && (x.estado === "PENDIENTE" || x.estado === "FALLIDO"); });
    if (vivos.length && window.UTPLabsCorreo) {
      window.UTPLabsCorreo.refrescar(vivos.map(function (x) { return x.envioId; })).then(function (lista) {
        if (B().actualizarCorreos(lista) && c.isConnected) repintar();
      });
    }

    const todos = B().cola();
    const cuenta = function (e) { return todos.filter(function (x) { return x.estado === e; }).length; };

    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(cuenta("PENDIENTE"), "esperando su turno"),
      metrica(cuenta("ENVIADO"), "ya salieron"),
      metrica(cuenta("FALLIDO"), "fallaron y se reintentan"),
      metrica(cuenta("CUARENTENA"), "en cuarentena")
    ]));

    c.appendChild(aviso("fa-envelope-circle-check", "Tras " + B().MAX_INTENTOS_CORREO + " fallos, cuarentena.", "mb-4"));

    const ESTADOS = [["", "Todos"], ["PENDIENTE", "Pendientes"], ["ENVIADO", "Enviados"],
      ["FALLIDO", "Fallidos"], ["CUARENTENA", "En cuarentena"]];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, ESTADOS.map(function (o) {
      const n = o[0] ? cuenta(o[0]) : todos.length;
      return el("button", { clase: "sub-pestana" + (o[0] === filtroCola ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": o[0] === filtroCola ? "true" : "false", texto: o[1] + " · " + n,
        onclick: function () { filtroCola = o[0]; repintar(); } });
    })));

    const lista = todos.filter(function (x) { return !filtroCola || x.estado === filtroCola; })
      .sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });

    if (!lista.length) {
      c.appendChild(el("div", { clase: "mt-4" }, [
        UI.vacio("Nada en este estado", "Nada con este filtro.")
      ]));
      return;
    }

    c.appendChild(el("div", { clase: "tabla-caja mt-4" }, [el("table", { clase: "tabla tabla-apilable" }, [
      el("caption", { clase: "sr-solo", texto: "Cola de envíos, " + plural(lista.length, "envío", "envíos") + "." }),
      el("thead", {}, [el("tr", {}, ["Evento", "Canal", "Destinatario", "Intentos", "Estado", "Acciones"]
        .map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
      el("tbody", {}, lista.map(function (x) {
        return el("tr", {}, [
          el("td", { "data-etiqueta": "Evento" }, [el("div", {}, [
            el("strong", { clase: "fuerte", texto: nombreEvento(x.evento) }),
            el("div", {}, [el("code", { clase: "codigo", texto: x.evento })])
          ])]),
          el("td", { "data-etiqueta": "Canal" }, [el("span", { clase: "etiqueta etiqueta-contorno",
            texto: x.real ? "Correo real" : CANAL_TEXTO[x.canal] || x.canal })]),
          el("td", { "data-etiqueta": "Destinatario" }, [el("span", { clase: "mini", texto: x.destinatario })]),
          el("td", { "data-etiqueta": "Intentos" }, [el("div", {}, [
            el("span", { clase: "mono", texto: x.intento + " de " + B().MAX_INTENTOS_CORREO }),
            el("div", { clase: "mini", texto: UI.cuando(x.ts) })
          ])]),
          el("td", { "data-etiqueta": "Estado" }, [el("div", {}, [
            UI.estado(x.estado === "PENDIENTE" ? "PENDIENTE" : x.estado),
            x.error ? el("div", { clase: "mini mt-1", texto: x.error }) : null
          ])]),
          el("td", { "data-etiqueta": "Acciones" }, [el("div", { clase: "fila-apretada" }, x.real ? [
            /* Un correo real: lo reintenta el servidor solo, y descartarlo acá no
               lo sacaría de la cola del servidor. Lo único que hace falta una
               persona para decidir es sacarlo de la cuarentena. */
            x.estado === "CUARENTENA"
              ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
                  UI.confirmarClave({
                    usuario: u, titulo: "Sacar de cuarentena",
                    detalle: "El servidor lo vuelve a intentar desde cero. Si el problema sigue, va a gastar otros " +
                      B().MAX_INTENTOS_CORREO + " intentos y volver acá.",
                    boton: "Sacar de cuarentena"
                  }, function () {
                    window.UTPLabsCorreo.sacarDeCuarentena(x.envioId).then(function (res) {
                      if (!res || !res.ok) { UI.tostada("No se pudo sacar.", "mal"); return; }
                      B().actualizarCorreos([res.envio]);
                      UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "ENVIO_LIBERADO", actorId: u.id,
                        recurso: "cola/" + x.id, detalle: "Sacado de cuarentena el correo real de " + x.evento +
                          " a " + x.destinatario + "." });
                      UI.avisar();
                      UI.tostada("Vuelve a la cola.", "ok");
                      repintar();
                    });
                  });
                } }, [UI.icono("fa-rotate-left"), document.createTextNode(" Sacar de cuarentena")])
              : el("button", { clase: "btn btn-linea btn-chico", type: "button", disabled: true,
                  title: x.estado === "ENVIADO" ? "Ya salió" : "Lo reintenta el servidor"
                }, [UI.icono("fa-rotate"), document.createTextNode(" Reintentar")])
          ] : [
            x.estado === "CUARENTENA"
              ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
                  UI.confirmarClave({
                    usuario: u, titulo: "Sacar de cuarentena",
                    detalle: "Vuelve a la cola con los intentos en cero. Revisa antes que la dirección sea la correcta: " +
                      "si sigue mal, va a gastar otros " + B().MAX_INTENTOS_CORREO + " intentos y volver acá.",
                    boton: "Sacar de cuarentena"
                  }, function () {
                    const res = B().liberarDeCuarentena(x.id, u);
                    if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                    UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "ENVIO_LIBERADO", actorId: u.id,
                      recurso: "cola/" + x.id, detalle: "Sacado de cuarentena el envío de " + x.evento + " a " + x.destinatario + "." });
                    UI.avisar();
                    UI.tostada("Vuelve a la cola.", "ok");
                    repintar();
                  });
                } }, [UI.icono("fa-rotate-left"), document.createTextNode(" Sacar de cuarentena")])
              : el("button", { clase: "btn btn-linea btn-chico", type: "button", disabled: x.estado === "ENVIADO",
                  title: x.estado === "ENVIADO" ? "Ya salió" : null,
                  onclick: function () {
                    const res = B().reintentar(x.id);
                    if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); repintar(); return; }
                    UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "ENVIO_REINTENTADO", actorId: u.id,
                      recurso: "cola/" + x.id, nivel: res.cuarentena ? "ERROR" : res.fallo ? "AVISO" : "INFO",
                      detalle: res.cuarentena
                        ? "El envío de " + x.evento + " a " + x.destinatario + " gastó sus intentos y pasó a cuarentena."
                        : res.fallo
                          ? "Reintento fallido del envío de " + x.evento + " a " + x.destinatario + ": " + x.error + "."
                          : "Reintento manual del envío de " + x.evento + " a " + x.destinatario + ": salió." });
                    UI.avisar();
                    UI.tostada(res.cuarentena
                      ? "Quedó en cuarentena."
                      : res.fallo
                        ? "Falló otra vez: " + res.envio.intento + " de " + B().MAX_INTENTOS_CORREO + "."
                        : "Salió.",
                      res.fallo ? "mal" : "ok");
                    repintar();
                  } }, [UI.icono("fa-rotate"), document.createTextNode(" Reintentar")]),
            el("button", { clase: "btn btn-fantasma btn-chico", type: "button", "aria-label": "Descartar el envío",
              onclick: function () {
                UI.confirmarClave({
                  usuario: u, titulo: "Descartar el envío",
                  detalle: "El aviso de " + x.evento + " a " + x.destinatario + " no se va a mandar nunca. " +
                    "Queda en la bitácora que lo descartaste.",
                  boton: "Descartar"
                }, function () {
                  B().descartar(x.id);
                  UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "ENVIO_DESCARTADO", actorId: u.id,
                    recurso: "cola/" + x.id, nivel: "AVISO",
                    detalle: "Descartado el envío de " + x.evento + " a " + x.destinatario + "." });
                  UI.avisar();
                  UI.tostada("Envío descartado.", "ok");
                  repintar();
                });
              } }, [UI.icono("fa-trash")])
          ])])
        ]);
      }))
    ])]));
  }

  /* =======================================================================
     Apartado: Ensayo
     -----------------------------------------------------------------------
     Disparar un evento en seco. Se ve el mensaje y el correo tal como
     saldrían y con el destinatario que calcularon las reglas, pero no se
     envía nada. Es la forma de probar una plantilla o una regla nueva sin
     llenarle el buzón a nadie.
     ======================================================================= */
  const ensayo = { evento: "", usuarioId: "", resultado: null };

  function pintarEnsayo(c, u, nav) {
    function repintar() { nav.ir("ensayo"); }

    cabecera(c, "Ensayo");

    c.appendChild(aviso("fa-vial", "Nada sale; solo se anota.",
      "aviso-espera mb-4"));

    const conPlantilla = B().plantillas().map(function (p) { return p.evento; });
    const selEvento = el("select", { id: "enEvento" }, [el("option", { value: "", texto: "Elige el evento" })]
      .concat([
        el("optgroup", { label: "Con plantilla escrita" }, conPlantilla.map(function (e) {
          return el("option", { value: e, texto: nombreEvento(e), selected: e === ensayo.evento });
        })),
        el("optgroup", { label: "Sin plantilla todavía" }, B().estado().tareas
          .filter(function (t) { return conPlantilla.indexOf(t.codigo) === -1; })
          .map(function (t) {
            return el("option", { value: t.codigo, texto: nombreTarea(t), selected: t.codigo === ensayo.evento });
          }))
      ]));
    const selUsuario = el("select", { id: "enUsuario" }, [el("option", { value: "", texto: "Elige a quién" })]
      .concat(D().usuarios.filter(function (p) { return p.rol !== "ALUMNO" || p.activo; })
        .map(function (p) {
          return el("option", { value: String(p.id), texto: UI.nombre(p.id) + " · " + p.codigo + " · " + p.rol,
            selected: String(p.id) === String(ensayo.usuarioId) });
        })));

    const salida = el("div", { clase: "mt-4" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    c.appendChild(el("div", { clase: "filtros" }, [
      UI.campo(selEvento, { etiqueta: "Evento", ayuda: "El aviso a probar." }),
      UI.campo(selUsuario, { etiqueta: "Usuario de prueba",
        ayuda: "Prueba con E0003 inactivo." })
    ]));
    c.appendChild(error);
    c.appendChild(el("div", { clase: "fila mt-3" }, [
      el("button", { clase: "btn btn-primario", type: "button", onclick: function () {
        error.hidden = true;
        if (!selEvento.value) { error.hidden = false; error.textContent = "Elige el evento que quieres probar."; return; }
        if (!selUsuario.value) { error.hidden = false; error.textContent = "Elige contra qué usuario se ensaya."; return; }
        ensayo.evento = selEvento.value;
        ensayo.usuarioId = selUsuario.value;
        ensayo.resultado = B().ensayo(ensayo.evento, Number(ensayo.usuarioId));
        UI.registrar({ portal: "automatizacion", tipo: "LECTURA", evento: "ENSAYO", actorId: u.id,
          recurso: "ensayo/" + ensayo.evento,
          detalle: "Ensayo en seco de " + ensayo.evento + " contra " + UI.nombre(Number(ensayo.usuarioId)) + ". No se envió nada." });
        UI.avisar();
        repintar();
      } }, [UI.icono("fa-vial"), document.createTextNode(" Ensayar el evento")]),
      ensayo.resultado
        ? el("button", { clase: "btn btn-linea", type: "button", texto: "Limpiar", onclick: function () {
            ensayo.resultado = null; repintar();
          } })
        : null
    ].filter(Boolean)));
    c.appendChild(salida);

    if (!ensayo.resultado) {
      UI.poner(salida, UI.vacio("Todavía no ensayaste nada",
        "Elige evento y usuario."));
      return;
    }

    const r = ensayo.resultado;
    const id = B().estado().identidad;
    const redirigido = r.destinoFinal !== r.destinatario;

    UI.poner(salida, [
      el("div", { clase: "cinta-fija", estilo: "position:static;border-radius:var(--r-boton)" },
        [document.createTextNode("ENSAYO · no se envió nada")]),
      el("div", { clase: "panel mt-3" }, [
        datos([
          ["Evento", [el("code", { clase: "codigo", texto: r.evento }),
            el("div", { clase: "mini mt-1", texto: nombreEvento(r.evento) })]],
          ["Iba a", r.destinatario],
          ["Le habría llegado a", [el("strong", { clase: "fuerte", texto: r.destinoFinal }),
            redirigido ? el("div", { clase: "mini mt-1 rojo", texto: "Una regla lo cambió." }) : null]],
          ["Regla aplicada", r.regla
            ? [el("strong", { clase: "fuerte", texto: r.regla.nombre }),
               el("div", { clase: "mini mt-1", texto: TIPO_REGLA_TEXTO[r.regla.tipo] + " · si " + r.regla.condicion + ", entonces " + r.regla.accion + "." })]
            : "Ninguna: el aviso habría salido derecho a su destinatario."],
          ["Plantilla", r.plantilla
            ? CANAL_TEXTO[r.plantilla.canal] + " · versión " + r.plantilla.version
            : "No hay plantilla escrita para este evento: saldría sin texto."]
        ])
      ]),
      el("h3", { clase: "mt-4 mb-2", texto: "Lo que habría salido" }),
      el("div", { clase: "conversacion" }, [
        el("div", { clase: "conversacion-cabeza" }, [
          el("div", { clase: "fila-apretada" }, [
            el("span", { clase: "etiqueta etiqueta-bot" }, [UI.icono(id.avatar), document.createTextNode(" " + id.nombre)]),
            el("span", { clase: "etiqueta etiqueta-tinta", texto: "ENSAYO" }),
            r.plantilla ? el("span", { clase: "etiqueta etiqueta-contorno", texto: CANAL_TEXTO[r.plantilla.canal] }) : null
          ]),
          r.asunto ? el("p", { clase: "fuerte mt-2", texto: r.asunto }) : null
        ]),
        el("div", { clase: "conversacion-cuerpo" }, [
          el("div", { clase: "mensaje" }, [
            el("div", { clase: "mensaje-texto", estilo: "white-space:pre-wrap", texto: r.texto }),
            el("div", { clase: "mensaje-firma", texto: "Para " + r.destinoFinal + " · ensayo, no se envió" })
          ])
        ])
      ]),
      aviso("fa-clock-rotate-left", "Anotado como ensayo.", "mt-3")
    ]);
  }

  /* =======================================================================
     Apartado: Bitácora
     -----------------------------------------------------------------------
     Qué hizo, cuándo, por qué regla, a quién y con qué resultado. Es la
     única forma de responder por qué a un encargado no le llegó un aviso sin
     ponerse a adivinar.
     ======================================================================= */
  const filtroBit = { tarea: "", resultado: "", q: "" };

  function pintarBitacora(c, u, nav) {
    function repintar() { nav.ir("bitacora"); }

    cabecera(c, "Bitácora del bot");

    const todas = B().bitacora();
    const tareas = todas.map(function (b) { return b.tarea; })
      .filter(function (t, i, a) { return t && a.indexOf(t) === i; }).sort();

    const busca = el("input", { type: "search", id: "biBusca", placeholder: "Busca por destinatario o por detalle", value: filtroBit.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: cuarentena." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const selTarea = el("select", { id: "biTarea" }, [el("option", { value: "", texto: "Todas" })]
      .concat(tareas.map(function (t) { return el("option", { value: t, texto: t }); })));
    const selResultado = el("select", { id: "biResultado" }, [["", "Todos"], ["OK", "Enviado"], ["REDIRIGIDO", "Redirigido"],
      ["AGRUPADO", "Agrupado"], ["OMITIDO", "Omitido"], ["FALLIDO", "Fallido"], ["ENSAYO", "Ensayo"]]
      .map(function (o) { return el("option", { value: o[0], texto: o[1] }); }));
    selTarea.value = filtroBit.tarea; selResultado.value = filtroBit.resultado;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });
    const salida = el("div", {});

    c.appendChild(el("div", { clase: "filtros" }, [campoBusca,
      UI.campo(selTarea, { etiqueta: "Tarea o evento" }), UI.campo(selResultado, { etiqueta: "Resultado" })]));
    c.appendChild(el("div", { clase: "entre mb-3" }, [conteo, limpiar]));
    c.appendChild(salida);

    function pintar() {
      filtroBit.q = busca.value; filtroBit.tarea = selTarea.value; filtroBit.resultado = selResultado.value;
      const lista = B().bitacora().filter(function (b) {
        if (filtroBit.tarea && b.tarea !== filtroBit.tarea) return false;
        if (filtroBit.resultado && b.resultado !== filtroBit.resultado) return false;
        if (filtroBit.q) {
          const texto = UI.normalizar((b.tarea || "") + " " + (b.destinatario || "") + " " +
            (b.final || "") + " " + (b.detalle || ""));
          if (texto.indexOf(UI.normalizar(filtroBit.q.trim())) === -1) return false;
        }
        return true;
      });
      const filtrando = !!(filtroBit.q || filtroBit.tarea || filtroBit.resultado);
      conteo.textContent = plural(lista.length, "línea", "líneas") + (filtrando ? " con estos filtros." : " en la bitácora.");
      limpiar.hidden = !filtrando;

      if (!lista.length) {
        UI.poner(salida, UI.vacio("Nada coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros", onclick: function () { limpiar.click(); } })));
        return;
      }

      UI.poner(salida, el("ul", { clase: "lista-filas" }, lista.slice(0, 150).map(function (b) {
        const regla = b.regla ? B().reglas().find(function (r) { return r.id === b.regla; }) : null;
        const redirigido = b.final && b.final !== b.destinatario;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("span", { clase: "fila-apretada" }, [
              UI.estado(b.resultado),
              el("code", { clase: "codigo", texto: b.tarea })
            ]),
            el("div", { clase: "mt-1", texto: b.detalle }),
            el("div", { clase: "mini mt-1", texto: redirigido
              ? "Iba a " + b.destinatario + " y le llegó a " + b.final + "."
              : "Para " + b.destinatario + "." }),
            regla
              ? el("div", { clase: "mini" }, [
                  el("span", { clase: "etiqueta etiqueta-contorno", texto: TIPO_REGLA_TEXTO[regla.tipo] || regla.tipo }),
                  document.createTextNode(" por la regla «" + regla.nombre + "»")
                ])
              : el("div", { clase: "mini", texto: "Sin regla: camino normal." })
          ]),
          el("span", { clase: "mini nowrap derecha" }, [
            el("div", { texto: UI.hh(b.ts) }),
            el("div", { texto: UI.fecha(b.ts) })
          ])
        ]);
      })));
      if (lista.length > 150) {
        salida.appendChild(el("p", { clase: "mini mt-2", texto: "Se ven 150 de " + lista.length + "." }));
      }
    }

    limpiar.onclick = function () {
      filtroBit.q = ""; filtroBit.tarea = ""; filtroBit.resultado = "";
      busca.value = ""; selTarea.value = ""; selResultado.value = "";
      pintar(); busca.focus();
    };
    busca.addEventListener("input", pintar);
    selTarea.addEventListener("change", pintar);
    selResultado.addEventListener("change", pintar);
    pintar();
  }

  /* =======================================================================
     Apartado: Identidad
     -----------------------------------------------------------------------
     Con qué nombre firma el bot. Sirve para que el alumno sepa de una que le
     escribió el sistema y no una persona: ese es el punto, y por eso la
     vista previa muestra exactamente cómo se ve en un hilo.
     ======================================================================= */
  function pintarIdentidad(c, u, nav) {
    function repintar() { nav.ir("identidad"); }
    const id = B().estado().identidad;

    cabecera(c, "Identidad del bot");

    c.appendChild(aviso("fa-robot", "Siempre se firma como bot.", "mb-4"));

    const nombre = el("input", { type: "text", id: "idNombre", autocomplete: "off", placeholder: "Escribe el nombre del bot" });
    nombre.value = id.nombre;
    const firma = el("textarea", { id: "idFirma", rows: "3", placeholder: "Escribe la firma de los correos" });
    firma.value = id.firma;

    let avatarElegido = id.avatar;
    const previa = el("div", {});
    const galeria = el("div", { clase: "fila-apretada" });

    function pintarPrevia() {
      UI.poner(previa, el("div", { clase: "conversacion" }, [
        el("div", { clase: "conversacion-cuerpo" }, [
          el("div", { clase: "mensaje mensaje-sistema" }, [
            el("div", { clase: "mensaje-cabeza" }, [
              el("span", { clase: "etiqueta etiqueta-bot" }, [UI.icono(avatarElegido),
                document.createTextNode(" " + (nombre.value.trim() || "Sin nombre"))]),
              el("span", { clase: "etiqueta etiqueta-tinta", texto: "Prioritario" })
            ]),
            el("div", { clase: "mensaje-texto", texto: "Solicitud RES-000102 en espera. B-105, mañana 15:00. " +
              "Revísala antes de su hora o se rechaza sola." }),
            el("div", { clase: "mensaje-firma", texto: "Mensaje automático · recién" })
          ])
        ])
      ]));
    }
    function pintarGaleria() {
      UI.vaciar(galeria);
      B().AVATARES.forEach(function (a) {
        const elegido = a === avatarElegido;
        galeria.appendChild(el("button", {
          clase: "btn " + (elegido ? "btn-primario" : "btn-linea") + " btn-icono", type: "button",
          "aria-label": "Usar el avatar " + a.replace("fa-", ""), "aria-pressed": elegido ? "true" : "false",
          onclick: function () { avatarElegido = a; pintarGaleria(); pintarPrevia(); }
        }, [UI.icono(a)]));
      });
    }
    nombre.addEventListener("input", pintarPrevia);

    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });

    const forma = el("section", { clase: "panel" }, [
      UI.campo(nombre, { etiqueta: "Nombre", ayuda: "Por defecto, UTPLabs Bot." }),
      el("div", { clase: "campo" }, [
        el("span", { clase: "etiqueta-campo", texto: "Avatar" }),
        galeria,
        el("span", { clase: "campo-ayuda", texto: "Acompaña al nombre." })
      ]),
      UI.campo(firma, { etiqueta: "Firma de los correos",
        ayuda: "Va al pie de cada correo." }),
      error,
      el("div", { clase: "fila mt-3" }, [
        el("button", { clase: "btn btn-primario", type: "button", onclick: function () {
          error.hidden = true;
          const dd = { nombre: nombre.value, firma: firma.value, avatar: avatarElegido };
          UI.confirmarClave({
            usuario: u, titulo: "Guardar la identidad del bot",
            detalle: "Cambia cómo firma el bot en todos los mensajes y correos del sistema, desde ahora.",
            boton: "Guardar"
          }, function () {
            const res = B().guardarIdentidad(dd, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
            UI.registrar({ portal: "automatizacion", tipo: "CAMBIO", evento: "IDENTIDAD_BOT", actorId: u.id,
              recurso: "bot/identidad", detalle: "Identidad del bot guardada: firma como «" + res.identidad.nombre + "»." });
            UI.avisar();
            UI.tostada("Identidad guardada.", "ok");
            repintar();
          });
        } }, [UI.icono("fa-floppy-disk"), document.createTextNode(" Guardar la identidad")]),
        el("button", { clase: "btn btn-linea", type: "button", texto: "Descartar los cambios", onclick: repintar })
      ])
    ]);

    const lado = el("aside", { clase: "panel" }, [
      el("span", { clase: "antetitulo", texto: "Vista previa" }),
      el("h4", { clase: "mt-2 mb-3", texto: "Cómo se ve en un hilo" }),
      previa,
      el("p", { clase: "mini mt-3", texto: "Así lo ve el coordinador." })
    ]);

    c.appendChild(el("div", { clase: "rejilla-lateral" }, [forma, lado]));
    pintarGaleria();
    pintarPrevia();
  }

  /* =======================================================================
     Armazón del portal
     -----------------------------------------------------------------------
     La cinta de "pausado hace más de una hora" va acá y no en el tablero: el
     problema no es del tablero, es del sistema entero, y tiene que verse en
     cualquier apartado donde uno esté. No se puede cerrar a propósito.
     ======================================================================= */
  const yo = UI.sesion("automatizacion");
  let cinta = null;

  function revisarCinta() {
    const r = yo ? B().resumenTablero() : null;
    const hayQueAvisar = !!(r && !r.activo && r.minutosPausado >= 60);
    if (!hayQueAvisar) {
      if (cinta) { cinta.remove(); cinta = null; }
      return;
    }
    const texto = "El bot lleva " + UI.duracion(r.minutosPausado) + " pausado. Ningún aviso del sistema está saliendo.";
    if (cinta) { cinta.firstChild.textContent = texto; return; }
    cinta = el("div", { clase: "cinta-fija", role: "alert" }, [el("span", { texto: texto })]);
    const app = document.getElementById("app");
    if (app && app.firstChild) app.insertBefore(cinta, app.firstChild);
  }

  const config = {
    portal: "automatizacion",
    apartados: [
      { id: "tablero", nombre: "Tablero", icono: "fa-gauge-high", pintar: pintarTablero },
      { id: "tareas", nombre: "Tareas", icono: "fa-list-check", pintar: pintarTareas,
        contador: function () {
          return B().estado().tareas.filter(function (t) { return !t.activa || t.ultimoResultado === "FALLIDO"; }).length;
        },
        contadorTexto: function (n) { return n === 1 ? "tarea apagada o fallando" : "tareas apagadas o fallando"; } },
      { id: "reglas", nombre: "Reglas", icono: "fa-code-branch", pintar: pintarReglas },
      { id: "plantillas", nombre: "Plantillas", icono: "fa-file-lines", pintar: pintarPlantillas },
      { id: "cola", nombre: "Cola", icono: "fa-paper-plane", pintar: pintarCola,
        contador: function () {
          return B().cola().filter(function (x) { return x.estado === "CUARENTENA" || x.estado === "FALLIDO"; }).length;
        },
        contadorTexto: function (n) { return n === 1 ? "envío trabado" : "envíos trabados"; } },
      { id: "ensayo", nombre: "Ensayo", icono: "fa-vial", pintar: pintarEnsayo },
      { id: "bitacora", nombre: "Bitácora", icono: "fa-clock-rotate-left", pintar: pintarBitacora },
      { id: "identidad", nombre: "Identidad", icono: "fa-id-badge", pintar: pintarIdentidad }
    ]
  };
  config.apartados.forEach(function (ap) {
    const original = ap.pintar;
    ap.pintar = function (c, u, nav) { revisarCinta(); original(c, u, nav); };
  });
  UI.iniciarPortal(config);

  if (yo) {
    revisarCinta();
    /* Pausarlo y quedarse mirando otra pestaña no puede esconder la cinta:
       se revisa sola cada minuto. */
    setInterval(revisarCinta, 60000);
    window.addEventListener("utplabs:avisos", revisarCinta);
  }

})();
