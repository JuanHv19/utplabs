/* supervisor.labs.example.org · Portal del encargado de laboratorio
   El encargado siempre está dentro del aula y supervisa una a la vez.
   El chat va como burbuja flotante en todas las páginas del portal.

   Bloque 5: Inicio, Panel y la cancelación con motivo y comentario.
   Bloque 6: Inventario, Almacén y el chat flotante.

   No hay apartado de Mensajes: el chat del encargado es la burbuja, en
   todas las páginas, porque está dentro del aula y no se sienta a leer una
   bandeja. La vista completa tipo Messenger es de coordinación, SAE y
   administración. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };
  const MINUTO = 60000;

  /* =======================================================================
     Lo que ve el encargado de cada reserva
     ======================================================================= */

  /* Cómo nombra el encargado cada estado. La tabla está en
     `Stack y modelo de datos.md`: las en espera y las rechazadas no las ve. */
  const VISTA = {
    APROBADA:  { codigo: "APROBADA",   texto: "Aprobado" },
    EN_CURSO:  { codigo: "OCUPADO",    texto: "Ocupado" },
    CUMPLIDA:  { codigo: "DESOCUPADO", texto: "Desocupado" },
    CANCELADA: { codigo: "DESOCUPADO", texto: "Desocupado" }
  };

  function estadoEncargado(r) {
    const v = VISTA[r.estado];
    return v ? UI.estado(v.codigo, v.texto) : UI.estado(r.estado);
  }

  function asignadas(u) {
    return UI.reservas()
      .filter(function (r) { return r.encargadoId === u.id && VISTA[r.estado]; })
      .sort(function (a, b) { return new Date(a.inicio) - new Date(b.inicio); });
  }

  function esHoy(fecha) { return new Date(fecha).toDateString() === new Date().toDateString(); }
  function vigente(r) { return r.estado === "APROBADA" || r.estado === "EN_CURSO"; }

  /* El aula de ahora o la siguiente. Una sala en curso cuyo bloque ya
     terminó también cuenta como "ahora": quedó abierta y hay que cerrarla. */
  function actualOSiguiente(u) {
    const ahora = Date.now();
    const vivas = asignadas(u).filter(vigente);
    const enHora = vivas.find(function (r) {
      return new Date(r.inicio).getTime() <= ahora && new Date(r.fin).getTime() > ahora;
    });
    if (enHora) return { reserva: enHora, cuando: "AHORA" };
    const sinCerrar = vivas.find(function (r) {
      return r.estado === "EN_CURSO" && new Date(r.fin).getTime() <= ahora && esHoy(r.inicio);
    });
    if (sinCerrar) return { reserva: sinCerrar, cuando: "SIN_CERRAR" };
    const siguiente = vivas.find(function (r) { return new Date(r.inicio).getTime() > ahora; });
    return siguiente ? { reserva: siguiente, cuando: "SIGUIENTE" } : null;
  }

  /* En qué tramo está el bloque, contra la hora real. Los tramos los fija
     el tipo de laboratorio: apertura, uso del grupo y supervisión final. */
  function tramoDe(r, ahora) {
    const tipo = UI.tipoDe(UI.laboratorio(r.laboratorioId));
    const ini = new Date(r.inicio).getTime(), fin = new Date(r.fin).getTime();
    const finApertura = ini + tipo.apertura * MINUTO;
    const iniSupervision = fin - tipo.cierre * MINUTO;
    if (ahora < ini) return { clave: "ANTES", resta: ini - ahora };
    if (ahora < finApertura) return { clave: "APERTURA", resta: finApertura - ahora };
    if (ahora < iniSupervision) return { clave: "USO", resta: iniSupervision - ahora };
    if (ahora < fin) return { clave: "SUPERVISION", resta: fin - ahora };
    return { clave: "DESPUES", resta: 0 };
  }

  function minutosTexto(ms) { return UI.duracion(Math.max(1, Math.ceil(ms / MINUTO))); }

  function textoTramo(t) {
    return {
      ANTES: "Por empezar: faltan " + minutosTexto(t.resta),
      APERTURA: "Apertura y asistencia: quedan " + minutosTexto(t.resta) + " para pasar lista",
      USO: "Uso del grupo: quedan " + minutosTexto(t.resta),
      SUPERVISION: "Supervisión final: quedan " + minutosTexto(t.resta) + " para revisar los materiales",
      DESPUES: "El bloque terminó y la sala sigue abierta"
    }[t.clave];
  }

  function tramosVivos(r, t) {
    const tipo = UI.tipoDe(UI.laboratorio(r.laboratorioId));
    const minutos = Math.round((new Date(r.fin) - new Date(r.inicio)) / MINUTO);
    const uso = minutos - tipo.apertura - tipo.cierre;

    function tramo(clave, nombre, dur, extra) {
      const ahora = t && t.clave === clave;
      return el("div", { clase: "tramo" + (extra || "") + (ahora ? " tramo-actual" : "") }, [
        ahora ? el("em", { clase: "tramo-ahora", texto: "Ahora" }) : null,
        nombre,
        el("span", { texto: ahora ? "quedan " + minutosTexto(t.resta) : UI.duracion(dur) })
      ]);
    }
    return el("div", { clase: "tramos" }, [
      tramo("APERTURA", "Apertura", tipo.apertura),
      tramo("USO", "Uso del grupo", uso, " tramo-uso"),
      tramo("SUPERVISION", "Supervisión", tipo.cierre)
    ]);
  }

  /* El SSO a asistencia se arma al hacer clic: el código dura 60 segundos,
     así que generarlo al cargar la página lo dejaba vencido. */
  function irAAsistencia(u) {
    UI.abrirPorSso("asistencia", "supervisor", u);
    location.href = "../asistencia/index.html";
  }

  /* =======================================================================
     El detalle de una reserva
     ======================================================================= */
  function avisoCancelacion(r) {
    const c = r.cancelacion;
    if (!c) return null;
    if (UI.cancelacionPendiente(r)) {
      return el("div", { clase: "aviso aviso-espera mt-3" }, [UI.icono("fa-hourglass-half"),
        el("span", { texto: "En revisión: " + c.motivo + "." })]);
    }
    if (c.origen === "ENCARGADO" && c.revision === "REVERTIDA") {
      return el("div", { clase: "aviso mt-3" }, [UI.icono("fa-rotate-left"),
        el("span", { texto: "Coordinación la revirtió." })]);
    }
    if (r.estado === "CANCELADA") {
      return el("div", { clase: "aviso aviso-alto mt-3" }, [UI.icono("fa-ban"),
        el("span", { texto: "Cancelada: " + c.motivo + (c.comentario ? " — " + c.comentario : "") })]);
    }
    return null;
  }

  /* =======================================================================
     Los elementos que pidió el grupo
     -----------------------------------------------------------------------
     El grupo no toma lo que quiere del aula: al reservar eligió qué va a
     usar y cuántos, y el encargado entrega eso y lo recibe al final, uno
     por uno. Lo que vuelve dañado o roto queda a nombre de un integrante,
     le llega a coordinación y, si el encargado lo decide, le abre al
     alumno un hilo para que cuente qué pasó.

     `control` dice si se puede tocar: solo en la reserva que supervisa
     ahora, o en la siguiente si empieza en menos de media hora. Las demás
     se ven de solo lectura, para saber qué preparar.
     ======================================================================= */
  function bloqueElementos(r, u, repintar, control) {
    const lab = UI.laboratorio(r.laboratorioId);
    const lineas = UI.elementosDe(r);
    const vigenteYa = control && vigente(r) && !UI.cancelacionPendiente(r);

    if (!lineas.length) {
      return el("div", {}, [
        el("span", { clase: "etiqueta-campo", texto: "Elementos que pidió el grupo" }),
        el("p", { clase: "mini mt-2", texto: UI.prestaElementos(lab)
          ? "El grupo no pidió elementos."
          : "En " + UI.tipoDe(lab).nombre + " no se prestan elementos: el grupo trabaja en los puestos y los programas del aula." })
      ]);
    }

    const recibidos = lineas.filter(function (l) { return ["DEVUELTO", "DANADO_PARCIAL", "ROTO"].indexOf(l.estado) !== -1; }).length;
    const porEntregar = lineas.some(function (l) { return l.estado === "PEDIDO"; });
    const porRecibir = lineas.some(function (l) { return l.estado === "ENTREGADO"; });

    return el("div", {}, [
      el("div", { clase: "entre" }, [
        el("span", { clase: "etiqueta-campo", texto: "Elementos que pidió el grupo" }),
        el("span", { clase: "mini", texto: recibidos + " de " + lineas.length + " recibidos" })
      ]),
      el("ul", { clase: "lista-filas mt-2" }, lineas.map(function (l, i) {
        const danado = l.estado === "ROTO" || l.estado === "DANADO_PARCIAL";
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: UI.textoLinea(l) }),
            danado
              ? el("div", { clase: "mini", texto: (l.afectados || 1) + (l.estado === "ROTO" ? " roto" : " dañado") + " · a nombre de " +
                  UI.nombre(l.responsableId) + (l.hiloId ? " · hilo abierto con el alumno" : " · sin avisar al alumno") })
              : null
          ]),
          el("span", { clase: "fila-apretada" }, [
            UI.estado(l.estado),
            vigenteYa && l.estado === "ENTREGADO"
              ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Recibir",
                  onclick: function () { recibir(r, i, u, repintar); } })
              : null
          ])
        ]);
      })),
      vigenteYa && (porEntregar || porRecibir)
        ? el("div", { clase: "fila mt-3" }, [
            porEntregar
              ? el("button", { clase: "btn btn-primario btn-chico", type: "button", onclick: function () {
                  const res = UI.entregarElementos(r, u);
                  if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                  UI.tostada("Entrega registrada.", "ok");
                  repintar();
                } }, [UI.icono("fa-hand-holding"), document.createTextNode(" Registrar la entrega")])
              : null,
            porRecibir
              ? el("button", { clase: "btn btn-linea btn-chico", type: "button", onclick: function () {
                  const res = UI.recibirTodoBien(r, u);
                  if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                  UI.tostada("Todo volvió en buen estado.", "ok");
                  repintar();
                } }, [UI.icono("fa-check-double"), document.createTextNode(" Todo volvió bien")])
              : null
          ])
        : null,
      !control && porEntregar
        ? el("p", { clase: "mini mt-2", texto: "Tenlos listos a las " + UI.hh(r.inicio) + "." })
        : null
    ]);
  }

  /* Recibir un elemento: cómo volvió y, si volvió mal, cuántos, a nombre
     de quién y qué pasó. Las fotos y el comentario son el primer mensaje
     del encargado en el hilo con el alumno. */
  function recibir(r, indice, u, repintar) {
    const linea = UI.elementosDe(r)[indice];
    const grupo = "rcEstado" + r.id + "_" + indice;
    function radio(valor, texto, marcado) {
      const i = el("input", { type: "radio", name: grupo, value: valor, checked: !!marcado });
      i.addEventListener("change", mostrar);
      return el("label", { clase: "radio" }, [i, document.createTextNode(" " + texto)]);
    }
    const opciones = el("fieldset", { clase: "campo" }, [
      el("legend", { clase: "etiqueta-campo", texto: "¿Cómo volvió?" }),
      radio("DEVUELTO", "En buen estado", true),
      radio("DANADO_PARCIAL", "Dañado parcialmente"),
      radio("ROTO", "Roto")
    ]);

    /* Responsable: entre los que estuvieron. Si no se marcó asistencia, todo
       el grupo; por defecto el anfitrión. */
    const presentes = UI.presentesDe(r);
    const candidatos = presentes.length ? presentes : r.integrantes;
    const selResp = el("select", { id: "rcResp" }, candidatos.map(function (id) {
      return el("option", { value: String(id), texto: UI.nombre(id) + (id === r.anfitrionId ? " · anfitrión" : ""),
        selected: id === r.anfitrionId });
    }));
    const cantidad = el("input", { type: "number", id: "rcCant", min: "1", max: String(linea.cantidad), value: "1", estilo: "width:96px" });
    const comentario = el("textarea", { id: "rcComentario", rows: "3", placeholder: "Cuenta qué pasó" });
    const fotos = UI.selectorAdjuntos({ id: "rcFotos", usados: 0, donde: "el hilo", boton: "Agregar fotos" });
    const avisarCaja = el("input", { type: "checkbox", id: "rcAvisar", checked: true });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    const detalleDano = el("div", { hidden: true }, [
      linea.cantidad > 1
        ? UI.campo(cantidad, { etiqueta: "Cuántos volvieron mal", ayuda: "De " + linea.cantidad + " que se entregaron." })
        : null,
      UI.campo(selResp, { etiqueta: "Responsable", ayuda: presentes.length
        ? "Solo aparecen los que figuran presentes en la asistencia."
        : "No hay asistencia marcada, así que aparece todo el grupo." }),
      UI.campo(comentario, { etiqueta: "Qué pasó", ayuda: "Obligatorio." }),
      el("span", { clase: "etiqueta-campo", texto: "Fotos" }),
      el("div", { clase: "pila mt-2 mb-3", estilo: "gap:var(--e2)" }, [fotos.previa, fotos.control, fotos.error]),
      el("label", { clase: "check", for: "rcAvisar" }, [avisarCaja,
        document.createTextNode(" Avisar al alumno ahora: le abre un hilo contigo y le llega una notificación")]),
      el("p", { clase: "mini mt-1", texto: "Coordinación puede avisar." })
    ]);

    function elegido() { return opciones.querySelector("input:checked").value; }
    function mostrar() { detalleDano.hidden = elegido() === "DEVUELTO"; error.hidden = true; }

    UI.modal({
      ancho: true,
      antetitulo: "Recibir · " + r.codigo,
      titulo: UI.textoLinea(linea),
      bajada: "Revísalo antes de guardar.",
      cuerpo: [opciones, detalleDano, error],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Guardar", clase: "btn-primario", onclick: function () {
            error.hidden = true;
            const estado = elegido();
            const res = UI.recibirElemento(r, indice, {
              estado: estado,
              afectados: linea.cantidad > 1 ? Number(cantidad.value) : 1,
              responsableId: Number(selResp.value),
              comentario: comentario.value,
              avisarAlumno: avisarCaja.checked,
              fotos: fotos.obtener()
            }, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return false; }
            if (estado === "DEVUELTO") UI.tostada(UI.textoLinea(linea) + " recibido en buen estado.", "ok");
            else if (res.hilo) UI.tostada("Registrado. Hilo con " + UI.nombre(Number(selResp.value)) + ".", "ok");
            else if (res.aviso) UI.tostada("Registrado sin hilo: " + UI.textoError(res.aviso), "mal");
            else UI.tostada("Registrado sin avisar.", "ok");
            repintar();
          } }
      ]
    });
  }

  function detalleReserva(r, u, repintar, control) {
    const lab = UI.laboratorio(r.laboratorioId);
    const materiales = D().materiales.filter(function (m) { return m.laboratorioId === lab.id; });
    const boletas = UI.comprasDe(r.id);
    const porRetirar = boletas.filter(function (b) { return !b.retirada; });
    const hayAsistencia = r.asistencia && Object.keys(r.asistencia).length;

    /* Qué traer del almacén: lo comprado que todavía no se retiró. */
    const traer = {};
    porRetirar.forEach(function (b) {
      b.detalle.forEach(function (d) { traer[d.productoId] = (traer[d.productoId] || 0) + d.cantidad; });
    });
    const listaTraer = Object.keys(traer);

    return el("div", {}, [
      el("div", { clase: "rejilla rejilla-2 mt-4" }, [
        /* Integrantes */
        el("div", {}, [
          el("span", { clase: "etiqueta-campo", texto: "Integrantes · " + r.integrantes.length }),
          el("ul", { clase: "lista-filas mt-2" }, r.integrantes.map(function (id) {
            const p = UI.usuario(id);
            const marca = r.asistencia ? r.asistencia[id] : undefined;
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: UI.nombre(id) }),
                el("div", { clase: "mini" }, [el("code", { clase: "codigo", texto: p ? p.codigo : "—" })])
              ]),
              el("span", { clase: "fila-apretada" }, [
                id === r.anfitrionId ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Anfitrión" }) : null,
                hayAsistencia
                  ? (marca === true ? UI.estado("DISPONIBLE", "Presente")
                    : UI.estado("NO_DISPONIBLE", "Ausente"))
                  : null
              ])
            ]);
          }))
        ]),

        /* Qué entregar y qué traer. La lista sale de lo que pidió el grupo al
           reservar; los materiales con etiqueta del aula se siguen revisando
           uno por uno en Inventario. */
        el("div", {}, [
          bloqueElementos(r, u, repintar, control),
          materiales.length
            ? el("p", { clase: "mini mt-2", texto: materiales.length + (materiales.length === 1 ? " material con etiqueta." : " materiales con etiqueta.") })
            : null,

          el("div", { clase: "mt-4" }, [
            el("span", { clase: "etiqueta-campo", texto: "Compras del grupo" }),
            boletas.length
              ? el("div", {}, boletas.map(function (b) {
                  return el("div", { clase: "mt-2" }, [
                    el("div", { clase: "entre" }, [
                      el("code", { clase: "codigo", texto: b.boleta }),
                      b.retirada ? UI.estado("RESUELTO", "Ya retirada") : UI.estado("PENDIENTE", "Por retirar del almacén")
                    ]),
                    el("ul", { clase: "lista-filas" }, b.detalle.map(function (d) {
                      const p = UI.producto(d.productoId);
                      return el("li", {}, [
                        el("span", { clase: "crece", texto: p ? p.nombre : "Producto" }),
                        el("span", { clase: "mono", texto: "× " + d.cantidad })
                      ]);
                    }))
                  ]);
                }))
              : el("p", { clase: "mini mt-2", texto: "El grupo no compró nada." })
          ])
        ])
      ]),

      listaTraer.length
        ? el("div", { clase: "aviso mt-4" }, [UI.icono("fa-boxes-stacked"),
            el("span", { texto: "Traer del almacén: " + listaTraer.map(function (id) { return UI.producto(id).nombre + " × " + traer[id]; }).join(", ") + "." })])
        : null,

      avisoCancelacion(r),

      vigente(r) && !UI.cancelacionPendiente(r)
        ? el("div", { clase: "fila mt-4" }, [
            /* Cerrar la sala es el último paso de la supervisión final, y
               hasta ahora no existía: la reserva se quedaba en curso para
               siempre. Solo aparece con la sala en curso, y no cierra nada
               si falta recibir algo que el grupo se llevó. */
            r.estado === "EN_CURSO"
              ? el("button", { clase: "btn btn-primario btn-chico", type: "button",
                  onclick: function () { cerrarSala(r, u, repintar); } },
                  [UI.icono("fa-door-closed"), document.createTextNode(" Cerrar la sala")])
              : null,
            el("button", { clase: "btn btn-peligro btn-chico", type: "button",
              onclick: function () { cancelar(r, u, repintar); } },
              [UI.icono("fa-ban"), document.createTextNode(" Cancelar reserva")])
          ])
        : null
    ]);
  }

  /* ---------- Cerrar la sala ----------
     Pasa la reserva a cumplida, que es lo que cierra el expediente: mientras
     siga en curso, el aula figura ocupada y el grupo no tiene la práctica
     dada por hecha. Pide confirmación porque no se deshace. */
  function cerrarSala(r, u, repintar) {
    const lab = UI.laboratorio(r.laboratorioId);
    const pendientes = UI.elementosDe(r).filter(function (l) { return l.estado === "ENTREGADO"; });
    const termino = new Date(r.fin).getTime() <= Date.now();

    UI.modal({
      antetitulo: "Supervisión final · " + r.codigo,
      titulo: "¿Cerrar la sala de " + lab.aula + "?",
      bajada: "No se puede deshacer.",
      cuerpo: [
        el("div", { clase: "aviso mb-3" }, [UI.icono("fa-clock"),
          el("span", { texto: UI.rango(r.inicio, r.fin) + " · " + (termino
            ? "el bloque ya terminó"
            : "el bloque termina a las " + UI.hh(r.fin) + ": si cierras ahora, el grupo se va antes de su hora") })]),
        pendientes.length
          ? el("div", { clase: "aviso aviso-alto" }, [UI.icono("fa-triangle-exclamation"),
              el("span", { texto: "Falta recibir " + pendientes.map(UI.textoLinea).join(", ") + "." })])
          : el("div", { clase: "aviso aviso-ok" }, [UI.icono("fa-circle-check"),
              el("span", { texto: UI.elementosDe(r).length
                ? "Todos los elementos que se llevó el grupo ya están recibidos."
                : "El grupo no pidió elementos, así que no hay nada que recibir." })])
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Cerrar la sala", clase: "btn-primario", onclick: function () {
            const res = UI.cerrarSala(r, u);
            if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return false; }
            UI.tostada(r.codigo + " quedó cumplida. El aula está libre.", "ok");
            repintar();
          } }
      ]
    });
  }

  function cabeceraReserva(r, t) {
    const lab = UI.laboratorio(r.laboratorioId);
    const tipo = UI.tipoDe(lab);
    return el("div", {}, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("div", { clase: "cifra", texto: lab.aula }),
          el("p", { clase: "sutil mt-1", texto: tipo.nombre + " · " + lab.nombre + " · " + UI.sede(lab.sedeId).nombre })
        ]),
        estadoEncargado(r)
      ]),
      el("p", { clase: "fuerte", texto: (esHoy(r.inicio) ? "Hoy" : UI.fechaLarga(r.inicio)) + ", " + UI.hh(r.inicio) + " a " + UI.hh(r.fin) }),
      el("div", { clase: "mt-3" }, [tramosVivos(r, t)]),
      t ? el("p", { clase: "sutil mt-2", role: "status", texto: textoTramo(t) }) : null
    ]);
  }

  /* =======================================================================
     Cancelar una reserva
     -----------------------------------------------------------------------
     Motivo de la lista y comentario, los dos obligatorios. La reserva NO
     queda cancelada: queda con la cancelación pendiente de revisión, que
     es lo que el coordinador confirma o revierte desde su buzón. La
     cancelación le llega a su chat como mensaje automático y el bot la
     anota en su bitácora.
     ======================================================================= */
  function cancelar(r, u, repintar) {
    const C = window.UTPLabsCanales;
    const lab = UI.laboratorio(r.laboratorioId);
    const coordinador = D().usuarios.find(function (x) { return x.rol === "COORDINADOR" && x.activo; });

    const selMotivo = el("select", { id: "cnMotivo" }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(D().motivos.CANCELACION.map(function (m) { return el("option", { value: m, texto: m }); })));
    const comentario = el("textarea", { id: "cnComentario", placeholder: "Explica qué pasó" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Cancelar reserva · " + r.codigo,
      titulo: "¿Por qué se cancela?",
      bajada: "Coordinación la revisará.",
      cuerpo: [
        el("div", { clase: "aviso mb-4" }, [UI.icono("fa-flask"),
          el("span", { texto: lab.aula + " · " + UI.rango(r.inicio, r.fin) + " · anfitrión " + UI.nombre(r.anfitrionId) })]),
        UI.campo(selMotivo, { etiqueta: "Motivo" }),
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Qué pasó y desde cuándo." }),
        error
      ],
      acciones: [
        { texto: "Volver", clase: "btn-linea" },
        { texto: "Enviar la cancelación", clase: "btn-peligro", onclick: function () {
            error.hidden = true;
            if (!selMotivo.value) {
              error.hidden = false; error.textContent = UI.textoError({ error: "MOTIVO_REQUERIDO" });
              selMotivo.focus(); return false;
            }
            if (!comentario.value.trim()) {
              error.hidden = false; error.textContent = UI.textoError({ error: "COMENTARIO_OBLIGATORIO", mensaje: "El comentario es obligatorio: coordinación necesita saber qué pasó." });
              comentario.focus(); return false;
            }
            const actual = UI.reserva(r.id);
            if (!actual || !vigente(actual) || UI.cancelacionPendiente(actual)) {
              error.hidden = false; error.textContent = "La reserva cambió mientras escribías y ya no se puede cancelar desde acá.";
              return false;
            }

            UI.guardarReserva(Object.assign({}, actual, {
              cancelacion: {
                origen: "ENCARGADO", motivo: selMotivo.value, comentario: comentario.value.trim(),
                por: u.id, ts: new Date().toISOString(), revision: null, revisadaPor: null, revisadaEn: null
              }
            }));

            const envio = C.mensajeAutomatico("ENCARGADO_COORDINADOR",
              "Cancelación de " + actual.codigo + " (" + lab.aula + ", " + lab.nombre + ", " + UI.rango(actual.inicio, actual.fin) + "). " +
              "Motivo: " + selMotivo.value + ". Comentario del encargado: " + comentario.value.trim(),
              { tipo: "RESERVA", id: actual.id }, coordinador ? [u.id, coordinador.id] : null);
            if (!envio.ok) UI.tostada(UI.textoError(envio), "mal");
            /* El aviso lo generó él: no le cuenta como sin leer. */
            else UI.marcarHiloVisto(envio.hilo, u.id);

            if (window.UTPLabsBot && coordinador) {
              window.UTPLabsBot.registrarEvento("CANCELACION_ENCARGADO", coordinador.id, actual.id);
            }
            UI.avisar();
            UI.tostada("Cancelación enviada.", "ok");
            repintar();
          } }
      ]
    });
  }

  /* =======================================================================
     Apartado: Inicio
     ======================================================================= */
  function pintarInicio(c, u, nav) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Hola, " + u.nombres + "." }));

    const caja = el("div", {});
    const resumen = el("div", { clase: "mt-5" });
    c.appendChild(caja);
    c.appendChild(resumen);

    function pintar() {
      const foco = actualOSiguiente(u);

      if (!foco) {
        UI.poner(caja, UI.vacio("No tienes aulas asignadas",
          "Aquí verás tus reservas."));
      } else {
        const r = foco.reserva;
        const t = tramoDe(r, Date.now());
        const anfitrion = UI.usuario(r.anfitrionId);
        UI.poner(caja, el("div", { clase: "panel" }, [
          el("span", { clase: "antetitulo", texto: {
            AHORA: "Supervisando ahora", SIN_CERRAR: "Sala sin cerrar", SIGUIENTE: "Tu siguiente aula"
          }[foco.cuando] }),
          el("div", { clase: "mt-3" }, [cabeceraReserva(r, foco.cuando === "SIGUIENTE" && !esHoy(r.inicio) ? null : t)]),
          el("div", { clase: "entre mt-4" }, [
            el("div", { clase: "fila-apretada" }, [
              el("span", { clase: "avatar", texto: UI.iniciales(anfitrion) }),
              el("div", {}, [
                el("div", { clase: "mini", texto: "Anfitrión del grupo" }),
                el("strong", { clase: "fuerte", texto: UI.nombre(r.anfitrionId) + " " }),
                el("code", { clase: "codigo", texto: anfitrion ? anfitrion.codigo : "—" })
              ])
            ]),
            el("span", { clase: "etiqueta etiqueta-contorno", texto: r.integrantes.length + " integrantes · " + r.codigo })
          ]),
          avisoCancelacion(r),
          el("div", { clase: "fila mt-5" }, [
            el("button", { clase: "btn btn-primario btn-grande", type: "button",
              onclick: function () { irAAsistencia(u); } },
              [UI.icono("fa-list-check"), document.createTextNode(" Pasar lista")]),
            /* Con la sala en curso y el bloque terminado, lo que hace falta
               no es pasar lista otra vez: es cerrarla. El botón aparece justo
               en ese momento, que es cuando el encargado está mirando esta
               pantalla preguntándose qué le falta. */
            foco.cuando === "SIN_CERRAR"
              ? el("button", { clase: "btn btn-contorno", type: "button",
                  onclick: function () { cerrarSala(r, u, pintar); } },
                  [UI.icono("fa-door-closed"), document.createTextNode(" Cerrar la sala")])
              : null,
            el("button", { clase: "btn btn-contorno", type: "button", texto: "Ver el detalle",
              onclick: function () { nav.ir("panel"); } })
          ]),
          el("p", { clase: "mini mt-2", texto: "Se abre sin otro login." })
        ]));
      }

      const hoy = asignadas(u).filter(function (r) { return esHoy(r.inicio); });
      const ahora = Date.now();
      UI.poner(resumen, el("div", { clase: "metricas" }, [
        metrica(hoy.length, hoy.length === 1 ? "reserva asignada hoy" : "reservas asignadas hoy"),
        metrica(hoy.filter(function (r) { return r.estado === "EN_CURSO"; }).length, "en curso"),
        metrica(hoy.filter(function (r) { return r.estado === "APROBADA" && new Date(r.inicio).getTime() > ahora; }).length, "por empezar"),
        metrica(hoy.filter(function (r) { return VISTA[r.estado].codigo === "DESOCUPADO"; }).length, "terminadas o canceladas")
      ]));
    }

    function metrica(n, texto) {
      return el("div", { clase: "metrica" }, [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
    }

    pintar();
    vivo(caja, pintar);
  }

  /* Los tramos cambian con el reloj: la pantalla se repinta cada 30
     segundos mientras siga a la vista, y se olvida sola al cambiar de
     apartado. */
  function vivo(nodo, pintar) {
    const id = setInterval(function () {
      if (!document.body.contains(nodo)) { clearInterval(id); return; }
      if (document.querySelector(".modal-fondo")) return;
      pintar();
    }, 30000);
  }

  /* =======================================================================
     Apartado: Panel
     ======================================================================= */
  function pintarPanel(c, u, nav) {
    function repintar() { nav.ir("panel"); }

    c.appendChild(el("span", { clase: "antetitulo", texto: "Panel" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Tu día" }));

    const principal = el("div", {});
    const lateral = el("aside", {});
    c.appendChild(el("div", { clase: "rejilla rejilla-lateral" }, [principal, lateral]));

    function pintar() {
      const foco = actualOSiguiente(u);
      const ahora = Date.now();

      /* ---- La reserva de ahora o la siguiente, con todo ---- */
      const bloques = [];
      if (foco) {
        const r = foco.reserva;
        bloques.push(el("div", { clase: "panel" }, [
          el("span", { clase: "antetitulo", texto: {
            AHORA: "Supervisando ahora", SIN_CERRAR: "Sala sin cerrar", SIGUIENTE: "Tu siguiente aula"
          }[foco.cuando] }),
          el("div", { clase: "mt-3" }, [cabeceraReserva(r, foco.cuando === "SIGUIENTE" && !esHoy(r.inicio) ? null : tramoDe(r, ahora))]),
          /* Los elementos se entregan y se reciben en la de ahora, o en la
             siguiente si empieza en menos de media hora. */
          detalleReserva(r, u, repintar,
            foco.cuando !== "SIGUIENTE" || new Date(r.inicio).getTime() - ahora <= 30 * MINUTO)
        ]));
      } else {
        bloques.push(UI.vacio("No tienes aulas asignadas",
          "Aquí verás tu grupo."));
      }

      /* ---- Las próximas horas: lo que queda de hoy y mañana ---- */
      const finManana = new Date(); finManana.setDate(finManana.getDate() + 1); finManana.setHours(23, 59, 59, 999);
      const proximas = asignadas(u).filter(function (r) {
        return r.estado === "APROBADA" && (!foco || r.id !== foco.reserva.id) &&
          new Date(r.inicio).getTime() > ahora && new Date(r.inicio) <= finManana;
      });

      bloques.push(el("h3", { clase: "mt-5 mb-3", texto: "Próximas horas" }));
      if (proximas.length) {
        proximas.forEach(function (r) {
          const lab = UI.laboratorio(r.laboratorioId);
          bloques.push(el("details", { clase: "tarjeta desplegable" }, [
            el("summary", {}, [
              el("strong", { clase: "fuerte", texto: lab.aula + " · " + UI.tipoDe(lab).nombre }),
              el("span", { clase: "mini", texto: (esHoy(r.inicio) ? "Hoy" : "Mañana") + ", " + UI.hh(r.inicio) + " a " + UI.hh(r.fin) }),
              estadoEncargado(r),
              UI.cancelacionPendiente(r) ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Cancelación en revisión" }) : null
            ]),
            el("div", { clase: "desplegable-cuerpo" }, [
              el("div", {}, [tramosVivos(r, null)]),
              detalleReserva(r, u, repintar)
            ])
          ]));
        });
      } else {
        bloques.push(el("p", { clase: "sutil", texto: "Nada más por hoy ni mañana." }));
      }
      UI.poner(principal, bloques);

      /* ---- Línea de tiempo del día ---- */
      const hoy = asignadas(u).filter(function (r) { return esHoy(r.inicio); });
      const hitos = [];
      let marcado = false;
      hoy.forEach(function (r) {
        const inicio = new Date(r.inicio).getTime();
        if (!marcado && inicio > ahora) {
          hitos.push(el("div", { clase: "hito hito-ahora", texto: "Ahora · " + UI.hh(new Date()) }));
          marcado = true;
        }
        const lab = UI.laboratorio(r.laboratorioId);
        const v = VISTA[r.estado].codigo;
        hitos.push(el("div", { clase: "hito" + (v === "OCUPADO" ? " hito-activo" : v === "DESOCUPADO" ? " hito-hecho" : "") }, [
          el("div", { clase: "entre" }, [
            el("strong", { clase: "fuerte", texto: UI.hh(r.inicio) + " – " + UI.hh(r.fin) }),
            estadoEncargado(r)
          ]),
          el("div", { clase: "sutil", texto: lab.aula + " · " + UI.tipoDe(lab).nombre }),
          el("div", { clase: "mini", texto: "Anfitrión " + UI.nombre(r.anfitrionId) + " · " + r.codigo }),
          UI.cancelacionPendiente(r) ? el("span", { clase: "etiqueta etiqueta-tinta mt-1", texto: "Cancelación en revisión" }) : null,
          r.estado === "CANCELADA" && r.cancelacion ? el("div", { clase: "mini", texto: "Cancelada: " + r.cancelacion.motivo }) : null
        ]));
      });
      if (hoy.length && !marcado) hitos.push(el("div", { clase: "hito hito-ahora", texto: "Ahora · " + UI.hh(new Date()) }));

      UI.poner(lateral, el("div", { clase: "panel" }, [
        el("span", { clase: "antetitulo", texto: "Hoy" }),
        el("h3", { clase: "mt-2 mb-3", texto: "Línea de tiempo" }),
        hoy.length
          ? el("div", { clase: "linea-tiempo" }, hitos)
          : el("p", { clase: "sutil", texto: "Hoy no tienes reservas." }),
        el("div", { clase: "leyenda mt-3" }, [
          el("span", {}, [UI.estado("APROBADA", "Aprobado"), document.createTextNode(" por empezar")]),
          el("span", {}, [UI.estado("OCUPADO", "Ocupado"), document.createTextNode(" en curso")]),
          el("span", {}, [UI.estado("DESOCUPADO", "Desocupado"), document.createTextNode(" terminada o cancelada")])
        ])
      ]));
    }

    pintar();
    vivo(lateral, function () {
      /* Los desplegables abiertos no se cierran solos: solo se repinta si
         nadie tiene uno abierto. */
      if (!principal.querySelector("details[open]")) pintar();
    });
  }

  /* =======================================================================
     Apartado: Inventario
     -----------------------------------------------------------------------
     Los materiales del aula que supervisa, en dos grupos. Los cambios se
     preparan en la tabla y se guardan juntos. Si alguno empeora un material
     o deja de verse, antes de guardar se pide un comentario por cada uno, y
     cada uno sale como mensaje automático al chat del coordinador.
     ======================================================================= */
  const GRAVEDAD = { BUEN_ESTADO: 0, GASTADO: 1, ROTO: 2 };

  function coordinadorActivo() {
    return D().usuarios.find(function (x) { return x.rol === "COORDINADOR" && x.activo; }) || null;
  }

  function normalizar(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  /* "Salir de buen estado" dice el documento. Acá cuenta también pasar de
     gastado a roto: es el momento en que se rompe, y si no le llega al
     coordinador, nunca hay reporte de daño. */
  function empeora(m, cambio) {
    return cambio.estado !== undefined && GRAVEDAD[cambio.estado] > GRAVEDAD[m.estado];
  }
  function desaparece(m, cambio) {
    return cambio.visible === false && m.visible === true;
  }

  function pintarInventario(c, u, nav) {
    c.appendChild(el("span", { clase: "antetitulo", texto: "Inventario" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Materiales del aula" }));

    const foco = actualOSiguiente(u);
    if (!foco) {
      c.appendChild(UI.vacio("No tienes un aula que supervisar",
        "Aún no tienes aula."));
      return;
    }

    const r = foco.reserva;
    const lab = UI.laboratorio(r.laboratorioId);
    const cambios = {};
    const cajaReservados = el("section", { clase: "mb-5" });
    const cajaLibres = el("section", { clase: "mb-5" });
    const pie = el("div", { clase: "panel", estilo: "position:sticky;bottom:12px;z-index:5" });

    c.appendChild(el("div", { clase: "aviso mb-5" }, [UI.icono("fa-flask"),
      el("span", { texto: "Aula " + lab.aula + ", " + lab.nombre + " · reserva " + r.codigo + ", " +
        (esHoy(r.inicio) ? "hoy" : UI.fechaLarga(r.inicio)) + " de " + UI.hh(r.inicio) + " a " + UI.hh(r.fin) + "." })]));
    c.appendChild(cajaReservados);
    c.appendChild(cajaLibres);
    c.appendChild(pie);

    function cambiar(m, campo, valor, fila) {
      const actual = cambios[m.id] || {};
      if (valor === m[campo]) delete actual[campo]; else actual[campo] = valor;
      if (Object.keys(actual).length) cambios[m.id] = actual; else delete cambios[m.id];
      fila.classList.toggle("fila-marcada", !!cambios[m.id]);
      pintarPie();
    }

    function selector(m, campo, opciones, fila) {
      const id = "inv-" + campo + "-" + m.id;
      const valor = cambios[m.id] && cambios[m.id][campo] !== undefined ? cambios[m.id][campo] : m[campo];
      const sel = el("select", { id: id, estilo: "width:auto;min-width:150px" }, opciones.map(function (o) {
        return el("option", { value: String(o[0]), texto: o[1], selected: String(valor) === String(o[0]) });
      }));
      sel.addEventListener("change", function () {
        const v = campo === "visible" ? sel.value === "true" : sel.value;
        cambiar(m, campo, v, fila());
      });
      return [el("label", { clase: "sr-solo", for: id, texto: (campo === "visible" ? "Visibilidad de " : "Estado de ") + m.codigo }), sel];
    }

    function tabla(lista, campo) {
      const filas = lista.map(function (m) {
        const p = UI.producto(m.productoId);
        let tr = null;
        tr = el("tr", { clase: cambios[m.id] ? "fila-marcada" : null }, [
          el("td", { "data-etiqueta": "Código" }, [el("code", { clase: "codigo", texto: m.codigo })]),
          el("td", { "data-etiqueta": "Material", texto: p ? p.nombre : "Material" }),
          el("td", { "data-etiqueta": "Ahora" }, [campo === "visible"
            ? UI.estado(m.visible ? "VISIBLE" : "NO_VISIBLE")
            : UI.estado(m.estado)]),
          el("td", { "data-etiqueta": "Cambiar a" }, campo === "visible"
            ? selector(m, "visible", [[true, "Visible"], [false, "No visible"]], function () { return tr; })
            : selector(m, "estado", [["BUEN_ESTADO", "Buen estado"], ["GASTADO", "Gastado"], ["ROTO", "Roto"]], function () { return tr; }))
        ]);
        return tr;
      });
      return el("div", { clase: "tabla-caja" }, [
        el("table", { clase: "tabla tabla-apilable" }, [
          el("thead", {}, [el("tr", {}, ["Código", "Material", "Ahora", "Cambiar a"].map(function (t) { return el("th", { texto: t }); }))]),
          el("tbody", {}, filas)
        ])
      ]);
    }

    function pintar() {
      const todos = D().materiales.filter(function (m) { return m.laboratorioId === lab.id; });
      const reservados = todos.filter(function (m) { return m.reservado; });
      const libres = todos.filter(function (m) { return !m.reservado; });

      UI.poner(cajaReservados, [
        el("h3", { texto: "Reservados · " + reservados.length }),
        el("p", { clase: "sutil mt-1 mb-4", texto: "Se entregan al grupo." }),
        reservados.length ? tabla(reservados, "estado")
          : UI.vacio("No hay materiales reservados", "Nada que entregar aquí.")
      ]);
      UI.poner(cajaLibres, [
        el("h3", { texto: "No reservados · " + libres.length }),
        el("p", { clase: "sutil mt-1 mb-4", texto: "Quedan en el aula." }),
        libres.length ? tabla(libres, "visible")
          : UI.vacio("No hay otros materiales en el aula", "Todo se entrega al grupo.")
      ]);
      pintarPie();
    }

    function pintarPie() {
      const n = Object.keys(cambios).length;
      UI.poner(pie, el("div", { clase: "entre" }, [
        el("div", {}, [
          el("strong", { clase: "fuerte", texto: n ? n + (n === 1 ? " cambio sin guardar" : " cambios sin guardar") : "Sin cambios" }),
          el("p", { clase: "mini", texto: n ? "Sin guardar, se pierden." : "Cambia y guarda al final." })
        ]),
        el("div", { clase: "fila-apretada" }, [
          el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Descartar", disabled: !n,
            onclick: function () { Object.keys(cambios).forEach(function (k) { delete cambios[k]; }); pintar(); } }),
          el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Guardar cambios", disabled: !n, onclick: guardar })
        ])
      ]));
    }

    function guardar() {
      const lista = Object.keys(cambios).map(function (id) { return { m: UI.material(id), c: cambios[id] }; });
      const avisan = lista.filter(function (x) { return empeora(x.m, x.c) || desaparece(x.m, x.c); });
      if (!avisan.length) { aplicar(lista, {}); return; }

      const campos = {};
      const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
      const cuerpo = avisan.map(function (x) {
        const p = UI.producto(x.m.productoId);
        const t = el("textarea", { id: "invComentario" + x.m.id, rows: "2", placeholder: "Describe qué le pasó al material" });
        campos[x.m.id] = t;
        const que = desaparece(x.m, x.c)
          ? "visible → no visible"
          : UI.ESTADOS[x.m.estado].texto + " → " + UI.ESTADOS[x.c.estado].texto;
        return UI.campo(t, { etiqueta: x.m.codigo + " · " + p.nombre + " · " + que,
          ayuda: desaparece(x.m, x.c) ? "Se avisa como posible desaparición." : "Obligatorio." });
      });

      UI.modal({
        antetitulo: "Comentario obligatorio",
        titulo: avisan.length === 1 ? "Este cambio avisa al coordinador" : "Estos " + avisan.length + " cambios avisan al coordinador",
        bajada: "Cada comentario va al chat.",
        cuerpo: cuerpo.concat([error]),
        acciones: [
          { texto: "Volver", clase: "btn-linea" },
          { texto: "Guardar y avisar", clase: "btn-primario", onclick: function () {
              const vacio = avisan.find(function (x) { return !campos[x.m.id].value.trim(); });
              if (vacio) {
                error.hidden = false;
                error.textContent = UI.textoError({ error: "COMENTARIO_OBLIGATORIO",
                  mensaje: "Falta el comentario de " + vacio.m.codigo + ". Sin comentario no se guarda el cambio." });
                campos[vacio.m.id].focus();
                return false;
              }
              const textos = {};
              avisan.forEach(function (x) { textos[x.m.id] = campos[x.m.id].value.trim(); });
              aplicar(lista, textos);
            } }
        ]
      });
    }

    /* Guardar es `UI.guardarInventarioDeAula()`: comprueba que sea tu aula,
       que cada material esté en ella y que los cambios que avisan traigan su
       comentario, y manda los mensajes al coordinador. Esta pantalla junta lo
       que el encargado marcó y enseña el resultado. */
    function aplicar(lista, textos) {
      const porMaterial = {}, comentarios = {};
      lista.forEach(function (x) {
        porMaterial[x.m.id] = x.c;
        if (textos[x.m.id]) comentarios[x.m.id] = textos[x.m.id];
      });
      const res = UI.guardarInventarioDeAula(r.id, porMaterial, comentarios, u);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); pintar(); return; }

      Object.keys(cambios).forEach(function (k) { delete cambios[k]; });
      UI.tostada(res.guardados + (res.guardados === 1 ? " cambio guardado" : " cambios guardados") +
        (res.avisos ? ". " + res.avisos + (res.avisos === 1 ? " aviso" : " avisos") + " al coordinador." : "."), "ok");
      pintar();
    }

    pintar();
  }

  /* =======================================================================
     Apartado: Almacén
     -----------------------------------------------------------------------
     El inventario de todos los tipos de laboratorio, el retiro de lo que
     el alumno compró —solo con boleta—, el reemplazo de un material dañado
     y los pedidos al Almacén UTP, que es externo y no usa UTPLabs.
     ======================================================================= */
  let subAlmacen = "inventario";

  function disponibilidad(p) {
    if (p.venta) {
      const n = p.stock || 0;
      return { hay: n > 0, texto: n + " en stock · " + UI.soles(p.precio), detalle: "Producto de venta" };
    }
    const mats = D().materiales.filter(function (m) { return m.productoId === p.id; });
    const enAlmacen = mats.filter(function (m) { return m.laboratorioId === null && m.estado === "BUEN_ESTADO" && m.visible; });
    const enAulas = mats.filter(function (m) { return m.laboratorioId !== null; });
    const malos = mats.filter(function (m) { return m.estado !== "BUEN_ESTADO"; });
    return {
      hay: enAlmacen.length > 0,
      texto: enAlmacen.length + " en almacén · " + enAulas.length + " en aulas",
      detalle: malos.length ? malos.length + (malos.length === 1 ? " gastado o roto" : " gastados o rotos") : "Todos en buen estado",
      libres: enAlmacen
    };
  }

  function pedirReposicion(u, productoId, alTerminar) {
    const selProducto = el("select", { id: "pdProducto" }, D().productos.map(function (p) {
      return el("option", { value: String(p.id), texto: p.nombre + " · " + p.seccion, selected: p.id === productoId });
    }));
    const cantidad = el("input", { type: "number", id: "pdCantidad", min: "1", max: "100", value: "1", placeholder: "Ingresa la cantidad" });
    const motivo = el("textarea", { id: "pdMotivo", rows: "2", placeholder: "Explica para qué se necesita" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      antetitulo: "Almacén UTP",
      titulo: "Pedir reposición",
      bajada: "El almacén no usa UTPLabs.",
      cuerpo: [
        UI.campo(selProducto, { etiqueta: "Producto" }),
        UI.campo(cantidad, { etiqueta: "Cantidad", ayuda: "Entre 1 y 100." }),
        UI.campo(motivo, { etiqueta: "Para qué", ayuda: "Opcional." }),
        error
      ],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Registrar pedido", clase: "btn-primario", onclick: function () {
            const n = Number(cantidad.value);
            if (!n || n < 1 || n > 100 || Math.floor(n) !== n) {
              error.hidden = false; error.textContent = "La cantidad tiene que ser un número entero entre 1 y 100.";
              cantidad.focus(); return false;
            }
            const p = UI.producto(selProducto.value);
            const res = UI.pedirAlAlmacenUtp({ productoId: p.id, cantidad: n, comentario: motivo.value }, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return false; }
            UI.tostada("Pedido de " + n + " × " + p.nombre + " registrado.", "ok");
            if (alTerminar) alTerminar();
          } }
      ]
    });
  }

  function pintarAlmacen(c, u, nav) {
    function repintar() { nav.ir("almacen"); }

    c.appendChild(el("span", { clase: "antetitulo", texto: "Almacén" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Almacén de laboratorios" }));

    const SUBS = [
      { id: "inventario", texto: "Inventario" },
      { id: "retiro", texto: "Retirar venta" },
      { id: "reemplazo", texto: "Reemplazar material" },
      { id: "pedidos", texto: "Pedidos al Almacén UTP" }
    ];
    const caja = el("div", { clase: "mt-4" });
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === subAlmacen ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === subAlmacen ? "true" : "false",
        onclick: function () { subAlmacen = s.id; repintar(); }, texto: s.texto });
    })));
    c.appendChild(caja);

    ({ inventario: inventarioAlmacen, retiro: retiroVenta, reemplazo: reemplazo, pedidos: pedidos })[subAlmacen](caja, u, repintar);
  }

  /* ---------- Inventario del almacén ---------- */
  function inventarioAlmacen(caja, u, repintar) {
    const secciones = D().productos.map(function (p) { return p.seccion; })
      .filter(function (s, i, a) { return a.indexOf(s) === i; });
    const busca = el("input", { type: "search", id: "alBusca", placeholder: "Busca por nombre o código" });
    const selSeccion = el("select", { id: "alSeccion" }, [el("option", { value: "", texto: "Todas las secciones" })]
      .concat(secciones.map(function (s) { return el("option", { value: s, texto: s }); })));
    const conteo = el("p", { clase: "sutil mb-3", role: "status" });
    const resultados = el("div", {});

    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: QUI-BUR-25." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    UI.poner(caja, [
      el("div", { clase: "filtros" }, [campoBusca, UI.campo(selSeccion, { etiqueta: "Sección" })]),
      conteo,
      resultados
    ]);

    function pintar() {
      const q = normalizar(busca.value);
      const lista = D().productos.filter(function (p) {
        return (!selSeccion.value || p.seccion === selSeccion.value) &&
          (!q || normalizar(p.nombre).indexOf(q) !== -1 || normalizar(p.sku).indexOf(q) !== -1);
      });
      const sinStock = lista.filter(function (p) { return !disponibilidad(p).hay; }).length;
      conteo.textContent = lista.length + (lista.length === 1 ? " producto" : " productos") +
        (sinStock ? ", " + sinStock + " sin stock" : "");

      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Nada coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar la búsqueda",
            onclick: function () { busca.value = ""; selSeccion.value = ""; pintar(); } })));
        return;
      }

      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("thead", {}, [el("tr", {}, ["Producto", "Sección", "Disponibilidad", "Estado", ""].map(function (t) { return el("th", { texto: t }); }))]),
        el("tbody", {}, lista.map(function (p) {
          const d = disponibilidad(p);
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Producto" }, [
              el("div", {}, [el("strong", { clase: "fuerte", texto: p.nombre }),
                el("div", {}, [el("code", { clase: "codigo", texto: p.sku })])])
            ]),
            el("td", { "data-etiqueta": "Sección" }, [el("span", { clase: "etiqueta etiqueta-contorno", texto: p.seccion })]),
            el("td", { "data-etiqueta": "Disponibilidad" }, [
              el("div", {}, [el("span", { texto: d.texto }), el("div", { clase: "mini", texto: d.detalle })])
            ]),
            el("td", { "data-etiqueta": "Estado" }, [d.hay ? UI.estado("DISPONIBLE") : UI.estado("PENDIENTE", "Sin stock")]),
            el("td", { "data-etiqueta": "Acción", clase: "derecha" }, [
              d.hay ? el("span", { clase: "mini", texto: "—" })
                : el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Pedir reposición",
                    onclick: function () { pedirReposicion(u, p.id, repintar); } })
            ])
          ]);
        }))
      ])]));
    }

    busca.addEventListener("input", pintar);
    selSeccion.addEventListener("change", pintar);
    pintar();
  }

  /* ---------- Retirar productos vendidos ---------- */
  function retiroVenta(caja, u, repintar) {
    const entrada = el("input", { type: "text", id: "rtBoleta", autocomplete: "off", placeholder: "Ingresa el código de boleta" });
    const error = el("div", { clase: "aviso aviso-alto mt-3", hidden: true, role: "alert" });
    const resultado = el("div", {});

    function mostrarError(r, extra) {
      UI.vaciar(error);
      error.hidden = false;
      error.appendChild(UI.icono("fa-circle-exclamation"));
      error.appendChild(el("span", { clase: "crece", texto: UI.textoError(r) }));
      if (extra) error.appendChild(extra);
      UI.vaciar(resultado);
    }

    function buscar(ev) {
      if (ev) ev.preventDefault();
      error.hidden = true;
      const codigo = entrada.value.trim();
      if (!codigo) {
        mostrarError({ error: "BOLETA_INVALIDA", mensaje: "Sin código de boleta no se retira nada de venta. Pídele al alumno el código que le llegó al comprar." });
        entrada.focus(); return;
      }
      const compra = UI.compraPorBoleta(codigo);
      if (!compra) { mostrarError({ error: "BOLETA_INVALIDA", mensaje: "La boleta " + codigo.toUpperCase() + " no existe. Revisa el código con el alumno." }); return; }
      if (compra.estado === "ANULADA") {
        mostrarError({ error: "BOLETA_INVALIDA", mensaje: "La boleta " + compra.boleta + " está anulada: la reserva se rechazó o se canceló, así que no se entrega nada." }); return;
      }
      if (compra.estado !== "ACEPTADA") {
        mostrarError({ error: "BOLETA_INVALIDA", mensaje: "No se aceptó la compra de la boleta " + compra.boleta + "." }); return;
      }
      if (compra.retirada) {
        mostrarError({ error: "BOLETA_YA_RETIRADA", mensaje: "Los productos de " + compra.boleta + " ya se retiraron" +
          (compra.retiradaEn ? " " + UI.cuando(compra.retiradaEn) : "") + (compra.retiradaPor ? " por " + UI.nombre(compra.retiradaPor) : "") + "." }); return;
      }

      const r = UI.reserva(compra.reservaId);
      const lab = r ? UI.laboratorio(r.laboratorioId) : null;
      const faltan = compra.detalle.filter(function (d) { return (UI.producto(d.productoId).stock || 0) < d.cantidad; });

      UI.poner(resultado, el("div", { clase: "panel mt-4" }, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", {}, [
            el("code", { clase: "codigo", texto: compra.boleta }),
            el("h3", { clase: "mt-2", texto: "Compra de " + UI.nombre(compra.alumnoId) })
          ]),
          UI.estado("PENDIENTE", "Por retirar")
        ]),
        r ? el("p", { clase: "sutil", texto: r.codigo + " · aula " + lab.aula + " · " + UI.rango(r.inicio, r.fin) +
          (r.encargadoId && r.encargadoId !== u.id ? " · la supervisa " + UI.nombre(r.encargadoId) : "") }) : null,
        el("ul", { clase: "lista-filas mt-3" }, compra.detalle.map(function (d) {
          const p = UI.producto(d.productoId);
          const sin = (p.stock || 0) < d.cantidad;
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("strong", { clase: "fuerte", texto: p.nombre + " × " + d.cantidad }),
              el("div", { clase: "mini", texto: (p.stock || 0) + " en stock" })
            ]),
            sin
              ? el("span", { clase: "fila-apretada" }, [UI.estado("FALLIDO", "Sin stock"),
                  el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Pedir",
                    onclick: function () { pedirReposicion(u, p.id); } })])
              : UI.estado("DISPONIBLE")
          ]);
        })),
        faltan.length
          ? el("div", { clase: "aviso aviso-alto mt-3" }, [UI.icono("fa-box-open"),
              el("span", { texto: UI.textoError({ error: "SIN_STOCK", mensaje: "No alcanza el stock para entregar toda la boleta. Pide la reposición al Almacén UTP y retira cuando llegue: la boleta se entrega completa o no se entrega." }) })])
          : null,
        el("div", { clase: "fila mt-4" }, [
          /* El retiro entero es `UI.retirarBoleta()`, que vuelve a leer la
             compra antes de escribir. Esta pantalla ya no descuenta stock por
             su cuenta: hacerlo sobre la `compra` que dejó la búsqueda permitía
             retirar dos veces la misma boleta desde dos pestañas. El botón se
             apaga al primer clic, que es la otra mitad del problema. */
          el("button", { clase: "btn btn-primario", type: "button", texto: "Confirmar el retiro", disabled: !!faltan.length,
            onclick: function (ev) {
              const boton = ev.currentTarget;
              boton.disabled = true;
              boton.textContent = "Retirando…";
              const res = UI.retirarBoleta(compra.boleta, u);
              if (!res.ok) { mostrarError(res); return; }
              UI.tostada("Boleta " + compra.boleta + " retirada.", "ok");
              repintar();
            } }),
          el("button", { clase: "btn btn-linea", type: "button", texto: "Otra boleta",
            onclick: function () { entrada.value = ""; UI.vaciar(resultado); entrada.focus(); } })
        ])
      ]));
    }

    UI.poner(caja, [
      el("div", { clase: "panel" }, [
        el("h3", { texto: "Retirar productos vendidos" }),
        el("p", { clase: "sutil mt-1 mb-3", texto: "Sin boleta no se entrega." }),
        el("form", { novalidate: true, onsubmit: buscar }, [
          UI.campo(entrada, { etiqueta: "Código de boleta", ayuda: "Ejemplo: BOL-00051." }),
          el("button", { clase: "btn btn-contorno", type: "submit", texto: "Buscar la boleta" })
        ]),
        error
      ]),
      resultado
    ]);
  }

  /* ---------- Reemplazar un material dañado ---------- */
  function reemplazo(caja, u, repintar) {
    const foco = actualOSiguiente(u);
    const cReserva = el("input", { type: "text", id: "rpReserva", autocomplete: "off", placeholder: "Ingresa el código de reserva",
      value: foco ? foco.reserva.codigo : "" });
    const cRoto = el("input", { type: "text", id: "rpRoto", autocomplete: "off", placeholder: "Ingresa el código del material dañado" });
    const cNuevo = el("input", { type: "text", id: "rpNuevo", autocomplete: "off", placeholder: "Ingresa el código del material nuevo" });
    const comentario = el("textarea", { id: "rpComentario", rows: "2", placeholder: "Describe el daño" });
    const campoNuevo = UI.campo(cNuevo, { etiqueta: "Material nuevo", ayuda: "Ejemplo: MAT-0110." });
    const ayudaNuevo = campoNuevo.querySelector(".campo-ayuda");
    const error = el("div", { clase: "aviso aviso-alto mt-3", hidden: true, role: "alert" });
    const vista = el("div", {});

    /* Mientras se escribe el código del dañado, se sugieren los que hay en
       almacén del mismo producto: nadie se sabe los códigos de memoria. */
    cRoto.addEventListener("input", function () {
      const m = UI.materialPorCodigo(cRoto.value);
      if (!m) { ayudaNuevo.textContent = "Ejemplo: MAT-0110. Tiene que estar en el almacén y ser del mismo producto."; return; }
      const libres = disponibilidad(UI.producto(m.productoId)).libres || [];
      ayudaNuevo.textContent = libres.length
        ? "En almacén hay " + libres.length + ": " + libres.map(function (x) { return x.codigo; }).join(", ") + "."
        : "No queda " + UI.producto(m.productoId).nombre.toLowerCase() + " en el almacén: hay que pedir reposición.";
    });

    function fallar(texto, codigo, extra) {
      UI.vaciar(error);
      UI.vaciar(vista);
      error.hidden = false;
      error.appendChild(UI.icono("fa-circle-exclamation"));
      error.appendChild(el("span", { clase: "crece", texto: UI.textoError({ error: codigo || "SIN_PERMISO", mensaje: texto }) }));
      if (extra) error.appendChild(extra);
    }

    function revisar(ev) {
      ev.preventDefault();
      error.hidden = true;
      UI.vaciar(vista);
      const r = UI.reservaPorCodigo(cReserva.value);
      if (!r) return fallar("La reserva «" + cReserva.value.trim() + "» no existe. Ejemplo de código: RES-000101.");
      if (r.encargadoId !== u.id) return fallar("La reserva " + r.codigo + " no la supervisas tú: el reemplazo lo hace el encargado de esa aula.");
      const lab = UI.laboratorio(r.laboratorioId);

      const roto = UI.materialPorCodigo(cRoto.value);
      if (!roto) return fallar("El material «" + cRoto.value.trim() + "» no existe. El código está en su etiqueta.");
      if (roto.laboratorioId !== lab.id) return fallar(roto.codigo + " no está en el aula " + lab.aula + " de esa reserva.");
      if (roto.estado === "BUEN_ESTADO") {
        return fallar(roto.codigo + " figura en buen estado. Si está dañado, márcalo primero en Inventario: así le llega el aviso al coordinador.");
      }
      const producto = UI.producto(roto.productoId);
      const libres = disponibilidad(producto).libres || [];

      const nuevo = UI.materialPorCodigo(cNuevo.value);
      const pedir = el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Pedir reposición",
        onclick: function () { pedirReposicion(u, producto.id); } });
      if (!nuevo) {
        return libres.length
          ? fallar("El material «" + cNuevo.value.trim() + "» no existe. En almacén hay: " + libres.map(function (x) { return x.codigo; }).join(", ") + ".")
          : fallar("No queda " + producto.nombre.toLowerCase() + " en el almacén.", "SIN_STOCK", pedir);
      }
      if (nuevo.laboratorioId !== null) {
        return fallar(nuevo.codigo + " no está en el almacén: está asignado al aula " + UI.laboratorio(nuevo.laboratorioId).aula + ".");
      }
      if (nuevo.productoId !== roto.productoId) {
        return fallar(nuevo.codigo + " es " + UI.producto(nuevo.productoId).nombre.toLowerCase() + " y el dañado es " +
          producto.nombre.toLowerCase() + ": tiene que ser el mismo producto.");
      }
      if (nuevo.estado !== "BUEN_ESTADO" || !nuevo.visible) {
        return fallar(nuevo.codigo + " no está en buen estado, así que no sirve de reemplazo.",
          libres.length ? "SIN_PERMISO" : "SIN_STOCK", libres.length ? null : pedir);
      }

      UI.poner(vista, el("div", { clase: "panel mt-4" }, [
        el("h3", { texto: "Así queda" }),
        el("ul", { clase: "lista-filas mt-3" }, [
          el("li", {}, [
            el("span", { clase: "crece" }, [el("strong", { clase: "fuerte", texto: "Sale del aula " + lab.aula }),
              el("div", { clase: "mini", texto: roto.codigo + " · " + producto.nombre + " · vuelve al almacén para evaluación" })]),
            UI.estado(roto.estado)
          ]),
          el("li", {}, [
            el("span", { clase: "crece" }, [el("strong", { clase: "fuerte", texto: "Entra al aula " + lab.aula }),
              el("div", { clase: "mini", texto: nuevo.codigo + " · " + producto.nombre })]),
            UI.estado(nuevo.estado)
          ])
        ]),
        el("div", { clase: "fila mt-4" }, [
          /* El reemplazo entero es `UI.reemplazarMaterial()`, que vuelve a
             leer los dos materiales antes de escribir. Esta revisión sigue
             sirviendo para enseñar cómo queda antes de confirmar, pero ya no
             es la que decide. */
          el("button", { clase: "btn btn-primario", type: "button", texto: "Confirmar el reemplazo",
            onclick: function (ev) {
              const boton = ev.currentTarget;
              boton.disabled = true;
              const res = UI.reemplazarMaterial({ reserva: r.codigo, roto: roto.codigo,
                nuevo: nuevo.codigo, comentario: comentario.value }, u);
              if (!res.ok) { boton.disabled = false; fallar(res.mensaje, res.error); UI.vaciar(vista); return; }
              UI.tostada(nuevo.codigo + " reemplaza a " + roto.codigo + " en el aula " + lab.aula + ".", "ok");
              repintar();
            } }),
          el("button", { clase: "btn btn-linea", type: "button", texto: "Corregir", onclick: function () { UI.vaciar(vista); cNuevo.focus(); } })
        ])
      ]));
    }

    UI.poner(caja, [
      el("div", { clase: "panel" }, [
        el("h3", { texto: "Reemplazar un material dañado" }),
        el("p", { clase: "sutil mt-1 mb-3", texto: "El dañado va al almacén." }),
        el("form", { novalidate: true, onsubmit: revisar }, [
          el("div", { clase: "campos-2" }, [
            UI.campo(cReserva, { etiqueta: "Reserva", ayuda: "Ejemplo: RES-000101." }),
            UI.campo(cRoto, { etiqueta: "Material dañado", ayuda: "Ejemplo: MAT-0102." })
          ]),
          campoNuevo,
          UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Opcional." }),
          el("button", { clase: "btn btn-contorno", type: "submit", texto: "Revisar el reemplazo" })
        ]),
        error
      ]),
      vista
    ]);
  }

  /* ---------- Pedidos al Almacén UTP ---------- */
  function pedidos(caja, u, repintar) {
    const lista = UI.movimientos().filter(function (m) { return m.tipo === "PEDIDO_UTP"; });
    UI.poner(caja, [
      el("div", { clase: "entre mb-3" }, [
        el("div", {}, [
          el("h3", { texto: "Pedidos al Almacén UTP" }),
          el("p", { clase: "sutil mt-1", texto: "Registro de lo pedido." })
        ]),
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { pedirReposicion(u, null, repintar); } }, [UI.icono("fa-plus"), document.createTextNode(" Nuevo pedido")])
      ]),
      lista.length
        ? el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
            el("thead", {}, [el("tr", {}, ["Cuándo", "Producto", "Cantidad", "Pidió", "Para qué", "Llegada"].map(function (t) { return el("th", { texto: t }); }))]),
            el("tbody", {}, lista.map(function (m) {
              const p = UI.producto(m.productoId);
              /* La llegada la registra Logística al recibir el pedido. */
              const llegada = UI.llegadaDePedido(m.id);
              return el("tr", {}, [
                el("td", { "data-etiqueta": "Cuándo", texto: UI.cuando(m.realizadoEn) }),
                el("td", { "data-etiqueta": "Producto", texto: p ? p.nombre : "—" }),
                el("td", { "data-etiqueta": "Cantidad", clase: "mono", texto: String(m.cantidad) }),
                el("td", { "data-etiqueta": "Pidió", texto: UI.nombre(m.realizadoPor) }),
                el("td", { "data-etiqueta": "Para qué", texto: m.comentario || "—" }),
                el("td", { "data-etiqueta": "Llegada" }, [llegada
                  ? el("span", {}, [UI.estado("ENVIADO", "Llegó"), el("div", { clase: "mini", texto: UI.cuando(llegada.realizadoEn) })])
                  : UI.estado("PENDIENTE", "Por llegar")])
              ]);
            }))
          ])])
        : UI.vacio("Todavía no hay pedidos", "Aún no hay pedidos.")
    ]);
  }

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  const yo = UI.sesion("supervisor");

  UI.iniciarPortal({
    portal: "supervisor",
    acciones: yo ? [
      el("button", { clase: "btn btn-linea btn-chico", type: "button",
        title: "Se abre por SSO, sin volver a iniciar sesión",
        onclick: function () { irAAsistencia(yo); } },
        [UI.icono("fa-list-check"), el("span", { clase: "accion-texto", texto: " Asistencia" })])
    ] : [],
    apartados: [
      { id: "inicio", nombre: "Inicio", icono: "fa-house", pintar: pintarInicio },
      { id: "panel", nombre: "Panel", icono: "fa-table-columns", pintar: pintarPanel },

      { id: "inventario", nombre: "Inventario", icono: "fa-clipboard-list", pintar: pintarInventario },
      { id: "almacen", nombre: "Almacén", icono: "fa-boxes-stacked", pintar: pintarAlmacen }
    ]
  });

  /* El chat va colgado del body y no de un apartado: tiene que seguir ahí
     al cambiar de pestaña. Sus pestañas salen de la matriz de canales. */
  if (yo) document.body.appendChild(UI.burbujaChat(yo));
})();
