/* alumno.labs.example.org · El asistente de IA
   -------------------------------------------------------------------------
   La burbuja del chat de Inicio y Laboratorios. Conversa con Gemini a través
   del servicio del servidor (/demo-asistente/conversar): el navegador manda la
   conversación, y el servidor le agrega la clave, la instrucción de sistema y
   la lista de funciones. La clave no pasa nunca por acá.

   Cómo trabaja:
   1. El alumno escribe o toca un botón. Eso entra al historial como un turno
      suyo y se manda la conversación.
   2. El modelo contesta con texto, con llamadas a funciones o con las dos.
      Las funciones de consulta (horarios, elementos, productos, sus
      reservas) se ejecutan acá mismo, con los datos de la demo y la sesión
      del alumno, y su resultado vuelve al modelo en la misma vuelta.
   3. Las funciones de interfaz dibujan algo en el chat y esperan al alumno:
      botones de opción, campos de cantidad con su tope, la tarjeta de la
      reserva, la de la compra o la de la cancelación. Lo que el alumno elige
      vuelve al modelo como respuesta de esa función.

   Nada se crea sin un clic del alumno: el modelo solo propone. La reserva y
   la compra pasan por las mismas reglas que el formulario (`reglas`, que se
   las da alumno.js) y el pago, por la ventana de la universidad de siempre.

   Si el servidor todavía no tiene la clave, o la IA no responde, el chat
   sigue en modo básico: la simulación guionada de `respuestaIA()`.
   ------------------------------------------------------------------------- */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };

  const RUTA = "/demo-asistente/";
  const MAX_VUELTAS = 6;          // llamadas al modelo por cada cosa que hace el alumno
  const MAX_HISTORIAL = 40;       // turnos que se mandan; lo más viejo se recorta
  const MAX_TEXTO = 600;          // lo que el alumno puede escribir de una vez
  const RETENCION_MS = 7 * 60 * 1000;
  const ESPERA_MS = 75000;
  const DIAS_ADELANTE = 14;

  /* Qué función del portal de administración enciende cada herramienta.
     null: siempre encendida, porque sola no consulta ni cambia nada. */
  const PERMISO = {
    ver_mi_cuenta: null,
    ver_laboratorios: "BUSCAR_LABS",
    ver_elementos: "BUSCAR_LABS",
    abrir_apartado: null,
    ver_dias_libres: "VER_DISPONIBILIDAD",
    ver_horarios_libres: "VER_DISPONIBILIDAD",
    buscar_companero: "ENVIAR_SOLICITUD",
    proponer_reserva: "ENVIAR_SOLICITUD",
    ver_mis_reservas: "VER_RESERVAS",
    cancelar_reserva: "CANCELAR_RESERVA",
    ver_productos: "COMPRAR_PRODUCTOS",
    proponer_compra: "COMPRAR_PRODUCTOS",
    mostrar_opciones: null,
    pedir_cantidades: null
  };

  /* Las que dibujan algo y esperan al alumno. Van solas en su turno. */
  const DE_INTERFAZ = ["mostrar_opciones", "pedir_cantidades", "proponer_reserva", "proponer_compra", "cancelar_reserva"];

  const SUGERENCIAS_IA = ["Quiero reservar un laboratorio", "Ver mis reservas", "Comprar materiales"];
  const SUGERENCIAS_BASICO = ["Busco un laboratorio de Química", "¿Cuántos tenemos que ser?", "¿Qué equipos tiene?"];

  /* La conversación vive acá y no en la burbuja: la burbuja se vuelve a
     dibujar cada vez que el alumno cambia de apartado; la conversación, con
     sus botones pendientes, sigue igual al volver. */
  const charla = {
    alumnoId: null,
    historial: [],       // los turnos, con la forma que pide Gemini
    cuerpo: null,        // el nodo con los mensajes
    nota: null,          // «Escribiendo…» mientras se espera al modelo
    pendiente: null,     // el control del chat que espera al alumno
    ocupado: false,
    modo: null,          // "ia" | "basico"; null mientras se averigua
    averiguando: null,
    avisoBasico: false,
    sugerencias: [],
    abierta: false,
    ultimoTexto: "",
    vista: null,         // los nodos de la burbuja dibujada ahora
    ctx: null
  };
  let correlativo = 0;

  function yo() { return charla.ctx.yo; }
  function reglas() { return charla.ctx.reglas; }

  function normalizar(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  }

  /* El modelo a veces escribe con formato aunque se le pida texto plano, y
     el chat muestra el texto tal cual: se le quitan los asteriscos y los
     emojis antes de mostrarlo. */
  function textoPlano(t) {
    return String(t || "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/(^|\s)\*([^*\n]+)\*/g, "$1$2")
      .replace(/^\s*[*•]\s+/gm, "- ")
      .replace(/`/g, "")
      .replace(/\p{Extended_Pictographic}️?/gu, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function no(mensaje, error) { return { ok: false, error: error || "NO_SE_PUEDE", mensaje: mensaje }; }

  /* =======================================================================
     Piezas del chat
     ======================================================================= */
  function bajar() { if (charla.cuerpo) charla.cuerpo.scrollTop = charla.cuerpo.scrollHeight; }

  /* Mientras el modelo piensa, lo nuevo va antes del «Escribiendo…». */
  function poner(nodo) {
    if (charla.nota && charla.nota.parentNode === charla.cuerpo) charla.cuerpo.insertBefore(nodo, charla.nota);
    else charla.cuerpo.appendChild(nodo);
    bajar();
    return nodo;
  }

  function burbujaMia(texto) {
    return el("div", { clase: "mensaje mensaje-mio" }, [
      el("span", { clase: "mensaje-texto", texto: texto }),
      el("div", { clase: "mensaje-firma", texto: "Tú" })
    ]);
  }

  function burbujaIA(texto) {
    charla.ultimoTexto = texto;
    return el("div", { clase: "mensaje" }, [
      el("span", { clase: "mensaje-texto", texto: texto }),
      el("div", { clase: "mensaje-firma" }, [
        el("span", { clase: "etiqueta etiqueta-bot", texto: "IA" }),
        document.createTextNode(" Respuesta generada por inteligencia artificial")
      ])
    ]);
  }

  function aviso(texto, icono, clase, extra) {
    return el("div", { clase: "aviso chat-aviso " + (clase || "") }, [
      UI.icono(icono || "fa-circle-info"),
      el("span", { clase: "crece", texto: texto }),
      extra || null
    ]);
  }

  function botonIr(texto, alPulsar) {
    return el("div", { clase: "chat-accion" }, [
      el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: texto, onclick: function () {
        charla.abierta = false;
        alPulsar();
      } })
    ]);
  }

  function pintarSugerencias(lista) {
    charla.sugerencias = lista || [];
    const v = charla.vista;
    if (!v) return;
    UI.vaciar(v.sugerencias);
    charla.sugerencias.forEach(function (s) {
      v.sugerencias.appendChild(el("button", { clase: "btn btn-linea btn-chico chat-opcion", type: "button", texto: s,
        onclick: function () { enviarTexto(s); } }));
    });
  }

  function entradaOcupada(si) {
    const v = charla.vista;
    if (!v) return;
    v.enviar.disabled = si;
    charla.cuerpo.setAttribute("aria-busy", si ? "true" : "false");
  }

  /* El tope de mensajes por alumno al día, de la configuración del
     administrador. Cuentan lo que escribe y los botones de opción; confirmar
     una reserva o una compra no, porque no es un mensaje. */
  function contar() {
    const permiso = UI.registrarMensajeIA(yo().id);
    if (permiso.ok) return true;
    poner(aviso(UI.textoError(permiso), "fa-hourglass-half", "aviso-espera"));
    pintarSugerencias([]);
    return false;
  }

  /* =======================================================================
     La conversación con el servidor
     ======================================================================= */
  function averiguarModo() {
    if (charla.modo) return Promise.resolve(charla.modo);
    if (!charla.averiguando) {
      charla.averiguando = fetch(RUTA + "estado", { credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (e) { return e && e.activa ? "ia" : "basico"; })
        .catch(function () { return "basico"; })
        .then(function (m) { charla.modo = m; charla.averiguando = null; return m; });
    }
    return charla.averiguando;
  }

  function encendidas() {
    return Object.keys(PERMISO).filter(function (n) { return !PERMISO[n] || UI.funcionIAActiva(PERMISO[n]); });
  }

  /* Lo que se manda: los últimos turnos, cortando siempre en un mensaje
     escrito por el alumno, para no dejar la respuesta de una función sin la
     llamada que la pidió. */
  function recortado() {
    const h = charla.historial;
    if (h.length <= MAX_HISTORIAL) return h;
    for (let i = h.length - MAX_HISTORIAL; i < h.length; i++) {
      const c = h[i];
      if (c.role === "user" && c.parts.every(function (p) { return typeof p.text === "string"; })) return h.slice(i);
    }
    return h;
  }

  async function pedirModelo() {
    const cfg = UI.configIA();
    const corte = new AbortController();
    const reloj = setTimeout(function () { corte.abort(); }, ESPERA_MS);
    try {
      const r = await fetch(RUTA + "conversar", {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: corte.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelo: cfg.modelo, temperatura: cfg.temperatura, instruccion: cfg.instruccion,
          funciones: encendidas(), contenidos: recortado()
        })
      });
      try { return await r.json(); }
      catch (e) { return no("El asistente no responde ahora.", "IA_NO_DISPONIBLE"); }
    } catch (e) {
      return no(e && e.name === "AbortError" ? "La IA tardó demasiado. Intenta otra vez." : "Sin conexión con el asistente.",
        "IA_NO_DISPONIBLE");
    } finally {
      clearTimeout(reloj);
    }
  }

  function respuestaDe(llamada, res) {
    const fr = { name: llamada.name, response: res };
    if (llamada.id) fr.id = llamada.id;
    return { functionResponse: fr };
  }

  /* Un turno del alumno: se manda, y mientras el modelo pida funciones de
     consulta se le contestan y se vuelve a mandar. Termina cuando el modelo
     solo escribe, o cuando dibuja algo que espera al alumno. Si falla, el
     historial vuelve a como estaba: el turno no pasó. */
  async function turno(partes) {
    charla.ocupado = true;
    entradaOcupada(true);
    const inicio = charla.historial.length;
    charla.historial.push({ role: "user", parts: partes });
    const nota = el("div", { clase: "mensaje mensaje-escribiendo", role: "status" }, [el("span", { texto: "Escribiendo…" })]);
    charla.nota = nota;
    charla.cuerpo.appendChild(nota);
    bajar();
    try {
      for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
        const r = await pedirModelo();
        if (!r || !r.ok || !r.contenido) {
          charla.historial.length = inicio;
          falla(r || {});
          return false;
        }
        charla.historial.push(r.contenido);
        const partesModelo = r.contenido.parts || [];
        const texto = textoPlano(partesModelo
          .filter(function (p) { return typeof p.text === "string" && !p.thought; })
          .map(function (p) { return p.text; }).join("\n"));
        if (texto) poner(burbujaIA(texto));

        const llamadas = partesModelo.filter(function (p) { return p.functionCall; })
          .map(function (p) { return p.functionCall; });
        if (!llamadas.length) {
          if (!texto) poner(burbujaIA("No tengo una respuesta para eso. ¿Me lo dices de otra forma?"));
          return true;
        }
        if (llamadas.length === 1 && DE_INTERFAZ.indexOf(llamadas[0].name) !== -1) {
          const inmediata = abrirInterfaz(llamadas[0]);
          if (!inmediata) return true;            // dibujado: espera al alumno
          charla.historial.push({ role: "user", parts: [respuestaDe(llamadas[0], inmediata)] });
          continue;
        }
        charla.historial.push({ role: "user", parts: llamadas.map(function (ll) {
          return respuestaDe(ll, DE_INTERFAZ.indexOf(ll.name) !== -1
            ? no("Llama a " + ll.name + " sola, en un turno aparte, cuando ya tengas los datos.", "SOLA_EN_SU_TURNO")
            : ejecutar(ll));
        }) });
      }
      const cierre = "Me enredé buscando eso. ¿Me lo pides de otra forma?";
      charla.historial.push({ role: "model", parts: [{ text: cierre }] });
      poner(burbujaIA(cierre));
      return true;
    } finally {
      nota.remove();
      charla.nota = null;
      charla.ocupado = false;
      entradaOcupada(false);
      bajar();
    }
  }

  function falla(r) {
    if (r.error === "IA_SIN_CLAVE") {
      charla.modo = "basico";
      poner(aviso("Modo básico: sin IA ahora.", "fa-plug-circle-xmark", "aviso-espera"));
      pintarSugerencias(SUGERENCIAS_BASICO);
      return;
    }
    const reiniciable = /^CONVERSACION_/.test(r.error || "");
    poner(aviso(r.mensaje || "El asistente no responde ahora.", "fa-triangle-exclamation", "aviso-espera",
      reiniciable
        ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Empezar de nuevo", onclick: nuevaConversacion })
        : null));
  }

  /* Lo que el alumno escribe. Si había botones esperando, el modelo se
     entera de que no los usó y lee lo que escribió en su lugar. */
  function enviarTexto(texto) {
    texto = String(texto || "").trim().slice(0, MAX_TEXTO);
    if (!texto || charla.ocupado) return;
    pintarSugerencias([]);
    poner(burbujaMia(texto));
    if (!contar()) return;
    averiguarModo().then(function (modo) {
      if (modo !== "ia") { responderBasico(texto); return; }
      const p = charla.pendiente;
      const partes = [];
      if (p) {
        partes.push(respuestaDe(p.llamada, p.siEscribe()));
        p.apagar();
        charla.pendiente = null;
      }
      partes.push({ text: texto });
      turno(partes).then(function (ok) { if (!ok && p) recuperar(p); });
    });
  }

  /* Lo que el alumno eligió en un control del chat vuelve al modelo como
     respuesta de la función que lo dibujó. `dicho` es cómo queda escrito en
     la conversación, del lado del alumno. */
  function contestar(p, respuesta, dicho, cuenta) {
    if (charla.ocupado || charla.pendiente !== p) return false;
    const burbuja = dicho ? poner(burbujaMia(dicho)) : null;
    if (cuenta && !contar()) return false;
    charla.pendiente = null;
    p.apagar();
    turno([respuestaDe(p.llamada, respuesta)]).then(function (ok) {
      if (ok) return;
      /* Lo que no le llegó al modelo tampoco queda escrito, salvo que ya se
         haya hecho: una reserva creada sí pasó. */
      if (burbuja && !p.hecho) burbuja.remove();
      recuperar(p);
    });
    return true;
  }

  /* Si el turno falló, el control vuelve a esperar. Si ya hizo algo —creó
     la reserva, pagó, canceló— no se vuelve a encender: lo que hizo se le
     cuenta al modelo con el próximo mensaje. */
  function recuperar(p) {
    charla.pendiente = p;
    if (!p.hecho) p.encender();
  }

  /* Un control que espera al alumno. Sus botones y campos llevan la clase
     `chat-control`: son los que se apagan al contestar. */
  function pendiente(llamada, caja, siEscribe) {
    return {
      llamada: llamada,
      hecho: null,
      apagar: function () {
        caja.classList.add("chat-resuelto");
        caja.querySelectorAll(".chat-control").forEach(function (c) { c.disabled = true; });
      },
      encender: function () {
        caja.classList.remove("chat-resuelto");
        caja.querySelectorAll(".chat-control").forEach(function (c) {
          if (!c.dataset.fijo) c.disabled = false;
          c.classList.remove("elegida");
          c.removeAttribute("aria-pressed");
        });
      },
      siEscribe: function () {
        if (this.hecho) return this.hecho;
        return siEscribe ? siEscribe() : { sinElegir: true, nota: "El alumno escribió en vez de usar los botones." };
      }
    };
  }

  /* =======================================================================
     Datos que el asistente necesita, con las reglas de alumno.js
     ======================================================================= */
  function hoy0() { const h = new Date(); h.setHours(0, 0, 0, 0); return h; }

  /* "2026-10-26" → la fecha local, solo si cae en las próximas dos semanas. */
  function fechaDe(texto) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || "").trim());
    if (!m) return null;
    const f = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const dias = Math.round((f - hoy0()) / 86400000);
    return dias >= 0 && dias < DIAS_ADELANTE ? f : null;
  }

  function horaDe(texto) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(texto || "").trim());
    return m ? (m[1].length === 1 ? "0" : "") + m[1] + ":" + m[2] : "";
  }

  function duracionDe(tipo, minutos) {
    return tipo.bloques.indexOf(Number(minutos)) !== -1 ? Number(minutos) : tipo.bloques[0];
  }

  function estadoAula(lab) {
    if (lab.estado === "DISPONIBLE") return "Disponible";
    return reglas().motivoNoReservable(lab) || "No disponible";
  }

  function textoEstado(codigo) {
    return { EN_ESPERA: "En espera de coordinación", APROBADA: "Aprobada", EN_CURSO: "En curso" }[codigo] || codigo;
  }

  /* El grupo que el modelo va armando: el alumno y los códigos que manda.
     Para consultar horarios se ignoran los que no sirven (y se dice cuáles);
     para proponer la reserva, uno que no sirve la frena. */
  function grupoDe(codigos, lab, estricto) {
    const u = yo();
    const ids = [u.id];
    const ignorados = [];
    const lista = Array.isArray(codigos) ? codigos : [];
    for (let i = 0; i < lista.length; i++) {
      const c = String(lista[i] || "").trim().toUpperCase();
      if (!c || c === u.codigo.toUpperCase()) continue;
      const r = reglas().buscarIntegrante(c, u, lab, ids);
      if (r.ok) { ids.push(r.usuario.id); continue; }
      if (estricto) return no(c + ": " + r.mensaje, "INTEGRANTE_INVALIDO");
      ignorados.push({ codigo: c, motivo: r.mensaje });
    }
    return { ok: true, ids: ids, ignorados: ignorados };
  }

  function motivoPrincipal(bloques) {
    const cuenta = {};
    bloques.forEach(function (b) { if (b.motivo) cuenta[b.motivo] = (cuenta[b.motivo] || 0) + 1; });
    return Object.keys(cuenta).sort(function (a, b) { return cuenta[b] - cuenta[a]; })[0] || "Sin bloques ese día.";
  }

  function reservaMia(codigo) {
    const c = String(codigo || "").trim().toUpperCase();
    return reglas().reservasVigentes(yo()).find(function (r) { return r.codigo.toUpperCase() === c; }) || null;
  }

  /* =======================================================================
     Funciones de consulta: se ejecutan acá y su resultado vuelve al modelo
     ======================================================================= */
  function permisoApagado(nombre, args) {
    let codigo = PERMISO[nombre];
    if (nombre === "pedir_cantidades") codigo = args.que === "productos" ? "COMPRAR_PRODUCTOS" : "ENVIAR_SOLICITUD";
    if (nombre === "abrir_apartado") codigo = args.apartado === "reservas" ? "VER_RESERVAS" : args.apartado === "laboratorios" ? "BUSCAR_LABS" : null;
    if (codigo && !UI.funcionIAActiva(codigo)) {
      return no("El administrador apagó esa función del asistente. Indica al alumno el apartado del portal que la hace.", "FUNCION_APAGADA");
    }
    return null;
  }

  function ejecutar(llamada) {
    const args = llamada.args || {};
    const apagada = permisoApagado(llamada.name, args);
    if (apagada) return apagada;
    try {
      switch (llamada.name) {
        case "ver_mi_cuenta": return verMiCuenta();
        case "ver_laboratorios": return verLaboratorios(args);
        case "ver_elementos": return verElementos(args);
        case "ver_dias_libres": return verDiasLibres(args);
        case "ver_horarios_libres": return verHorariosLibres(args);
        case "buscar_companero": return buscarCompanero(args);
        case "ver_mis_reservas": return verMisReservas();
        case "ver_productos": return verProductos();
        case "abrir_apartado": return abrirApartado(args);
      }
      return no("Esa función no existe.", "NO_EXISTE");
    } catch (e) {
      return no("La función falló: " + ((e && e.message) || "error"), "ERROR_INTERNO");
    }
  }

  function verMiCuenta() {
    const u = yo();
    const acceso = UI.accesoDeAlumno(u);
    const ciclo = D().ciclo;
    const carrera = UI.carreraDe(u);
    return {
      nombre: u.nombres + " " + u.apellidos, codigo: u.codigo,
      carrera: carrera ? carrera.nombre : "Sin carrera registrada (el SAE la tiene que completar)",
      laboratoriosDeSuCarrera: D().tiposLaboratorio.filter(function (t) { return UI.usaTipo(u, t.id); })
        .map(function (t) { return t.nombre; }),
      ciclo: ciclo.codigo, cicloAbiertoParaReservas: ciclo.estado === "ABIERTO",
      puedeReservar: acceso.ok && ciclo.estado === "ABIERTO",
      motivos: acceso.bloqueos.map(function (b) { return { motivo: b.titulo, queHacer: b.queHacer }; }),
      reservasVigentes: reglas().reservasVigentes(u).length
    };
  }

  /* Solo los tipos de la carrera del alumno: es lo mismo que ve en
     Laboratorios. Si pide otro, se le dice por qué no y cuáles sí. */
  function verLaboratorios(args) {
    const u = yo();
    const t = normalizar(args.tipo);
    const existentes = D().tiposLaboratorio.filter(function (tp) { return reglas().aulasDeTipo(tp.id).length; });
    const todos = existentes.filter(function (tp) { return UI.usaTipo(u, tp.id); });
    const coincide = function (tp) {
      const n = normalizar(tp.nombre);
      return n.indexOf(t) !== -1 || t.indexOf(n) !== -1 || normalizar(tp.codigo) === t;
    };
    const tipos = !t ? todos : todos.filter(coincide);
    if (!tipos.length) {
      const ajeno = t ? existentes.find(coincide) : null;
      return { ok: false,
        mensaje: ajeno ? UI.motivoCarrera(u, ajeno.id) : todos.length ? "No hay un tipo de laboratorio que se llame así."
          : "La carrera del alumno no usa laboratorios.",
        laboratoriosDeSuCarrera: todos.map(function (tp) { return tp.nombre; }) };
    }
    return {
      sede: "Lima Centro",
      tipos: tipos.map(function (tp) {
        return {
          tipo: tp.nombre, duracionDelBloque: tp.bloques.map(UI.duracion), duracionMinutos: tp.bloques,
          prestaElementos: !!tp.prestaElementos,
          aulas: reglas().aulasDeTipo(tp.id).map(function (l) {
            const mant = UI.mantenimientoDe(l);
            return {
              laboratorioId: l.id, aula: l.aula, nombre: l.nombre, estado: estadoAula(l), capacidad: l.capacidad,
              horario: "lunes a sábado, " + l.apertura + " a " + l.cierre + (mant ? "; pausa " + mant.inicio + "-" + mant.fin : "")
            };
          })
        };
      })
    };
  }

  function verElementos(args) {
    const lab = UI.laboratorio(args.laboratorioId);
    if (!lab) return no("Ese laboratorio no existe.");
    if (!UI.usaTipo(yo(), lab.tipoId)) return no(UI.motivoCarrera(yo(), lab.tipoId), "NO_ES_DE_SU_CARRERA");
    const tipo = UI.tipoDe(lab);
    const todo = UI.equipamientoDe(tipo.id);
    const pedibles = UI.elementosPedibles(lab);
    return {
      aula: lab.aula, prestaElementos: UI.prestaElementos(lab),
      sePidenAlReservar: pedibles.map(function (e) {
        return { elementoId: e.id, nombre: e.nombre, detalle: e.detalle || "", maximo: e.cantidad };
      }),
      vienenConElAula: todo.filter(function (e) {
        return e.categoria !== "SOFTWARE" && pedibles.indexOf(e) === -1;
      }).map(function (e) { return e.nombre; }),
      programasInstalados: todo.filter(function (e) { return e.categoria === "SOFTWARE"; }).map(function (e) { return e.nombre; })
    };
  }

  function laboratorioParaHorarios(args) {
    const lab = UI.laboratorio(args.laboratorioId);
    if (!lab) return no("Ese laboratorio no existe.");
    if (!UI.usaTipo(yo(), lab.tipoId)) return no(UI.motivoCarrera(yo(), lab.tipoId), "NO_ES_DE_SU_CARRERA");
    const motivo = reglas().motivoNoReservable(lab);
    if (motivo) return no(motivo);
    return { ok: true, lab: lab, tipo: UI.tipoDe(lab) };
  }

  function verDiasLibres(args) {
    const x = laboratorioParaHorarios(args);
    if (!x.ok) return x;
    const grupo = grupoDe(args.companeros, x.lab, false);
    const dur = duracionDe(x.tipo, args.duracion);
    const dias = [];
    for (let i = 0; i < DIAS_ADELANTE; i++) {
      const f = hoy0(); f.setDate(f.getDate() + i);
      if (!UI.atiendeEl(f)) continue;
      const bloques = reglas().bloquesDelDia(x.lab, x.tipo, f, dur, grupo.ids);
      const libres = bloques.filter(function (b) { return b.estado === "LIBRE"; }).length;
      const dia = { fecha: reglas().iso(f), dia: UI.fechaLarga(f), bloquesLibres: libres };
      if (!libres) dia.motivo = motivoPrincipal(bloques);
      dias.push(dia);
    }
    return { aula: x.lab.aula, laboratorioId: x.lab.id, duracion: UI.duracion(dur), integrantesConsiderados: grupo.ids.length,
      codigosIgnorados: grupo.ignorados, dias: dias };
  }

  function verHorariosLibres(args) {
    const x = laboratorioParaHorarios(args);
    if (!x.ok) return x;
    const dia = fechaDe(args.fecha);
    if (!dia) return no("La fecha va como AAAA-MM-DD y dentro de las próximas dos semanas.");
    if (!UI.atiendeEl(dia)) return no("Los domingos no hay atención: las aulas abren de lunes a sábado.");
    const grupo = grupoDe(args.companeros, x.lab, false);
    const dur = duracionDe(x.tipo, args.duracion);
    const bloques = reglas().bloquesDelDia(x.lab, x.tipo, dia, dur, grupo.ids);
    const motivos = {};
    bloques.filter(function (b) { return b.estado !== "LIBRE"; }).forEach(function (b) {
      (motivos[b.motivo] = motivos[b.motivo] || []).push(UI.hh(b.inicio));
    });
    return {
      aula: x.lab.aula, fecha: reglas().iso(dia), dia: UI.fechaLarga(dia), duracion: UI.duracion(dur),
      integrantesConsiderados: grupo.ids.length, codigosIgnorados: grupo.ignorados,
      libres: bloques.filter(function (b) { return b.estado === "LIBRE"; })
        .map(function (b) { return { hora: UI.hh(b.inicio), hasta: UI.hh(b.fin) }; }),
      noDisponibles: Object.keys(motivos).slice(0, 6).map(function (m) { return { horas: motivos[m].join(", "), motivo: m }; })
    };
  }

  function buscarCompanero(args) {
    const lab = args.laboratorioId ? UI.laboratorio(args.laboratorioId) : null;
    const grupo = grupoDe(args.companeros, lab, false);
    const r = reglas().buscarIntegrante(args.codigo, yo(), lab, grupo.ids);
    if (!r.ok) return { ok: false, mensaje: r.mensaje };
    return {
      ok: true, nombre: r.usuario.nombres + " " + r.usuario.apellidos, codigo: r.usuario.codigo,
      integrantesConEste: grupo.ids.length + 1, minimo: UI.GRUPO_MIN,
      maximo: lab ? Math.min(UI.GRUPO_MAX, lab.capacidad) : UI.GRUPO_MAX
    };
  }

  function verMisReservas() {
    const u = yo();
    const lista = reglas().reservasVigentes(u).map(function (r) {
      const lab = UI.laboratorio(r.laboratorioId);
      return {
        reserva: r.codigo, aula: lab.aula, tipo: UI.tipoDe(lab).nombre, cuando: UI.rango(r.inicio, r.fin),
        estado: textoEstado(r.estado), soyAnfitrion: r.anfitrionId === u.id, integrantes: r.integrantes.length,
        yaEmpezo: new Date(r.inicio).getTime() <= Date.now(),
        elementos: UI.elementosDe(r).map(UI.textoLinea),
        boletas: UI.comprasDe(r.id).map(function (b) { return b.boleta; })
      };
    });
    return { cuantas: lista.length, reservas: lista };
  }

  function verProductos() {
    return {
      nota: "Se pagan en la ventana de la universidad; no se acepta efectivo.",
      productos: reglas().enVenta().map(function (p) {
        return { productoId: p.id, nombre: p.nombre, precio: UI.soles(p.precio), hay: reglas().hayStock(p) };
      })
    };
  }

  function abrirApartado(args) {
    const apartado = ["laboratorios", "reservas", "mensajes"].indexOf(args.apartado) !== -1 ? args.apartado : "laboratorios";
    let tipo = null;
    if (apartado === "laboratorios" && args.tipo) {
      const t = normalizar(args.tipo);
      tipo = D().tiposLaboratorio.find(function (tp) {
        const n = normalizar(tp.nombre);
        return (n.indexOf(t) !== -1 || t.indexOf(n) !== -1) && UI.usaTipo(yo(), tp.id);
      }) || null;
    }
    const texto = apartado === "laboratorios" ? (tipo ? "Ver " + tipo.nombre : "Ver los laboratorios")
      : apartado === "reservas" ? "Ir a Reservas" : "Ir a Mensajes";
    poner(botonIr(texto, function () {
      if (tipo) charla.ctx.abrirTipo(tipo.id); else charla.ctx.ir(apartado);
    }));
    return { mostrado: true, boton: texto };
  }

  /* =======================================================================
     Funciones de interfaz: dibujan un control y esperan al alumno
     ======================================================================= */
  function abrirInterfaz(llamada) {
    const args = llamada.args || {};
    const apagada = permisoApagado(llamada.name, args);
    if (apagada) return apagada;
    try {
      switch (llamada.name) {
        case "mostrar_opciones": return controlOpciones(llamada, args);
        case "pedir_cantidades": return controlCantidades(llamada, args);
        case "proponer_reserva": return tarjetaReserva(llamada, args);
        case "proponer_compra": return tarjetaCompra(llamada, args);
        case "cancelar_reserva": return tarjetaCancelar(llamada, args);
      }
    } catch (e) {
      return no("La función falló: " + ((e && e.message) || "error"), "ERROR_INTERNO");
    }
    return no("Esa función no existe.", "NO_EXISTE");
  }

  /* ---------- Botones de opción ---------- */
  function controlOpciones(llamada, args) {
    const opciones = (Array.isArray(args.opciones) ? args.opciones : [])
      .map(function (o) { return textoPlano(o).slice(0, 60); })
      .filter(function (o, i, todas) { return o && todas.indexOf(o) === i; })
      .slice(0, 8);
    if (!opciones.length) return no("Pasa de 2 a 8 opciones.", "SIN_OPCIONES");
    const pregunta = textoPlano(args.pregunta);
    /* Si el modelo ya escribió la pregunta en su mensaje, no se repite. */
    const repetida = !pregunta || normalizar(charla.ultimoTexto).indexOf(normalizar(pregunta)) !== -1;
    const fila = el("div", { clase: "chat-opciones-fila" });
    const caja = el("div", { clase: "chat-control-caja chat-opciones", role: "group", "aria-label": pregunta || "Opciones" }, [
      repetida ? null : el("p", { clase: "chat-pregunta", texto: pregunta }),
      fila
    ]);
    const p = pendiente(llamada, caja);
    opciones.forEach(function (o) {
      fila.appendChild(el("button", { clase: "btn btn-linea btn-chico chat-opcion chat-control", type: "button", texto: o,
        onclick: function (ev) {
          const boton = ev.currentTarget;
          if (contestar(p, { eleccion: o }, o, true)) {
            boton.classList.add("elegida");
            boton.setAttribute("aria-pressed", "true");
          }
        } }));
    });
    poner(caja);
    charla.pendiente = p;
    return null;
  }

  /* ---------- Cantidades, con el tope de cada cosa ----------
     Elementos del aula: el tope es lo que hay en el aula, como en el paso de
     Elementos del formulario. Productos: lo que haya en stock, hasta 20; las
     unidades que quedan no se muestran, que es dato interno de la
     universidad. */
  function controlCantidades(llamada, args) {
    const que = args.que === "productos" ? "productos" : "elementos";
    let items;
    if (que === "elementos") {
      const lab = UI.laboratorio(args.laboratorioId);
      if (!lab) return no("Falta el laboratorioId del aula.", "LABORATORIO_REQUERIDO");
      if (!UI.prestaElementos(lab)) return { ok: true, nadaQuePedir: true, mensaje: "Esta aula no presta elementos: no hay nada que pedir." };
      items = UI.elementosPedibles(lab).map(function (e) {
        return { id: e.id, nombre: e.nombre, detalle: (e.detalle ? e.detalle + " · " : "") + "hay " + e.cantidad, max: e.cantidad };
      });
    } else {
      items = reglas().enVenta().map(function (p) {
        return { id: p.id, nombre: p.nombre, detalle: UI.soles(p.precio), precio: p.precio,
          max: reglas().hayStock(p) ? Math.min(p.stock, 20) : 0 };
      });
    }
    if (!items.length) return no("No hay nada para elegir.");

    const cantidades = {};
    const resumen = el("strong", { clase: "fuerte", role: "status" });
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });

    function elegidos() {
      return items.filter(function (it) { return (cantidades[it.id] || 0) > 0; });
    }
    function pintarResumen() {
      if (que === "productos") {
        resumen.textContent = "Total " + UI.soles(items.reduce(function (s, it) { return s + (cantidades[it.id] || 0) * it.precio; }, 0));
      } else {
        const n = elegidos().length;
        resumen.textContent = n ? n + (n === 1 ? " elegido" : " elegidos") : "Elige al menos uno";
      }
    }

    const lista = el("ul", { clase: "chat-cantidades" }, items.map(function (it) {
      if (!it.max) {
        return el("li", { clase: "solo-lectura" }, [
          el("span", { clase: "crece" }, [el("span", { clase: "fuerte", texto: it.nombre }), el("div", { clase: "mini", texto: it.detalle })]),
          UI.estado("FALTANTE", "Sin stock")
        ]);
      }
      const id = "chatCant" + (++correlativo);
      const num = el("input", { clase: "chat-control", type: "number", id: id, min: "0", max: String(it.max), step: "1",
        inputmode: "numeric", value: "0" });
      function fijar(v) {
        v = Math.max(0, Math.min(Math.floor(Number(v) || 0), it.max));
        cantidades[it.id] = v;
        num.value = String(v);
        error.hidden = true;
        pintarResumen();
      }
      num.addEventListener("input", function () { fijar(num.value); });
      return el("li", {}, [
        el("span", { clase: "crece" }, [
          el("label", { clase: "fuerte", for: id, texto: it.nombre }),
          el("div", { clase: "mini", texto: it.detalle })
        ]),
        el("span", { clase: "chat-paso-caja" }, [
          el("button", { clase: "btn-icono chat-paso chat-control", type: "button", "aria-label": "Uno menos de " + it.nombre,
            onclick: function () { fijar((cantidades[it.id] || 0) - 1); } }, [UI.icono("fa-minus")]),
          num,
          el("button", { clase: "btn-icono chat-paso chat-control", type: "button", "aria-label": "Uno más de " + it.nombre,
            onclick: function () { fijar((cantidades[it.id] || 0) + 1); } }, [UI.icono("fa-plus")])
        ])
      ]);
    }));

    const caja = el("div", { clase: "chat-control-caja chat-tarjeta" }, [
      el("span", { clase: "antetitulo", texto: que === "productos" ? "Artículos de uso personal" : "Elementos del aula" }),
      lista,
      el("div", { clase: "entre" }, [resumen]),
      error
    ]);
    const p = pendiente(llamada, caja);

    const listo = el("button", { clase: "btn btn-primario btn-chico chat-control", type: "button", texto: "Listo",
      onclick: function () {
        const lista = elegidos();
        if (!lista.length) {
          error.hidden = false;
          error.textContent = que === "productos" ? "Elige al menos uno, o toca «Ahora no»." : "Elige al menos uno.";
          return;
        }
        const clave = que === "productos" ? "productoId" : "elementoId";
        contestar(p, {
          seleccion: lista.map(function (it) {
            const x = { nombre: it.nombre, cantidad: cantidades[it.id] };
            x[clave] = it.id;
            return x;
          })
        }, lista.map(function (it) { return it.nombre + " × " + cantidades[it.id]; }).join(", "), false);
      } });
    const omitir = el("button", { clase: "btn btn-linea btn-chico chat-control", type: "button",
      texto: que === "productos" ? "Ahora no" : "Cancelar",
      onclick: function () {
        contestar(p, que === "productos"
          ? { seleccion: [], nota: "El alumno no quiere comprar nada ahora." }
          : { cancelado: true, nota: "El alumno no quiere seguir con los elementos." },
          que === "productos" ? "Ahora no" : "Cancelar", false);
      } });
    caja.appendChild(el("div", { clase: "fila-apretada" }, [listo, omitir]));

    pintarResumen();
    poner(caja);
    charla.pendiente = p;
    return null;
  }

  /* ---------- La reserva, para confirmar ----------
     Se arma con las mismas reglas del formulario. Si algo no cumple, el
     modelo recibe el motivo en el acto y no se dibuja nada. */
  function armarReserva(args) {
    const u = yo();
    const acceso = UI.accesoDeAlumno(u);
    if (!acceso.ok) {
      return no("No puede reservar: " + acceso.bloqueos.map(function (b) { return b.titulo; }).join(", ") + ".", "SIN_ACCESO");
    }
    const lab = UI.laboratorio(args.laboratorioId);
    if (!lab) return no("Ese laboratorio no existe.");
    if (!UI.usaTipo(u, lab.tipoId)) return no(UI.motivoCarrera(u, lab.tipoId), "NO_ES_DE_SU_CARRERA");
    const tipo = UI.tipoDe(lab);
    const motivo = reglas().motivoNoReservable(lab);
    if (motivo) return no(motivo);
    const grupo = grupoDe(args.companeros, lab, true);
    if (!grupo.ok) return grupo;
    const dia = fechaDe(args.fecha);
    if (!dia) return no("La fecha va como AAAA-MM-DD y dentro de las próximas dos semanas.");
    const dur = duracionDe(tipo, args.duracion);
    const hora = horaDe(args.hora);
    const bloques = reglas().bloquesDelDia(lab, tipo, dia, dur, grupo.ids);
    const bloque = bloques.find(function (b) { return UI.hh(b.inicio) === hora; });
    if (!bloque) {
      return no("A las " + (hora || "esa hora") + " no empieza ningún bloque ese día. Empiezan a las " +
        bloques.map(function (b) { return UI.hh(b.inicio); }).join(", ") + ".", "HORA_INVALIDA");
    }
    const elementos = (Array.isArray(args.elementos) ? args.elementos : []).map(function (x) {
      return { equipamientoId: Number(x.elementoId), cantidad: Number(x.cantidad) };
    });
    const revision = reglas().revisarEnvio(lab, tipo, bloque.inicio, bloque.fin, grupo.ids, elementos);
    if (!revision.ok) return no(revision.mensaje, "REGLA_" + String(revision.paso || "").toUpperCase());
    return { ok: true, lab: lab, tipo: tipo, inicio: bloque.inicio, fin: bloque.fin,
      integrantes: grupo.ids, elementos: revision.elementos };
  }

  function tarjetaReserva(llamada, args) {
    const a = armarReserva(args);
    if (!a.ok) return a;
    const u = yo();
    const retiene = UI.funcionIAActiva("RETENER_HORARIO");
    const hasta = Date.now() + RETENCION_MS;
    let reloj = null;

    const contador = el("span", { clase: "contador" }, [UI.icono("fa-stopwatch"), el("span", { texto: "" })]);
    const estado = el("div", { role: "status" });
    const confirmar = el("button", { clase: "btn btn-primario btn-chico chat-control", type: "button", texto: "Confirmar reserva" });
    const cambiar = el("button", { clase: "btn btn-linea btn-chico chat-control", type: "button", texto: "Cambiar algo" });

    const caja = el("div", { clase: "chat-control-caja chat-tarjeta" }, [
      el("div", { clase: "entre" }, [
        el("span", { clase: "antetitulo", texto: "Confirma tu reserva" }),
        retiene ? contador : null
      ]),
      el("strong", { clase: "fuerte", texto: a.lab.aula + " · " + a.tipo.nombre }),
      el("p", { clase: "mini", texto: UI.rango(a.inicio, a.fin) }),
      el("ul", { clase: "chat-datos" }, a.integrantes.map(function (id) {
        const persona = UI.usuario(id);
        return el("li", {}, [
          el("span", { clase: "crece", texto: persona.nombres + " " + persona.apellidos }),
          id === u.id ? el("span", { clase: "etiqueta etiqueta-tinta", texto: "Anfitrión" }) : el("code", { clase: "codigo", texto: persona.codigo })
        ]);
      })),
      a.elementos.length ? el("p", { clase: "mini", texto: "Elementos: " + a.elementos.map(UI.textoLinea).join(", ") + "." }) : null,
      el("p", { clase: "mini", texto: "Queda en espera de coordinación." }),
      el("div", { clase: "fila-apretada" }, [confirmar, cambiar]),
      estado
    ]);

    const p = pendiente(llamada, caja, function () {
      return Date.now() > hasta && retiene
        ? { confirmada: false, nota: "Pasaron los 7 minutos de retención sin confirmar y el bloque se soltó." }
        : { confirmada: false, nota: "El alumno escribió en vez de confirmar." };
    });

    function parar() { if (reloj) { clearInterval(reloj); reloj = null; } }
    function tic() {
      if (caja.classList.contains("chat-resuelto")) { parar(); return; }
      const resta = Math.round((hasta - Date.now()) / 1000);
      if (resta <= 0) {
        parar();
        if (p.hecho) return;
        confirmar.disabled = true;
        confirmar.dataset.fijo = "1";
        UI.poner(estado, aviso("Se soltó el bloque.", "fa-clock", "aviso-espera"));
        return;
      }
      contador.classList.toggle("contador-urgente", resta < 60);
      contador.lastChild.textContent = UI.reloj(resta);
    }
    if (retiene) { tic(); reloj = setInterval(tic, 1000); }

    confirmar.addEventListener("click", function () {
      if (charla.ocupado || charla.pendiente !== p) return;
      /* Entre que se dibujó la tarjeta y el clic pudo cambiar algo: las
         reglas se revisan otra vez contra el estado de ahora. */
      const otra = armarReserva(args);
      if (!otra.ok) {
        UI.poner(estado, aviso(otra.mensaje, "fa-circle-xmark", "aviso-alto"));
        p.hecho = { confirmada: false, error: otra.mensaje };
        parar();
        contestar(p, p.hecho, "Confirmar reserva", false);
        return;
      }
      const nueva = reglas().crearReserva(otra.lab, u, otra.inicio, otra.fin, otra.integrantes, otra.elementos, "CHATBOT");
      parar();
      contador.hidden = true;
      p.hecho = { confirmada: true, reserva: nueva.codigo, estado: "En espera de coordinación",
        nota: "Al aprobarla, al grupo le llega un aviso." };
      UI.poner(estado, aviso(nueva.codigo + " enviada.", "fa-circle-check", "aviso-ok",
        el("button", { clase: "enlace", type: "button", texto: "Ver en Reservas", onclick: function () {
          charla.abierta = false;
          charla.ctx.ir("reservas");
        } })));
      UI.tostada(nueva.codigo + " enviada.", "ok");
      contestar(p, p.hecho, "Confirmo la reserva", false);
    });
    cambiar.addEventListener("click", function () {
      if (contestar(p, { confirmada: false, nota: "El alumno quiere cambiar algo antes de confirmar." }, "Quiero cambiar algo", false)) parar();
    });

    poner(caja);
    charla.pendiente = p;
    return null;
  }

  /* ---------- La compra, con el medio de pago en botones ---------- */
  function armarCompra(args) {
    const r = reservaMia(args.reserva);
    if (!r) return no("Esa reserva no está entre las reservas vigentes del alumno.", "RESERVA_INVALIDA");
    if (new Date(r.inicio).getTime() <= Date.now()) return no("Esa reserva ya empezó: la compra se hace antes.");
    if (["EN_ESPERA", "APROBADA"].indexOf(r.estado) === -1) return no("Esa reserva no admite compras ahora.");
    const juntos = {};
    (Array.isArray(args.productos) ? args.productos : []).forEach(function (x) {
      const n = Number(x.cantidad);
      if (n > 0) juntos[Number(x.productoId)] = (juntos[Number(x.productoId)] || 0) + n;
    });
    const detalle = [];
    const ids = Object.keys(juntos);
    for (let i = 0; i < ids.length; i++) {
      const prod = UI.producto(ids[i]);
      const n = juntos[ids[i]];
      if (!prod || !prod.venta) return no("El producto " + ids[i] + " no está a la venta.");
      if (!reglas().hayStock(prod)) return no(prod.nombre + " no tiene stock.");
      if (Math.floor(n) !== n || n > Math.min(prod.stock, 20)) return no("No hay tantas unidades de " + prod.nombre + ".");
      detalle.push({ productoId: prod.id, cantidad: n, precio: prod.precio });
    }
    if (!detalle.length) return no("Elige al menos un producto con su cantidad.");
    return { ok: true, reserva: r, detalle: detalle,
      total: detalle.reduce(function (s, d) { return s + d.cantidad * d.precio; }, 0) };
  }

  function tarjetaCompra(llamada, args) {
    const a = armarCompra(args);
    if (!a.ok) return a;
    const u = yo();
    let metodo = null;

    const estado = el("div", { role: "status" });
    /* Cómo va a pagar, en botones: abre la ventana de pago ya en ese medio.
       Elegir es opcional; la ventana deja cambiarlo. */
    const metodos = el("div", { clase: "chat-opciones-fila", role: "group", "aria-label": "Medio de pago" },
      ["Yape", "Plin", "Tarjeta"].map(function (m) {
        return el("button", { clase: "btn btn-linea btn-chico chat-opcion chat-control", type: "button", texto: m,
          "aria-pressed": "false",
          onclick: function (ev) {
            metodo = m;
            metodos.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
            ev.currentTarget.setAttribute("aria-pressed", "true");
          } });
      }));
    const pagar = el("button", { clase: "btn btn-primario btn-chico chat-control", type: "button", texto: "Ir a pagar" });
    const ahoraNo = el("button", { clase: "btn btn-linea btn-chico chat-control", type: "button", texto: "Ahora no" });

    const caja = el("div", { clase: "chat-control-caja chat-tarjeta" }, [
      el("span", { clase: "antetitulo", texto: "Compra · " + a.reserva.codigo }),
      el("ul", { clase: "chat-datos" }, a.detalle.map(function (d) {
        return el("li", {}, [
          el("span", { clase: "crece", texto: UI.producto(d.productoId).nombre + " × " + d.cantidad }),
          el("span", { clase: "mono", texto: UI.soles(d.cantidad * d.precio) })
        ]);
      })),
      el("div", { clase: "entre" }, [el("strong", { clase: "fuerte", texto: "Total" }), el("strong", { clase: "fuerte", texto: UI.soles(a.total) })]),
      el("span", { clase: "etiqueta-campo", texto: "Cómo vas a pagar" }),
      metodos,
      el("p", { clase: "mini", texto: "QR o tarjeta. Sin efectivo." }),
      el("div", { clase: "fila-apretada" }, [pagar, ahoraNo]),
      estado
    ]);
    const p = pendiente(llamada, caja);

    pagar.addEventListener("click", function () {
      if (charla.ocupado || charla.pendiente !== p) return;
      /* El pago es la ventana de pago de la universidad, la misma del
         formulario: el chat no cobra ni ve ningún dato de la tarjeta, y al
         modelo solo le llega el medio («Tarjeta de crédito», «Yape»). */
      reglas().compraUniversidad(a.detalle, a.total, function (aceptada, motivo, comentario, elegido, pago) {
        const res = UI.resultadoCompra({ reservaId: a.reserva.id, alumnoId: u.id, detalle: a.detalle,
          aceptada: aceptada, motivo: motivo, comentario: comentario, metodo: elegido, pago: pago });
        const medio = pago && pago.medio === "TARJETA"
          ? "Tarjeta de " + (pago.tipo === "CREDITO" ? "crédito" : "débito") : elegido;
        if (!res.ok) {
          UI.poner(estado, aviso(UI.textoError(res), "fa-circle-xmark", "aviso-alto"));
          p.hecho = { pagada: false, error: UI.textoError(res) };
          contestar(p, p.hecho, null, false);
          return res;
        }
        if (aceptada) {
          UI.poner(estado, aviso("Boleta " + res.compra.boleta + ".", "fa-receipt", "aviso-ok",
            el("button", { clase: "enlace", type: "button", texto: "Ver boleta",
              onclick: function () { UI.ventanaCompra(res.compra); } })));
          UI.tostada("Compra aceptada: " + res.compra.boleta + ".", "ok");
          p.hecho = { pagada: true, boleta: res.compra.boleta, total: UI.soles(a.total), medio: medio,
            nota: "La boleta queda pegada a la reserva; se la muestra al encargado." };
          contestar(p, p.hecho, "Pagué con " + (/^Tarjeta/.test(medio) ? medio.toLowerCase() : medio), false);
        } else {
          UI.poner(estado, aviso("Rechazada: " + motivo + (comentario ? " — " + comentario : "") + ". No se cobró.",
            "fa-circle-xmark", "aviso-alto"));
          UI.tostada("Rechazada: no se cobró.", "mal");
          p.hecho = { pagada: false, rechazada: true, motivo: motivo, medio: medio };
          contestar(p, p.hecho, "La compra fue rechazada", false);
        }
        return res;
      }, metodo);
    });
    ahoraNo.addEventListener("click", function () {
      contestar(p, { pagada: false, nota: "El alumno no quiere comprar ahora." }, "Ahora no", false);
    });

    poner(caja);
    charla.pendiente = p;
    return null;
  }

  /* ---------- La cancelación, con su confirmación ---------- */
  function tarjetaCancelar(llamada, args) {
    const u = yo();
    const r = reservaMia(args.reserva);
    if (!r) return no("Esa reserva no está entre las reservas vigentes del alumno.", "RESERVA_INVALIDA");
    if (r.anfitrionId !== u.id) return no("Solo " + UI.nombre(r.anfitrionId) + ", el anfitrión, puede cancelarla.");
    if (new Date(r.inicio).getTime() <= Date.now()) return no("Esa reserva ya empezó: ya no se puede cancelar.");
    const lab = UI.laboratorio(r.laboratorioId);

    const estado = el("div", { role: "status" });
    const si = el("button", { clase: "btn btn-peligro btn-chico chat-control", type: "button", texto: "Sí, cancelar" });
    const dejar = el("button", { clase: "btn btn-linea btn-chico chat-control", type: "button", texto: "No, dejarla" });
    const caja = el("div", { clase: "chat-control-caja chat-tarjeta" }, [
      el("span", { clase: "antetitulo", texto: "Cancelar " + r.codigo }),
      el("strong", { clase: "fuerte", texto: lab.aula + " · " + UI.tipoDe(lab).nombre }),
      el("p", { clase: "mini", texto: UI.rango(r.inicio, r.fin) }),
      el("p", { clase: "mini", texto: "Se anula tu boleta, si hay." }),
      el("div", { clase: "fila-apretada" }, [si, dejar]),
      estado
    ]);
    const p = pendiente(llamada, caja);

    si.addEventListener("click", function () {
      if (charla.ocupado || charla.pendiente !== p) return;
      const res = UI.cancelarReservaAlumno(r.id, u);
      if (!res.ok) {
        UI.poner(estado, aviso(UI.textoError(res), "fa-circle-xmark", "aviso-alto"));
        p.hecho = { cancelada: false, error: UI.textoError(res) };
      } else {
        UI.poner(estado, aviso(r.codigo + " cancelada.", "fa-ban", "aviso-ok"));
        UI.tostada("Reserva " + r.codigo + " cancelada.", "ok");
        p.hecho = { cancelada: true, reserva: r.codigo, nota: "Al grupo le llega el aviso." };
      }
      contestar(p, p.hecho, "Sí, cancelar", false);
    });
    dejar.addEventListener("click", function () {
      contestar(p, { cancelada: false, nota: "El alumno decidió no cancelarla." }, "No, dejarla", false);
    });

    poner(caja);
    charla.pendiente = p;
    return null;
  }

  /* =======================================================================
     Modo básico: la simulación guionada, cuando no hay IA
     ======================================================================= */
  function responderBasico(texto) {
    charla.ocupado = true;
    entradaOcupada(true);
    const nota = el("div", { clase: "mensaje mensaje-escribiendo", role: "status" }, [el("span", { texto: "Escribiendo…" })]);
    charla.cuerpo.appendChild(nota);
    bajar();
    setTimeout(function () {
      nota.remove();
      charla.ocupado = false;
      entradaOcupada(false);
      const r = charla.ctx.guion(texto);
      poner(burbujaIA(r.texto));
      if (r.accion === "laboratorios" && UI.funcionIAActiva("BUSCAR_LABS")) {
        const tipo = r.filtro && r.filtro.tipo;
        poner(botonIr(tipo ? "Ver esos laboratorios" : "Ver los laboratorios", function () {
          if (tipo) charla.ctx.abrirTipo(Number(tipo)); else charla.ctx.ir("laboratorios");
        }));
      } else if (r.accion === "reservas" && UI.funcionIAActiva("VER_RESERVAS")) {
        poner(botonIr("Ir a Reservas", function () { charla.ctx.ir("reservas"); }));
      }
      pintarSugerencias(r.sugerencias);
    }, 420);
  }

  /* =======================================================================
     La burbuja
     ======================================================================= */
  function cuerpoNuevo() {
    return el("div", { clase: "conversacion-cuerpo", id: "chatCuerpo", role: "log", "aria-live": "polite",
      "aria-label": "Conversación con el asistente" });
  }

  function empezar(alumnoId) {
    charla.alumnoId = alumnoId;
    charla.historial = [];
    charla.pendiente = null;
    charla.avisoBasico = false;
    charla.ultimoTexto = "";
    charla.cuerpo = cuerpoNuevo();
    charla.cuerpo.appendChild(burbujaIA(UI.configIA().bienvenida));
    charla.sugerencias = charla.modo === "basico" ? SUGERENCIAS_BASICO : SUGERENCIAS_IA;
  }

  function nuevaConversacion() {
    if (charla.ocupado) return;
    const viejo = charla.cuerpo;
    empezar(yo().id);
    if (viejo && viejo.parentNode) viejo.parentNode.replaceChild(charla.cuerpo, viejo);
    avisarModo();
    pintarSugerencias(charla.sugerencias);
    if (charla.vista) charla.vista.entrada.focus();
  }

  /* El modo se dice una sola vez, al empezar: el alumno tiene que saber si
     le contesta la IA o un guion. */
  function avisarModo() {
    averiguarModo().then(function (modo) {
      const v = charla.vista;
      if (v) v.bajada.textContent = modo === "ia" ? "Reserva desde el chat." : "Busca tu laboratorio.";
      if (modo === "basico" && !charla.avisoBasico) {
        charla.avisoBasico = true;
        charla.cuerpo.appendChild(aviso("Modo básico: sin IA ahora.", "fa-plug-circle-xmark", "aviso-espera"));
        if (charla.historial.length === 0 && charla.sugerencias === SUGERENCIAS_IA) pintarSugerencias(SUGERENCIAS_BASICO);
      }
    });
  }

  /* `ctx`: { yo, ir, guion, reglas, abrirTipo } — lo da alumno.js. */
  function crear(ctx) {
    charla.ctx = ctx;
    const cfg = UI.configIA();
    if (charla.alumnoId !== ctx.yo.id || !charla.cuerpo) empezar(ctx.yo.id);

    const sugerencias = el("div", { clase: "fila-apretada chat-sugerencias" });
    const entrada = el("input", { type: "text", id: "chatTexto", autocomplete: "off", maxlength: String(MAX_TEXTO),
      placeholder: "Escribe tu mensaje" });
    const enviar = el("button", { clase: "btn btn-primario btn-icono", type: "submit", "aria-label": "Enviar" },
      [UI.icono("fa-paper-plane")]);
    const forma = el("form", { clase: "conversacion-pie", onsubmit: function (ev) {
      ev.preventDefault();
      if (charla.ocupado) return;
      const v = entrada.value;
      entrada.value = "";
      enviarTexto(v);
    } }, [
      el("label", { clase: "sr-solo", for: "chatTexto", texto: "Escribe tu mensaje al asistente" }),
      entrada,
      enviar
    ]);
    const bajada = el("div", { clase: "mini", estilo: "color:#a8a8a8", texto: charla.modo === "basico" ? "Busca tu laboratorio." : "Reserva desde el chat." });

    /* El descargo de la IA solo tiene sentido si la IA va a contestar algo. */
    const descargo = el("div", { clase: "aviso", estilo: "margin:var(--e3) var(--e4) 0" }, [
      UI.icono("fa-robot"),
      el("span", { texto: "La IA puede equivocarse." })
    ]);

    const caja = el("div", { clase: "burbuja-caja burbuja-asistente", hidden: true, id: "chatCaja",
      role: "dialog", "aria-label": "Asistente UTPLabs" }, [
      el("div", { clase: "burbuja-caja-cabeza" }, [
        el("div", {}, [el("strong", { texto: "Asistente UTPLabs" }), bajada]),
        el("div", { clase: "fila-apretada" }, [
          cfg.activo === false ? null : el("button", { clase: "btn btn-fantasma btn-chico", type: "button", texto: "Nueva",
            estilo: "color:#fff", "aria-label": "Empezar una conversación nueva", onclick: nuevaConversacion }),
          el("button", { clase: "btn btn-fantasma btn-chico", type: "button", texto: "Cerrar",
            estilo: "color:#fff", onclick: function () { alternar(false); } })
        ])
      ]),
      descargo,
      cfg.activo === false ? cuerpoNuevo() : charla.cuerpo,
      sugerencias,
      forma
    ]);

    const boton = el("button", { clase: "burbuja-boton", type: "button", "aria-expanded": "false",
      "aria-controls": "chatCaja", "aria-label": "Abrir el asistente de laboratorios",
      onclick: function () { alternar(caja.hidden); } }, [UI.icono("fa-comment-dots")]);

    function alternar(abrir) {
      caja.hidden = !abrir;
      charla.abierta = abrir;
      boton.setAttribute("aria-expanded", abrir ? "true" : "false");
      if (abrir) {
        bajar();
        if (!forma.hidden) entrada.focus();
      }
    }

    /* Apagado desde administración, el asistente no desaparece sin más: la
       burbuja sigue ahí y dice que no está disponible. Una burbuja que se
       esfuma deja al alumno buscando algo que ayer estaba. */
    if (cfg.activo === false) {
      charla.vista = null;
      forma.hidden = true;
      sugerencias.hidden = true;
      descargo.hidden = true;
      const vacio = caja.querySelector(".conversacion-cuerpo");
      vacio.appendChild(el("div", { clase: "vacio" }, [
        el("div", { clase: "vacio-icono" }, [UI.icono("fa-robot")]),
        el("h4", { texto: "El asistente no está disponible" }),
        el("p", { clase: "sutil", texto: "Apagado. Usa los filtros." }),
        el("div", { clase: "mt-3" }, [
          el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ir a Laboratorios",
            onclick: function () { alternar(false); ctx.ir("laboratorios"); } })
        ])
      ]));
      return el("div", { clase: "burbuja" }, [caja, boton]);
    }

    charla.vista = { sugerencias: sugerencias, entrada: entrada, enviar: enviar, bajada: bajada };
    pintarSugerencias(charla.sugerencias);
    entradaOcupada(charla.ocupado);
    avisarModo();
    if (charla.abierta) alternar(true);

    return el("div", { clase: "burbuja" }, [caja, boton]);
  }

  window.UTPLabsAsistente = { crear: crear };
})();
