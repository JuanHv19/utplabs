/* asistencia.labs.example.org · Lista del aula que supervisa el encargado
   No tiene login: se entra desde supervisor con un código de un solo uso
   de 60 segundos. Es una sola pantalla, así que no lleva pestañas.

   Bloque 7: la lista con sus casillas, Guardar y Cancelar, el inicio de la
   sala —que exige al anfitrión marcado— y la tolerancia de 10 minutos, que
   cancela la reserva por inasistencia si el anfitrión no llegó. */

(function () {
  "use strict";

  const el = UI.el;

  /* Cómo nombra el encargado cada estado (tabla de Stack y modelo de datos). */
  const VISTA = {
    APROBADA:  { codigo: "APROBADA",   texto: "Aprobado" },
    EN_CURSO:  { codigo: "OCUPADO",    texto: "Ocupado" },
    CUMPLIDA:  { codigo: "DESOCUPADO", texto: "Desocupado" },
    CANCELADA: { codigo: "DESOCUPADO", texto: "Desocupado" }
  };

  function esHoy(f) { return new Date(f).toDateString() === new Date().toDateString(); }
  function ms(f) { return new Date(f).getTime(); }
  function porInasistencia(r) { return r.estado === "CANCELADA" && r.cancelacion && r.cancelacion.origen === "INASISTENCIA"; }

  /* Qué reserva va en la lista: la que corre ahora; si no, la que se acaba
     de cancelar por inasistencia, para explicar qué pasó; si no, la
     siguiente de hoy. */
  function reservaDeLaLista(u) {
    const ahora = Date.now();
    const hoy = UI.reservas()
      .filter(function (r) { return r.encargadoId === u.id && esHoy(r.inicio); })
      .sort(function (a, b) { return ms(a.inicio) - ms(b.inicio); });
    function enHora(r) { return ms(r.inicio) <= ahora && ms(r.fin) > ahora; }
    return hoy.find(function (r) { return enHora(r) && (r.estado === "APROBADA" || r.estado === "EN_CURSO"); })
      || hoy.find(function (r) { return enHora(r) && porInasistencia(r); })
      || hoy.find(function (r) { return r.estado === "APROBADA" && ms(r.inicio) > ahora; })
      || null;
  }

  /* La fase de la reserva, contra la hora real. */
  function faseDe(r, ahora) {
    if (r.estado === "CANCELADA") return "CANCELADA";
    /* CUMPLIDA antes que INICIADA: una reserva cerrada también trae
       `iniciada`, y sin esta línea caía en «INICIADA» y la pantalla decía que
       la sala estaba abierta y que se podía seguir marcando gente. */
    if (r.estado === "CUMPLIDA") return "CERRADA";
    if (r.iniciada || r.estado === "EN_CURSO") return "INICIADA";
    if (ahora < ms(r.inicio)) return "ANTES";
    if (ahora < UI.finDeTolerancia(r)) return "TOLERANCIA";
    return UI.anfitrionMarcado(r) ? "SIN_INICIAR" : "VENCIDA";
  }

  function pintarLista(c, u) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Pasar lista" }));

    let r = reservaDeLaLista(u);
    if (!r) {
      c.appendChild(UI.vacio("No tienes un aula que supervisar ahora",
        "No te quedan reservas hoy.",
        el("a", { clase: "btn btn-contorno", href: "../supervisor/index.html", texto: "Volver al portal del encargado" })));
      return;
    }

    /* El servidor cancela solo, cada minuto, aunque nadie tenga esta
       pantalla abierta. Si se abre con la tolerancia ya vencida, la
       cancelación se aplica al entrar. */
    if (UI.toleranciaVencida(r)) r = UI.cancelarPorInasistencia(r);

    const lab = UI.laboratorio(r.laboratorioId);
    const tipo = UI.tipoDe(lab);
    const anfitrion = UI.usuario(r.anfitrionId);
    const borrador = Object.assign({}, r.asistencia || {});


    const cajaCabeza = el("div", { clase: "panel mb-4" });
    const cajaTiempo = el("div", { clase: "mb-4" });
    const cajaTabla = el("div", { clase: "mb-4" });
    const cajaPie = el("div", { clase: "panel" });
    const anuncio = el("p", { clase: "sr-solo", role: "status", "aria-live": "polite" });
    [cajaCabeza, cajaTiempo, cajaTabla, cajaPie, anuncio].forEach(function (n) { c.appendChild(n); });

    let fase = null;

    function actual() { return UI.reserva(r.id); }
    function cambiado(id) { return (borrador[id] === true) !== (!!r.asistencia && r.asistencia[id] === true); }
    function hayCambios() { return r.integrantes.some(cambiado); }
    /* La lista se toca mientras la reserva está aprobada o en curso, y nada
       más. Antes esto era `fase === "CANCELADA"`, y como `faseDe()` manda toda
       reserva ya iniciada a «INICIADA», una CUMPLIDA seguía siendo editable:
       cerrando la sala desde el Panel con esta pantalla abierta se podía
       reescribir quién estuvo, que es de lo que depende a quién se le cobra un
       daño. Lo decide `UI.asistenciaEditable()`, la misma que comprueban las
       operaciones. */
    function soloLectura() { return !UI.asistenciaEditable(r); }

    /* ---------- Cabecera: aula, hora y anfitrión ---------- */
    function pintarCabeza() {
      const v = VISTA[r.estado];
      UI.poner(cajaCabeza, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", {}, [
            el("div", { clase: "cifra", texto: lab.aula }),
            el("p", { clase: "sutil mt-1", texto: tipo.nombre + " · " + lab.nombre + " · " + UI.sede(lab.sedeId).nombre })
          ]),
          v ? UI.estado(v.codigo, v.texto) : UI.estado(r.estado)
        ]),
        el("div", { clase: "fila mt-2" }, [
          el("strong", { clase: "fuerte", texto: "Hoy, " + UI.hh(r.inicio) + " a " + UI.hh(r.fin) }),
          el("code", { clase: "codigo", texto: r.codigo }),
          el("span", { clase: "sutil", texto: "Anfitrión: " + UI.nombre(r.anfitrionId) + " · " + (anfitrion ? anfitrion.codigo : "—") })
        ])
      ]);
    }

    /* ---------- El tiempo: antes, tolerancia, iniciada o cancelada ---------- */
    let reloj = null;       // el nodo del contador, si hay uno a la vista
    let ultimoMinuto = null;

    function pintarTiempo() {
      reloj = null;
      const ahora = Date.now();

      if (fase === "CANCELADA") {
        const c2 = r.cancelacion || {};
        UI.poner(cajaTiempo, el("div", { clase: "aviso aviso-alto", role: "alert" }, [
          UI.icono("fa-user-clock"),
          el("div", {}, [
            el("strong", { clase: "fuerte", texto: porInasistencia(r) ? "Reserva cancelada por inasistencia" : "Reserva cancelada" }),
            el("p", { clase: "mt-1", texto: porInasistencia(r)
              ? "La tolerancia venció a las " + UI.hh(new Date(UI.finDeTolerancia(r))) + " y el anfitrión, " + UI.nombre(r.anfitrionId) +
                ", no estaba marcado presente. La reserva se canceló sola: al grupo se le avisó por notificación y al coordinador por el chat. La lista quedó de solo lectura."
              : (c2.motivo || "La reserva se canceló.") + " La lista quedó de solo lectura." })
          ])
        ]));
        return;
      }

      if (fase === "CERRADA") {
        UI.poner(cajaTiempo, el("div", { clase: "aviso" }, [
          UI.icono("fa-door-closed"),
          el("div", {}, [
            el("strong", { clase: "fuerte", texto: "Sala cerrada" }),
            el("p", { clase: "mt-1", texto: "Lista cerrada" + (r.finalizadaEn ? " a las " + UI.hh(r.finalizadaEn) : "") + "." })
          ])
        ]));
        return;
      }

      if (fase === "INICIADA") {
        UI.poner(cajaTiempo, el("div", { clase: "aviso aviso-ok" }, [
          UI.icono("fa-door-open"),
          el("span", { texto: "Sala iniciada" + (r.iniciadaEn ? " a las " + UI.hh(r.iniciadaEn) : "") + "." })
        ]));
        return;
      }

      if (fase === "SIN_INICIAR") {
        UI.poner(cajaTiempo, el("div", { clase: "aviso aviso-espera", role: "alert" }, [
          UI.icono("fa-triangle-exclamation"),
          el("span", { texto: "Falta iniciar la sala." })
        ]));
        return;
      }

      reloj = el("span", { texto: "" });
      const esAntes = fase === "ANTES";
      UI.poner(cajaTiempo, el("div", { clase: "panel" }, [
        el("span", { clase: "antetitulo", texto: esAntes ? "Por empezar" : "Tolerancia de 10 minutos" }),
        el("div", { clase: "fila mt-3", estilo: "align-items:center" }, [
          el("span", { clase: "contador contador-grande", role: "timer", "aria-label": esAntes ? "Tiempo para que empiece el bloque" : "Tiempo de tolerancia que queda" },
            [UI.icono(esAntes ? "fa-clock" : "fa-stopwatch"), reloj]),
          el("p", { clase: "crece", texto: esAntes
            ? "para que empiece el bloque, a las " + UI.hh(r.inicio) + ". Puedes ir marcando a los que llegan."
            : "para que llegue el anfitrión, " + UI.nombre(r.anfitrionId) + "." })
        ]),
        esAntes ? null : el("p", { clase: "sutil mt-3", texto: "Tolerancia hasta las " + UI.hh(new Date(UI.finDeTolerancia(r))) + "." }),
        el("p", { clase: "mini mt-2", texto: "Sin anfitrión, se cancela." })
      ]));
      tic(ahora);
    }

    /* ---------- La lista ---------- */
    function estadoGuardado(id) {
      const g = r.asistencia ? r.asistencia[id] : undefined;
      if (g === true) return UI.estado("DISPONIBLE", "Presente");
      if (g === false) return UI.estado("NO_DISPONIBLE", "Ausente");
      return UI.estado("PENDIENTE", "Sin marcar");
    }

    function pintarTabla() {
      const filas = r.integrantes.map(function (id) {
        const p = UI.usuario(id);
        const esAnfitrion = id === r.anfitrionId;
        const bloqueada = soloLectura() || (fase === "INICIADA" && esAnfitrion);
        const casilla = el("input", { type: "checkbox", id: "asis" + id, checked: borrador[id] === true, disabled: bloqueada,
          "aria-describedby": bloqueada && !soloLectura() ? "anfitrionBloqueado" : null });
        const celdaEstado = el("td", { "data-etiqueta": "Guardado" });
        const fila = el("tr", {}, [
          el("td", { "data-etiqueta": "Código" }, [el("code", { clase: "codigo", texto: p ? p.codigo : "—" })]),
          el("td", { "data-etiqueta": "Integrante" }, [
            el("span", { clase: "fila-apretada" }, [
              el("strong", { clase: "fuerte", texto: UI.nombre(id) }),
              esAnfitrion ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Anfitrión" }) : null
            ])
          ]),
          el("td", { "data-etiqueta": "Asistencia" }, [
            el("label", { clase: "check", for: casilla.id }, [
              casilla,
              el("span", {}, ["Presente", el("span", { clase: "sr-solo", texto: ": " + UI.nombre(id) + (esAnfitrion ? ", anfitrión" : "") })])
            ])
          ]),
          celdaEstado
        ]);

        function refrescarFila() {
          const dif = !soloLectura() && cambiado(id);
          fila.classList.toggle("fila-marcada", dif);
          UI.poner(celdaEstado, el("span", { clase: "fila-apretada" }, [
            estadoGuardado(id),
            dif ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Sin guardar" }) : null
          ]));
        }

        casilla.addEventListener("change", function () {
          borrador[id] = casilla.checked;
          refrescarFila();
          pintarPie();
        });
        refrescarFila();
        return fila;
      });

      UI.poner(cajaTabla, [
        el("div", { clase: "tabla-caja" }, [
          el("table", { clase: "tabla tabla-apilable" }, [
            el("caption", { clase: "sr-solo", texto: "Asistencia de " + r.codigo + ", aula " + lab.aula }),
            el("thead", {}, [el("tr", {}, ["Código", "Integrante", "Asistencia", "Guardado"].map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
            el("tbody", {}, filas)
          ])
        ]),
        fase === "INICIADA"
          ? el("p", { clase: "mini mt-2", id: "anfitrionBloqueado", texto: "El anfitrión quedó fijo." })
          : null
      ]);
    }

    /* ---------- Pie: resumen, Guardar, Cancelar e iniciar la sala ---------- */
    function pintarPie() {
      if (soloLectura()) {
        UI.poner(cajaPie, el("div", { clase: "entre" }, [
          el("span", { clase: "sutil", texto: resumen(r.asistencia || {}) }),
          el("a", { clase: "btn btn-contorno", href: "../supervisor/index.html", texto: "Volver al portal del encargado" })
        ]));
        return;
      }

      const cambios = hayCambios();
      const ahora = Date.now();
      const anfitrionEnBorrador = borrador[r.anfitrionId] === true;
      const puedeIniciar = fase !== "INICIADA";

      let razon = null, codigoRazon = null;
      if (puedeIniciar && ahora < ms(r.inicio)) {
        razon = "La sala se inicia desde las " + UI.hh(r.inicio) + ", cuando empieza el bloque.";
      } else if (puedeIniciar && !anfitrionEnBorrador) {
        codigoRazon = "ANFITRION_AUSENTE";
        razon = UI.textoError({ error: "ANFITRION_AUSENTE",
          mensaje: "No se puede iniciar la sala: falta marcar al anfitrión, " + UI.nombre(r.anfitrionId) + "." });
      }

      const avisoSinGuardar = fase === "TOLERANCIA" && anfitrionEnBorrador && !UI.anfitrionMarcado(r)
        ? el("div", { clase: "aviso aviso-espera mt-3" }, [UI.icono("fa-floppy-disk"),
            el("span", { texto: "Sin guardar, se cancela." })])
        : null;

      UI.poner(cajaPie, [
        el("div", { clase: "entre" }, [
          el("div", {}, [
            el("strong", { clase: "fuerte", texto: resumen(borrador) }),
            el("p", { clase: "mini", texto: cambios ? "Hay cambios sin guardar." : "La lista está guardada." })
          ]),
          el("div", { clase: "fila-apretada" }, [
            el("button", { clase: "btn btn-linea", type: "button", texto: "Cancelar cambios", disabled: !cambios,
              title: "Deshace lo marcado desde el último guardado", onclick: cancelarCambios }),
            el("button", { clase: "btn btn-contorno", type: "button", texto: "Guardar", disabled: !cambios, onclick: guardar })
          ])
        ]),
        avisoSinGuardar,
        puedeIniciar
          ? el("div", { clase: "mt-4", estilo: "border-top:var(--capilar) solid var(--linea);padding-top:var(--e4)" }, [
              el("button", { clase: "btn btn-primario btn-grande", type: "button", disabled: !!razon,
                "aria-describedby": "razonIniciar", onclick: iniciar },
                [UI.icono("fa-door-open"), document.createTextNode(" Iniciar la sala")]),
              /* El botón apagado no alcanza: la razón va escrita al lado. */
              el("p", { clase: razon ? (codigoRazon ? "campo-error mt-2" : "sutil mt-2") : "sutil mt-2", id: "razonIniciar", role: "status",
                texto: razon || "Listo para iniciar." })
            ])
          : null
      ]);
    }

    function resumen(asistencia) {
      const n = r.integrantes.filter(function (id) { return asistencia[id] === true; }).length;
      return n + " de " + r.integrantes.length + (r.integrantes.length === 1 ? " presente" : " presentes") +
        " · anfitrión " + (asistencia[r.anfitrionId] === true ? "marcado" : "sin marcar");
    }

    /* Si la reserva cambió de estado en otra pestaña —se cerró la sala, se
       canceló—, esta pantalla se entera al pulsar: se repinta con lo que hay y
       dice por qué ya no se puede. */
    function avisarYRepintar(res) {
      UI.tostada(UI.textoError(res), "mal");
      r = actual() || r;
      evaluar(true);
    }

    function guardar() {
      const res = UI.guardarAsistencia(r.id, borrador, u);
      if (!res.ok) { avisarYRepintar(res); return; }
      r = res.reserva;
      UI.tostada("Lista guardada: " + resumen(r.asistencia) + ".", "ok");
      evaluar(true);
    }

    function cancelarCambios() {
      Object.keys(borrador).forEach(function (k) { delete borrador[k]; });
      Object.assign(borrador, r.asistencia || {});
      pintarTabla();
      pintarPie();
      UI.tostada("Marcas deshechas.");
    }

    function iniciar() {
      const res = UI.iniciarSala(r.id, borrador, u);
      if (!res.ok) { avisarYRepintar(res); return; }
      r = res.reserva;
      UI.tostada("Sala iniciada. " + resumen(r.asistencia) + ".", "ok");
      evaluar(true);
    }

    /* ---------- El reloj ---------- */
    function evaluar(forzar) {
      r = actual() || r;
      const ahora = Date.now();
      if (UI.toleranciaVencida(r, ahora)) {
        r = UI.cancelarPorInasistencia(r);
        UI.tostada("Cancelada por inasistencia.", "mal");
      }
      const nueva = faseDe(r, ahora);
      if (forzar || nueva !== fase) {
        fase = nueva;
        pintarCabeza();
        pintarTiempo();
        pintarTabla();
        pintarPie();
      }
    }

    function tic(ahora) {
      if (!reloj) return;
      const objetivo = fase === "ANTES" ? ms(r.inicio) : UI.finDeTolerancia(r);
      const resta = Math.max(0, Math.round((objetivo - ahora) / 1000));
      reloj.textContent = UI.reloj(resta);
      reloj.parentNode.classList.toggle("contador-urgente", fase === "TOLERANCIA" && resta < 60);
      /* Para quien no ve la pantalla: un aviso por minuto, no uno por segundo. */
      const minuto = Math.ceil(resta / 60);
      if (fase === "TOLERANCIA" && minuto !== ultimoMinuto && resta > 0) {
        ultimoMinuto = minuto;
        anuncio.textContent = minuto === 1 ? "Queda menos de un minuto de tolerancia." : "Quedan " + minuto + " minutos de tolerancia.";
      }
    }

    evaluar(true);
    const id = setInterval(function () {
      if (!document.body.contains(cajaTiempo)) { clearInterval(id); return; }
      evaluar(false);
      tic(Date.now());
    }, 1000);
  }

  UI.iniciarPortal({
    portal: "asistencia",
    acciones: [
      el("a", { clase: "btn btn-linea btn-chico", href: "../supervisor/index.html" },
        [UI.icono("fa-arrow-left"), el("span", { clase: "accion-texto", texto: " Portal del encargado" })])
    ],
    apartados: [
      { id: "lista", nombre: "Lista del aula", icono: "fa-list-check", pintar: pintarLista }
    ]
  });
})();
