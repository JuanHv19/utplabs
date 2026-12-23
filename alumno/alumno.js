/* alumno.labs.example.org · Portal del alumno
   Apartados según `docs/Estructura del sistema.md`. Diseñado primero para
   celular: es el portal que se usa parado en el pasillo.

   Bloque 2: Inicio y Laboratorios, con el chatbot.
   Bloque 3: Reservas — integrantes, minicalendario, retención, compra y
             panel post-reserva.
   Bloque 4: Mensajes, con el formulario del canal guiado, y la campana. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };

  /* Estado de la pantalla. Vive acá y no en el DOM para que el chatbot
     pueda dejar un filtro puesto y la pestaña Laboratorios lo encuentre
     ya aplicado al pintarse. */
  /* Lo único que queda de los cinco filtros: el tipo que el chatbot pide
     abrir cuando ofrece «Ver esos laboratorios». No es un filtro de pantalla,
     es un recado de una vista a otra, y se borra en cuanto se usa. */
  const filtros = { tipo: "" };

  /* El laboratorio que el alumno eligió en Laboratorios y que Reservas
     levanta en el formulario. Va en sessionStorage porque es del paso que
     está haciendo ahora, no de su cuenta. */
  const CLAVE_ELEGIDO = "utplabs_alumno_lab_elegido";
  function elegirLaboratorio(id) {
    try { sessionStorage.setItem(CLAVE_ELEGIDO, String(id)); } catch (e) {}
  }
  function laboratorioElegido() {
    try { return UI.laboratorio(sessionStorage.getItem(CLAVE_ELEGIDO)); } catch (e) { return null; }
  }
  function olvidarLaboratorio() {
    try { sessionStorage.removeItem(CLAVE_ELEGIDO); } catch (e) {}
  }

  /* =======================================================================
     Piezas compartidas
     ======================================================================= */

  /* ---------- Cuando el alumno no puede reservar ----------
     Puede ser por una deuda que coordinación decidió que le cierra el
     acceso, porque su matrícula todavía no está confirmada o porque su rol
     se asignó a mano y nadie lo validó. En todos los casos la pantalla dice
     tres cosas, y en este orden: qué pasa, por qué, y qué tiene que hacer
     él para salir de ahí.

     Un botón apagado no alcanza, y menos acá: el alumno no hizo nada nuevo
     entre ayer, que podía reservar, y hoy, que no. Si no se le explica, va a
     pensar que el sistema está roto. */
  function panelSinAcceso(acceso, op) {
    op = op || {};
    return el("div", { clase: "panel", role: "alert" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("span", { clase: "antetitulo", texto: "Acceso a los laboratorios" }),
          el("h3", { clase: "mt-2", texto: acceso.nivel === "SIN_ACCESO"
            ? "Tu cuenta todavía no está habilitada"
            : "Ahora no puedes reservar" })
        ]),
        UI.estado("BLOQUEADA", "Restringido")
      ]),
      el("p", { clase: "sutil mt-2", texto: acceso.bloqueos.length === 1
        ? "Hay un motivo:"
        : "Hay " + acceso.bloqueos.length + " motivos:" }),
      el("ul", { clase: "lista-filas mt-2" }, acceso.bloqueos.map(function (b) {
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: b.titulo }),
            el("div", { clase: "sutil mt-1", texto: b.detalle }),
            el("div", { clase: "mini mt-1" }, [
              UI.icono("fa-arrow-right"),
              document.createTextNode(" " + b.queHacer)
            ])
          ]),
          b.deuda ? el("span", { clase: "mono nowrap", texto: UI.soles(UI.saldoDeuda(b.deuda)) }) : null
        ]);
      })),
      /* La deuda es el único motivo que el alumno puede discutir, y el hilo
         del SAE es donde se discute. Los otros dos los resuelve el SAE o
         coordinación sin que él tenga nada que hacer más que esperar. */
      op.irAMensajes && acceso.bloqueos.some(function (b) { return b.codigo === "DEUDA_PENDIENTE"; })
        ? el("div", { clase: "fila mt-4" }, [
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ver el cobro en Mensajes",
              onclick: op.irAMensajes })
          ])
        : null,
      el("p", { clase: "mini mt-3", texto: "Lo aprobado sigue en pie." })
    ]);
  }

  /* "En desuso" es vocabulario interno: el alumno ve "No disponible".
     La tabla está en `Estructura del sistema.md`. */
  function estadoVisible(lab) {
    return lab.estado === "EN_DESUSO" ? "NO_DISPONIBLE" : lab.estado;
  }

  function motivoNoReservable(lab) {
    if (lab.estado === "EN_MANTENIMIENTO") return "En mantenimiento: no se puede reservar hasta que coordinación lo reabra.";
    if (lab.estado === "EN_DESUSO") return "No disponible: este laboratorio no está en servicio este ciclo.";
    return null;
  }

  /* Los tres tramos del bloque, que los fija el tipo de laboratorio y no
     el alumno. */
  function tramos(tipo, minutos) {
    const bloque = minutos || tipo.bloques[0];
    const uso = bloque - tipo.apertura - tipo.cierre;
    return el("div", { clase: "tramos" }, [
      el("div", { clase: "tramo" }, ["Apertura", el("span", { texto: UI.duracion(tipo.apertura) })]),
      el("div", { clase: "tramo tramo-uso" }, ["Uso del grupo", el("span", { texto: UI.duracion(uso) })]),
      el("div", { clase: "tramo" }, ["Supervisión", el("span", { texto: UI.duracion(tipo.cierre) })])
    ]);
  }

  /* Todos los productos de venta, con y sin existencias. Cuántas unidades
     quedan es dato de la universidad, no del alumno: lo único que a él le
     cambia algo es si puede comprarlo o no, y eso se dice con una etiqueta. */
  function enVenta() {
    return D().productos.filter(function (p) { return p.venta; });
  }
  function hayStock(p) { return (p.stock || 0) > 0; }

  function listaVenta() {
    return el("ul", { clase: "lista-filas mt-2" }, enVenta().map(function (p) {
      return el("li", { clase: hayStock(p) ? null : "solo-lectura" }, [
        el("span", { clase: "crece", texto: p.nombre }),
        el("span", { clase: "fila-apretada" }, [
          el("span", { clase: "mini", texto: UI.soles(p.precio) }),
          hayStock(p) ? null : UI.estado("FALTANTE", "Sin stock")
        ])
      ]);
    }));
  }

  function aulasDeTipo(tipoId) {
    return D().laboratorios.filter(function (l) { return l.tipoId === Number(tipoId); });
  }

  /* ¿Está libre esta aula el día y la hora que pidió el filtro? */
  function libreEn(lab, fechaIso, hora) {
    if (lab.estado !== "DISPONIBLE") return false;
    if (!fechaIso || !hora) return true;
    const inicio = new Date(fechaIso + "T" + hora + ":00");
    const fin = new Date(inicio.getTime() + UI.tipoDe(lab).bloques[0] * 60000);
    return !UI.claseEn(lab.id, inicio, fin) && !UI.mantenimientoEn(lab.id, inicio, fin) &&
      !UI.reservaEn(lab.id, inicio, fin);
  }

  /* =======================================================================
     El panel del laboratorio
     -----------------------------------------------------------------------
     Segundo nivel de Laboratorios: se abre sobre la página, con el fondo
     oscurecido. Acá sí va todo el detalle, que en la tarjeta no entraba sin
     volverla ilegible.
     ======================================================================= */

  /* El nombre del laboratorio ya está en el título del panel y el número de
     aula ya está en la pestaña elegida, así que ninguno de los dos se repite
     acá: el código de aula salía dos veces, una en la pestaña y otra en esta
     ficha, a dos centímetros. Lo que esta ficha aporta es el horario de
     atención, el mantenimiento diario y cómo se reparte el bloque. La sede
     tampoco va: es una sola y ya la dice el encabezado de Laboratorios. */
  function fichaAula(lab) {
    const tipo = UI.tipoDe(lab);
    const mant = UI.mantenimientoDe(lab);
    return el("div", {}, [
      el("p", { clase: "mini", texto: "Lun–sáb, " + lab.apertura + " a " + lab.cierre + (mant ? "; pausa " + mant.inicio + "–" + mant.fin : "") + "." }),
      el("div", { clase: "entre mb-1 mt-3" }, [
        el("span", { clase: "etiqueta-campo", texto: "Duración del bloque" }),
        el("span", { clase: "mini", texto: tipo.bloques.map(function (b) { return UI.duracion(b); }).join(" o ") })
      ]),
      tramos(tipo)
    ]);
  }

  /* Horario del aula, en etiquetas y no en tabla.
     `UI.horarioSemanal()` dibuja una cuadrícula de seis días por catorce
     horas: ochenta y cuatro celdas que en un teléfono no entran sin
     desbordarse, y el alumno no viene a comparar la semana entera, sino a
     saber qué horas están tomadas antes de elegir la suya. Acá va un renglón
     por día con una etiqueta por tramo ocupado: las etiquetas envuelven
     solas, así que se lee igual en cualquier ancho. Coordinación se queda con
     la tabla, que ahí sí sirve para comparar los seis días de un vistazo
     mientras asigna encargados.

     El alumno solo distingue si una reserva es de su grupo o de otro, sin
     ver códigos ajenos. */
  function horarioSemanal(lab) {
    const yo = UI.sesion("alumno");
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const clases = UI.clasesDe(lab.id);
    const mant = UI.mantenimientoDe(lab);

    function tramo(desde, hasta, detalle, clase) {
      return { min: UI.minutosDe(desde), texto: desde + "–" + hasta + " · " + detalle, clase: clase };
    }

    const dias = [];
    for (let i = 0; i < 7; i++) {
      const f = new Date(hoy); f.setDate(f.getDate() + i);
      const finDelDia = new Date(f); finDelDia.setDate(finDelDia.getDate() + 1);
      const tramos = [];

      if (f.getDay() === 0) { dias.push({ fecha: f, nota: "Sin atención", tramos: tramos }); continue; }

      const cierre = UI.cierreEn(lab.id, f, finDelDia);
      if (cierre) { dias.push({ fecha: f, nota: "Cerrado: " + cierre.motivo.toLowerCase(), tramos: tramos }); continue; }

      clases.filter(function (c) { return c.dia === f.getDay(); })
        .forEach(function (c) { tramos.push(tramo(c.inicio, c.fin, c.curso, "etiqueta-critica")); });

      /* Sin modificador: la etiqueta gris de base, que no se confunde con una
         clase (roja) ni con una reserva (negra o con contorno). */
      if (mant) tramos.push(tramo(mant.inicio, mant.fin, "Mantenimiento", ""));

      UI.reservas().filter(function (r) {
        return r.laboratorioId === lab.id &&
          ["APROBADA", "EN_CURSO"].indexOf(r.estado) !== -1 &&
          new Date(r.inicio) < finDelDia && new Date(r.fin) > f;
      }).forEach(function (r) {
        const mio = yo && r.integrantes.indexOf(yo.id) !== -1;
        tramos.push(tramo(UI.hh(r.inicio), UI.hh(r.fin), mio ? "Tu grupo" : "Otro grupo",
          mio ? "etiqueta-tinta" : "etiqueta-contorno"));
      });

      tramos.sort(function (a, b) { return a.min - b.min; });
      dias.push({ fecha: f, nota: tramos.length ? null : "Libre todo el día", tramos: tramos });
    }

    return el("div", {}, [
      el("p", { clase: "mini mb-3", texto: "Lo ocupado en 7 días." }),
      el("ul", { clase: "horario-simple" }, dias.map(function (d) {
        return el("li", {}, [
          el("span", { clase: "horario-simple-dia" }, [
            el("strong", { texto: UI.DIAS[d.fecha.getDay()] }),
            el("span", { clase: "mini", texto: UI.fecha(d.fecha) })
          ]),
          el("span", { clase: "horario-simple-tramos" }, d.nota
            ? [el("span", { clase: "mini", texto: d.nota })]
            : d.tramos.map(function (t) {
                return el("span", { clase: "etiqueta etiqueta-tramo " + t.clase, texto: t.texto });
              }))
        ]);
      }))
    ]);
  }

  /* `desglose(rotulo, n, hijos)` — una sección que se abre y se cierra.
     El equipamiento del aula y lo que se vende son dos listas largas, y
     ninguna de las dos es lo primero que el alumno viene a mirar: lo primero
     es el aula, su estado y su horario. Van cerradas, con el rótulo diciendo
     cuántos objetos hay dentro, y se abre la que interese. */
  function desglose(rotulo, n, hijos) {
    return el("details", { clase: "desglose" }, [
      el("summary", {}, [
        el("span", { clase: "crece", texto: rotulo }),
        el("span", { clase: "mini", texto: n + (n === 1 ? " objeto" : " objetos") }),
        UI.icono("fa-chevron-down", "desglose-flecha")
      ]),
      el("div", { clase: "desglose-cuerpo" }, hijos)
    ]);
  }

  function bloqueEquipamiento(tipo) {
    const todo = UI.equipamientoDe(tipo.id);
    const software = todo.filter(function (e) { return e.categoria === "SOFTWARE"; });
    const fisico = todo.filter(function (e) { return e.categoria !== "SOFTWARE"; });
    const presta = !!tipo.prestaElementos;

    /* En los tipos que prestan elementos, la etiqueta dice si se pide al
       reservar o si es parte del aula; en los demás, si está disponible. */
    function rotulo(e) {
      if (e.categoria === "SOFTWARE") return "Instalado";
      if (!presta) return "Disponible";
      return e.fijo || !e.cantidad ? "Parte del aula" : "Se pide al reservar";
    }

    function lista(items) {
      return el("ul", { clase: "lista-filas" }, items.map(function (e) {
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: e.nombre }),
            e.detalle ? el("div", { clase: "mini", texto: e.detalle }) : null
          ]),
          /* Sin cantidades: cuántas buretas hay es dato del inventario, y
             decírselo al alumno solo invita a contar con todas. Lo que él
             elige es qué va a usar, no cuántas hay. */
          el("span", { clase: "etiqueta etiqueta-contorno", texto: rotulo(e) })
        ]);
      }));
    }

    return el("div", { clase: "mt-4" }, [
      fisico.length
        ? desglose("Equipamiento del aula", fisico.length, [
            lista(fisico),
            el("p", { clase: "mini mt-2", texto: presta
              ? "Al reservar eliges qué van a usar y cuántos. El encargado les entrega solo eso al abrir y lo revisa al terminar."
              : "Es lo que vas a encontrar en el aula. El encargado te lo entrega al abrir y lo revisa al terminar." })
          ])
        : null,
      software.length
        ? desglose("Programas instalados", software.length, [lista(software, false)])
        : null
    ]);
  }

  function abrirPanelLaboratorio(tipo, aulaInicial, ir) {
    const aulas = aulasDeTipo(tipo.id);
    if (!aulas.length) return;
    let actual = aulaInicial && aulas.indexOf(aulaInicial) !== -1 ? aulaInicial : aulas[0];

    const caja = el("div", {});
    const cajaHorario = el("div", { clase: "panel mt-4", hidden: true });

    /* La barra de aulas: el recuento y las pestañas a la izquierda, y el
       estado del aula elegida a la derecha, en el mismo renglón que las
       pestañas. Antes el estado colgaba un piso más abajo, desalineado de lo
       único que califica. El recuento va escrito porque la lista crece: el día
       que coordinación registre seis aulas de Química, esto se sigue leyendo.

       Las pestañas se dibujan en cada `pintar()` y la activa sale de `actual`,
       así que no hay que ir a tocarle las clases a los hermanos a mano. */
    function barraAulas() {
      return el("div", { clase: "aulas-barra" }, [
        el("div", { clase: "aulas-barra-lista" }, [
          el("span", { clase: "etiqueta etiqueta-contorno",
            texto: aulas.length + (aulas.length === 1 ? " aula" : " aulas") }),
          el("div", { clase: "sub-pestanas", role: "tablist", "aria-label": "Aulas de " + tipo.nombre },
            aulas.map(function (l) {
              return el("button", {
                clase: "sub-pestana" + (l === actual ? " activa" : ""), type: "button", texto: l.aula,
                role: "tab", "aria-selected": l === actual ? "true" : "false",
                onclick: function () {
                  if (l === actual) return;
                  actual = l;
                  cajaHorario.hidden = true;
                  pintar();
                }
              });
            }))
        ]),
        UI.estado(estadoVisible(actual))
      ]);
    }

    function pintar() {
      const venta = enVenta();
      UI.poner(caja, [
        barraAulas(),
        el("img", { clase: "aula-foto", src: "../comun/img/" + actual.img, alt: "Aula " + actual.aula + ", " + actual.nombre, loading: "lazy" }),
        fichaAula(actual),
        motivoNoReservable(actual)
          ? el("div", { clase: "aviso aviso-espera mt-3" }, [UI.icono("fa-triangle-exclamation"), el("span", { texto: motivoNoReservable(actual) })])
          : null,
        bloqueEquipamiento(tipo),
        venta.length
          ? el("div", { clase: "mt-3" }, [
              desglose("No se incluyen, los puedes comprar al reservar", venta.length, [
                listaVenta(),
                el("p", { clase: "mini mt-2", texto: "Se pagan al reservar." })
              ])
            ])
          : null
      ]);
      UI.vaciar(cajaHorario).appendChild(horarioSemanal(actual));
    }

    pintar();

    UI.modal({
      ancho: true,
      titulo: "Laboratorio de " + tipo.nombre,
      cuerpo: [caja, cajaHorario],
      acciones: [
        { texto: "Ver horario", clase: "btn-linea", onclick: function () {
            cajaHorario.hidden = !cajaHorario.hidden;
            if (!cajaHorario.hidden) cajaHorario.scrollIntoView({ block: "nearest" });
            return false;
          } },
        { texto: "Cerrar", clase: "btn-linea" },
        { texto: "Reservar este laboratorio", clase: "btn-primario", onclick: function () {
            const impedimento = motivoNoReservable(actual);
            if (impedimento) { UI.tostada(impedimento, "mal"); return false; }
            elegirLaboratorio(actual.id);
            UI.tostada("Aula " + actual.aula + " elegida.", "ok");
            ir("reservas");
          } }
      ]
    });
  }

  /* =======================================================================
     Chatbot de IA
     -----------------------------------------------------------------------
     El asistente de verdad vive en `asistente.js`: conversa con Gemini a
     través del servicio del servidor (/demo-asistente/), que es el único que tiene la
     clave, y desde el chat busca horarios, arma la reserva y la compra con
     botones. Acá queda lo que solo este archivo sabe —las reglas de la
     reserva, que el asistente usa sin copiarlas— y `respuestaIA()`, la
     simulación guionada de antes, que ahora es el modo básico: contesta
     cuando el servidor todavía no tiene la clave o la IA no responde.

     Cada respuesta sale marcada como generada por IA. No es decoración:
     el alumno tiene derecho a saber que no le contestó una persona.
     ======================================================================= */

  function normalizar(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function respuestaIA(textoCrudo) {
    const t = normalizar(textoCrudo);
    const r = { texto: "", filtro: null, accion: null, sugerencias: [] };

    const tipo = D().tiposLaboratorio.find(function (x) {
      return t.indexOf(normalizar(x.nombre)) !== -1 || t.indexOf(normalizar(x.codigo)) !== -1;
    });
    const sede = D().sedes.find(function (s) {
      return t.indexOf(normalizar(s.nombre)) !== -1 ||
             (normalizar(s.nombre).indexOf("norte") !== -1 && t.indexOf("norte") !== -1) ||
             (normalizar(s.nombre).indexOf("centro") !== -1 && t.indexOf("centro") !== -1);
    });
    const turno = t.indexOf("manana") !== -1 ? "08:00"
                : t.indexOf("tarde") !== -1 ? "15:00"
                : t.indexOf("noche") !== -1 ? "19:00" : "";
    const hora = (t.match(/\b([01]?\d|2[0-3])\s*(?::(\d{2}))?\s*(?:h|hrs|horas|pm|am)\b/) || [])[1];

    /* Si pide un tipo que no es de su carrera, se lo dice y le nombra los
       suyos, en vez de mostrarle aulas que no puede reservar. */
    const alumno = UI.sesion("alumno");
    if (tipo && alumno && !UI.usaTipo(alumno, tipo.id)) {
      const suyos = D().tiposLaboratorio.filter(function (t) { return UI.usaTipo(alumno, t.id); });
      r.texto = UI.motivoCarrera(alumno, tipo.id) +
        (suyos.length ? " Puedes reservar: " + suyos.map(function (t) { return t.nombre; }).join(", ") + "." : "");
      r.sugerencias = suyos.slice(0, 2).map(function (t) { return "Busco un laboratorio de " + t.nombre; });
      return r;
    }

    if (tipo || sede) {
      const encontrados = D().laboratorios.filter(function (l) {
        return (!tipo || l.tipoId === tipo.id) && (!sede || l.sedeId === sede.id);
      });
      const libres = encontrados.filter(function (l) { return l.estado === "DISPONIBLE"; });

      r.filtro = {
        tipo: tipo ? String(tipo.id) : "",
        sede: sede ? String(sede.id) : "",
        hora: hora ? (hora.length === 1 ? "0" + hora : hora) + ":00" : turno
      };

      if (!encontrados.length) {
        r.texto = "No tenemos aulas de ese tipo en la sede Lima Centro. Prueba con otro tipo de laboratorio.";
      } else if (!libres.length) {
        r.texto = "Encontré " + encontrados.length + " aula(s), pero ninguna está disponible ahora mismo: figuran en mantenimiento o fuera de servicio. Te las muestro igual para que veas el detalle.";
      } else {
        const t1 = UI.tipoDe(libres[0]);
        r.texto = "Hay " + libres.length + " aula(s) disponible(s)" +
          (tipo ? " de " + tipo.nombre : "") + (sede ? " en " + sede.nombre : "") +
          ". El bloque es de " + t1.bloques.map(function (b) { return UI.duracion(b); }).join(" o ") +
          ", e incluye " + UI.duracion(t1.apertura) + " de apertura y " + UI.duracion(t1.cierre) + " de revisión de materiales al final.";
      }
      r.accion = "laboratorios";
      r.sugerencias = ["¿Cuántos tenemos que ser?", "¿Qué equipos tiene?"];
      return r;
    }

    if (/reserv|separar|apartar/.test(t)) {
      r.texto = "Para reservar necesitas tu grupo armado: de 3 a 6 integrantes, todos matriculados en el ciclo " +
        D().ciclo.codigo + ". Agregas a tus compañeros con su código, eliges un bloque libre del calendario y el sistema te lo separa unos minutos mientras terminas.";
      r.accion = "reservas";
      r.sugerencias = ["¿Cuántos tenemos que ser?", "Busco un laboratorio de Cómputo"];
      return r;
    }
    if (/cuantos|integrante|grupo|solo|sola|individual/.test(t)) {
      r.texto = "De 3 a 6 integrantes. No hay reservas individuales ni de dos, así un laboratorio no queda tomado por una o dos personas; y el tope de 6 existe para que un grupo no se lleve todo el equipamiento del aula. La regla de una reserva por tipo cada tres días vale para todos los integrantes, no solo para quien reserva.";
      r.sugerencias = ["Quiero reservar", "Busco un laboratorio de Química"];
      return r;
    }
    if (/clase|seccion|profesor|docente|curso/.test(t)) {
      r.texto = "Los laboratorios también se usan para las clases del plan de estudios, que se repiten todas las semanas. En cada laboratorio hay un botón de horario donde ves qué horas están tomadas, con el curso, la sección y el docente. Esas horas salen en rojo en el calendario de reservas.";
      r.accion = "laboratorios";
      r.sugerencias = ["Quiero reservar", "Busco un laboratorio de Física"];
      return r;
    }
    if (/equipo|programa|software|instalado|computadora|maquina/.test(t)) {
      r.texto = "Cada laboratorio muestra su equipamiento antes de que reserves. En Química, Física, Medicina y Circuitos vas a ver los equipos e insumos con su cantidad; en Cómputo y Redes, además, la lista de programas instalados.";
      r.accion = "laboratorios";
      r.sugerencias = ["Busco un laboratorio de Cómputo", "¿Qué materiales me dan?"];
      return r;
    }
    if (/material|presta|proporciona|comprar|mandil|guante|lente|mascarilla/.test(t)) {
      const venta = enVenta().slice(0, 3).map(function (p) { return p.nombre + " (" + UI.soles(p.precio) + ")"; }).join(", ");
      r.texto = "Los instrumentos del aula te los presta el laboratorio y el encargado te los entrega al abrir. Lo de uso personal se compra al reservar: " + venta + ". Se paga al confirmar la compra en el portal de la universidad y te queda una boleta pegada a la reserva.";
      r.accion = "laboratorios";
      r.sugerencias = ["Quiero reservar", "¿Qué pasa si llego tarde?"];
      return r;
    }
    if (/tarde|tolerancia|10 min|falta|no llego|inasistencia/.test(t)) {
      r.texto = "Tienen diez minutos desde que empieza el bloque. Si el anfitrión no está marcado en la asistencia en ese tiempo, la reserva se cancela sola y se les avisa a todos. Los demás integrantes pueden llegar después, pero el anfitrión no.";
      r.sugerencias = ["¿Cuántos tenemos que ser?", "Quiero reservar"];
      return r;
    }
    if (/cancel|anular/.test(t)) {
      r.texto = "Puedes cancelar tu reserva desde el apartado Reservas mientras no haya empezado. Si la cancela el encargado o coordinación, te llega el motivo por una notificación.";
      r.accion = "reservas";
      r.sugerencias = ["Quiero reservar", "¿Qué pasa si llego tarde?"];
      return r;
    }
    if (/romp|daño|dano|rot[oa]|pagar|cobro|multa/.test(t)) {
      r.texto = "Si algo se rompe durante la práctica, el encargado lo registra y coordinación lo valoriza. El SAE te abre un hilo con el detalle y el monto, y puedes responderle ahí mismo si no estás de acuerdo. Nunca te van a pedir un pago por chat.";
      r.sugerencias = ["¿Qué materiales me dan?", "Quiero reservar"];
      return r;
    }
    if (/horario|hora|abre|cierra|atencion|mantenimiento|almuerzo|mediodia/.test(t)) {
      r.texto = "Cada aula tiene su propio horario de atención; la mayoría abre entre las 07:00 y las 21:00 o 22:00. Todas cierran dos horas al día por mantenimiento, a la hora de almuerzo: de 12:00 a 14:00 o de 13:00 a 15:00, según el aula. La duración del bloque no la eliges tú: la fija el tipo de laboratorio. Dime qué tipo buscas y te muestro los horarios reales.";
      r.accion = "laboratorios";
      r.sugerencias = ["Busco un laboratorio de Cómputo", "Busco un laboratorio de Química"];
      return r;
    }
    if (/hola|buenas|buenos dias|que tal|ayuda/.test(t)) {
      r.texto = "Hola. Te puedo ayudar a encontrar un laboratorio y a entender las reglas de la reserva. Dime qué tipo de práctica tienes.";
      r.sugerencias = ["Busco un laboratorio de Química", "¿Cuántos tenemos que ser?"];
      return r;
    }
    if (/gracias|ok|listo|perfecto/.test(t)) {
      r.texto = "De nada. Si te falta algo más, acá estoy.";
      r.sugerencias = ["Quiero reservar", "¿Qué materiales me dan?"];
      return r;
    }

    r.texto = "No estoy seguro de haber entendido. Puedo ayudarte con los tipos de laboratorio, los horarios, el equipamiento y las reglas de la reserva.";
    r.sugerencias = ["Busco un laboratorio de Química", "¿Cuántos tenemos que ser?", "Quiero reservar"];
    return r;
  }

  /* La burbuja. Se dibuja igual en Inicio y en Laboratorios; como cuelga
     del contenedor del apartado, desaparece al cambiar de pestaña, pero la
     conversación no se pierde: `asistente.js` la guarda y la vuelve a poner
     al regresar. Lo que se le pasa son las reglas de la reserva tal como las
     usa el formulario, para que el chat no tenga una copia propia. */
  function chatbot(ir) {
    return window.UTPLabsAsistente.crear({
      yo: UI.sesion("alumno"),
      ir: ir,
      guion: respuestaIA,
      reglas: {
        evaluarBloque: evaluarBloque,
        bloquesDelDia: bloquesDelDia,
        buscarIntegrante: buscarIntegrante,
        revisarEnvio: revisarEnvio,
        crearReserva: crearReserva,
        motivoNoReservable: motivoNoReservable,
        enVenta: enVenta,
        hayStock: hayStock,
        compraUniversidad: compraUniversidad,
        reservasVigentes: reservasVigentes,
        aulasDeTipo: aulasDeTipo,
        iso: iso
      },
      /* «Ver esos laboratorios»: deja el tipo puesto para que Laboratorios
         abra su panel al pintarse. */
      abrirTipo: function (tipoId) { filtros.tipo = tipoId ? String(tipoId) : ""; ir("laboratorios"); }
    });
  }

  /* =======================================================================
     Apartado: Inicio
     ======================================================================= */
  function reservasDe(u) {
    return UI.reservas()
      .filter(function (r) { return r.integrantes.indexOf(u.id) !== -1; })
      .sort(function (a, b) { return new Date(a.inicio) - new Date(b.inicio); });
  }

  /* Las que todavía le sirven al alumno: las que no terminaron y no están
     canceladas ni rechazadas. Una reserva cancelada o de la semana pasada en
     la portada de Inicio solo ocupa el lugar de la que sí viene. */
  function reservasVigentes(u) {
    const ahora = Date.now();
    return reservasDe(u).filter(function (r) {
      return ["EN_ESPERA", "APROBADA", "EN_CURSO"].indexOf(r.estado) !== -1 &&
             new Date(r.fin).getTime() >= ahora &&
             !UI.cancelacionPendiente(r);
    });
  }

  /* `reservasDe` ya viene ordenada por fecha, así que la primera vigente es
     la más cercana. */
  function proximaReserva(u) {
    return reservasVigentes(u)[0] || null;
  }

  /* La portada solo avisa cuál es la próxima y en qué estado está. Nada de
     tramos, integrantes ni código de reserva: todo eso está en Reservas, a un
     clic de acá, y repetirlo en la portada obligaba a leer una ficha entera
     para enterarse de un dato que cabe en dos líneas. */
  function tarjetaProxima(r, ir) {
    const lab = UI.laboratorio(r.laboratorioId);
    const tipo = UI.tipoDe(lab);

    return el("div", { clase: "panel" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("span", { clase: "antetitulo", texto: "Tu próxima reserva" }),
          el("h3", { clase: "mt-2", texto: lab.aula + " · " + tipo.nombre })
        ]),
        UI.estado(r.estado)
      ]),
      el("p", { clase: "sutil", texto: UI.rango(r.inicio, r.fin) + " · " + UI.sede(lab.sedeId).nombre }),
      el("div", { clase: "fila mt-4" }, [
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ver el detalle",
          onclick: function () { ir("reservas"); } })
      ])
    ]);
  }

  function pintarInicio(c, u, nav) {
    const ir = nav.ir;

    c.appendChild(el("span", { clase: "antetitulo", texto: "Laboratorios UTP" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Hola, " + u.nombres + "." }));
    if (UI.carreraDe(u)) c.appendChild(el("p", { clase: "mini mt-1", texto: UI.carreraDe(u).nombre }));
    c.appendChild(el("p", { clase: "vista-intro", texto: "Reserva en grupos de " + UI.GRUPO_MIN + " a " + UI.GRUPO_MAX + "." }));

    /* Lo primero, si hay algo que le cierra el laboratorio. Va arriba de la
       próxima reserva a propósito: es lo que explica por qué el botón de
       reservar no va a funcionar, y enterarse después de intentarlo es peor. */
    const acceso = UI.accesoDeAlumno(u);
    if (!acceso.ok) {
      c.appendChild(el("div", { clase: "mt-5" }, [
        panelSinAcceso(acceso, { irAMensajes: function () { ir("mensajes"); } })
      ]));
    }

    const prox = proximaReserva(u);
    c.appendChild(el("div", { clase: "mt-5" }, [
      prox
        ? tarjetaProxima(prox, ir)
        : UI.vacio("No tienes ninguna reserva próxima",
            "Aquí verás tus reservas.",
            el("button", { clase: "btn btn-primario", type: "button", texto: "Buscar un laboratorio",
              onclick: function () { ir("laboratorios"); } }))
    ]));

    c.appendChild(el("div", { clase: "rejilla rejilla-2 mt-5" }, [
      el("button", { clase: "tarjeta tarjeta-viva", type: "button", estilo: "text-align:left",
        onclick: function () { ir("laboratorios"); } }, [
        el("h3", {}, [UI.icono("fa-flask"), document.createTextNode(" Laboratorios")]),
        el("p", { clase: "sutil mt-2", texto: "Aulas, equipos y horarios." })
      ]),
      el("button", { clase: "tarjeta tarjeta-viva", type: "button", estilo: "text-align:left",
        onclick: function () { ir("reservas"); } }, [
        el("h3", {}, [UI.icono("fa-calendar-check"), document.createTextNode(" Reservas")]),
        el("p", { clase: "sutil mt-2", texto: "Arma tu grupo y reserva." })
      ])
    ]));

    c.appendChild(chatbot(ir));
  }

  /* =======================================================================
     Apartado: Laboratorios — primer nivel, los tipos
     ======================================================================= */
  function iso(d) {
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  /* La tarjeta responde una sola pregunta: qué es y si hay aula libre. La
     duración del bloque y la modalidad —«Bloque fijo» / «Por horas»— salieron
     de acá: son vocabulario del reglamento, no algo que ayude a elegir entre
     Química y Física, y están donde importan, en el panel del laboratorio y
     en el paso 1 de la reserva. */
  function tarjetaTipo(tipo, ir) {
    const aulas = aulasDeTipo(tipo.id);
    const disponibles = aulas.filter(function (l) { return l.estado === "DISPONIBLE"; }).length;

    return el("button", {
      clase: "tarjeta tarjeta-foto tarjeta-viva tipo-lab", type: "button",
      "aria-label": "Ver el laboratorio de " + tipo.nombre,
      onclick: function () { abrirPanelLaboratorio(tipo, null, ir); }
    }, [
      el("img", { src: "../comun/img/" + aulas[0].img, alt: "Laboratorio de " + tipo.nombre, loading: "lazy" }),
      el("div", { clase: "tarjeta-foto-cuerpo" }, [
        el("div", { clase: "tarjeta-cabeza" }, [
          el("div", {}, [
            el("h3", { texto: tipo.nombre }),
            /* Sin la sede: es una sola, y repetirla en las seis tarjetas no
               dice nada que el encabezado de la página no haya dicho ya. */
            el("p", { clase: "mini", texto: aulas.length + (aulas.length === 1 ? " aula" : " aulas") })
          ]),
          UI.estado(disponibles ? "DISPONIBLE" : "NO_DISPONIBLE",
            disponibles + " de " + aulas.length + " disponible" + (disponibles === 1 ? "" : "s"))
        ]),
        el("div", { clase: "tarjeta-pie" }, [
          el("span", { clase: "fuerte" }, [document.createTextNode("Ver el laboratorio "), UI.icono("fa-arrow-right")])
        ])
      ])
    ]);
  }

  function pintarLaboratorios(c, u, nav) {
    const ir = nav.ir;
    const hoy = new Date();
    const tope = new Date(); tope.setDate(tope.getDate() + 14);

    c.appendChild(el("span", { clase: "antetitulo", texto: "Sede Lima Centro" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "¿Qué laboratorio deseas reservar?" }));
    /* Solo los de su carrera: un alumno de Psicología no ve Redes. La
       carrera se dice arriba, para que la lista corta no parezca un error. */
    const suCarrera = UI.carreraDe(u);
    c.appendChild(el("p", { clase: "vista-intro", texto: suCarrera ? "Los de " + suCarrera.nombre + "." : "Elige una categoría." }));

    /* Los filtros se quitaron. Eran cinco —sede, tipo, aula, día y hora— y
       ninguno decidía nada que la propia pantalla no decidiera mejor: la sede
       es una sola, y el tipo, el aula, el día y la hora se eligen dentro de la
       reserva, donde además se ve qué está libre. Un filtro que devuelve
       siempre la misma lista es ruido con aspecto de función. */
    /* Sin el recuento de "6 tipos de laboratorio, 8 aulas": la rejilla que
       viene debajo ya se cuenta sola de un vistazo, y cada tarjeta dice
       cuántas aulas tiene y cuántas están disponibles. */
    const resultados = el("div", { clase: "rejilla rejilla-fichas" });

    c.appendChild(resultados);
    c.appendChild(chatbot(ir));

    /* Hoy los datos son síncronos: salen de `datos.js` y están en memoria,
       así que no hay estado de carga que mostrar. Cuando esto sea
       `GET /api/laboratorios`, acá entran los otros dos estados:
       `UI.cargando()` mientras responde y un aviso con reintento si falla. */
    function pintarResultados() {
      UI.vaciar(resultados);
      const tipos = D().tiposLaboratorio.filter(function (t) {
        return aulasDeTipo(t.id).length > 0 && UI.usaTipo(u, t.id);
      });

      if (!tipos.length) {
        resultados.appendChild(suCarrera
          ? UI.vacio("Tu carrera no usa laboratorios", suCarrera.nombre + ".")
          : UI.vacio("Falta tu carrera", "El SAE debe registrarla."));
        return;
      }

      tipos.forEach(function (t) { resultados.appendChild(tarjetaTipo(t, ir)); });

      /* El chatbot puede haber mandado a ver un tipo concreto. En vez de
         filtrar la lista y esconder el resto, se abre ese laboratorio
         directamente: es lo que el botón del chat prometió. */
      if (filtros.tipo) {
        const pedido = tipos.find(function (t) { return t.id === Number(filtros.tipo); });
        filtros.tipo = "";
        if (pedido) abrirPanelLaboratorio(pedido, null, ir);
      }
    }

    pintarResultados();
  }

  /* =======================================================================
     Apartado: Reservas
     -----------------------------------------------------------------------
     La pantalla más grande del portal. Cuatro pasos —laboratorio,
     integrantes, horario y envío—, la retención con su contador, la compra
     con la compra simulada, y abajo el panel de cada reserva ya hecha.
     ======================================================================= */

  /* El borrador vive entre pestañas: si el alumno se va a Laboratorios a
     mirar un horario y vuelve, no pierde el grupo que ya armó. */
  /* `elementos`: { equipamientoId: cantidad } de lo que el grupo va a tomar
     del aula. Vacío en los tipos que no prestan elementos. */
  const borrador = { laboratorioId: null, duracion: null, integrantes: [], elementos: {}, bloque: null, retenidoHasta: 0 };

  function elementosElegidos() {
    return Object.keys(borrador.elementos)
      .filter(function (id) { return borrador.elementos[id] > 0; })
      .map(function (id) { return { equipamientoId: Number(id), cantidad: borrador.elementos[id] }; });
  }
  let temporizador = null;

  /* `utplabs.reserva.retencion=7m` en la configuración del servicio: el
     documento dice "entre 5 y 7 minutos" y el valor puesto es el tope. */
  const RETENCION_MS = 7 * 60 * 1000;

  function detenerTemporizador() {
    if (temporizador) { clearInterval(temporizador); temporizador = null; }
  }

  function soltarRetencion() {
    borrador.bloque = null;
    borrador.retenidoHasta = 0;
    detenerTemporizador();
  }

  /* ---------- Regla de los 3 días ----------
     Vale para todos los integrantes, no solo para el anfitrión: por eso se
     recorre el grupo entero y se dice de quién es el choque.

     Solo cuentan las reservas que todavía están por delante: en espera de
     revisión o aprobadas y sin empezar. Las que ya se cumplieron o están
     transcurriendo ahora mismo dejaron de contar, y ahí estaba el problema:
     la sesión de laboratorio que el alumno tenía hoy le cerraba los tres
     días siguientes, así que una práctica de la mañana le impedía reservar
     en toda su semana de clase. El cupo lo consume lo que está reservado
     hacia adelante, que es lo que la regla quiere repartir.

     La excepción que sí mira hacia atrás es la inasistencia: una reserva
     cancelada porque el grupo no se presentó sigue ocupando el cupo, porque
     es la penalización por no ir y no se puede esquivar dejándola vencer. */
  function choqueTresDias(integrantes, tipoId, fecha) {
    const limite = 3 * 24 * 3600 * 1000;
    const ahora = Date.now();
    const cuentan = ["EN_ESPERA", "APROBADA"];
    for (let i = 0; i < integrantes.length; i++) {
      const id = integrantes[i];
      const choque = UI.reservas().find(function (r) {
        if (r.integrantes.indexOf(id) === -1) return false;
        const l = UI.laboratorio(r.laboratorioId);
        if (!l || l.tipoId !== tipoId) return false;
        const porDelante = cuentan.indexOf(r.estado) !== -1 && new Date(r.inicio).getTime() > ahora;
        const noSePresento = r.estado === "CANCELADA" && r.cancelacion && r.cancelacion.origen === "INASISTENCIA";
        if (!porDelante && !noSePresento) return false;
        return Math.abs(new Date(r.inicio).getTime() - fecha.getTime()) < limite;
      });
      if (choque) return { usuarioId: id, reserva: choque };
    }
    return null;
  }

  /* ---------- Estado de un bloque del minicalendario ----------
     Verde libre, rojo ocupado y blanco no reservable. El blanco cubre siete
     casos distintos y cada uno dice cuál es: un bloque apagado sin motivo
     es una pared. El mantenimiento diario va en blanco y no en rojo: no lo
     ocupa nadie, es que el aula cierra. */
  function evaluarBloque(lab, tipo, inicio, fin, integrantes) {
    const ahora = Date.now();
    const ciclo = D().ciclo;

    if (inicio.getTime() < ahora) return { estado: "CERRADO", motivo: "Ya pasó." };
    /* El domingo no se atiende. La celda del calendario ya lo dice y ni
       siquiera dibuja los bloques, pero la regla tiene que estar también acá:
       es la función que responde si un bloque se puede tomar, y quien la
       llame sin pasar por esa celda tiene que recibir la misma respuesta. */
    if (!UI.atiendeEl(inicio)) return { estado: "CERRADO", motivo: "Los domingos no hay atención: las aulas abren de lunes a sábado." };
    if (inicio.getTime() - ahora < 3600000) return { estado: "CERRADO", motivo: "Se reserva con una hora de anticipación como mínimo." };
    if (ciclo.estado !== "ABIERTO") return { estado: "CERRADO", motivo: "El ciclo " + ciclo.codigo + " no está abierto para reservas." };
    if (inicio < new Date(ciclo.inicio) || fin > new Date(ciclo.fin)) return { estado: "CERRADO", motivo: "Fuera del ciclo académico." };
    if (lab.estado !== "DISPONIBLE") return { estado: "CERRADO", motivo: motivoNoReservable(lab) };
    const cierre = UI.cierreEn(lab.id, inicio, fin);
    if (cierre) {
      return { estado: "CERRADO", motivo: "Laboratorio cerrado" + (cierre.hasta ? " hasta el " + UI.fechaLarga(cierre.hasta) : "") + ": " + cierre.motivo.toLowerCase() + "." };
    }
    const mant = UI.mantenimientoEn(lab.id, inicio, fin);
    if (mant) {
      return { estado: "CERRADO", motivo: "Mantenimiento diario del aula, de " + mant.inicio + " a " + mant.fin + "." };
    }

    const clase = UI.claseEn(lab.id, inicio, fin);
    if (clase) {
      return { estado: "OCUPADO",
        motivo: "Clase de " + clase.curso + ", sección " + clase.seccion + ", con " + clase.docente + "." };
    }

    const otra = UI.reservaEn(lab.id, inicio, fin);
    if (otra) return { estado: "OCUPADO", motivo: "Otro grupo ya tiene este bloque." };

    const choque = choqueTresDias(integrantes, tipo.id, inicio);
    if (choque) {
      const quien = choque.usuarioId === integrantes[0] ? "Ya tienes" : UI.nombre(choque.usuarioId) + " ya tiene";
      return { estado: "CERRADO",
        motivo: quien + " una reserva de " + tipo.nombre + " el " + UI.fechaLarga(choque.reserva.inicio) +
          ". Solo se puede una por tipo cada tres días." };
    }

    return { estado: "LIBRE", motivo: "" };
  }

  function bloquesDelDia(lab, tipo, fecha, duracion, integrantes) {
    const abre = UI.minutosDe(lab.apertura), cierra = UI.minutosDe(lab.cierre);
    const lista = [];
    for (let m = abre; m + duracion <= cierra; m += duracion) {
      const inicio = new Date(fecha); inicio.setHours(0, m, 0, 0);
      const fin = new Date(inicio.getTime() + duracion * 60000);
      const r = evaluarBloque(lab, tipo, inicio, fin, integrantes);
      lista.push({ inicio: inicio, fin: fin, estado: r.estado, motivo: r.motivo });
    }
    return lista;
  }

  /* ---------- Validación de un integrante ----------
     `grupo` son los ids que ya están en el grupo, con el anfitrión primero.
     El formulario pasa su borrador; el asistente de IA, el grupo que va
     armando en la conversación. Las reglas son las mismas para los dos. */
  function buscarIntegrante(codigo, u, lab, grupo) {
    grupo = grupo || borrador.integrantes;
    const c = String(codigo || "").trim().toUpperCase();
    if (!c) return { ok: false, mensaje: "Escribe el código de tu compañero." };
    if (!/^U\d{8}$/.test(c)) {
      return { ok: false, mensaje: "El código no tiene el formato correcto: la letra U y ocho dígitos, como U99000002." };
    }
    if (grupo.length >= UI.GRUPO_MAX) {
      return { ok: false, mensaje: "El grupo llegó al tope de " + UI.GRUPO_MAX + " integrantes. " +
        "Es el máximo para que un solo grupo no se lleve todo el equipamiento del aula." };
    }
    const persona = D().usuarios.find(function (x) { return x.codigo.toUpperCase() === c && x.rol === "ALUMNO"; });
    if (!persona) return { ok: false, mensaje: "Ese código no figura en el padrón de alumnos." };
    if (persona.id === u.id) return { ok: false, mensaje: "Ese es tu código: ya estás en el grupo como anfitrión." };
    if (grupo.indexOf(persona.id) !== -1) return { ok: false, mensaje: "Ya está en el grupo." };
    if (!persona.activo) return { ok: false, mensaje: "Esa cuenta todavía no está activada. Tiene que activarla con el enlace que le mandó el SAE." };
    if (!persona.matriculado) return { ok: false, mensaje: "No figura matriculado en el ciclo " + D().ciclo.codigo + "." };
    /* Un compañero con el acceso cerrado no puede entrar al laboratorio, así
       que tampoco puede ir en el grupo: si se dejara agregar, la solicitud
       se rechazaría en la aprobación y el grupo perdería el horario por algo
       que se podía decir acá. No se dice de quién es la deuda ni cuánto
       debe: eso es de él, no del que está armando el grupo. */
    const acceso = UI.accesoDeAlumno(persona);
    if (!acceso.ok) {
      return { ok: false, mensaje: persona.nombres + " " + persona.apellidos + " tiene el acceso a los laboratorios " +
        "restringido y no puede ir en el grupo. Tiene que resolverlo con el SAE antes de que puedan reservar juntos." };
    }
    /* Un compañero de otra carrera no puede ir en el grupo: el laboratorio
       es de las carreras que lo usan en sus cursos (`datos.carreras`). */
    if (lab) {
      const fuera = UI.motivoCarrera(persona, lab.tipoId, persona.nombres + " " + persona.apellidos);
      if (fuera) return { ok: false, mensaje: fuera + " No puede ir en este grupo." };
    }
    /* Y el tope del aula, que en las chicas es más bajo que el tope de seis. */
    if (lab && grupo.length >= lab.capacidad) {
      return { ok: false, mensaje: "El aula " + lab.aula + " admite " + lab.capacidad + " personas y el grupo ya llegó a ese número." };
    }
    return { ok: true, usuario: persona };
  }

  /* ---------- Las reglas del envío, en un solo lugar ----------
     Última comprobación contra el estado real antes de crear la reserva. La
     usan el formulario (`enviarSolicitud`) y el asistente de IA, así que una
     reserva pedida por el chat pasa exactamente por las mismas reglas que una
     pedida con el formulario. `paso` dice qué parte falló, para que cada
     pantalla reaccione a su manera. */
  function revisarEnvio(lab, tipo, inicio, fin, integrantes, elementos) {
    /* Lo primero, el acceso de todo el grupo: una deuda puede haberse
       bloqueado mientras la pantalla estaba abierta, y el que la tiene puede
       ser cualquiera de los integrantes, no solo el anfitrión. */
    const cerrados = integrantes.map(function (id) {
      const p = UI.usuario(id);
      return p && UI.accesoDeAlumno(p).ok ? null : (p || { nombres: "Un integrante" });
    }).filter(Boolean);
    if (cerrados.length) {
      return { ok: false, paso: "acceso", mensaje: cerrados.length === 1
        ? cerrados[0].nombres + " tiene el acceso a los laboratorios restringido: quítalo del grupo o espera a que lo resuelva con el SAE."
        : "Acceso restringido: " + cerrados.map(function (p) { return p.nombres; }).join(", ") + "." };
    }
    /* La carrera: el laboratorio es solo de las carreras que lo usan, y vale
       para todo el grupo, empezando por el anfitrión. */
    const fueraDeCarrera = integrantes.map(UI.usuario).filter(function (p) { return p && !UI.usaTipo(p, tipo.id); });
    if (fueraDeCarrera.length) {
      return { ok: false, paso: "carrera", mensaje: fueraDeCarrera[0].id === integrantes[0]
        ? UI.motivoCarrera(fueraDeCarrera[0], tipo.id)
        : "El laboratorio de " + tipo.nombre + " no es de la carrera de " +
          fueraDeCarrera.map(function (p) { return p.nombres; }).join(", ") + ": quítalo del grupo." };
    }
    /* El tamaño del grupo también se comprueba acá, no solo con el botón
       apagado: es la regla que el servidor haría valer sobre POST /api/reservas,
       y una petición armada a mano no pasa por el botón. De 3 a 6, sin
       repetidos, y sin pasar lo que admite el aula. */
    const unicos = integrantes.filter(function (id, i) { return integrantes.indexOf(id) === i; });
    if (unicos.length !== integrantes.length) {
      return { ok: false, paso: "grupo", mensaje: "Hay un integrante repetido en el grupo." };
    }
    if (integrantes.length < UI.GRUPO_MIN || integrantes.length > UI.GRUPO_MAX) {
      return { ok: false, paso: "grupo", mensaje: "El grupo va de " + UI.GRUPO_MIN + " a " + UI.GRUPO_MAX + "." };
    }
    if (lab.capacidad && integrantes.length > lab.capacidad) {
      return { ok: false, paso: "grupo", mensaje: "El aula " + lab.aula + " admite " + lab.capacidad + " personas." };
    }
    const r = evaluarBloque(lab, tipo, inicio, fin, integrantes);
    if (r.estado !== "LIBRE") return { ok: false, paso: "bloque", mensaje: "Bloque ocupado: " + r.motivo };
    /* Los elementos se validan como lo haría el servidor: que se presten en
       esa aula y que no se pidan más de los que hay. */
    const pedidos = UI.validarElementos(lab, elementos);
    if (!pedidos.ok) return { ok: false, paso: "elementos", mensaje: UI.textoError(pedidos) };
    return { ok: true, elementos: pedidos.elementos };
  }

  /* Crea la reserva ya revisada. `canal` es WEB para el formulario y CHATBOT
     para el asistente: coordinación lo ve en su buzón («Por el chatbot»). */
  function crearReserva(lab, u, inicio, fin, integrantes, elementos, canal) {
    const id = UI.nuevaReservaId();
    const nueva = UI.guardarReserva({
      id: id,
      codigo: UI.codigoReserva(id),
      laboratorioId: lab.id,
      anfitrionId: u.id,
      encargadoId: null,
      inicio: inicio,
      fin: fin,
      estado: "EN_ESPERA",
      canal: canal,
      integrantes: integrantes.slice(),
      asistencia: {},
      elementos: elementos
    });
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("RESERVA_EN_ESPERA", u.id, nueva.id);
    /* Al anfitrión, «tu solicitud está en revisión»; a los demás, «te sumaron». */
    if (window.UTPLabsCorreo) window.UTPLabsCorreo.reservaEnviada(nueva);
    return nueva;
  }

  /* ---------- El .ics, generado de verdad con un Blob ---------- */
  function escaparIcs(t) {
    return String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  }

  function descargarIcs(r) {
    const lab = UI.laboratorio(r.laboratorioId);
    const tipo = UI.tipoDe(lab);
    const z = function (n) { return String(n).padStart(2, "0"); };
    const utc = function (f) {
      f = new Date(f);
      return f.getUTCFullYear() + z(f.getUTCMonth() + 1) + z(f.getUTCDate()) + "T" +
             z(f.getUTCHours()) + z(f.getUTCMinutes()) + "00Z";
    };
    const texto = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//UTPLabs//Reserva de laboratorio//ES", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:" + r.codigo + "@personal.example.org",
      "DTSTAMP:" + utc(new Date()),
      "DTSTART:" + utc(r.inicio),
      "DTEND:" + utc(r.fin),
      "SUMMARY:" + escaparIcs("Laboratorio de " + tipo.nombre + " · aula " + lab.aula),
      "LOCATION:" + escaparIcs(lab.aula + ", " + UI.sede(lab.sedeId).nombre),
      "DESCRIPTION:" + escaparIcs("Reserva " + r.codigo + ". Anfitrión: " + UI.nombre(r.anfitrionId) +
        ". Integrantes: " + r.integrantes.map(function (i) { return UI.nombre(i); }).join(", ") +
        ". Hay 10 minutos de tolerancia desde el inicio del bloque."),
      "END:VEVENT", "END:VCALENDAR"
    ].join("\r\n");

    const url = URL.createObjectURL(new Blob([texto], { type: "text/calendar;charset=utf-8" }));
    const a = el("a", { href: url, download: r.codigo + ".ics" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  /* ---------- El pago de la universidad (simulado) ----------
     UTPLabs no cobra: el alumno paga en la ventana de pago de la
     universidad y vuelve con la respuesta. La ventana ofrece lo que se usa
     en el Perú para pagar por internet: Yape o Plin con el código QR, o una
     tarjeta de débito o de crédito.

     Todo es una simulación y la ventana lo dice. Con QR, «Validar el pago»
     siempre aprueba. Con tarjeta, el resultado lo decide la tabla de
     tarjetas de prueba (`TARJETAS_PRUEBA`, documentada en «TARJETAS DE
     PRUEBA - UTPLabs.txt»): aprobada, bloqueada o sin saldo. De la tarjeta
     no se guarda más que la marca, el tipo y los últimos cuatro dígitos,
     como haría cualquier comercio: el número completo y el CVV no salen de
     esta ventana.

     Acá no se dice «pasarela» en ninguna parte, y es a propósito: es la
     palabra del que programa el cobro, no la del que compra un mandil. Lo
     que el alumno hace es pagar.

     `alVolver(aceptada, motivo, comentario, metodo, pago)` registra el
     resultado y devuelve lo que devolvió `UI.resultadoCompra()`. Se llama
     una sola vez por compra: con el pago aprobado, o al salir después de un
     rechazo, que queda registrado con su motivo. Salir sin intentar no
     registra nada: es como cerrar la pestaña del banco. */
  const TARJETAS_PRUEBA = {
    "4111111111111111": { marca: "Visa", tipo: "CREDITO", cvv: "123", resultado: "APROBADA" },
    "4005550000000019": { marca: "Visa", tipo: "DEBITO", cvv: "456", resultado: "APROBADA" },
    "5555555555554444": { marca: "Mastercard", tipo: "CREDITO", cvv: "321", resultado: "APROBADA" },
    "5200828282828210": { marca: "Mastercard", tipo: "DEBITO", cvv: "654", resultado: "APROBADA" },
    "378282246310005": { marca: "American Express", tipo: "CREDITO", cvv: "1234", resultado: "APROBADA" },
    "30569309025904": { marca: "Diners Club", tipo: "CREDITO", cvv: "789", resultado: "APROBADA" },
    "4111110000000013": { marca: "Visa", tipo: "CREDITO", cvv: "111", resultado: "BLOQUEADA" },
    "5105105105105100": { marca: "Mastercard", tipo: "DEBITO", cvv: "222", resultado: "BLOQUEADA" },
    "371449635398431": { marca: "American Express", tipo: "CREDITO", cvv: "3333", resultado: "BLOQUEADA" },
    "4000000000009995": { marca: "Visa", tipo: "DEBITO", cvv: "999", resultado: "SALDO_INSUFICIENTE" },
    "5555550000004442": { marca: "Mastercard", tipo: "CREDITO", cvv: "888", resultado: "SALDO_INSUFICIENTE" },
    "36227206271667": { marca: "Diners Club", tipo: "CREDITO", cvv: "777", resultado: "SALDO_INSUFICIENTE" }
  };

  /* Cada rechazo con lo que lee el alumno y el motivo con el que queda la
     compra, que es uno de la lista de `motivos.RECHAZO_COMPRA`. */
  const RECHAZOS_TARJETA = {
    BLOQUEADA: { motivo: "Tarjeta vencida o bloqueada", texto: "Tu tarjeta está bloqueada. Llama a tu banco." },
    SALDO_INSUFICIENTE: { motivo: "Fondos insuficientes", texto: "Saldo insuficiente." },
    NO_AUTORIZADA: { motivo: "El banco no autorizó el pago", texto: "El banco no autorizó el pago." },
    DATOS_INCORRECTOS: { motivo: "Datos de pago incorrectos", texto: "Los datos no coinciden." },
    OTRO_TIPO: { motivo: "Datos de pago incorrectos", texto: "Ese no es el tipo de tu tarjeta." }
  };

  /* La marca sale de los primeros dígitos, como en cualquier formulario de
     pago, y con ella el largo del número y del CVV. */
  function marcaTarjeta(numero) {
    if (/^4/.test(numero)) return { marca: "Visa", largo: 16, cvv: 3, grupos: [4, 4, 4, 4] };
    if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(numero)) return { marca: "Mastercard", largo: 16, cvv: 3, grupos: [4, 4, 4, 4] };
    if (/^3[47]/.test(numero)) return { marca: "American Express", largo: 15, cvv: 4, grupos: [4, 6, 5] };
    if (/^3(0[0-5]|[68])/.test(numero)) return { marca: "Diners Club", largo: 14, cvv: 3, grupos: [4, 6, 4] };
    return null;
  }

  /* El dígito verificador (Luhn): descarta un número mal copiado antes de
     «mandarlo al banco», igual que lo hace un formulario de pago real. */
  function luhn(numero) {
    let suma = 0;
    for (let i = 0; i < numero.length; i++) {
      let d = Number(numero[numero.length - 1 - i]);
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      suma += d;
    }
    return numero.length > 0 && suma % 10 === 0;
  }

  function agruparTarjeta(numero) {
    const m = marcaTarjeta(numero);
    const grupos = m ? m.grupos : [4, 4, 4, 4];
    const partes = [];
    let i = 0;
    grupos.forEach(function (g) { if (i < numero.length) { partes.push(numero.slice(i, i + g)); i += g; } });
    return partes.join(" ");
  }

  function botonesSegmento(opciones, elegido, etiqueta, alElegir) {
    const caja = el("div", { clase: "segmentado pago-segmentado", role: "group", "aria-label": etiqueta });
    opciones.forEach(function (o) {
      caja.appendChild(el("button", { type: "button", clase: "segmento" + (o.id === elegido ? " activo" : ""),
        "aria-pressed": o.id === elegido ? "true" : "false",
        onclick: function (ev) {
          Array.prototype.forEach.call(caja.children, function (b) {
            const activo = b === ev.currentTarget;
            b.classList.toggle("activo", activo);
            b.setAttribute("aria-pressed", activo ? "true" : "false");
          });
          alElegir(o.id);
        } }, [o.icono ? UI.icono(o.icono) : null, document.createTextNode((o.icono ? " " : "") + o.texto)]));
    });
    return caja;
  }

  function compraUniversidad(detalle, total, alVolver, metodoInicial) {
    let medio = metodoInicial === "Tarjeta" ? "TARJETA" : "QR";
    let app = metodoInicial === "Plin" ? "Plin" : "Yape";
    let tipo = "DEBITO";
    let rechazo = null;     // el último rechazo, para registrarlo si sale sin pagar
    let terminado = false;  // ya se llamó a alVolver
    let ocupado = false;
    let cerrada = false;

    const estado = el("div", { role: "status", "aria-live": "polite" });
    const zonaQR = el("div", { clase: "pago-zona" });
    const zonaTarjeta = el("div", { clase: "pago-zona" });
    const pie = el("div", { clase: "fila-apretada pago-pie" });
    const cuerpo = el("div", { clase: "pago" });

    /* ---- Lo que se paga, plegado: el total ya está en el título ---- */
    const resumen = el("details", { clase: "desglose" }, [
      el("summary", {}, [
        el("span", { clase: "crece", texto: "Lo que pagas" }),
        el("span", { clase: "mini", texto: detalle.length + (detalle.length === 1 ? " producto" : " productos") }),
        UI.icono("fa-chevron-down", "desglose-flecha")
      ]),
      el("div", { clase: "desglose-cuerpo" }, [
        el("ul", { clase: "lista-filas" }, detalle.map(function (d) {
          const p = UI.producto(d.productoId);
          return el("li", {}, [
            el("span", { clase: "crece", texto: p.nombre + " × " + d.cantidad }),
            el("span", { clase: "mono", texto: UI.soles(d.cantidad * d.precio) })
          ]);
        }))
      ])
    ]);

    const selector = botonesSegmento([
      { id: "QR", texto: "Yape o Plin", icono: "fa-qrcode" },
      { id: "TARJETA", texto: "Tarjeta", icono: "fa-credit-card" }
    ], medio, "Cómo vas a pagar", function (id) { medio = id; mostrarMedio(); });

    /* ---- Yape o Plin, con el código QR ---- */
    UI.poner(zonaQR, [
      botonesSegmento([{ id: "Yape", texto: "Yape" }, { id: "Plin", texto: "Plin" }], app, "Aplicativo",
        function (id) { app = id; }),
      el("p", { clase: "mini", texto: "Pago simulado. Selecciona Validar el pago para continuar." }),
      el("div", { clase: "aviso" }, [UI.icono("fa-circle-info"),
        el("span", { texto: "Simulación: valida sin pagar." })])
    ]);

    /* ---- Tarjeta de débito o de crédito ---- */
    const numero = el("input", { type: "text", id: "pgNumero", inputmode: "numeric", autocomplete: "off",
      maxlength: "19", placeholder: "0000 0000 0000 0000", spellcheck: "false" });
    const marca = el("span", { clase: "pago-marca", "aria-live": "polite" });
    const titular = el("input", { type: "text", id: "pgTitular", autocomplete: "off", maxlength: "40",
      placeholder: "Como figura en la tarjeta", spellcheck: "false" });
    const vence = el("input", { type: "text", id: "pgVence", inputmode: "numeric", autocomplete: "off",
      maxlength: "5", placeholder: "MM/AA" });
    const cvv = el("input", { type: "password", id: "pgCvv", inputmode: "numeric", autocomplete: "off",
      maxlength: "4", placeholder: "123" });
    const cuotas = el("select", { id: "pgCuotas" }, [1, 2, 3, 6, 12].map(function (n) {
      return el("option", { value: String(n), texto: n === 1 ? "Sin cuotas" : n + " cuotas de " + UI.soles(total / n) });
    }));
    const campoCuotas = UI.campo(cuotas, { etiqueta: "Cuotas", ayuda: "Solo con crédito." });
    campoCuotas.hidden = true;
    const errores = {};
    function campoCon(nodo, op) {
      const error = el("p", { clase: "campo-error", hidden: true });
      errores[nodo.id] = error;
      const c = UI.campo(nodo, op);
      c.appendChild(error);
      return c;
    }

    numero.addEventListener("input", function () {
      const limpio = numero.value.replace(/\D/g, "").slice(0, 16);
      numero.value = agruparTarjeta(limpio);
      const m = marcaTarjeta(limpio);
      marca.textContent = m ? m.marca : "";
      cvv.maxLength = m ? m.cvv : 4;
      errores.pgNumero.hidden = true;
    });
    titular.addEventListener("input", function () { titular.value = titular.value.toUpperCase(); errores.pgTitular.hidden = true; });
    vence.addEventListener("input", function () {
      const d = vence.value.replace(/\D/g, "").slice(0, 4);
      vence.value = d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
      errores.pgVence.hidden = true;
    });
    cvv.addEventListener("input", function () { cvv.value = cvv.value.replace(/\D/g, ""); errores.pgCvv.hidden = true; });

    UI.poner(zonaTarjeta, [
      el("div", {}, [
        el("span", { clase: "etiqueta-campo", texto: "Tipo de tarjeta" }),
        botonesSegmento([{ id: "DEBITO", texto: "Débito" }, { id: "CREDITO", texto: "Crédito" }], tipo, "Tipo de tarjeta",
          function (id) { tipo = id; campoCuotas.hidden = id !== "CREDITO"; if (id !== "CREDITO") cuotas.value = "1"; })
      ]),
      el("div", { clase: "pago-numero" }, [campoCon(numero, { etiqueta: "Número de tarjeta", ayuda: "Visa, Mastercard, Amex o Diners." }), marca]),
      campoCon(titular, { etiqueta: "Nombre del titular", ayuda: "Ejemplo: DIANA QUISPE ROJAS." }),
      el("div", { clase: "campos-2" }, [
        campoCon(vence, { etiqueta: "Vence", ayuda: "Mes y año: 08/29." }),
        campoCon(cvv, { etiqueta: "CVV", ayuda: "Al reverso: 3 o 4 dígitos." })
      ]),
      campoCuotas,
      el("div", { clase: "aviso aviso-espera" }, [UI.icono("fa-shield-halved"),
        el("span", { texto: "Usa una tarjeta de prueba." })])
    ]);

    function errorEn(nodo, texto) {
      const e = errores[nodo.id];
      e.hidden = false;
      e.textContent = texto;
      return false;
    }

    /* Lo que revisa el formulario antes de «mandar» nada al banco. */
    function revisarTarjeta() {
      const n = numero.value.replace(/\D/g, "");
      const m = marcaTarjeta(n);
      let ok = true;
      if (!m) ok = errorEn(numero, "No reconocemos la tarjeta: revisa los primeros dígitos.");
      else if (n.length !== m.largo || !luhn(n)) ok = errorEn(numero, "El número está incompleto o mal escrito.");
      if (titular.value.trim().length < 5 || !/\s/.test(titular.value.trim())) ok = errorEn(titular, "Escribe el nombre y el apellido del titular.") && ok;
      const v = /^(\d{2})\/(\d{2})$/.exec(vence.value);
      const mes = v ? Number(v[1]) : 0;
      if (!v || mes < 1 || mes > 12) ok = errorEn(vence, "Usa el formato MM/AA.") && ok;
      else {
        const finDeMes = new Date(2000 + Number(v[2]), mes, 1);
        if (finDeMes <= new Date()) ok = errorEn(vence, "La tarjeta está vencida.") && ok;
      }
      if (cvv.value.length !== (m ? m.cvv : 3)) ok = errorEn(cvv, "El CVV tiene " + (m ? m.cvv : 3) + " dígitos.") && ok;
      return ok ? { numero: n, marca: m.marca } : null;
    }

    /* ---- Lo que pasa al apretar el botón ---- */
    function pintarPie() {
      UI.vaciar(pie);
      if (terminado) {
        pie.appendChild(el("button", { clase: "btn btn-primario", type: "button", texto: "Listo", onclick: function () { vista.cerrar(); } }));
        return;
      }
      pie.appendChild(el("button", { clase: "btn btn-linea", type: "button",
        texto: rechazo ? "Salir sin pagar" : "Cancelar", disabled: ocupado, onclick: function () { vista.cerrar(); } }));
      pie.appendChild(el("button", { clase: "btn btn-primario", type: "button", disabled: ocupado,
        texto: ocupado ? (medio === "QR" ? "Validando…" : "Procesando…") : medio === "QR" ? "Validar el pago" : "Pagar " + UI.soles(total),
        onclick: medio === "QR" ? validarQR : pagarConTarjeta }));
    }

    function mostrarMedio() {
      zonaQR.hidden = medio !== "QR";
      zonaTarjeta.hidden = medio !== "TARJETA";
      pintarPie();
    }

    function esperar(alTerminar) {
      ocupado = true;
      pintarPie();
      /* Si cerró la ventana mientras «procesaba», no pasa nada más: no se
         cobra ni se registra lo que ya no está mirando. */
      setTimeout(function () { ocupado = false; if (!cerrada && !terminado) alTerminar(); }, 1200);
    }

    function aprobar(metodo, pago) {
      terminado = true;
      const res = alVolver(true, null, null, metodo, pago);
      const registrada = res && res.ok;
      UI.poner(cuerpo, el("div", { clase: "pago-listo" }, [
        el("div", { clase: "pago-listo-icono" }, [UI.icono(registrada ? "fa-circle-check" : "fa-triangle-exclamation")]),
        el("h4", { texto: registrada ? "Pago aprobado" : "Pago aprobado, sin boleta" }),
        el("p", { clase: "sutil", texto: UI.textoPago(pago) + " · " + UI.soles(total) }),
        registrada
          ? el("p", { clase: "mt-2" }, [document.createTextNode("Boleta "), el("code", { clase: "codigo", texto: res.compra.boleta })])
          : el("p", { clase: "campo-error mt-2", texto: res ? UI.textoError(res) : "No se pudo registrar la compra." })
      ]));
      pintarPie();
    }

    function validarQR() {
      estado.textContent = "";
      esperar(function () { aprobar(app, { medio: "QR", app: app }); });
    }

    function pagarConTarjeta() {
      UI.vaciar(estado);
      const t = revisarTarjeta();
      if (!t) return;
      const pago = { medio: "TARJETA", tipo: tipo, marca: t.marca, ultimos4: t.numero.slice(-4),
        cuotas: tipo === "CREDITO" ? Number(cuotas.value) : 1 };
      esperar(function () {
        const prueba = TARJETAS_PRUEBA[t.numero];
        let codigo = !prueba ? "NO_AUTORIZADA"
          : prueba.cvv !== cvv.value ? "DATOS_INCORRECTOS"
          : prueba.tipo !== tipo ? "OTRO_TIPO"
          : prueba.resultado;
        if (codigo === "APROBADA") { aprobar("Tarjeta", pago); return; }
        const r = RECHAZOS_TARJETA[codigo];
        rechazo = { motivo: r.motivo, comentario: UI.textoPago(pago), pago: pago };
        UI.poner(estado, el("div", { clase: "aviso aviso-alto" }, [UI.icono("fa-circle-xmark"),
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: r.texto }),
            el("div", { clase: "mini", texto: "No se cobró nada. Prueba otra tarjeta o el QR." })
          ])]));
        cvv.value = "";
        pintarPie();
      });
    }

    UI.poner(cuerpo, [resumen, el("p", { clase: "aviso", texto: "Demostración. No ingreses datos bancarios reales." }), selector, zonaQR, zonaTarjeta, estado]);

    const vista = UI.hoja({
      antetitulo: "Pago de la universidad",
      titulo: "Pagar " + UI.soles(total),
      bajada: "Simulación del pago en la UTP.",
      cuerpo: [cuerpo],
      pie: [pie],
      /* Salir después de un rechazo deja la compra rechazada con su motivo:
         es lo que el alumno ve en su notificación y lo que la caja del SAE
         cuenta como intento sin cobro. Salir sin intentar no deja nada. */
      alCerrar: function () {
        cerrada = true;
        if (terminado || !rechazo) return;
        terminado = true;
        alVolver(false, rechazo.motivo, rechazo.comentario, "Tarjeta", rechazo.pago);
      }
    });
    vista.caja.classList.add("hoja-pago");
    mostrarMedio();
  }

  /* ---------- El panel de una reserva ya hecha ---------- */
  function panelReserva(r, u, repintar, verHilo) {
    const lab = UI.laboratorio(r.laboratorioId);
    const tipo = UI.tipoDe(lab);
    const minutos = Math.round((new Date(r.fin) - new Date(r.inicio)) / 60000);
    const esAnfitrion = r.anfitrionId === u.id;
    const empezada = new Date(r.inicio).getTime() <= Date.now();
    const cancelable = esAnfitrion && !empezada && ["EN_ESPERA", "APROBADA"].indexOf(r.estado) !== -1;
    const boletas = UI.comprasDe(r.id);

    function cancelar() {
      UI.modal({
        antetitulo: "Cancelar reserva",
        titulo: "¿Cancelar " + r.codigo + "?",
        bajada: "Se anula tu boleta, si hay.",
        acciones: [
          { texto: "No, volver", clase: "btn-linea" },
          /* La cancelación entera —validaciones, boletas anuladas, avisos al
             grupo y registro— es `UI.cancelarReservaAlumno()`. Esta pantalla
             solo pregunta y muestra el resultado: las reglas de quién puede
             cancelar y cuándo no pueden vivir en el botón. */
          { texto: "Sí, cancelar", clase: "btn-peligro", onclick: function () {
              const res = UI.cancelarReservaAlumno(r.id, u);
              if (!res.ok) { UI.tostada(UI.textoError(res), "error"); repintar(); return; }
              UI.tostada("Reserva " + r.codigo + " cancelada.", "ok");
              repintar();
            } }
        ]
      });
    }

    return el("div", { clase: "panel mb-4" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("code", { clase: "codigo", texto: r.codigo }),
          el("h3", { clase: "mt-2", texto: lab.aula + " · " + tipo.nombre })
        ]),
        UI.estado(r.estado)
      ]),
      el("p", { clase: "sutil", texto: UI.rango(r.inicio, r.fin) + " · " + UI.sede(lab.sedeId).nombre }),
      el("div", { clase: "mt-3" }, [tramos(tipo, minutos)]),

      r.estado === "RECHAZADA" && r.motivoRechazo
        ? el("div", { clase: "aviso aviso-alto mt-3" }, [UI.icono("fa-circle-xmark"),
            el("span", { texto: "Motivo: " + r.motivoRechazo + (r.comentarioRechazo ? " — " + r.comentarioRechazo : "") })])
        : null,
      r.estado === "CANCELADA" && r.cancelacion
        ? el("div", { clase: "aviso aviso-alto mt-3" }, [UI.icono("fa-ban"),
            el("span", { texto: "Cancelada: " + r.cancelacion.motivo + (r.cancelacion.comentario ? " — " + r.cancelacion.comentario : "") })])
        : null,
      r.estado === "EN_ESPERA"
        ? el("div", { clase: "aviso aviso-espera mt-3" }, [UI.icono("fa-hourglass-half"),
            el("span", { texto: "Coordinación la revisará." })])
        : null,

      el("div", { clase: "mt-4" }, [
        el("span", { clase: "etiqueta-campo", texto: "Integrantes" }),
        el("ul", { clase: "lista-filas mt-2" }, r.integrantes.map(function (id) {
          return el("li", {}, [
            el("span", { clase: "crece", texto: UI.nombre(id) }),
            el("span", { clase: "fila-apretada" }, [
              el("code", { clase: "codigo", texto: (UI.usuario(id) || {}).codigo || "—" }),
              id === r.anfitrionId ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Anfitrión" }) : null
            ])
          ]);
        }))
      ]),

      /* Lo que el grupo pidió del aula, con cómo va cada cosa. Si algo volvió
         dañado a nombre de este alumno, el botón lleva a su hilo. */
      UI.elementosDe(r).length
        ? el("div", { clase: "mt-4" }, [
            el("span", { clase: "etiqueta-campo", texto: "Elementos que pidieron" }),
            el("ul", { clase: "lista-filas mt-2" }, UI.elementosDe(r).map(function (l) {
              const danado = l.estado === "ROTO" || l.estado === "DANADO_PARCIAL";
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("span", { texto: UI.textoLinea(l) }),
                  danado ? el("div", { clase: "mini", texto: (l.afectados || 1) + " a nombre de " + UI.nombre(l.responsableId) }) : null
                ]),
                el("span", { clase: "fila-apretada" }, [
                  UI.estado(l.estado),
                  danado && l.hiloId && l.responsableId === u.id
                    ? el("button", { clase: "enlace", type: "button", texto: "Ver el hilo", onclick: function () { verHilo(l.hiloId); } })
                    : null
                ])
              ]);
            }))
          ])
        : null,

      boletas.length
        ? el("div", { clase: "mt-4" }, [
            el("span", { clase: "etiqueta-campo", texto: "Boleta de compra" }),
            el("div", {}, boletas.map(function (b) {
              const total = b.detalle.reduce(function (s, d) { return s + d.cantidad * d.precio; }, 0);
              return el("div", { clase: "mt-2" }, [
                el("div", { clase: "entre" }, [
                  el("code", { clase: "codigo", texto: b.boleta }),
                  el("span", { clase: "fuerte", texto: UI.soles(total) })
                ]),
                el("ul", { clase: "lista-filas" }, b.detalle.map(function (d) {
                  const p = UI.producto(d.productoId);
                  return el("li", {}, [
                    el("span", { clase: "crece", texto: p.nombre + " × " + d.cantidad }),
                    el("span", { clase: "mono", texto: UI.soles(d.cantidad * d.precio) })
                  ]);
                })),
                el("p", { clase: "mini", texto: "Recógelo con tu boleta." })
              ]);
            }))
          ])
        : null,

      el("div", { clase: "fila mt-4" }, [
        cancelable
          ? el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Cancelar reserva", onclick: cancelar })
          : null,
        ["APROBADA", "EN_CURSO"].indexOf(r.estado) !== -1
          ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Descargar el .ics",
              onclick: function () { descargarIcs(r); UI.tostada("Archivo " + r.codigo + ".ics descargado.", "ok"); } })
          : null,
        ["EN_ESPERA", "APROBADA", "EN_CURSO"].indexOf(r.estado) !== -1
          ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Reportar un problema",
              onclick: function () { abrirHiloDesdeReserva(r, u, verHilo); } })
          : null
      ]),
      !esAnfitrion && ["EN_ESPERA", "APROBADA"].indexOf(r.estado) !== -1
        ? el("p", { clase: "mini mt-2", texto: "Solo " + UI.nombre(r.anfitrionId) + " puede cancelar." })
        : null
    ]);
  }

  /* ---------- Compra, justo después de enviar ---------- */
  function pasoCompra(reserva, u, repintar) {
    const productos = enVenta();
    const cantidades = {};
    const totalNodo = el("span", { clase: "cifra-chica", texto: UI.soles(0) });

    function total() {
      return productos.reduce(function (s, p) { return s + (cantidades[p.id] || 0) * p.precio; }, 0);
    }

    const lista = el("ul", { clase: "lista-filas" }, productos.map(function (p) {
      const num = el("input", { type: "number", id: "cp" + p.id, min: "0", max: String(Math.min(p.stock, 20)),
        value: "0", estilo: "width:84px" });
      num.addEventListener("input", function () {
        cantidades[p.id] = Math.max(0, Math.min(Number(num.value) || 0, p.stock));
        num.value = String(cantidades[p.id]);
        totalNodo.textContent = UI.soles(total());
      });
      /* Sin existencias no se ofrece el campo: un cero que no se puede subir
         es peor que decir que no hay. Y las unidades que quedan no se
         muestran, que es dato interno de la universidad. */
      const sin = !hayStock(p);
      num.disabled = sin;
      return el("li", { clase: sin ? "solo-lectura" : null }, [
        el("span", { clase: "crece" }, [
          el("label", { for: "cp" + p.id, texto: p.nombre }),
          el("div", { clase: "mini", texto: UI.soles(p.precio) })
        ]),
        el("span", { clase: "fila-apretada" }, [
          sin ? UI.estado("FALTANTE", "Sin stock") : num
        ])
      ]);
    }));

    UI.modal({
      ancho: true,
      antetitulo: "Solicitud enviada · " + reserva.codigo,
      titulo: "¿Necesitas comprar algo para la práctica?",
      bajada: "Artículos de uso personal.",
      cuerpo: [
        el("div", { clase: "aviso aviso-ok mb-3" }, [UI.icono("fa-circle-check"),
          el("span", { texto: "Solicitud en espera." })]),
        lista,
        el("div", { clase: "entre mt-3" }, [el("strong", { clase: "fuerte", texto: "Total" }), totalNodo])
      ],
      acciones: [
        { texto: "No necesito nada", clase: "btn-linea", onclick: function () { repintar(); } },
        { texto: "Ir a pagar", clase: "btn-primario", onclick: function (cerrar) {
            const detalle = productos
              .filter(function (p) { return (cantidades[p.id] || 0) > 0; })
              .map(function (p) { return { productoId: p.id, cantidad: cantidades[p.id], precio: p.precio }; });
            if (!detalle.length) {
              UI.tostada("Elige al menos un producto.", "mal");
              return false;
            }
            cerrar();
            compraUniversidad(detalle, total(), function (aceptada, motivo, comentario, metodo, pago) {
              const res = UI.resultadoCompra({ reservaId: reserva.id, alumnoId: u.id, detalle: detalle,
                aceptada: aceptada, motivo: motivo, comentario: comentario, metodo: metodo, pago: pago });
              if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); repintar(); return res; }
              UI.tostada(aceptada
                ? "Compra aceptada: " + res.compra.boleta + "."
                : "Rechazada: no se cobró.", aceptada ? "ok" : "mal");
              repintar();
              return res;
            });
            return false;
          } }
      ]
    });
  }

  /* ---------- El apartado entero ---------- */
  function pintarReservas(c, u, nav) {
    detenerTemporizador();

    /* Si viene de Laboratorios con un aula elegida, el borrador la toma y
       suelta lo que hubiera retenido de otra aula. */
    const elegido = laboratorioElegido();
    if (elegido && borrador.laboratorioId !== elegido.id) {
      borrador.laboratorioId = elegido.id;
      borrador.duracion = null;
      borrador.elementos = {};
      soltarRetencion();
    }
    if (!borrador.integrantes.length) borrador.integrantes = [u.id];

    const cajaForma = el("section", {});
    const cajaMias = el("section", {});

    function repintar() { nav.ir("reservas"); }
    function verHilo(id) { hiloActivo = id; nav.ir("mensajes"); }

    /* Sin bajada: el paso 2 ya dice el mínimo y el máximo del grupo con el
       contador puesto, y el paso 4 explica la retención cuando hay un bloque
       retenido. Decirlo también acá arriba era repetir dos reglas antes de
       que hagan falta. */
    c.appendChild(el("span", { clase: "antetitulo", texto: "Reservas" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2 mb-5", texto: "Tu grupo y tu horario" }));

    /* Si acaba de elegir un aula, lo primero que quiere es el formulario.
       Si no, lo primero que quiere es ver cómo van sus reservas. */
    if (borrador.laboratorioId) { c.appendChild(cajaForma); c.appendChild(cajaMias); }
    else { c.appendChild(cajaMias); c.appendChild(cajaForma); }

    pintarMisReservas();
    pintarFormulario();

    /* ================= Mis reservas =================
       Solo las que están vivas: en espera de que coordinación las revise,
       aprobadas y en curso. Una reserva cumplida, cancelada o rechazada ya no
       le pide nada al alumno ni le da nada, y dejarlas acá hacía que la lista
       creciera todo el ciclo hasta enterrar la que sí importa. El historial
       completo lo tienen coordinación y el SAE, que son los que lo usan. */
    function pintarMisReservas() {
      const mias = reservasDe(u)
        .filter(function (r) { return ["EN_ESPERA", "APROBADA", "EN_CURSO"].indexOf(r.estado) !== -1; })
        .slice().reverse();
      UI.poner(cajaMias, [
        el("h3", { clase: "mt-5 mb-3", texto: "Tus reservas" }),
        mias.length
          ? el("div", {}, mias.map(function (r) { return panelReserva(r, u, repintar, verHilo); }))
          : UI.vacio("No tienes ninguna reserva activa",
              "Arma tu grupo y reserva.")
      ]);
    }

    /* ================= El formulario ================= */
    function pintarFormulario() {
      const lab = UI.laboratorio(borrador.laboratorioId);

      /* El acceso se revisa acá y no solo al enviar: dejar armar el grupo
         entero y el horario para rechazarlo al final es hacerle perder el
         tiempo a alguien que además ya está molesto. La comprobación de
         verdad igual está en `enviarSolicitud()`, porque una deuda puede
         aparecer mientras esta pantalla está abierta. */
      const acceso = UI.accesoDeAlumno(u);
      if (!acceso.ok) {
        UI.poner(cajaForma, [
          el("h3", { clase: "mt-5 mb-3", texto: "Nueva reserva" }),
          panelSinAcceso(acceso, { irAMensajes: function () { nav.ir("mensajes"); } })
        ]);
        return;
      }

      if (lab && !UI.usaTipo(u, lab.tipoId)) {
        const motivo = UI.motivoCarrera(u, lab.tipoId);
        olvidarLaboratorio();
        borrador.laboratorioId = null;
        borrador.elementos = {};
        soltarRetencion();
        UI.poner(cajaForma, [
          el("h3", { clase: "mt-5 mb-3", texto: "Nueva reserva" }),
          UI.vacio("No es de tu carrera", motivo,
            el("button", { clase: "btn btn-primario", type: "button", texto: "Ver los de tu carrera",
              onclick: function () { nav.ir("laboratorios"); } }))
        ]);
        return;
      }

      if (!lab) {
        UI.poner(cajaForma, [
          el("h3", { clase: "mt-5 mb-3", texto: "Nueva reserva" }),
          UI.vacio("Primero elige el laboratorio",
            "Elige aula en Laboratorios.",
            el("button", { clase: "btn btn-primario", type: "button", texto: "Ir a Laboratorios",
              onclick: function () { nav.ir("laboratorios"); } }))
        ]);
        return;
      }

      const tipo = UI.tipoDe(lab);
      if (!borrador.duracion) borrador.duracion = tipo.bloques[0];

      /* En los tipos que prestan elementos hay un paso más, el 3, y el
         horario y el envío se corren uno. */
      const presta = UI.prestaElementos(lab);
      const PASO = { elementos: 3, horario: presta ? 4 : 3, envio: presta ? 5 : 4 };

      const cajaIntegrantes = el("div", {});
      const cajaElementos = el("div", {});
      const cajaCalendario = el("div", {});
      const cajaEnvio = el("div", {});

      UI.poner(cajaForma, [
        el("h3", { clase: "mt-5 mb-3", texto: "Nueva reserva" }),

        /* ---- Paso 1: el laboratorio ---- */
        el("div", { clase: "panel mb-4" }, [
          el("span", { clase: "antetitulo", texto: "Paso 1 · Laboratorio" }),
          el("div", { clase: "tarjeta-cabeza mt-2" }, [
            el("div", {}, [
              el("h3", { texto: lab.aula + " · " + tipo.nombre }),
              el("p", { clase: "mini", texto: lab.nombre + " · " + UI.sede(lab.sedeId).nombre })
            ]),
            UI.estado(estadoVisible(lab))
          ]),
          tramos(tipo, borrador.duracion),
          tipo.bloques.length > 1 ? selectorDuracion(tipo) : null,
          el("div", { clase: "fila mt-3" }, [
            el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Elegir otro laboratorio",
              onclick: function () {
                olvidarLaboratorio();
                borrador.laboratorioId = null;
                borrador.elementos = {};
                soltarRetencion();
                nav.ir("laboratorios");
              } })
          ])
        ]),

        cajaIntegrantes,
        cajaElementos,
        cajaCalendario,
        cajaEnvio
      ]);

      pintarIntegrantes();
      pintarElementos();
      pintarCalendario();
      pintarEnvio();

      /* La retención existe justo para que el grupo se termine de armar sin
         perder el horario, así que agregar o quitar a alguien no suelta el
         bloque. Lo que sí cambia es la regla de los 3 días, que mira a todo
         el grupo: si el que entra ya tenía una reserva de este tipo, el
         bloque deja de ser válido y ahí sí se suelta, diciendo por qué. */
      function revalidarBloque() {
        if (!borrador.bloque) return;
        const r = evaluarBloque(lab, tipo, borrador.bloque.inicio, borrador.bloque.fin, borrador.integrantes);
        if (r.estado !== "LIBRE") {
          soltarRetencion();
          UI.tostada("Se soltó el bloque: " + r.motivo, "mal");
        }
      }

      /* ---- Duración, solo en los tipos por horas ---- */
      function selectorDuracion(tipo) {
        const sel = el("select", { id: "rvDuracion" }, tipo.bloques.map(function (b) {
          return el("option", { value: String(b), texto: UI.duracion(b), selected: b === borrador.duracion });
        }));
        sel.addEventListener("change", function () {
          borrador.duracion = Number(sel.value);
          soltarRetencion();
          pintarFormulario();
        });
        return el("div", { clase: "mt-3" }, [
          UI.campo(sel, { etiqueta: "Duración del bloque", ayuda: "Hay dos duraciones." })
        ]);
      }

      /* ---- Paso 2: integrantes ---- */
      function pintarIntegrantes() {
        const entrada = el("input", { type: "text", id: "rvCodigo", autocomplete: "off",
          placeholder: "Ingresa el código de tu compañero" });
        const error = el("p", { clase: "campo-error", hidden: true });
        const confirmacion = el("div", {});

        function limpiarAvisos() {
          error.hidden = true;
          UI.vaciar(confirmacion);
        }

        function buscar() {
          limpiarAvisos();
          const r = buscarIntegrante(entrada.value, u, lab);
          if (!r.ok) {
            error.hidden = false;
            error.textContent = r.mensaje;
            return;
          }
          /* Se muestra el nombre completo antes de agregar: un error de
             tipeo en el código se ve acá y no el día de la práctica. */
          confirmacion.appendChild(el("div", { clase: "aviso aviso-ok mt-2" }, [
            UI.icono("fa-user-check"),
            el("span", { clase: "crece", texto: "¿Es " + r.usuario.nombres + " " + r.usuario.apellidos + ", " + r.usuario.codigo + "?" }),
            el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Sí, agregar",
              onclick: function () {
                borrador.integrantes.push(r.usuario.id);
                revalidarBloque();
                pintarFormulario();
                UI.tostada(r.usuario.nombres + " se sumó al grupo.", "ok");
              } }),
            el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "No", onclick: limpiarAvisos })
          ]));
        }

        entrada.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") { ev.preventDefault(); buscar(); }
        });

        const faltan = Math.max(0, UI.GRUPO_MIN - borrador.integrantes.length);

        UI.poner(cajaIntegrantes, el("div", { clase: "panel mb-4" }, [
          el("span", { clase: "antetitulo", texto: "Paso 2 · Integrantes" }),
          el("h3", { clase: "mt-2", texto: borrador.integrantes.length + " de " + UI.GRUPO_MAX + " · mínimo " + UI.GRUPO_MIN }),
          el("p", { clase: "sutil mt-1", texto: "Matriculados en el " + D().ciclo.codigo + "." }),

          el("ul", { clase: "lista-filas mt-3" }, borrador.integrantes.map(function (id, i) {
            const p = UI.usuario(id);
            return el("li", {}, [
              el("span", { clase: "crece", texto: p.nombres + " " + p.apellidos }),
              el("span", { clase: "fila-apretada" }, [
                el("code", { clase: "codigo", texto: p.codigo }),
                i === 0
                  ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Anfitrión" })
                  : el("button", { clase: "enlace", type: "button", texto: "Quitar",
                      onclick: function () {
                        borrador.integrantes.splice(i, 1);
                        revalidarBloque();
                        pintarFormulario();
                      } })
              ])
            ]);
          })),

          el("div", { clase: "mt-4" }, [
            UI.campo(entrada, { etiqueta: "Agregar un compañero",
              ayuda: "Ejemplo: U99000002." }),
            error,
            el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Buscar", onclick: buscar }),
            confirmacion
          ]),

          faltan
            ? el("div", { clase: "aviso aviso-espera mt-4" }, [UI.icono("fa-users"),
                el("span", { texto: "Faltan " + faltan + (faltan === 1 ? " integrante." : " integrantes.") })])
            : el("div", { clase: "aviso aviso-ok mt-4" }, [UI.icono("fa-check"),
                el("span", { texto: "Grupo listo. Elige horario." })])
        ]));
      }

      /* ---- Paso 3: los elementos, solo si el tipo los presta ----
         El grupo no tiene el aula entera a su disposición: elige qué va a
         tomar y cuántos, y el encargado le entrega eso. Cada cantidad tiene
         de tope lo que hay en el aula. El resumen se repinta solo, sin
         redibujar la lista, para no quitarle el foco al campo que se edita. */
      function pintarElementos() {
        if (!presta) { UI.vaciar(cajaElementos); return; }
        const pedibles = UI.elementosPedibles(lab);
        const sinPedir = UI.equipamientoDe(tipo.id).filter(function (e) {
          return e.categoria !== "SOFTWARE" && (e.fijo || !e.cantidad);
        });
        const resumen = el("div", { role: "status" });

        function pintarResumen() {
          const n = elementosElegidos().length;
          UI.poner(resumen, n
            ? el("div", { clase: "aviso aviso-ok mt-3" }, [UI.icono("fa-check"),
                el("span", { texto: n + (n === 1 ? " elemento elegido. " : " elementos elegidos. ") + "El encargado te los entrega al abrir el aula." })])
            : el("div", { clase: "aviso aviso-espera mt-3" }, [UI.icono("fa-hand-pointer"),
                el("span", { texto: "Elige al menos uno." })]));
        }

        const lista = el("ul", { clase: "lista-filas mt-3" }, pedibles.map(function (e) {
          const num = el("input", { type: "number", id: "rvEl" + e.id, min: "0", max: String(e.cantidad), inputmode: "numeric",
            value: String(borrador.elementos[e.id] || 0), estilo: "width:84px" });
          num.addEventListener("input", function () {
            const v = Math.max(0, Math.min(Math.floor(Number(num.value) || 0), e.cantidad));
            if (v) borrador.elementos[e.id] = v; else delete borrador.elementos[e.id];
            pintarResumen();
            if (borrador.bloque) pintarEnvio();
          });
          num.addEventListener("change", function () { num.value = String(borrador.elementos[e.id] || 0); });
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("label", { clase: "fuerte", for: num.id, texto: e.nombre }),
              el("div", { clase: "mini", texto: (e.detalle ? e.detalle + " · " : "") + "hay " + e.cantidad + " en el aula" })
            ]),
            num
          ]);
        }));

        pintarResumen();
        UI.poner(cajaElementos, el("div", { clase: "panel mb-4" }, [
          el("span", { clase: "antetitulo", texto: "Paso " + PASO.elementos + " · Elementos" }),
          el("h3", { clase: "mt-2", texto: "Qué van a usar del aula" }),
          el("p", { clase: "sutil mt-1", texto: "Se revisan al terminar." }),
          lista,
          resumen,
          sinPedir.length
            ? el("p", { clase: "mini mt-3", texto: "Sin pedir: " + sinPedir.map(function (e) { return e.nombre.toLowerCase(); }).join(", ") + "." })
            : null
        ]));
      }

      /* ---- Paso 3: minicalendario de 14 días ----
         Un bloque apagado tiene que decir por qué lo está, y hasta ahora el
         motivo vivía solo en el `title`: en celular el `title` no existe, con
         el teclado tampoco aparece, y un `disabled` ni siquiera recibe el
         foco. El resultado era una pared de bloques blancos sin explicación
         —dos semanas enteras podían estar cerradas por la regla de los tres
         días y no se veía en ninguna parte—.

         Ahora el motivo se ve de tres formas y ninguna depende del ratón:
         el botón de información abre la lista de los motivos que hay, con
         los días a los que afectan; el día que no tiene ni un bloque elegible
         lo dice en su propia celda; y los bloques apagados llevan
         `aria-disabled` en vez de `disabled`, así que se pueden enfocar y
         pulsar, y al pulsarlos escriben su motivo en la línea de estado. La
         regla de negocio no cambió: lo que no se podía reservar sigue sin
         poderse.

         La lista iba suelta debajo del calendario y con las clases fijas, el
         mantenimiento y la regla de los tres días crecía hasta doblar el
         alto del paso. Es información que se consulta, no que se lee cada
         vez, así que ahora espera detrás de `.ayuda-info`. */
      function pintarCalendario() {
        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        const rejilla = el("div", { clase: "minicalendario" });
        const aclaracion = el("p", { clase: "calendario-aclaracion mt-3", role: "status" });

        /* Los motivos encontrados, en orden de aparición y sin repetir, cada
           uno con los días a los que afecta y si deja el bloque ocupado o no
           reservable, que es como se agrupan en el modal. */
        const motivos = [];
        function anotar(texto, fecha, estado) {
          if (!texto) return;
          let m = motivos.find(function (x) { return x.texto === texto; });
          if (!m) { m = { texto: texto, estado: estado, dias: [] }; motivos.push(m); }
          const dia = UI.fecha(fecha);
          if (m.dias.indexOf(dia) === -1) m.dias.push(dia);
        }

        function explicar(b, razon) {
          UI.vaciar(aclaracion);
          aclaracion.appendChild(UI.icono(b.estado === "OCUPADO" ? "fa-circle-xmark" : "fa-circle-info"));
          aclaracion.appendChild(el("span", { texto: UI.fechaLarga(b.inicio) + ", " +
            UI.hh(b.inicio) + " a " + UI.hh(b.fin) + ": " + razon }));
          aclaracion.classList.add("visible");
        }

        /* Los encabezados arrancan en el día de hoy: así las dos semanas
           entran en una cuadrícula pareja y sin huecos. */
        for (let i = 0; i < 7; i++) {
          const f = new Date(hoy); f.setDate(f.getDate() + i);
          rejilla.appendChild(el("div", { clase: "dia-cabeza", texto: UI.DIAS_CORTOS[f.getDay()] }));
        }

        for (let i = 0; i < 14; i++) {
          const fecha = new Date(hoy); fecha.setDate(fecha.getDate() + i);
          const celda = el("div", { clase: "dia" + (i === 0 ? " dia-hoy" : "") }, [
            el("div", { clase: "dia-numero", texto: String(fecha.getDate()) }),
            el("div", { clase: "mini", texto: UI.MESES[fecha.getMonth()] })
          ]);

          if (fecha.getDay() === 0) {
            celda.appendChild(el("div", { clase: "mini mt-1", texto: "Sin atención" }));
            rejilla.appendChild(celda);
            continue;
          }

          const bloques = bloquesDelDia(lab, tipo, fecha, borrador.duracion, borrador.integrantes);
          let elegibles = 0;

          bloques.forEach(function (b) {
            const esElegido = borrador.bloque && borrador.bloque.inicio.getTime() === b.inicio.getTime();
            const libre = b.estado === "LIBRE" || esElegido;
            if (libre) elegibles++;
            const clase = esElegido ? "bloque-elegido"
              : b.estado === "LIBRE" ? "bloque-libre"
              : b.estado === "OCUPADO" ? "bloque-ocupado" : "bloque-cerrado";
            const razon = b.motivo || (esElegido ? "Retenido para tu grupo." : "Disponible.");
            if (!libre) anotar(b.motivo, b.inicio, b.estado);

            celda.appendChild(el("button", {
              clase: "bloque-hora " + clase, type: "button",
              "aria-disabled": libre ? null : "true",
              title: razon,
              "aria-label": UI.fechaLarga(b.inicio) + ", de " + UI.hh(b.inicio) + " a " + UI.hh(b.fin) + ". " + razon,
              texto: UI.hh(b.inicio),
              onclick: function () {
                if (!libre) { explicar(b, razon); return; }
                retener(b);
              }
            }));
          });

          /* El día en el que no se puede elegir nada lo dice en su celda, sin
             que haya que pulsar bloque por bloque. Si los bloques están
             cerrados por motivos distintos, se nombra el que más se repite:
             es el que explica el día. */
          if (!elegibles && bloques.length) {
            const cuenta = {};
            bloques.forEach(function (b) { if (b.motivo) cuenta[b.motivo] = (cuenta[b.motivo] || 0) + 1; });
            const principal = Object.keys(cuenta).sort(function (a, b) { return cuenta[b] - cuenta[a]; })[0];
            if (principal) celda.appendChild(el("div", { clase: "dia-motivo", texto: principal }));
          }

          rejilla.appendChild(celda);
        }

        UI.poner(cajaCalendario, el("div", { clase: "panel mb-4" }, [
          el("span", { clase: "antetitulo", texto: "Paso " + PASO.horario + " · Horario" }),
          el("h3", { clase: "mt-2", texto: "Las próximas dos semanas" }),
          el("p", { clase: "sutil mt-1", texto: "Con 1 h de anticipación." }),
          motivos.length
            ? el("button", { clase: "ayuda-info mt-3", type: "button", "aria-haspopup": "dialog",
                onclick: function () { verMotivos(motivos); } }, [
                el("span", { clase: "ayuda-info-icono" }, [UI.icono("fa-info")]),
                el("span", { clase: "ayuda-info-texto", texto: "El ícono explica el motivo." })
              ])
            : null,
          el("div", { clase: "minicalendario-caja mt-3" }, [rejilla]),
          el("div", { clase: "leyenda mt-3" }, [
            el("span", {}, [el("span", { clase: "bloque-hora bloque-libre", estilo: "width:auto", texto: "Disponible" })]),
            el("span", {}, [el("span", { clase: "bloque-hora bloque-ocupado", estilo: "width:auto", texto: "Ocupado" })]),
            el("span", {}, [el("span", { clase: "bloque-hora bloque-cerrado", estilo: "width:auto", texto: "No reservable" })]),
            el("span", {}, [el("span", { clase: "bloque-hora bloque-elegido", estilo: "width:auto", texto: "Tu bloque" })])
          ]),
          aclaracion
        ]));
      }

      /* Los motivos de los bloques apagados, en un modal. Van partidos en los
         dos colores del calendario —ocupado y no reservable— con la muestra
         del bloque al lado del rótulo, para que se lean con la misma leyenda
         que se acaba de ver. */
      function verMotivos(motivos) {
        function grupo(estado, clase, rotulo) {
          const lista = motivos.filter(function (m) { return (m.estado === "OCUPADO") === (estado === "OCUPADO"); });
          if (!lista.length) return null;
          return el("div", { clase: "mt-4" }, [
            el("span", { clase: "bloque-hora " + clase, estilo: "width:auto;display:inline-flex", texto: rotulo }),
            el("ul", { clase: "lista-motivos mt-2" }, lista.map(function (m) {
              return el("li", {}, [
                el("span", { clase: "crece", texto: m.texto }),
                el("span", { clase: "mini", texto: m.dias.length > 4
                  ? m.dias.length + " días"
                  : m.dias.join(", ") })
              ]);
            }))
          ]);
        }

        /* El foco cae en «Entendido», que está al pie, y en un celular eso
           abría el modal ya desplazado hasta abajo, sin el título a la vista.
           Se vuelve arriba sin mover el foco. */
        const vista = UI.modal({
          ancho: true,
          antetitulo: "Paso " + PASO.horario + " · Horario",
          titulo: "Por qué no puedes reservar en ciertos horarios",
          bajada: "Aula " + lab.aula + ", 14 días.",
          cuerpo: [
            grupo("OCUPADO", "bloque-ocupado", "Ocupado"),
            grupo("CERRADO", "bloque-cerrado", "No reservable"),
            el("p", { clase: "mini mt-4", texto: "O toca un bloque apagado." })
          ].filter(Boolean),
          acciones: [{ texto: "Entendido", clase: "btn-primario" }]
        });
        vista.caja.scrollTop = 0;
      }

      /* ---- Retención ---- */
      function retener(b) {
        borrador.bloque = { inicio: b.inicio, fin: b.fin };
        borrador.retenidoHasta = Date.now() + RETENCION_MS;
        pintarCalendario();
        pintarEnvio();
      }

      /* ---- Paso 4: envío, con el contador de la retención ---- */
      function pintarEnvio() {
        detenerTemporizador();

        if (!borrador.bloque) {
          UI.poner(cajaEnvio, el("div", { clase: "aviso mb-4" }, [UI.icono("fa-calendar-day"),
            el("span", { texto: "Elige un bloque verde." })]));
          return;
        }

        const contador = el("span", { clase: "contador" }, [UI.icono("fa-stopwatch"), el("span", { texto: "" })]);
        const elegidos = elementosElegidos();
        /* Lo que falta, dicho: el botón apagado no alcanza. */
        const faltas = [];
        if (borrador.integrantes.length < UI.GRUPO_MIN) faltas.push("el grupo necesita al menos " + UI.GRUPO_MIN + " integrantes");
        if (presta && !elegidos.length) faltas.push("elige al menos un elemento en el paso " + PASO.elementos);
        const listo = !faltas.length;

        UI.poner(cajaEnvio, el("div", { clase: "panel mb-4" }, [
          el("span", { clase: "antetitulo", texto: "Paso " + PASO.envio + " · Enviar" }),
          el("div", { clase: "entre mt-2" }, [
            el("div", {}, [
              el("h3", { texto: UI.fechaLarga(borrador.bloque.inicio) }),
              el("p", { clase: "sutil", texto: UI.hh(borrador.bloque.inicio) + " a " + UI.hh(borrador.bloque.fin) + " · aula " + lab.aula })
            ]),
            contador
          ]),
          el("p", { clase: "mini mt-2", texto: "Separado para tu grupo." }),
          elegidos.length
            ? el("p", { clase: "mini mt-2", texto: "Elementos: " + elegidos.map(UI.textoLinea).join(", ") + "." })
            : null,
          el("div", { clase: "fila mt-4" }, [
            el("button", { clase: "btn btn-primario btn-grande", type: "button", texto: "Enviar la solicitud",
              disabled: !listo, onclick: function (ev) {
                /* Enviar es lo único de esta pantalla que crea algo, así que
                   es lo único que un doble clic podría duplicar. El botón se
                   apaga al primer clic y dice que está trabajando; si el
                   envío no prospera, `pintarEnvio()` lo vuelve a dibujar
                   habilitado. */
                const boton = ev.currentTarget;
                if (boton.disabled) return;
                boton.disabled = true;
                boton.textContent = "Enviando…";
                enviarSolicitud();
              } }),
            el("button", { clase: "btn btn-linea", type: "button", texto: "Soltar el bloque",
              onclick: function () { soltarRetencion(); pintarCalendario(); pintarEnvio(); } })
          ]),
          !listo
            ? el("p", { clase: "campo-error mt-2", texto: "Todavía no puedes enviar: " + faltas.join(" y ") + "." })
            : null
        ]));

        function tic() {
          if (!document.body.contains(contador)) { detenerTemporizador(); return; }
          const resta = Math.round((borrador.retenidoHasta - Date.now()) / 1000);
          if (resta <= 0) {
            detenerTemporizador();
            /* "Retención vencida → grupo → campana". */
            const vencido = borrador.bloque;
            borrador.integrantes.forEach(function (id) {
              UI.notificar(id, "Retención vencida",
                "El bloque del " + UI.fechaLarga(vencido.inicio) + " a las " + UI.hh(vencido.inicio) + " en el aula " + lab.aula +
                " volvió a quedar libre: la solicitud no se envió a tiempo.", "RETENCION");
            });
            soltarRetencion();
            UI.tostada("La retención venció.", "mal");
            pintarCalendario();
            pintarEnvio();
            return;
          }
          contador.classList.toggle("contador-urgente", resta < 60);
          contador.lastChild.textContent = UI.reloj(resta);
        }
        tic();
        temporizador = setInterval(tic, 1000);
      }

      /* ---- Crear la reserva ----
         Entre que se retuvo el bloque y se apretó enviar pudo cambiar algo:
         las reglas se revisan otra vez en `revisarEnvio()`, la misma que usa
         el asistente de IA, y cada falla devuelve al paso que corresponde. */
      function enviarSolicitud() {
        /* Un repetido no es culpa de nadie: se quita en silencio. */
        borrador.integrantes = borrador.integrantes.filter(function (id, i) { return borrador.integrantes.indexOf(id) === i; });
        const revision = revisarEnvio(lab, tipo, borrador.bloque.inicio, borrador.bloque.fin,
          borrador.integrantes, elementosElegidos());
        if (!revision.ok) {
          UI.tostada(revision.mensaje, "mal");
          if (revision.paso === "bloque") { soltarRetencion(); pintarCalendario(); pintarEnvio(); }
          else if (revision.paso === "elementos") pintarEnvio();
          else pintarFormulario();
          return;
        }

        const nueva = crearReserva(lab, u, borrador.bloque.inicio, borrador.bloque.fin,
          borrador.integrantes, revision.elementos, "WEB");

        soltarRetencion();
        olvidarLaboratorio();
        borrador.laboratorioId = null;
        borrador.integrantes = [u.id];
        borrador.elementos = {};
        borrador.duracion = null;

        UI.tostada(nueva.codigo + " enviada.", "ok");
        pasoCompra(nueva, u, repintar);
      }
    }
  }

  /* =======================================================================
     Apartado: Mensajes
     -----------------------------------------------------------------------
     El canal guiado. El alumno elige un motivo, nunca un destinatario: a
     quién le llega lo resuelve `canales.js` y la pantalla lo muestra antes
     de enviar. Los cobros del SAE llegan solos y se contestan acá mientras
     el reporte siga abierto. Con coordinación y con otros alumnos no hay
     conversación, y esa opción no se dibuja.
     ======================================================================= */

  /* El hilo abierto en pantalla. Vive acá para que el panel de una reserva
     pueda abrir un hilo y dejarlo elegido al saltar a Mensajes. */
  let hiloActivo = null;
  /* La pestaña elegida en «Tus trámites», que se mantiene al volver. */
  let pestanaTramites = "todos";

  function textoLimite() {
    return "Tope de " + window.UTPLabsCanales.LIMITE_HILOS + " hilos abiertos.";
  }

  function reporteDe(h) {
    if (!h.referencia || h.referencia.tipo !== "REPORTE_DANO") return null;
    return (D().reportesDano || []).find(function (x) { return x.id === Number(h.referencia.id); }) || null;
  }

  function estadoCobro(rep) {
    if (rep && rep.estado === "PAGADO") return UI.estado("PAGADO");
    if (rep && rep.estado === "EXONERADO") return UI.estado("EXONERADO");
    return UI.estado("PENDIENTE", "Pendiente de pago");
  }

  /* ---------- El plazo para responder ----------
     Entre el daño y la sanción hay cinco días en los que el alumno puede
     explicarse, y el plazo solo tiene sentido si lo ve: cuánto queda, qué
     pasa si no responde y dónde se responde. Un plazo que corre sin que el
     interesado lo sepa no es un plazo, es una trampa. */
  function bloquePlazo(rep, u, repintar) {
    const estado = UI.estadoPlazo(rep);
    if (estado === "SIN_NOTIFICAR") return null;
    const resta = UI.restaDePlazo(rep);
    const def = UI.PLAZO_TEXTO[estado];
    const sancion = rep.sancion && rep.sancion.estado !== "ANULADA" ? rep.sancion : null;

    const caja = el("div", { clase: "panel mt-3" }, [
      el("div", { clase: "entre" }, [
        el("div", { clase: "crece" }, [
          el("span", { clase: "antetitulo", texto: "Plazo para responder" }),
          el("h4", { clase: "mt-2", texto: {
            EN_PLAZO: "Tienes hasta el " + UI.fechaLarga(UI.plazoVenceDe(rep)),
            RESPONDIDO: "Ya presentaste tu descargo",
            RESPONDIDO_TARDE: "Presentaste tu descargo fuera de plazo",
            VENCIDO: "El plazo venció el " + UI.fechaLarga(UI.plazoVenceDe(rep))
          }[estado] })
        ]),
        el("span", { clase: "estado " + def.clase, texto: def.texto })
      ]),

      estado === "EN_PLAZO"
        ? el("div", { clase: "mt-2" }, [
            el("p", { clase: "sutil", texto: "Quedan " + (resta ? resta.texto : "—") + " de plazo." }),
            UI.masInfo("Si el plazo vence sin que respondas, el SAE puede iniciar una sanción. " +
              "Una suspensión te deja sin poder reservar hasta que la deuda se pague o se exonere.")
          ])
        : null,
      estado === "VENCIDO" && !sancion
        ? el("p", { clase: "sutil mt-2", texto: "Venció sin respuesta." })
        : null,
      /* Sin esta línea, el alumno que responde tarde se queda creyendo que ya
         está a salvo. Su descargo cuenta —el SAE lo lee antes de decidir—,
         pero no borra los cinco días en los que no dijo nada. */
      estado === "RESPONDIDO_TARDE" && !sancion
        ? el("p", { clase: "sutil mt-2", texto: "Respondiste fuera de plazo." })
        : null,
      rep.descargo
        ? el("div", { clase: "filo mt-3" }, [
            el("span", { clase: "etiqueta-campo", texto: "Tu descargo · " +
              UI.cuando(rep.descargo.en) + (rep.descargo.dentroDePlazo ? " · dentro del plazo" : " · fuera del plazo") }),
            el("p", { clase: "mt-1", texto: "«" + rep.descargo.texto + "»" })
          ])
        : null,
      sancion
        ? el("div", { clase: "aviso aviso-alto mt-3" }, [UI.icono("fa-gavel"),
            el("span", {}, [
              el("strong", { clase: "fuerte", texto: sancion.tipo + ". " }),
              document.createTextNode(sancion.comentario + " Coordinación puede revisarla si crees que hay un error.")
            ])])
        : null,
      rep.sancion && rep.sancion.estado === "ANULADA"
        ? el("div", { clase: "aviso aviso-ok mt-3" }, [UI.icono("fa-rotate-left"),
            el("span", { texto: "Sanción sin efecto: " + rep.sancion.anulacion })])
        : null
    ]);

    /* El botón solo existe mientras haya algo que decir por primera vez.
       Después, lo que corresponde es responder en el hilo. */
    if (!rep.descargo) {
      caja.appendChild(el("div", { clase: "fila mt-3" }, [
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { abrirDescargo(rep, u, repintar); } },
          [UI.icono("fa-file-pen"), document.createTextNode(" Presentar mi descargo")])
      ]));
    }
    return caja;
  }

  function abrirDescargo(rep, u, repintar) {
    const resta = UI.restaDePlazo(rep);
    const texto = el("textarea", { id: "dcTexto", rows: "6",
      placeholder: "Cuenta qué pasó con el material y por qué" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    UI.modal({
      ancho: true,
      antetitulo: "Reporte de daño N.º " + rep.id,
      titulo: "Presentar mi descargo",
      bajada: resta && !resta.vencido
        ? "Quedan " + resta.texto + " de plazo. Lo lee el SAE y queda guardado en el expediente."
        : "El plazo ya venció, pero tu descargo se guarda igual y el SAE lo va a leer antes de decidir.",
      cuerpo: [
        UI.campo(texto, { etiqueta: "Tu versión de lo que pasó",
          ayuda: "Las fotos van por el hilo." }),
        el("div", { clase: "aviso" }, [UI.icono("fa-circle-info"),
          el("span", { texto: "No es pago ni aceptación." })]),
        error
      ],
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: "Presentar el descargo", clase: "btn-primario", onclick: function (cerrar) {
            error.hidden = true;
            const res = UI.registrarDescargo(rep.id, texto.value, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return false; }
            cerrar();
            UI.tostada(res.dentroDePlazo
              ? "Descargo enviado a tiempo."
              : "Descargo fuera de plazo.", res.dentroDePlazo ? "ok" : "mal");
            repintar();
            return false;
          } }
      ]
    });
  }

  /* Lo que ya pagó en caja, si pagó por partes. */
  function abonadoEnCaja(rep) {
    const cb = UI.cobroCaja({ clase: "REPORTE", id: rep.id });
    if (!cb || !cb.abonado || !cb.abierto) return null;
    return el("p", { clase: "mini mt-1", texto: "Falta " + UI.soles(cb.saldo) + " por pagar." });
  }

  function detalleCobro(rep) {
    const r = UI.reserva(rep.reservaId);
    const lab = r ? UI.laboratorio(r.laboratorioId) : null;
    return el("div", { clase: "aviso mt-3", estilo: "display:block" }, [
      el("div", { clase: "entre" }, [
        el("span", { clase: "etiqueta-campo", texto: "Detalle del cobro" }),
        estadoCobro(rep)
      ]),
      r ? el("p", { clase: "mini mt-1", texto: r.codigo + " · aula " + lab.aula + " · " + UI.fechaLarga(r.inicio) }) : null,
      el("ul", { clase: "lista-filas mt-2" }, rep.detalle.map(function (dd) {
        const m = UI.material(dd.materialId);
        const p = m ? UI.producto(m.productoId) : null;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: p ? p.nombre : "Material" }),
            el("div", { clase: "mini", texto: (m ? m.codigo + " · " : "") +
              (dd.tipo === "ROTO_TOTAL" ? "roto completamente" : "dañado parcialmente") })
          ]),
          el("span", { clase: "mono", texto: UI.soles(dd.monto) })
        ]);
      })),
      el("div", { clase: "entre mt-2" }, [
        el("strong", { clase: "fuerte", texto: "Total" }),
        el("span", { clase: "cifra-chica", texto: UI.soles(rep.total) })
      ]),
      abonadoEnCaja(rep),
      el("p", { clase: "mini mt-2", texto: "Se paga en caja, no aquí." })
    ]);
  }

  /* La cabecera del hilo de un elemento dañado: qué se registró, de qué
     reserva y a nombre de quién. El porqué y las fotos van en la
     conversación. */
  function detalleDano(h) {
    const r = h.referencia ? UI.reserva(h.referencia.id) : null;
    if (!r) return null;
    const lab = UI.laboratorio(r.laboratorioId);
    const lineas = UI.elementosDe(r).filter(function (l) {
      return (l.estado === "ROTO" || l.estado === "DANADO_PARCIAL") &&
        (l.hiloId === h.id || h.participantes.indexOf(l.responsableId) !== -1);
    });
    return el("div", { clase: "aviso mt-3", estilo: "display:block" }, [
      el("span", { clase: "etiqueta-campo", texto: "Detalle del daño" }),
      el("p", { clase: "mini mt-1", texto: r.codigo + " · aula " + lab.aula + " · " + UI.fechaLarga(r.inicio) }),
      lineas.length
        ? el("ul", { clase: "lista-filas mt-2" }, lineas.map(function (l) {
            return el("li", {}, [
              el("span", { clase: "crece", texto: UI.textoLinea({ equipamientoId: l.equipamientoId, cantidad: l.afectados || 1 }) }),
              UI.estado(l.estado)
            ]);
          }))
        : null,
      el("p", { clase: "mini mt-2", texto: "Aquí no se paga nada." })
    ]);
  }

  /* formularioHilo(u, { reservaId, alAbrir(hilo), alCancelar() })
     El mismo formulario sirve en Mensajes y en el panel de una reserva:
     desde la reserva llega con ella fijada; desde Mensajes, el alumno la
     elige de una lista que ya viene filtrada por lo que exige el canal. */
  function formularioHilo(u, op) {
    op = op || {};
    const C = window.UTPLabsCanales;
    const motivos = C.motivosDe("ALUMNO").filter(function (m) { return m.codigo !== "ACCESO"; });
    const fija = op.reservaId ? UI.reserva(op.reservaId) : null;
    let selReserva = null;

    const selMotivo = el("select", { id: "fhMotivo" }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(motivos.map(function (m) { return el("option", { value: m.codigo, texto: m.texto }); })));
    const campoMotivo = UI.campo(selMotivo, { etiqueta: "Motivo", ayuda: " " });
    const ayudaMotivo = campoMotivo.querySelector(".campo-ayuda");

    const cajaReserva = el("div", {});
    const destino = el("div", { clase: "aviso mb-3", hidden: true, role: "status" });
    const texto = el("textarea", { id: "fhTexto", placeholder: "Describe qué ocurre" });
    const selector = UI.selectorAdjuntos({ id: "fhAdjuntos", usados: 0 });
    const error = el("p", { clase: "campo-error mt-2", hidden: true, role: "alert" });
    const enviar = el("button", { clase: "btn btn-primario", type: "submit", texto: "Abrir el hilo", disabled: true });

    function reservaElegida() {
      if (fija) return fija.id;
      return selReserva ? Number(selReserva.value) : null;
    }

    function mostrarDestino() {
      const res = C.resolverDestinatario(selMotivo.value, { reservaId: reservaElegida() }, u);
      UI.vaciar(destino);
      destino.hidden = false;
      destino.className = "aviso mb-3 " + (res.ok ? "aviso-ok" : "aviso-alto");
      destino.appendChild(UI.icono(res.ok ? "fa-paper-plane" : "fa-circle-exclamation"));
      destino.appendChild(el("span", {
        texto: res.ok
          ? "Le llega a " + UI.nombre(res.destinatarioId) + "."
          : UI.textoError(res)
      }));
      enviar.disabled = !res.ok;
    }

    function actualizar() {
      error.hidden = true;
      selReserva = null;
      UI.vaciar(cajaReserva);
      destino.hidden = true;
      enviar.disabled = true;

      const motivo = C.MOTIVOS[selMotivo.value];
      ayudaMotivo.textContent = motivo
        ? motivo.ayuda
        : "El motivo elige el destino.";
      if (!motivo) return;

      const canal = C.porCodigo(motivo.canal);
      if (canal.referencia === "RESERVA") {
        if (fija) {
          const lab = UI.laboratorio(fija.laboratorioId);
          cajaReserva.appendChild(el("p", { clase: "sutil mb-3" }, [
            document.createTextNode("Sobre la reserva "),
            el("code", { clase: "codigo", texto: fija.codigo }),
            document.createTextNode(", aula " + lab.aula + ", " + UI.fechaLarga(fija.inicio) + ".")
          ]));
        } else {
          const lista = reservasDe(u).filter(function (r) {
            return !canal.estadoReserva || canal.estadoReserva.indexOf(r.estado) !== -1;
          }).reverse();

          if (!lista.length) {
            cajaReserva.appendChild(el("div", { clase: "aviso aviso-espera mb-3" }, [UI.icono("fa-calendar-xmark"),
              el("span", { texto: canal.estadoReserva
                ? "No tienes reservas en curso."
                : "Necesitas una reserva." })]));
            return;
          }

          selReserva = el("select", { id: "fhReserva" }, lista.map(function (r) {
            const lab = UI.laboratorio(r.laboratorioId);
            return el("option", { value: String(r.id),
              texto: r.codigo + " · " + lab.aula + " · " + UI.fecha(r.inicio) + " · " + UI.ESTADOS[r.estado].texto });
          }));
          selReserva.addEventListener("change", mostrarDestino);
          cajaReserva.appendChild(UI.campo(selReserva, {
            etiqueta: "Reserva",
            ayuda: canal.estadoReserva
              ? "Solo reservas en curso."
              : "Donde te pasó."
          }));
        }
      }
      mostrarDestino();
    }

    selMotivo.addEventListener("change", actualizar);

    const forma = el("form", { novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      error.hidden = true;
      const r = C.abrirHiloGuiado(u, selMotivo.value, texto.value, { reservaId: reservaElegida() });
      if (!r.ok) {
        /* canales.js dice "cierra alguno", pero el alumno no cierra hilos:
           los cierra quien lo atiende. Para él, el texto de esta pantalla. */
        error.hidden = false;
        error.textContent = r.error === "LIMITE_HILOS" ? textoLimite() : UI.textoError(r);
        return;
      }

      const ra = UI.guardarAdjuntos(r.hilo.id, r.hilo.mensajes[0], selector.obtener());
      if (!ra.ok) UI.tostada(UI.textoError(ra), "mal");
      UI.marcarHiloVisto(r.hilo, u.id);
      UI.tostada("Hilo abierto. Le llegó a " + UI.nombre(r.hilo.participantes[1]) + ".", "ok");
      if (op.alAbrir) op.alAbrir(r.hilo);
    } }, [
      campoMotivo,
      cajaReserva,
      destino,
      UI.campo(texto, { etiqueta: "Qué ocurre", ayuda: "Qué pasó, cuándo y con qué." }),
      el("span", { clase: "etiqueta-campo", texto: "Imágenes" }),
      el("div", { clase: "pila mt-2", estilo: "gap:var(--e2)" }, [selector.previa, selector.control, selector.error]),
      error,
      el("div", { clase: "fila mt-4" }, [
        enviar,
        op.alCancelar ? el("button", { clase: "btn btn-linea", type: "button", texto: "Cancelar", onclick: op.alCancelar }) : null
      ])
    ]);

    actualizar();
    return forma;
  }

  /* Desde el panel de una reserva: el mismo formulario, en un panel sobre
     la página, con la reserva ya fijada. Al abrir el hilo salta a Mensajes
     con ese hilo elegido. */
  function abrirHiloDesdeReserva(r, u, verHilo) {
    const C = window.UTPLabsCanales;
    if (C.abiertosDe(u.id).length >= C.LIMITE_HILOS) {
      UI.modal({
        antetitulo: "Canal guiado",
        titulo: "No puedes abrir otro hilo",
        bajada: textoLimite(),
        acciones: [
          { texto: "Cerrar", clase: "btn-linea" },
          { texto: "Ver mis hilos", clase: "btn-primario", onclick: function () { verHilo(null); } }
        ]
      });
      return;
    }

    let m = null;
    const forma = formularioHilo(u, {
      reservaId: r.id,
      alAbrir: function (h) { m.cerrar(); verHilo(h.id); },
      alCancelar: function () { m.cerrar(); }
    });
    m = UI.modal({
      ancho: true,
      antetitulo: "Canal guiado · " + r.codigo,
      titulo: "Reportar un problema",
      bajada: "El motivo elige el destino.",
      cuerpo: forma,
      acciones: []
    });
  }

  function pintarMensajes(c, u, nav) {
    const C = window.UTPLabsCanales;
    const abiertos = C.abiertosDe(u.id);
    const lleno = abiertos.length >= C.LIMITE_HILOS;
    const escritorio = window.matchMedia("(min-width: 900px)").matches;

    c.appendChild(el("span", { clase: "antetitulo", texto: "Mensajes" }));
    c.appendChild(el("h2", { clase: "vista-titulo mt-2", texto: "Tus trámites" }));
    c.appendChild(el("p", { clase: "vista-intro", texto: "Cada hilo es un trámite." }));

    const cajaForma = el("div", { clase: "panel mb-4", hidden: true });
    const botonAbrir = el("button", { clase: "btn btn-primario", type: "button", disabled: lleno,
      "aria-describedby": lleno ? "limiteHilos" : null,
      onclick: function () {
        UI.poner(cajaForma, [
          el("span", { clase: "antetitulo", texto: "Canal guiado" }),
          el("h3", { clase: "mt-2 mb-3", texto: "Abrir un hilo" }),
          formularioHilo(u, {
            alAbrir: function (h) { hiloActivo = h.id; nav.ir("mensajes"); },
            alCancelar: function () { cajaForma.hidden = true; botonAbrir.focus(); }
          })
        ]);
        cajaForma.hidden = false;
        cajaForma.querySelector("select").focus();
      } }, [UI.icono("fa-plus"), document.createTextNode(" Abrir un hilo")]);

    c.appendChild(el("div", { clase: "entre mb-4" }, [
      el("div", {}, [
        el("strong", { clase: "fuerte", texto: abiertos.length + " de " + C.LIMITE_HILOS + " hilos abiertos" }),
        el("p", { clase: "mini", texto: "Los cierra quien atiende." })
      ]),
      botonAbrir
    ]));

    /* El botón apagado no alcanza: la razón va escrita. */
    if (lleno) {
      c.appendChild(el("div", { clase: "aviso aviso-espera mb-4", id: "limiteHilos" }, [
        UI.icono("fa-circle-info"), el("span", { texto: textoLimite() })
      ]));
    }
    c.appendChild(cajaForma);

    /* Las pestañas son los estados reales de un hilo: abierto (en
       atención), o cerrado con resultado resuelto o no procede. Los cobros
       del SAE siguen la misma regla: pagado cierra como resuelto y
       exonerado como no procede. */
    const PESTANAS = [
      { id: "todos", texto: "Todos", vacio: "Aquí verás tus trámites.",
        cumple: function () { return true; } },
      { id: "atencion", texto: "En atención", vacio: "Nada en atención.",
        cumple: function (h) { return h.estado === "ABIERTA"; } },
      { id: "resueltos", texto: "Resueltos", vacio: "Aún nada resuelto.",
        cumple: function (h) { return h.estado === "CERRADA" && h.resultado !== "NO_PROCEDE"; } },
      { id: "noProceden", texto: "No proceden", vacio: "Ninguno sin proceder.",
        cumple: function (h) { return h.estado === "CERRADA" && h.resultado === "NO_PROCEDE"; } }
    ];
    if (!PESTANAS.some(function (p) { return p.id === pestanaTramites; })) pestanaTramites = "todos";

    const pestanas = el("div", { clase: "sub-pestanas mb-3", role: "tablist", "aria-label": "Estado de los trámites" });
    const lista = el("div", { clase: "mensajeria-lista tramites", id: "listaTramites", role: "tabpanel" });
    const marco = el("div", { clase: "mensajeria" });
    c.appendChild(pestanas);
    c.appendChild(marco);

    const hilos = C.hilosDe(u.id);
    function pestanaActual() { return PESTANAS.find(function (p) { return p.id === pestanaTramites; }); }
    /* Primero lo que tiene algo sin leer; después, lo más reciente. */
    function visibles() {
      return hilos.filter(pestanaActual().cumple).sort(function (a, b) {
        const na = UI.noLeidosEnHilo(a, u.id) > 0, nb = UI.noLeidosEnHilo(b, u.id) > 0;
        if (na !== nb) return na ? -1 : 1;
        return String(C.ultimoTs(b)).localeCompare(String(C.ultimoTs(a)));
      });
    }

    /* En escritorio, al entrar ya se ve un hilo: el primero de la pestaña.
       En celular no, porque taparía la lista. */
    if (!hiloActivo && escritorio && visibles().length) hiloActivo = visibles()[0].id;

    function tipoDe(h) {
      if (h.canal === "SAE_ALUMNO_COBRO") return "Cobro del SAE";
      if (h.canal === "ENCARGADO_ALUMNO_DANO") return "Daño registrado";
      return "Abierto por ti";
    }
    function estadoDe(h) {
      if (h.canal === "SAE_ALUMNO_COBRO" && h.estado === "ABIERTA") return estadoCobro(reporteDe(h));
      return h.estado === "CERRADA" ? UI.estado(h.resultado || "CERRADA") : UI.estado("EN_ATENCION");
    }

    /* Una tarjeta por trámite: tipo y fecha arriba, el nombre del trámite,
       el último mensaje y, abajo, quién lo atiende y su estado. Toda la
       tarjeta abre la conversación. */
    function itemHilo(h) {
      const n = UI.noLeidosEnHilo(h, u.id);
      const ultimo = h.mensajes[h.mensajes.length - 1];
      const otro = h.participantes.find(function (p) { return p !== u.id; });
      const cerrado = h.estado === "CERRADA";
      return el("button", {
        clase: "hilo tramite" + (h.id === hiloActivo ? " activo" : "") + (cerrado ? " hilo-cerrado" : ""),
        type: "button", "aria-current": h.id === hiloActivo ? "true" : null,
        onclick: function () {
          hiloActivo = h.id;
          pintarTodo();
          if (!escritorio) marco.scrollIntoView({ block: "start" });
        }
      }, [
        el("span", { clase: "hilo-linea" }, [
          el("span", { clase: "tramite-tipo", texto: tipoDe(h) }),
          el("span", { clase: "mini nowrap", texto: UI.cuando(C.ultimoTs(h)) })
        ]),
        el("span", { clase: "hilo-linea" }, [
          el("span", { clase: "hilo-titulo", texto: UI.tituloHilo(h) }),
          n ? el("span", { clase: "punto-aviso" }, [String(n), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null
        ]),
        el("span", { clase: "hilo-resumen", texto: (ultimo.emisor === u.id ? "Tú: " : "") + ultimo.texto }),
        el("span", { clase: "hilo-linea tramite-pie" }, [
          el("span", { clase: "mini", texto: (cerrado ? "Lo atendió " : "Lo atiende ") + UI.nombre(otro) }),
          estadoDe(h)
        ])
      ]);
    }

    function pintarPestanas() {
      UI.poner(pestanas, PESTANAS.map(function (p) {
        const n = hilos.filter(p.cumple).length;
        const activa = p.id === pestanaTramites;
        return el("button", { clase: "sub-pestana" + (activa ? " activa" : ""), type: "button", role: "tab",
          "aria-selected": activa ? "true" : "false", "aria-controls": "listaTramites",
          onclick: function () {
            pestanaTramites = p.id;
            const v = visibles();
            if (escritorio) hiloActivo = v.length ? v[0].id : null;
            else hiloActivo = null;
            pintarTodo();
          } }, [document.createTextNode(p.texto + " "), el("span", { clase: "sub-pestana-n", texto: String(n) })]);
      }));
    }

    function construirLista() {
      const v = visibles();
      if (!v.length) return [UI.vacio(hilos.length ? "Sin trámites aquí" : "Todavía no tienes hilos", pestanaActual().vacio)];
      return v.map(itemHilo);
    }

    function construirDetalle() {
      const h = hiloActivo ? C.hilo(hiloActivo) : null;
      /* Un id que no es suyo no se dibuja, aunque venga en la memoria. */
      if (!h || h.participantes.indexOf(u.id) === -1) {
        hiloActivo = null;
        return UI.vacio("Elige un hilo", "Aquí verás la conversación.");
      }
      UI.marcarHiloVisto(h, u.id);
      const rep = reporteDe(h);
      const cobroCerrado = rep && (rep.estado === "PAGADO" || rep.estado === "EXONERADO");

      return UI.vistaHilo(h, u, {
        /* En un cobro van dos cosas arriba: el detalle del daño y el plazo
           que tiene para responderlo. El plazo es lo que decide si esto
           termina en un cobro o en una sanción, así que no puede estar
           escondido tres pantallas más adentro. */
        encabezado: rep
          ? el("div", {}, [detalleCobro(rep), bloquePlazo(rep, u, function () { pintarTodo(); })])
          : h.canal === "ENCARGADO_ALUMNO_DANO" ? detalleDano(h) : null,
        soloLectura: cobroCerrado
          ? "Hilo de solo lectura."
          : null,
        puedeCerrar: false,
        alCambiar: function () { pintarTodo(); },
        alVolver: function () { hiloActivo = null; pintarTodo(); }
      });
    }

    function pintarTodo() {
      const detalle = construirDetalle();
      pintarPestanas();
      UI.poner(lista, construirLista());
      UI.poner(marco, [lista, detalle]);
      marco.classList.toggle("viendo-hilo", !!hiloActivo);
    }

    pintarTodo();
  }

  /* =======================================================================
     Las notificaciones
     -----------------------------------------------------------------------
     En la barra de todas las páginas del portal. Una sola vía: los avisos
     no se contestan y el panel lo dice. Al cerrarlo quedan leídos.
     ======================================================================= */
  const ICONOS_AVISO = [
    [/elemento/i, "fa-screwdriver-wrench"],
    [/aprobad/i, "fa-circle-check"], [/rechazad/i, "fa-circle-xmark"], [/inasistencia/i, "fa-user-clock"],
    [/cancelad/i, "fa-ban"], [/retenci/i, "fa-hourglass-end"], [/daño|cobro|monto/i, "fa-file-invoice-dollar"],
    [/compra/i, "fa-receipt"]
  ];
  function iconoAviso(n) {
    const par = ICONOS_AVISO.find(function (p) { return p[0].test(n.asunto); });
    return par ? par[1] : "fa-bell";
  }

  function campana(u) {
    const punto = el("span", { clase: "punto-aviso", hidden: true });
    const boton = el("button", { clase: "btn-icono", type: "button", "aria-expanded": "false",
      "aria-controls": "campanaPanel", "aria-label": "Notificaciones" }, [UI.icono("fa-bell"), punto]);
    const panel = el("div", { clase: "campana-panel", id: "campanaPanel", hidden: true, role: "region", "aria-label": "Notificaciones" });
    const raiz = el("div", { clase: "campana" }, [boton, panel]);

    /* Cada aviso lleva al sitio donde se hace algo con él. Un aviso que
       cuenta un problema y te deja en la misma pantalla obliga a buscar a
       mano lo que acaba de nombrar. El destino sale del texto, que es lo
       único que el modelo de la notificación garantiza; si no calza con
       nada, el aviso queda como estaba y no finge ser un botón. */
    function destinoDe(n) {
      /* Con referencia, el aviso sabe exactamente a dónde lleva: al hilo
         que nombra o a la ventana de su compra. */
      if (n.referencia && n.referencia.tipo === "CONVERSACION") {
        return { hilo: n.referencia.id, que: "Ver la conversación" };
      }
      if (n.referencia && n.referencia.tipo === "COMPRA") {
        const c = UI.compra(n.referencia.id);
        return { compra: n.referencia.id, que: c && c.estado === "RECHAZADA" ? "Ver el motivo" : "Ver la boleta" };
      }
      const t = (n.asunto || "") + " " + (n.mensaje || "");
      if (/daño|dano|cobro|monto|pagar|exonerad/i.test(t)) {
        return { hash: "#/mensajes", que: "Ver el cobro en Mensajes" };
      }
      if (/hilo|respondi|resuelto|no procede/i.test(t)) {
        return { hash: "#/mensajes", que: "Ver la conversación" };
      }
      if (/contraseña|acceso|activaci/i.test(t)) return null;
      if (/aprobad|rechazad|cancelad|inasistencia|retenci|reserva|compra|boleta/i.test(t)) {
        return { hash: "#/reservas", que: "Ver en Reservas" };
      }
      return null;
    }

    function item(n) {
      const destino = destinoDe(n);
      const cuerpo = [
        UI.icono(iconoAviso(n)),
        el("div", { clase: "crece" }, [
          el("strong", { clase: "fuerte", texto: n.asunto }),
          n.leida ? null : el("span", { clase: "sr-solo", texto: " (sin leer)" }),
          el("div", { clase: "sutil", texto: n.mensaje }),
          el("div", { clase: "mini mt-1", texto: UI.cuando(n.ts) }),
          destino ? el("div", { clase: "mini mt-1 rojo", texto: destino.que + " →" }) : null
        ])
      ];
      if (!destino) return el("div", { clase: "campana-item" + (n.leida ? "" : " sin-leer") }, cuerpo);

      return el("button", {
        clase: "campana-item campana-item-enlace" + (n.leida ? "" : " sin-leer"), type: "button",
        "aria-label": n.asunto + ". " + destino.que,
        "aria-haspopup": destino.compra ? "dialog" : null,
        onclick: function () { alternar(false); ir(destino); }
      }, cuerpo);
    }

    /* Una compra se abre en su ventana, sobre la página. Un hilo deja
       elegido ese hilo y salta a Mensajes; si ya se está ahí, se repinta,
       porque cambiar el hash por el mismo no avisa a nadie. */
    function ir(destino) {
      if (destino.compra) { UI.ventanaCompra(destino.compra); return; }
      if (destino.hilo) {
        hiloActivo = destino.hilo;
        if (location.hash === "#/mensajes") window.dispatchEvent(new HashChangeEvent("hashchange"));
        else location.hash = "#/mensajes";
        return;
      }
      location.hash = destino.hash;
    }

    function pintarPanel() {
      const avisos = UI.notificacionesDe(u.id);
      UI.poner(panel, [
        el("div", { clase: "campana-cabeza" }, [
          el("strong", { clase: "fuerte", texto: "Avisos" }),
          avisos.some(function (n) { return !n.leida; })
            ? el("button", { clase: "enlace", type: "button", texto: "Marcar como leídos",
                onclick: function () { UI.marcarNotificacionesLeidas(u.id); } })
            : null
        ]),
        el("div", { clase: "campana-nota" }, [
          document.createTextNode("Los avisos no se responden. Para escribir, usa "),
          el("button", { clase: "enlace", type: "button", texto: "Mensajes",
            onclick: function () { alternar(false); location.hash = "#/mensajes"; } }),
          document.createTextNode(".")
        ]),
        avisos.length
          ? el("div", {}, avisos.map(item))
          : el("div", { clase: "campana-item" }, [el("span", { clase: "sutil", texto: "No tienes avisos." })])
      ]);
    }

    function refrescar() {
      const n = UI.notificacionesDe(u.id).filter(function (x) { return !x.leida; }).length;
      punto.hidden = n <= 0;
      punto.textContent = n > 9 ? "9+" : String(n);
      boton.setAttribute("aria-label", n ? "Avisos, " + n + " sin leer" : "Avisos");
      if (!panel.hidden) pintarPanel();
    }

    function alternar(abrir) {
      if (abrir) {
        pintarPanel();
        panel.hidden = false;
        boton.setAttribute("aria-expanded", "true");
      } else if (!panel.hidden) {
        panel.hidden = true;
        boton.setAttribute("aria-expanded", "false");
        UI.marcarNotificacionesLeidas(u.id);
      }
    }

    boton.addEventListener("click", function () { alternar(panel.hidden); });
    document.addEventListener("mousedown", function (ev) { if (!raiz.contains(ev.target)) alternar(false); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !panel.hidden) { alternar(false); boton.focus(); }
    });
    window.addEventListener("utplabs:avisos", refrescar);
    refrescar();
    return raiz;
  }

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  /* Las notificaciones necesita al usuario antes de armar la barra. Sin sesión,
     iniciarPortal dibuja el login y no usa las acciones. */
  const yo = UI.sesion("alumno");

  UI.iniciarPortal({
    portal: "alumno",
    acciones: yo ? [campana(yo)] : [],
    apartados: [
      { id: "inicio", nombre: "Inicio", icono: "fa-house", pintar: pintarInicio },
      { id: "laboratorios", nombre: "Laboratorios", icono: "fa-flask", pintar: pintarLaboratorios },
      { id: "reservas", nombre: "Reservas", icono: "fa-calendar-check", pintar: pintarReservas },

      { id: "mensajes", nombre: "Mensajes", icono: "fa-comments", pintar: pintarMensajes,
        contador: function (u) { return UI.noLeidosDe(u.id); } }
    ]
  });
})();
