/* admin.labs.example.org · Administración web (soporte técnico)
   Tiene todos los permisos de los demás roles y algunos más, pero solo
   dentro de la web. Lo que pide tocar código o servidor se escala al
   administrador de infraestructura, que no es un rol de este sistema.

   Bloque 12: General, Roles, Inteligencia artificial, Bot, Mensajería y
   Registros. Todo lo que cambia datos vive en `ui.js` —`UI.atenderIncidencia()`,
   `UI.guardarPermisosDeRol()`, `UI.crearCuentaAdmin()`, `UI.guardarConfigIA()`,
   `UI.restaurarVersionIA()` y `UI.alternarBot()`—, con sus validaciones.

   Dos apartados que no están y no es un olvido: Laboratorios y Almacén. El
   administrador entra a los del coordinador por SSO, con el botón de
   Logística de la cabecera; reconstruirlos acá sería mantener dos veces la
   misma pantalla. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };
  const C = function () { return window.UTPLabsCanales; };

  const ROL_LARGO = {
    ALUMNO: "Alumno", ENCARGADO: "Encargado de laboratorio", COORDINADOR: "Coordinación de laboratorios",
    SAE: "Gestor SAE", ADMIN: "Administración web", SIN_ROL: "Sin rol"
  };
  const ROL_CORTO = {
    ALUMNO: "Alumnos", ENCARGADO: "Encargados", COORDINADOR: "Coordinación",
    SAE: "SAE", ADMIN: "Administración", SIN_ROL: "Sin rol"
  };
  const NIVEL_CLASE = { INFO: "estado-frio", AVISO: "estado-espera", ERROR: "estado-alto" };
  const NIVEL_TEXTO = { INFO: "Info", AVISO: "Aviso", ERROR: "Error" };
  const TIPO_TEXTO = {
    SESION: "Inicio de sesión", CAMBIO: "Cambio", LECTURA: "Lectura",
    ERROR: "Error", AVISO: "Aviso"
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
  function avatarDe(p) {
    return el("span", { clase: "avatar" + (p.rol === "ALUMNO" ? "" : " avatar-rojo"), "aria-hidden": "true", texto: UI.iniciales(p) });
  }
  function quien(id) {
    if (!id) return "Sistema";
    const p = UI.usuario(id);
    return p ? UI.nombre(id) : "—";
  }

  /* El mismo recorrido de Logística y del SAE: valida en pantalla, pide la
     contraseña, llama a la operación de `ui.js` y, si esa rechaza, el error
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
            const datosForm = op.validar();
            if (typeof datosForm === "string") {
              error.hidden = false; error.textContent = datosForm; error.focus();
              return false;
            }
            function aplicar() {
              const res = op.aplicar(datosForm);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
              modal.cerrar();
              UI.tostada(op.exito(res, datosForm), "ok");
              if (op.alTerminar) op.alTerminar(res);
            }
            if (op.confirmar === false) { aplicar(); return false; }
            const conf = op.confirmar(datosForm);
            UI.confirmarClave({ usuario: u, titulo: conf.titulo, detalle: conf.detalle, boton: op.boton }, aplicar);
            return false;
          } }
      ]
    });
    return modal;
  }

  /* =======================================================================
     Apartado: General
     -----------------------------------------------------------------------
     El diagrama de estado y las incidencias. El diagrama no inventa: los
     nodos que se pueden deducir de algo real se deducen —el correo sale de
     la cola del bot, el servicio de IA de si el chatbot está encendido— y
     los portales salen de la tarea SALUD_PORTALES. Si el bot está pausado,
     esa tarea no corre y los portales dicen «sin reporte» en vez de pintarse
     verdes por inercia.
     ======================================================================= */
  function nodo(n) {
    const def = UI.ESTADO_NODO[n.estado] || UI.ESTADO_NODO.SIN_DATOS;
    return el("div", { clase: "nodo " + def.clase }, [
      el("div", { clase: "nodo-cuerpo" }, [
        el("div", { clase: "nodo-nombre", texto: n.nombre }),
        el("div", { clase: "nodo-detalle", texto: n.detalle }),
        el("div", { clase: "nodo-estado", texto: def.texto }),
        n.nota ? el("div", { clase: "nodo-detalle mt-1", texto: n.nota }) : null
      ])
    ]);
  }

  function diagrama() {
    const capas = UI.saludDelSistema();
    const caja = el("div", { clase: "diagrama" });
    capas.forEach(function (capa, i) {
      if (i) caja.appendChild(el("div", { clase: "diagrama-enlace", "aria-hidden": "true" }));
      caja.appendChild(el("section", { clase: "diagrama-capa" }, [
        el("h3", { clase: "diagrama-capa-titulo" }, [
          document.createTextNode(capa.titulo),
          capa.nota ? el("span", { texto: capa.nota }) : null
        ]),
        el("div", { clase: "diagrama-nodos" }, capa.nodos.map(nodo))
      ]));
    });
    return caja;
  }

  function abrirAtenderIncidencia(inc, u, alTerminar) {
    const resuelta = el("input", { type: "radio", name: "incEstado", value: "RESUELTA", checked: true });
    const enAtencion = el("input", { type: "radio", name: "incEstado", value: "EN_ATENCION" });
    const escalar = el("input", { type: "checkbox", id: "incEscalar" });
    const comentario = el("textarea", { id: "incComentario", rows: "3", placeholder: "Escribe qué se hizo" });
    const h = inc.hiloId ? C().hilo(inc.hiloId) : null;

    formularioCambio({
      antetitulo: "Incidencia N.º " + inc.id, titulo: "Atender la falla",
      bajada: h && h.estado === "ABIERTA"
        ? "Lo que escribas le llega a " + UI.nombre(inc.reportadaPor) + " como respuesta en su hilo. Si la marcas resuelta, el hilo se cierra."
        : "Queda en la incidencia y en los registros.",
      boton: "Guardar",
      cuerpo: [
        datos([
          ["Reportada por", UI.nombre(inc.reportadaPor) + " · " + UI.cuando(inc.ts)],
          inc.reservaId && UI.reserva(inc.reservaId) ? ["Reserva", UI.reserva(inc.reservaId).codigo] : null,
          ["Lo que pasó", el("span", { texto: inc.descripcion })]
        ]),
        el("fieldset", { clase: "campo mt-3" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Cómo queda" }),
          el("label", { clase: "radio" }, [resuelta, document.createTextNode(" Resuelta")]),
          el("label", { clase: "radio" }, [enAtencion, document.createTextNode(" En atención")])
        ]),
        el("label", { clase: "check" }, [escalar,
          document.createTextNode(" Escalarla al administrador de infraestructura")]),
        el("p", { clase: "campo-ayuda", texto: "Si pide código o servidor." }),
        UI.campo(comentario, { etiqueta: "Qué se hizo",
          ayuda: "Va al repositorio." })
      ],
      validar: function () {
        if (!comentario.value.trim()) return "Escribe qué se hizo: queda en la incidencia y en los registros.";
        return { estado: resuelta.checked ? "RESUELTA" : "EN_ATENCION",
          comentario: comentario.value, escalar: escalar.checked };
      },
      confirmar: function (dd) {
        return { titulo: "Guardar la incidencia",
          detalle: "La incidencia N.º " + inc.id + " queda " + (dd.estado === "RESUELTA" ? "resuelta" : "en atención") +
            (dd.escalar ? " y escalada a infraestructura" : "") +
            (h && h.estado === "ABIERTA" ? ", y a " + UI.nombre(inc.reportadaPor) + " le llega tu respuesta." : ".") };
      },
      aplicar: function (dd) { return UI.atenderIncidencia(inc.id, dd, u); },
      exito: function (res) {
        return "Incidencia N.º " + inc.id + (res.incidencia.estado === "RESUELTA" ? " resuelta." : " en atención.");
      },
      alTerminar: alTerminar
    }, u);
  }

  function tarjetaIncidencia(inc, u, repintar) {
    const h = inc.hiloId ? C().hilo(inc.hiloId) : null;
    const r = inc.reservaId ? UI.reserva(inc.reservaId) : null;
    const estado = inc.estado === "ABIERTA" ? UI.estado("PENDIENTE", "Abierta")
      : inc.estado === "EN_ATENCION" ? UI.estado("EN_ATENCION")
      : UI.estado("RESUELTO", "Resuelta");
    return el("article", { clase: "tarjeta mb-3" }, [
      el("div", { clase: "tarjeta-cabeza" }, [
        el("div", {}, [
          el("span", { clase: "etiqueta etiqueta-contorno", texto: "Incidencia N.º " + inc.id }),
          el("h4", { clase: "mt-2", texto: "Falla del sistema" + (r ? " · " + r.codigo : "") })
        ]),
        estado
      ]),
      el("p", { clase: "mini", texto: "La reportó " + UI.nombre(inc.reportadaPor) + " " + UI.cuando(inc.ts) +
        (h ? " desde su portal" : "") + "." }),
      el("p", { clase: "mt-2", texto: inc.descripcion }),
      inc.atencion
        ? el("div", { clase: "aviso mt-3" }, [UI.icono("fa-screwdriver-wrench"),
            el("span", { clase: "crece", texto: quien(inc.atencion.por) + " · " + UI.cuando(inc.atencion.en) + ": «" + inc.atencion.comentario + "»" })])
        : null,
      inc.escalada
        ? aviso("fa-arrow-up-right-from-square", "Escalada " + UI.cuando(inc.escalada.en) + " por " + quien(inc.escalada.por) + ".", "aviso-espera")
        : null,
      el("div", { clase: "fila mt-3" }, [
        inc.estado !== "RESUELTA"
          ? el("button", { clase: "btn btn-primario btn-chico", type: "button",
              onclick: function () { abrirAtenderIncidencia(inc, u, repintar); } },
              [UI.icono("fa-screwdriver-wrench"), document.createTextNode(" Atender")])
          : null,
        h ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
              hiloElegido = h.id; irA("mensajeria");
            } }, [UI.icono("fa-comments"), document.createTextNode(" Ver la conversación")]) : null
      ])
    ]);
  }

  function pintarGeneral(c, u, nav) {
    function repintar() { nav.ir("general"); }

    cabecera(c, "Hola, " + u.nombres + ".");

    const capas = UI.saludDelSistema();
    const nodos = capas.reduce(function (a, x) { return a.concat(x.nodos); }, []);
    const conProblema = nodos.filter(function (n) { return n.estado === "DEGRADADO" || n.estado === "CAIDO"; });
    const incs = UI.incidencias();
    const abiertas = incs.filter(function (x) { return x.estado !== "RESUELTA"; });
    const alertas = UI.alertasDelBot();

    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(abiertas.length, "incidencias sin resolver"),
      metrica(conProblema.length, "servicios con problemas"),
      metrica(alertas.filter(function (a) { return a.nivel === "ERROR"; }).length, "alertas del bot"),
      metrica(nodos.filter(function (n) { return n.estado === "SIN_DATOS"; }).length, "nodos sin reporte")
    ]));

    if (conProblema.length) {
      c.appendChild(aviso("fa-triangle-exclamation",
        conProblema.map(function (n) { return n.nombre; }).join(", ") +
        (conProblema.length === 1 ? " con problemas." : " con problemas."), "aviso-alto mb-4"));
    }

    c.appendChild(el("h3", { clase: "mb-1", texto: "Estado del sistema" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Los reporta el bot." }));
    c.appendChild(diagrama());

    c.appendChild(el("div", { clase: "entre mt-5 mb-3" }, [
      el("h3", { texto: "Incidencias de falla del sistema" }),
      el("span", { clase: "sutil", texto: plural(incs.length, "en total", "en total") })
    ]));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Las abren los alumnos." }));

    if (!incs.length) {
      c.appendChild(UI.vacio("Ninguna falla reportada", "Aquí verás las incidencias."));
      return;
    }
    incs.forEach(function (inc) { c.appendChild(tarjetaIncidencia(inc, u, repintar)); });
  }

  /* =======================================================================
     Apartado: Roles
     -----------------------------------------------------------------------
     Lo que trae cada rol por defecto. Es distinto de lo que hace el SAE en
     una persona: eso va a `usuario_permiso` y sigue mandando por encima de
     esto, así que la pantalla dice cuántas excepciones hay antes de que
     alguien cambie la base creyendo que la cambia para todos.
     ======================================================================= */
  function abrirCrearAdmin(u, alTerminar) {
    const nombres = el("input", { type: "text", id: "adNombres", placeholder: "Escribe los nombres", autocomplete: "off" });
    const apellidos = el("input", { type: "text", id: "adApellidos", placeholder: "Escribe los apellidos", autocomplete: "off" });
    const correo = el("input", { type: "email", id: "adCorreo", placeholder: "Escribe el correo institucional", autocomplete: "off" });

    formularioCambio({
      antetitulo: "Roles", titulo: "Crear una cuenta de administrador",
      bajada: "Solo se crean aquí.",
      boton: "Crear la cuenta",
      cuerpo: [
        aviso("fa-shield-halved", "Crea solo las necesarias.", "aviso-alto mb-3"),
        el("p", { clase: "mini mb-3", texto: "Código: " + UI.siguienteCodigoDeRol("ADMIN") + "." }),
        el("div", { clase: "campos-2" }, [
          UI.campo(nombres, { etiqueta: "Nombres", ayuda: "Ejemplo: María Elena." }),
          UI.campo(apellidos, { etiqueta: "Apellidos", ayuda: "Ejemplo: Demo 01." })
        ]),
        UI.campo(correo, { etiqueta: "Correo institucional", ayuda: "Ahí llega el enlace." }),
        aviso("fa-key", "Nace sin contraseña.")
      ],
      validar: function () {
        if (nombres.value.trim().length < 2) return "Escribe el nombre de la persona.";
        if (apellidos.value.trim().length < 2) return "Escribe los apellidos de la persona.";
        if (!correo.value.trim()) return "Escribe el correo institucional: ahí llega el enlace.";
        return { nombres: nombres.value, apellidos: apellidos.value, correo: correo.value };
      },
      confirmar: function (dd) {
        return { titulo: "Crear la cuenta de administrador",
          detalle: dd.nombres.trim() + " " + dd.apellidos.trim() + " va a tener todos los permisos del sistema dentro de la web." };
      },
      aplicar: function (dd) { return UI.crearCuentaAdmin(dd, u); },
      exito: function (res) { return "Cuenta " + res.usuario.codigo + " creada. El enlace de activación salió a " + res.usuario.correo + "."; },
      alTerminar: alTerminar
    }, u);
  }

  function abrirPermisosDeRol(rol, u, alTerminar) {
    const catalogo = D().permisos || [];
    const base = UI.permisosBaseDeRol(rol);
    const excepciones = UI.excepcionesDeRol(rol);
    const casillas = {};

    const grupos = [];
    catalogo.forEach(function (x) {
      let g = grupos.find(function (y) { return y.nombre === x.grupo; });
      if (!g) { g = { nombre: x.grupo, items: [] }; grupos.push(g); }
      g.items.push(x);
    });

    const cuerpo = [
      aviso("fa-users", "Afecta a " + plural(UI.cuentasConRol(rol).length, "cuenta", "cuentas") + "."),
      excepciones
        ? aviso("fa-user-pen", plural(excepciones, "persona tiene", "personas tienen") +
            " permisos propios que el SAE le dio o le quitó. Esos siguen mandando por encima de lo que marques acá.", "aviso-espera mt-2")
        : null
    ].filter(Boolean);

    grupos.forEach(function (g) {
      cuerpo.push(el("h4", { clase: "mt-4 mb-2", texto: g.nombre }));
      cuerpo.push(el("ul", { clase: "lista-filas" }, g.items.map(function (x) {
        const casilla = el("input", { type: "checkbox", id: "rp" + x.codigo, checked: base.indexOf(x.codigo) !== -1 });
        casillas[x.codigo] = casilla;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("label", { clase: "fuerte", for: casilla.id, texto: x.descripcion }),
            el("div", { clase: "mini" }, [
              el("code", { clase: "codigo", texto: x.codigo }),
              x.soloAdmin ? document.createTextNode(" · normalmente solo de administración") : null
            ])
          ]),
          el("label", { clase: "interruptor" }, [casilla])
        ]);
      })));
    });

    formularioCambio({
      antetitulo: "Permisos del rol", titulo: ROL_LARGO[rol] || rol, ancho: true,
      bajada: "Cambiar pide contraseña.",
      boton: "Guardar los permisos",
      cuerpo: cuerpo,
      validar: function () {
        const cambios = {};
        let n = 0;
        catalogo.forEach(function (x) {
          const quiere = casillas[x.codigo].checked;
          if (quiere !== (base.indexOf(x.codigo) !== -1)) n++;
          cambios[x.codigo] = quiere;
        });
        if (!n) return "No cambiaste ningún permiso.";
        return cambios;
      },
      confirmar: function () {
        return { titulo: "Cambiar los permisos del rol",
          detalle: "Afecta a " + plural(UI.cuentasConRol(rol).length, "cuenta", "cuentas") + " con el rol " + rol + "." };
      },
      aplicar: function (cambios) { return UI.guardarPermisosDeRol(rol, cambios, u); },
      exito: function (res) {
        const partes = [];
        if (res.concedidos.length) partes.push(plural(res.concedidos.length, "permiso concedido", "permisos concedidos"));
        if (res.quitados.length) partes.push(plural(res.quitados.length, "permiso quitado", "permisos quitados"));
        return "Rol " + rol + ": " + partes.join(" y ") + ".";
      },
      alTerminar: alTerminar
    }, u);
  }

  /* =======================================================================
     Gestión de roles · segunda vista: las cuentas
     -----------------------------------------------------------------------
     Los permisos por rol dicen qué puede hacer un encargado. Esta vista dice
     quién es encargado, cómo llegó a serlo y si su cuenta está en pie. Son
     las dos mitades de la misma pregunta y por eso viven en el mismo
     apartado.

     Acá está lo que el requisito pide poder hacer desde la gestión de roles:
     reactivar una cuenta, restablecer un acceso y validar o revocar un rol
     que se asignó a mano. Quién puede hacer cada cosa no lo decide esta
     pantalla: lo revisan las operaciones de `ui.js`, y por eso el
     administrador puede tocar cuentas de administrador y el SAE no.
     ======================================================================= */
  const filtroCuentas = { q: "", rol: "", estado: "" };

  function estadoAsignacion(p) {
    const a = UI.asignacionDe(p);
    return el("div", {}, [
      el("span", { clase: "etiqueta etiqueta-contorno",
        texto: a.origen === "MANUAL" ? "A mano" : "Padrón" }),
      a.validada
        ? el("div", { clase: "mini mt-1", texto: a.validadaPor ? "Validado por " + quien(a.validadaPor) : "Validado" })
        : el("div", { clase: "mt-1" }, [UI.estado("SIN_ACTIVAR", "Sin validar")])
    ]);
  }

  function abrirReactivarAdmin(p, u, alTerminar) {
    /* La misma regla que en el SAE, y por eso sale del mismo sitio: una
       cuenta de alumno vuelve como alumno. Acá la lista del personal es más
       larga porque administración da cualquier rol, pero sigue sin cruzarse
       con el de alumno: ese lo respalda el padrón, no una reactivación. */
    const roles = UI.rolesParaReactivar(p, u);
    const unico = roles.length === 1;
    const sel = el("select", { id: "raRol" }, roles.map(function (r) {
      return el("option", { value: r, texto: ROL_LARGO[r], selected: r === (p.rolAnterior || p.rol) });
    }));
    const comentario = el("textarea", { id: "raComentario", rows: "3", placeholder: "Explica por qué se reactiva" });

    formularioCambio({
      antetitulo: "Gestión de roles", titulo: "Reactivar la cuenta de " + UI.nombre(p.id),
      bajada: p.clave
        ? "Vuelve a entrar con la contraseña que ya tenía."
        : "La cuenta nunca tuvo contraseña: al reactivarla sale el enlace de activación a su correo.",
      boton: "Reactivar la cuenta",
      cuerpo: [
        datos([
          ["Cuenta", [el("code", { clase: "codigo", texto: p.codigo }), document.createTextNode(" · " + UI.nombre(p.id))]],
          ["Estado", UI.estado(UI.estadoCuenta(p))],
          p.rolQuitado ? ["Se le quitó el rol", UI.cuando(p.rolQuitado.en) + " · " + quien(p.rolQuitado.por) +
            " · «" + p.rolQuitado.motivo + "»"] : null,
          p.asignacionRol && p.asignacionRol.revocacion
            ? ["Rol revocado", UI.cuando(p.asignacionRol.revocadaEn) + " · «" + p.asignacionRol.revocacion + "»"] : null
        ].filter(Boolean)),
        UI.campo(sel, { etiqueta: "Vuelve como", ayuda: unico
          ? "Es el rol que tenía. Una cuenta de " + ROL_LARGO[roles[0]].toLowerCase() +
            " no vuelve con otro rol: reactivar devuelve el acceso, no lo cambia."
          : "Por defecto, el rol que tenía antes. Administración solo la reactiva otro administrador." }),
        UI.campo(comentario, { etiqueta: "Motivo", ayuda: "Obligatorio." }),
        aviso("fa-user-check", "El rol vuelve sin validar.")
      ],
      validar: function () {
        if (!sel.value) return "Elige con qué rol vuelve la cuenta.";
        if (!comentario.value.trim()) return "Escribe por qué se reactiva.";
        return { rol: sel.value, comentario: comentario.value };
      },
      confirmar: function (dd) {
        return { titulo: "Reactivar la cuenta",
          detalle: UI.nombre(p.id) + " vuelve a ser " + ROL_LARGO[dd.rol].toLowerCase() + "." };
      },
      aplicar: function (dd) { return UI.reactivarCuenta(p.id, dd, u); },
      exito: function (res) {
        return "Cuenta reactivada como " + ROL_LARGO[res.rol].toLowerCase() +
          (res.enlace ? ". Salió el enlace de activación." : ".");
      },
      alTerminar: alTerminar
    }, u);
  }

  function abrirValidarRol(p, decision, u, alTerminar) {
    const revocar = decision === "REVOCAR";
    const texto = el("textarea", { id: "vrTexto", rows: "3",
      placeholder: revocar ? "Explica por qué se le quita el rol" : "Escribe en qué te basaste" });
    const v = UI.validacionDe(p);
    formularioCambio({
      antetitulo: "Gestión de roles", titulo: (revocar ? "Revocar" : "Validar") + " el rol de " + UI.nombre(p.id),
      bajada: revocar
        ? "La cuenta queda sin rol y no entra a ningún portal. No se borra."
        : "El rol queda validado y el alumno puede reservar, si no tiene nada más pendiente.",
      boton: revocar ? "Revocar el rol" : "Validar el rol", clase: revocar ? "btn-peligro" : "btn-primario",
      cuerpo: [
        aviso("fa-id-card", p.codigo + " · " + (UI.VALIDACION[v.estado] || {}).texto + ". " + v.detalle,
          v.estado === "NO_FIGURA" ? "aviso-alto mb-3" : "mb-3"),
        UI.campo(texto, { etiqueta: revocar ? "Motivo" : "En qué te basaste",
          ayuda: "Obligatorio." })
      ],
      validar: function () {
        if (!texto.value.trim()) return "Escribe el motivo: queda en la cuenta.";
        return { decision: decision, comentario: texto.value };
      },
      confirmar: function () {
        return { titulo: revocar ? "Revocar el rol" : "Validar el rol",
          detalle: revocar ? UI.nombre(p.id) + " deja de entrar a cualquier portal." : UI.nombre(p.id) + " queda con el rol validado." };
      },
      aplicar: function (dd) { return UI.validarAsignacion(p.id, dd, u); },
      exito: function () { return revocar ? "Rol revocado." : "Rol validado."; },
      alTerminar: alTerminar
    }, u);
  }

  function tabCuentas(caja, u, repintar) {
    const busca = el("input", { type: "search", id: "gcBusca", placeholder: "Busca por nombre, código o correo", value: filtroCuentas.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: Soto o U99000019." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    const selRol = el("select", { id: "gcRol" }, [el("option", { value: "", texto: "Todos los roles" })]
      .concat(UI.ORDEN_ROL.map(function (r) { return el("option", { value: r, texto: ROL_CORTO[r] || r }); })));
    const selEstado = el("select", { id: "gcEstado" }, [["", "Todas"], ["REVISAR", "Con el rol sin validar"],
      ["SIN_ROL", "Sin rol"], ["INACTIVA", "Inactivas"], ["SIN_ACTIVAR", "Sin activar"], ["BLOQUEADA", "Bloqueadas"]]
      .map(function (o) { return el("option", { value: o[0], texto: o[1] }); }));
    selRol.value = filtroCuentas.rol; selEstado.value = filtroCuentas.estado;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const resultados = el("div", {});

    UI.poner(caja, [
      aviso("fa-key", "Cambiar pide contraseña.", "mb-4"),
      el("div", { clase: "filtros" }, [campoBusca, UI.campo(selRol, { etiqueta: "Rol" }),
        UI.campo(selEstado, { etiqueta: "Estado" })]),
      conteo,
      resultados
    ]);

    function pintar() {
      filtroCuentas.q = busca.value; filtroCuentas.rol = selRol.value; filtroCuentas.estado = selEstado.value;
      const lista = UI.cuentas({ q: filtroCuentas.q, rol: filtroCuentas.rol }).filter(function (p) {
        if (filtroCuentas.estado === "REVISAR") return !UI.rolValidado(p);
        if (filtroCuentas.estado) return UI.estadoCuenta(p) === filtroCuentas.estado;
        return true;
      });
      const sinValidar = lista.filter(function (p) { return !UI.rolValidado(p); }).length;
      conteo.textContent = plural(lista.length, "cuenta", "cuentas") +
        (sinValidar ? ", " + sinValidar + " con el rol sin validar." : ".");

      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Ninguna cuenta coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros",
            onclick: function () { busca.value = ""; selRol.value = ""; selEstado.value = ""; pintar(); } })));
        return;
      }

      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Cuentas del sistema con su rol y su estado." }),
        el("thead", {}, [el("tr", {}, ["Persona", "Rol", "Cómo se le dio", "Estado", "Acceso", "Acciones"]
          .map(function (t) { return el("th", { scope: "col", texto: t }); }))]),
        el("tbody", {}, lista.map(function (p) {
          const estado = UI.estadoCuenta(p);
          const esAlumno = p.rol === "ALUMNO";
          const acc = esAlumno ? UI.accesoDeAlumno(p) : null;
          const sinValidar = !UI.rolValidado(p);
          return el("tr", { clase: sinValidar ? "fila-marcada" : null }, [
            el("td", { "data-etiqueta": "Persona" }, [el("div", { clase: "fila-apretada" }, [
              avatarDe(p),
              el("div", {}, [
                el("strong", { clase: "fuerte", texto: UI.nombre(p.id) }),
                el("div", {}, [el("code", { clase: "codigo", texto: p.codigo })])
              ])
            ])]),
            el("td", { "data-etiqueta": "Rol" }, [el("div", {}, [
              el("span", { clase: "etiqueta etiqueta-contorno", texto: ROL_CORTO[p.rol] || p.rol }),
              p.rol === "SIN_ROL" && p.rolAnterior
                ? el("div", { clase: "mini mt-1", texto: "antes " + (ROL_CORTO[p.rolAnterior] || p.rolAnterior).toLowerCase() })
                : null
            ])]),
            el("td", { "data-etiqueta": "Cómo se le dio" }, [estadoAsignacion(p)]),
            el("td", { "data-etiqueta": "Estado" }, [UI.estado(estado)]),
            el("td", { "data-etiqueta": "Acceso" }, [esAlumno
              ? (acc.ok ? UI.estado("DISPONIBLE", "Puede reservar")
                : el("div", {}, [
                    UI.estado("BLOQUEADA", acc.nivel === "SIN_ACCESO" ? "No entra" : "No reserva"),
                    el("div", { clase: "mini mt-1", texto: acc.bloqueos.map(function (b) { return b.titulo; }).join(" · ") })
                  ]))
              : el("span", { clase: "mini", texto: "—" })]),
            el("td", { "data-etiqueta": "Acciones" }, [el("div", { clase: "fila-apretada" }, [
              p.rol === "SIN_ROL" || !p.activo
                ? el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Reactivar",
                    onclick: function () { abrirReactivarAdmin(p, u, repintar); } })
                : null,
              sinValidar && esAlumno
                ? el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Validar",
                    onclick: function () { abrirValidarRol(p, "CONFIRMAR", u, repintar); } })
                : null,
              sinValidar && esAlumno
                ? el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Revocar",
                    onclick: function () { abrirValidarRol(p, "REVOCAR", u, repintar); } })
                : null,
              p.rol !== "SIN_ROL"
                ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Restablecer el acceso",
                    onclick: function () { confirmarRestablecerAdmin(p, u, repintar); } })
                : null
            ])])
          ]);
        }))
      ])]));
    }

    busca.addEventListener("input", pintar);
    selRol.addEventListener("change", pintar);
    selEstado.addEventListener("change", pintar);
    pintar();
  }

  function confirmarRestablecerAdmin(p, u, alTerminar) {
    UI.confirmarClave({
      usuario: u, titulo: "Restablecer el acceso",
      detalle: "Se le manda a " + p.correo + " un enlace de un solo uso para que cree su contraseña" +
        (p.clave ? ", y se le cierran las sesiones abiertas" : "") + ". Nadie ve ni escribe su contraseña.",
      boton: "Mandar el enlace"
    }, function () {
      const res = UI.restablecerAcceso(p.id, u);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
      UI.tostada("Enlace enviado a " + res.correo + ".", "ok");
      if (alTerminar) alTerminar();
    });
  }

  let subRoles = "permisos";

  function pintarRoles(c, u, nav) {
    function repintar() { nav.ir("roles"); }

    cabecera(c, "Gestión de roles");

    const porRevisar = UI.asignacionesPorRevisar().filter(function (x) { return !x.asignacion.validada; }).length;
    const SUBS = [
      { id: "permisos", texto: "Permisos por rol" },
      { id: "cuentas", texto: "Cuentas y accesos" + (porRevisar ? " · " + porRevisar : "") }
    ];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === subRoles ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === subRoles ? "true" : "false", texto: s.texto,
        onclick: function () { subRoles = s.id; repintar(); } });
    })));
    const caja = el("div", { clase: "mt-4" });
    c.appendChild(caja);
    if (subRoles === "cuentas") { tabCuentas(caja, u, repintar); return; }
    pintarPermisosPorRol(caja, u, repintar);
  }

  function pintarPermisosPorRol(c, u, repintar) {
    c.appendChild(el("div", { clase: "fila mb-4" }, [
      el("button", { clase: "btn btn-primario btn-chico", type: "button",
        onclick: function () { abrirCrearAdmin(u, repintar); } },
        [UI.icono("fa-user-shield"), document.createTextNode(" Crear una cuenta de administrador")])
    ]));

    c.appendChild(aviso("fa-layer-group", "Las excepciones mandan.", "mb-4"));

    const catalogo = D().permisos || [];
    const roles = UI.ORDEN_ROL.filter(function (r) { return r !== "SIN_ROL"; });

    roles.forEach(function (rol) {
      const base = UI.permisosBaseDeRol(rol);
      const cuentas = UI.cuentasConRol(rol);
      const excepciones = UI.excepcionesDeRol(rol);
      const esAdmin = rol === "ADMIN";

      const det = el("details", { clase: "desplegable" });
      det.appendChild(el("summary", {}, [
        el("span", { clase: "crece" }, [
          el("strong", { clase: "fuerte", texto: ROL_LARGO[rol] || rol }),
          el("div", { clase: "mini", texto: plural(cuentas.length, "cuenta", "cuentas") + " · " +
            plural(base.length, "permiso", "permisos") +
            (excepciones ? " · " + plural(excepciones, "con excepciones", "con excepciones") : "") })
        ])
      ]));

      const cuerpo = el("div", { clase: "desplegable-cuerpo" });
      cuerpo.appendChild(esAdmin
        ? aviso("fa-shield-halved", "El rol admin no se edita.", "aviso-espera mb-3")
        : el("div", { clase: "fila mb-3" }, [
            el("button", { clase: "btn btn-contorno btn-chico", type: "button",
              onclick: function () { abrirPermisosDeRol(rol, u, repintar); } },
              [UI.icono("fa-sliders"), document.createTextNode(" Editar los permisos del rol")])
          ]));

      cuerpo.appendChild(el("ul", { clase: "lista-filas" }, catalogo
        .filter(function (x) { return base.indexOf(x.codigo) !== -1; })
        .map(function (x) {
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("strong", { clase: "fuerte", texto: x.descripcion }),
              el("div", { clase: "mini" }, [el("code", { clase: "codigo", texto: x.codigo }),
                document.createTextNode(" · " + x.grupo)])
            ]),
            UI.estado("ACTIVA", "Concedido")
          ]);
        })));

      if (cuentas.length) {
        cuerpo.appendChild(el("h4", { clase: "mt-4 mb-2", texto: "Quién lo tiene" }));
        cuerpo.appendChild(el("ul", { clase: "lista-filas" }, cuentas.map(function (p) {
          return el("li", {}, [
            avatarDe(p),
            el("span", { clase: "crece" }, [
              el("strong", { clase: "fuerte", texto: UI.nombre(p.id) }),
              el("div", { clase: "mini" }, [el("code", { clase: "codigo", texto: p.codigo }),
                document.createTextNode(" · " + plural(UI.permisosDe(p).length, "permiso", "permisos"))])
            ]),
            UI.estado(UI.estadoCuenta(p))
          ]);
        })));
      }

      det.appendChild(cuerpo);
      c.appendChild(det);
    });
  }

  /* =======================================================================
     Apartado: Inteligencia artificial
     -----------------------------------------------------------------------
     El chatbot que conversa con el alumno, no el bot de automatización.

     Lo que se guarda acá lo siente el alumno de verdad: apagarlo le quita la
     burbuja, la bienvenida es la que lee al abrirla, el tope de mensajes lo
     frena y las funciones deciden qué botones le ofrece el asistente. No es
     una pantalla de adorno.
     ======================================================================= */
  function abrirVersionIA(v, u, alTerminar) {
    const vigente = UI.configIA();
    const esVigente = Number(v.version) === Number(vigente.version);
    const funciones = (v.funciones || []).map(function (f) {
      const def = UI.funcionIA(f);
      return def ? def.nombre : f;
    });

    UI.modal({
      antetitulo: "Versión " + v.version, titulo: esVigente ? "La configuración vigente" : "Una versión anterior", ancho: true,
      cuerpo: [
        datos([
          ["Guardada", UI.fechaLarga(v.editadaEn) + ", " + UI.hh(v.editadaEn) + " · " + quien(v.editadaPor)],
          ["Nota", el("span", { texto: v.nota || "—" })],
          ["Chatbot", v.activo ? "Encendido" : "Apagado"],
          ["Modelo", el("code", { clase: "codigo", texto: v.modelo })],
          ["Temperatura", String(v.temperatura)],
          ["Tope por alumno", plural(v.limiteMensajesDia, "mensaje al día", "mensajes al día")],
          ["Funciones", funciones.length ? funciones.join(", ") : "Ninguna: solo respondía texto"],
          ["Bienvenida", el("span", { texto: v.bienvenida })],
          ["Instrucción de sistema", el("span", { texto: v.instruccion })]
        ])
      ],
      acciones: esVigente
        ? [{ texto: "Cerrar", clase: "btn-linea" }]
        : [
            { texto: "Cerrar", clase: "btn-linea" },
            { texto: "Volver a esta versión", clase: "btn-primario", onclick: function (cerrar) {
                UI.confirmarClave({
                  usuario: u, titulo: "Volver a la versión " + v.version,
                  detalle: "La configuración de ahora se reemplaza por la de la versión " + v.version +
                    ". No se borra nada: la vuelta se guarda como una versión nueva.",
                  boton: "Volver a esa versión"
                }, function () {
                  const res = UI.restaurarVersionIA(v.version, u);
                  if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
                  cerrar();
                  UI.tostada("Se volvió a la versión " + v.version + ".", "ok");
                  if (alTerminar) alTerminar(res);
                });
                return false;
              } }
          ]
    });
  }

  function pintarIA(c, u, nav) {
    function repintar() { nav.ir("ia"); }
    const cfg = UI.configIA();

    cabecera(c, "Inteligencia artificial");

    c.appendChild(aviso("fa-key", "La clave nunca llega aquí.",
      "aviso-espera mb-4"));

    /* Si la clave está puesta en el servidor se pregunta al servicio
       (/demo-asistente/estado), que contesta sí o no y nunca la clave. Sin servicio
       (en la PC) el chat del alumno usa el modo básico. */
    const conexion = el("div", { clase: "mb-4", role: "status" },
      [aviso("fa-plug", "Revisando la conexión…", "")]);
    c.appendChild(conexion);
    fetch("/demo-asistente/estado", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (e) {
        UI.poner(conexion, e && e.activa
          ? aviso("fa-circle-check", "Conectado a Gemini (" + e.modelo + ").", "aviso-ok")
          : aviso("fa-plug-circle-xmark", e ? "Falta la clave en el servidor." : "Sin servicio: modo básico.", "aviso-espera"));
      });

    const activo = el("input", { type: "checkbox", id: "iaActivo", checked: cfg.activo !== false });
    const modelo = el("select", { id: "iaModelo" }, UI.MODELOS_IA.map(function (m) {
      return el("option", { value: m, texto: m, selected: m === cfg.modelo });
    }));
    const temperatura = el("input", { type: "number", id: "iaTemperatura", min: "0", max: String(UI.TEMPERATURA_MAX),
      step: "0.1", value: String(cfg.temperatura) });
    const limite = el("input", { type: "number", id: "iaLimite", min: "1", max: "500", step: "1",
      value: String(cfg.limiteMensajesDia) });
    const bienvenida = el("textarea", { id: "iaBienvenida", rows: "2", placeholder: "Escribe el primer mensaje del asistente" });
    bienvenida.value = cfg.bienvenida;
    const instruccion = el("textarea", { id: "iaInstruccion", rows: "9", placeholder: "Escribe las reglas que el modelo tiene que seguir" });
    instruccion.value = cfg.instruccion;
    const nota = el("input", { type: "text", id: "iaNota", placeholder: "Escribe qué cambiaste y por qué", autocomplete: "off" });

    const casillas = {};
    const listaFunciones = el("ul", { clase: "lista-filas" }, (D().funcionesIA || []).map(function (f) {
      const casilla = el("input", { type: "checkbox", id: "iaFn" + f.codigo,
        checked: (cfg.funciones || []).indexOf(f.codigo) !== -1 });
      casillas[f.codigo] = casilla;
      return el("li", {}, [
        el("span", { clase: "crece" }, [
          el("label", { clase: "fuerte", for: casilla.id, texto: f.nombre }),
          el("div", { clase: "mini", texto: f.detalle }),
          el("div", { clase: "mini rojo", texto: "Si la apagas, no se usa." })
        ]),
        el("label", { clase: "interruptor" }, [casilla])
      ]);
    }));

    const forma = el("section", { clase: "panel" }, [
      el("div", { clase: "entre mb-3" }, [
        el("div", {}, [
          el("h3", { texto: "Configuración vigente" }),
          el("p", { clase: "mini mt-1", texto: "Versión " + cfg.version + " · guardada " + UI.cuando(cfg.editadaEn) +
            " por " + quien(cfg.editadaPor) })
        ]),
        cfg.activo !== false ? UI.estado("ACTIVA", "Encendido") : UI.estado("INACTIVA", "Apagado")
      ]),

      el("ul", { clase: "lista-filas mb-4" }, [
        el("li", {}, [
          el("span", { clase: "crece" }, [
            el("label", { clase: "fuerte", for: activo.id, texto: "Chatbot encendido" }),
            el("div", { clase: "mini", texto: "Apagado, avisa que no está." })
          ]),
          el("label", { clase: "interruptor" }, [activo])
        ])
      ]),

      el("div", { clase: "campos-2" }, [
        UI.campo(modelo, { etiqueta: "Modelo", ayuda: "Atiende al alumno." }),
        UI.campo(temperatura, { etiqueta: "Temperatura", ayuda: "De 0 a " + UI.TEMPERATURA_MAX + ". Recomendado: 1." })
      ]),
      UI.campo(limite, { etiqueta: "Tope de mensajes por alumno al día", ayuda: "De 1 a 500. Ejemplo: 30." }),
      UI.campo(bienvenida, { etiqueta: "Mensaje de bienvenida", ayuda: "Hasta 200 caracteres." }),
      UI.campo(instruccion, { etiqueta: "Instrucción de sistema",
        ayuda: "Evitan que invente datos." }),

      el("h4", { clase: "mt-4 mb-1", texto: "Qué puede hacer" }),
      el("p", { clase: "mini mb-2", texto: "Funciones que puede usar." }),
      listaFunciones,

      UI.campo(nota, { clase: "mt-4", etiqueta: "Qué cambiaste",
        ayuda: "Obligatorio." })
    ]);
    c.appendChild(forma);

    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });
    forma.appendChild(error);
    forma.appendChild(el("div", { clase: "fila mt-4" }, [
      el("button", { clase: "btn btn-primario", type: "button", onclick: function () {
        error.hidden = true;
        const cambios = {
          activo: activo.checked, modelo: modelo.value,
          temperatura: Number(temperatura.value), limiteMensajesDia: Number(limite.value),
          bienvenida: bienvenida.value, instruccion: instruccion.value, nota: nota.value,
          funciones: Object.keys(casillas).filter(function (k) { return casillas[k].checked; })
        };
        UI.confirmarClave({
          usuario: u, titulo: "Guardar la configuración del chatbot",
          detalle: "Se guarda como la versión " + (Number(UI.versionesIA()[0].version) + 1) +
            " y empieza a valer para todos los alumnos ahora mismo.",
          boton: "Guardar"
        }, function () {
          const res = UI.guardarConfigIA(cambios, u);
          if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
          UI.tostada("Guardada como versión " + res.config.version + ".", "ok");
          repintar();
        });
      } }, [UI.icono("fa-floppy-disk"), document.createTextNode(" Guardar la configuración")]),
      el("button", { clase: "btn btn-linea", type: "button", texto: "Descartar los cambios", onclick: repintar })
    ]));

    /* ---------- Historial ---------- */
    const versiones = UI.versionesIA();
    c.appendChild(el("h3", { clase: "mt-5 mb-1", texto: "Historial de versiones" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Cada cambio es una versión." }));
    c.appendChild(el("ul", { clase: "lista-filas" }, versiones.map(function (v) {
      const esVigente = Number(v.version) === Number(cfg.version);
      return el("li", {}, [
        el("span", { clase: "crece" }, [
          el("span", { clase: "fila-apretada" }, [
            el("strong", { clase: "fuerte", texto: "Versión " + v.version }),
            esVigente ? UI.estado("ACTIVA", "Vigente") : null,
            v.activo === false ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Chatbot apagado" }) : null
          ]),
          el("div", { clase: "mini", texto: UI.fecha(v.editadaEn) + ", " + UI.hh(v.editadaEn) + " · " + quien(v.editadaPor) +
            " · " + v.modelo + " · temperatura " + v.temperatura }),
          el("div", { clase: "sutil mt-1", texto: "«" + (v.nota || "Sin nota") + "»" })
        ]),
        el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: esVigente ? "Ver" : "Ver y volver",
          onclick: function () { abrirVersionIA(v, u, repintar); } })
      ]);
    })));
  }

  /* =======================================================================
     Apartado: Bot
     -----------------------------------------------------------------------
     Solo el resumen. La configuración fina —las tareas una por una, las
     reglas, las plantillas y la cola— no está acá a propósito: acá se mira y
     se apaga, y se configura en el otro portal.
     ======================================================================= */
  function abrirInterruptorBot(prender, u, alTerminar) {
    if (prender) {
      UI.confirmarClave({
        usuario: u, titulo: "Reanudar el bot",
        detalle: "Los avisos vuelven a salir y la cola se empieza a vaciar.",
        boton: "Reanudar"
      }, function () {
        const res = UI.alternarBot(true, null, u);
        if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
        UI.tostada("El bot volvió a correr.", "ok");
        if (alTerminar) alTerminar(res);
      });
      return;
    }
    const motivo = el("textarea", { id: "botMotivo", rows: "3", placeholder: "Escribe por qué se pausa" });
    formularioCambio({
      antetitulo: "Bot de automatización", titulo: "Pausar todo el bot",
      bajada: "Pausado, nada sale.",
      boton: "Pausar el bot", clase: "btn-peligro",
      cuerpo: [
        aviso("fa-triangle-exclamation", "Las críticas también paran.", "aviso-alto mb-3"),
        UI.campo(motivo, { etiqueta: "Motivo", ayuda: "Ejemplo: mantenimiento." })
      ],
      validar: function () {
        if (!motivo.value.trim()) return "Escribe por qué se pausa: mientras esté pausado, ningún aviso sale del sistema.";
        return { motivo: motivo.value };
      },
      confirmar: function () {
        return { titulo: "Pausar el bot", detalle: "Ningún aviso del sistema va a salir hasta que lo reanudes." };
      },
      aplicar: function (dd) { return UI.alternarBot(false, dd.motivo, u); },
      exito: function () { return "Bot pausado. Los avisos se acumulan en la cola."; },
      alTerminar: alTerminar
    }, u);
  }

  function pintarBot(c, u, nav) {
    function repintar() { nav.ir("bot"); }
    const r = UI.resumenDelBot();

    cabecera(c, "Bot de automatización");

    if (!r) {
      c.appendChild(UI.vacio("El bot no está disponible", "No se pudo leer su estado."));
      return;
    }

    c.appendChild(el("section", { clase: r.activo ? "panel" : "panel panel-tinta" }, [
      el("div", { clase: "entre" }, [
        el("div", { clase: "crece" }, [
          el("span", { clase: "antetitulo", texto: "Interruptor general" }),
          el("h3", { clase: "mt-2", texto: r.activo ? "El bot está corriendo" : "El bot está pausado" }),
          el("p", { clase: "mini mt-2", texto: r.activo
            ? r.tareasActivas + " de " + r.tareasTotal + " tareas activas."
            : "Pausado " + UI.cuando(r.pausadoEn) + " por " + (r.pausadoPor || "—") +
              (r.motivoPausa ? ". Motivo: «" + r.motivoPausa + "»" : ".") }),
          !r.activo ? el("p", { clase: "mini mt-1", texto: r.minutosPausado
            ? "Lleva " + UI.duracion(r.minutosPausado) + " sin mandar nada."
            : "Se acaba de pausar." }) : null
        ]),
        r.activo ? UI.estado("ACTIVA", "Corriendo") : UI.estado("BLOQUEADA", "Pausado")
      ]),
      el("div", { clase: "fila mt-4" }, [
        el("button", { clase: r.activo ? "btn btn-peligro btn-chico" : "btn btn-primario btn-chico", type: "button",
          onclick: function () { abrirInterruptorBot(!r.activo, u, repintar); } },
          [UI.icono(r.activo ? "fa-circle-pause" : "fa-circle-play"),
           document.createTextNode(r.activo ? " Pausar todo el bot" : " Reanudar el bot")])
      ])
    ]));

    c.appendChild(el("div", { clase: "metricas mt-4 mb-4" }, [
      metrica(r.fallidasUltimaHora, "tareas fallidas (1 h)"),
      metrica(r.enCola, "envíos en cola"),
      metrica(r.cuarentena, "correos en cuarentena"),
      metrica(r.tareasActivas + "/" + r.tareasTotal, "tareas activas")
    ]));

    const alertas = UI.alertasDelBot();
    c.appendChild(el("h3", { clase: "mb-2", texto: "Alertas" }));
    c.appendChild(alertas.length
      ? el("div", { clase: "pila mb-4", estilo: "gap:var(--e2)" }, alertas.map(function (a) {
          return aviso(a.icono, a.texto, a.nivel === "ERROR" ? "aviso-alto" : "aviso-espera");
        }))
      : el("div", { clase: "mb-4" }, [aviso("fa-circle-check", "Nada que mirar.", "aviso-ok")]));

    c.appendChild(el("h3", { clase: "mt-4 mb-2", texto: "Lo último que hizo" }));
    c.appendChild(r.ultimas.length
      ? el("ul", { clase: "lista-filas" }, r.ultimas.map(function (b) {
          return el("li", {}, [
            el("span", { clase: "crece" }, [
              el("span", { clase: "fila-apretada" }, [
                el("code", { clase: "codigo", texto: b.tarea }),
                UI.estado(b.resultado)
              ]),
              el("div", { clase: "mini mt-1", texto: b.detalle }),
              b.final && b.final !== b.destinatario
                ? el("div", { clase: "mini", texto: "De " + b.destinatario + " a " + b.final + "." })
                : el("div", { clase: "mini", texto: "Para " + b.destinatario + "." })
            ]),
            el("span", { clase: "mini nowrap", texto: UI.cuando(b.ts) })
          ]);
        }))
      : UI.vacio("Sin movimientos", "El bot aún no actuó."));

    c.appendChild(aviso("fa-sliders", "Se configura en la consola.", "mt-4 mb-3"));

    c.appendChild(el("div", { clase: "fila" }, [
      el("a", { clase: "btn btn-contorno btn-chico", href: "../automatizacion/index.html" },
        [UI.icono("fa-robot"), document.createTextNode(" Abrir automatizacion.labs.example.org")]),
      el("span", { clase: "mini", texto: "Pide volver a entrar." })
    ]));
  }

  /* =======================================================================
     Apartado: Mensajería
     -----------------------------------------------------------------------
     Todas las conversaciones del sistema. Es el poder que el administrador
     tiene y nadie le puede quitar, así que abrir una en la que no participa
     queda anotado en los registros, con el hilo y con quiénes hablaban.
     ======================================================================= */
  const filtroMsj = { rol: "", usuarioId: "", canal: "", q: "" };
  let hiloElegido = null;
  let mensajeriaViva = null;

  function pintarMensajeria(c, u, nav) {
    function repintar() { nav.ir("mensajeria"); }

    cabecera(c, "Mensajería");

    c.appendChild(aviso("fa-eye", "Leerlos queda registrado.", "aviso-espera mb-4"));

    const busca = el("input", { type: "search", id: "msjBusca", placeholder: "Busca por persona o por texto", value: filtroMsj.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: Quispe." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const selRol = el("select", { id: "msjRol" }, [el("option", { value: "", texto: "Todos los roles" })]
      .concat(UI.ORDEN_ROL.filter(function (r) { return r !== "SIN_ROL"; })
        .map(function (r) { return el("option", { value: r, texto: ROL_CORTO[r] || r }); })));
    const selUsuario = el("select", { id: "msjUsuario" });
    const selCanal = el("select", { id: "msjCanal" }, [el("option", { value: "", texto: "Todos los canales" })]
      .concat(C().CANALES.map(function (x) { return el("option", { value: x.codigo, texto: x.titulo }); })));

    /* La lista de personas depende del rol elegido: filtrar por usuario sin
       elegir rol sería un desplegable de treinta nombres. */
    function llenarUsuarios() {
      UI.vaciar(selUsuario);
      selUsuario.appendChild(el("option", { value: "", texto: filtroMsj.rol ? "Cualquiera de ese rol" : "Elige un rol primero" }));
      if (!filtroMsj.rol) { selUsuario.disabled = true; return; }
      selUsuario.disabled = false;
      D().usuarios.filter(function (p) { return p.rol === filtroMsj.rol; })
        .forEach(function (p) {
          selUsuario.appendChild(el("option", { value: String(p.id), texto: UI.nombre(p.id) + " · " + p.codigo,
            selected: String(p.id) === String(filtroMsj.usuarioId) }));
        });
    }
    selRol.value = filtroMsj.rol; selCanal.value = filtroMsj.canal;
    llenarUsuarios();

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });

    c.appendChild(el("div", { clase: "filtros" }, [campoBusca,
      UI.campo(selRol, { etiqueta: "Rol" }),
      UI.campo(selUsuario, { etiqueta: "Usuario" }),
      UI.campo(selCanal, { etiqueta: "Canal" })]));
    c.appendChild(el("div", { clase: "entre mb-3" }, [conteo, limpiar]));

    const lista = el("div", { clase: "mensajeria-lista", role: "navigation", "aria-label": "Conversaciones del sistema" });
    const panel = el("div", { clase: "mensajeria-panel" });
    const vista = el("div", { clase: "mensajeria" }, [lista, panel]);
    c.appendChild(vista);

    function volver() {
      hiloElegido = null;
      pintarTodo();
      const primero = lista.querySelector("button");
      if (primero) primero.focus();
    }

    function pintarPanel() {
      vista.classList.toggle("viendo-hilo", !!hiloElegido);
      const h = hiloElegido ? C().hilo(hiloElegido) : null;
      if (!h) {
        UI.poner(panel, UI.vacio("Elige una conversación",
          "Elige una conversación."));
        return;
      }
      const mia = h.participantes.indexOf(u.id) !== -1;
      /* Se anota antes de dibujarla: lo que queda registrado es haberla
         abierto, no haberla leído entera. */
      if (!mia) UI.registrarLecturaAjena(h, u);
      if (mia && UI.noLeidosEnHilo(h, u.id)) UI.marcarHiloVisto(h, u.id);

      const gente = h.participantes.map(function (id) {
        const p = UI.usuario(id);
        return p ? UI.nombre(id) + " (" + (ROL_CORTO[p.rol] || p.rol) + ")" : String(id);
      }).join(" y ");

      UI.poner(panel, UI.vistaHilo(h, u, {
        titulo: UI.tituloHilo(h),
        alVolver: volver,
        encabezado: el("div", { clase: "aviso mt-3", estilo: "display:block" }, [
          el("div", { clase: "entre" }, [
            el("span", { clase: "etiqueta-campo", texto: mia ? "Conversación tuya" : "Conversación ajena" }),
            el("span", { clase: "etiqueta etiqueta-contorno", texto: C().porCodigo(h.canal) ? C().porCodigo(h.canal).titulo : h.canal })
          ]),
          el("p", { clase: "mini mt-1", texto: "Entre " + gente + " · abierta " + UI.cuando(h.abiertaEn) +
            " · " + plural(h.mensajes.length, "mensaje", "mensajes") }),
          mia ? null : el("p", { clase: "mini mt-1", texto: "Lectura registrada." })
        ]),
        soloLectura: mia ? null : "No participas en esta conversación. Puedes leerla, pero no escribir en ella: " +
          "meter al administrador en el medio de un trámite ajeno rompería el proceso.",
        alCambiar: function () { pintarTodo(); UI.avisar(); }
      }));
    }

    function pintarLista() {
      UI.vaciar(lista);
      const hilos = UI.conversacionesTodas(filtroMsj);
      const filtrando = !!(filtroMsj.rol || filtroMsj.usuarioId || filtroMsj.canal || filtroMsj.q);
      conteo.textContent = plural(hilos.length, "conversación", "conversaciones") +
        (filtrando ? " con estos filtros." : " en el sistema.");
      limpiar.hidden = !filtrando;

      if (!hilos.length) {
        lista.appendChild(el("div", { clase: "hilo-grupo", texto: "Ninguna conversación coincide" }));
        lista.appendChild(el("button", { clase: "hilo", type: "button", onclick: function () { limpiar.click(); } }, [
          el("span", { clase: "hilo-texto" }, [
            el("span", { clase: "hilo-titulo", texto: "Quitar los filtros" }),
            el("span", { clase: "mini", texto: "Ver las " + C().hilos().length + " conversaciones." })
          ])
        ]));
        return;
      }
      hilos.forEach(function (h) {
        const mia = h.participantes.indexOf(u.id) !== -1;
        const ultimo = h.mensajes.slice().sort(function (a, b) {
          return String(a.ts).localeCompare(String(b.ts));
        }).pop();
        const autor = !ultimo ? "" : ultimo.emisor === "SISTEMA" ? "Bot: "
          : ultimo.emisor === u.id ? "Tú: " : "";
        lista.appendChild(el("button", {
          clase: "hilo hilo-persona" + (hiloElegido === h.id ? " activo" : "") + (h.estado === "CERRADA" ? " hilo-cerrado" : ""),
          type: "button", "aria-current": hiloElegido === h.id ? "true" : null,
          onclick: function () { hiloElegido = h.id; pintarTodo(); }
        }, [
          el("span", { clase: "hilo-texto" }, [
            el("span", { clase: "hilo-linea" }, [
              el("span", { clase: "hilo-titulo", texto: h.participantes.map(function (id) { return UI.nombre(id); }).join(" · ") }),
              el("span", { clase: "fila-apretada" }, [
                mia ? null : el("span", { clase: "etiqueta etiqueta-contorno", texto: "Ajena" }),
                el("span", { clase: "mini nowrap", texto: UI.cuando(C().ultimoTs(h)) })
              ])
            ]),
            el("span", { clase: "mini", texto: UI.tituloHilo(h) + (h.estado === "CERRADA" ? " · cerrada" : "") }),
            ultimo ? el("span", { clase: "hilo-resumen", texto: autor + ultimo.texto }) : null
          ])
        ]));
      });
    }

    function pintarTodo() { pintarPanel(); pintarLista(); }

    function aplicar() {
      filtroMsj.q = busca.value;
      filtroMsj.rol = selRol.value;
      filtroMsj.usuarioId = selUsuario.value;
      filtroMsj.canal = selCanal.value;
      pintarTodo();
    }
    limpiar.onclick = function () {
      filtroMsj.q = ""; filtroMsj.rol = ""; filtroMsj.usuarioId = ""; filtroMsj.canal = "";
      busca.value = ""; selRol.value = ""; selCanal.value = "";
      llenarUsuarios();
      pintarTodo();
      busca.focus();
    };
    busca.addEventListener("input", aplicar);
    selRol.addEventListener("change", function () {
      filtroMsj.rol = selRol.value; filtroMsj.usuarioId = "";
      llenarUsuarios(); aplicar();
    });
    selUsuario.addEventListener("change", aplicar);
    selCanal.addEventListener("change", aplicar);
    pintarTodo();

    mensajeriaViva = function () {
      if (!vista.isConnected) { mensajeriaViva = null; return; }
      const campo = panel.querySelector("textarea");
      if (campo && campo.value.trim()) return;
      pintarTodo();
    };
  }

  window.addEventListener("utplabs:avisos", function () { if (mensajeriaViva) mensajeriaViva(); });

  /* =======================================================================
     Apartado: Registros
     -----------------------------------------------------------------------
     El log de los ocho portales. Es la pantalla más expuesta a texto escrito
     por usuarios —el comentario de una cancelación, el motivo de una baja,
     lo que un alumno escribió en un hilo—, así que acá no hay una sola
     concatenación de HTML: todo entra por `UI.el()`, que usa `textContent`.

     «En tiempo real» acá es de verdad: se relee cada dos segundos y medio, y
     como la bitácora vive en `localStorage`, lo que pasa en otra pestaña del
     mismo navegador aparece solo.
     ======================================================================= */
  const filtroLog = { portal: "", rol: "", usuarioId: "", tipo: "", q: "" };
  let logVivo = null;

  function filaRegistro(b) {
    const p = b.actorId ? UI.usuario(b.actorId) : null;
    const portal = b.portal ? UI.PORTALES[b.portal] : null;
    return el("li", {}, [
      el("span", { clase: "crece" }, [
        el("span", { clase: "fila-apretada" }, [
          el("span", { clase: "estado " + (NIVEL_CLASE[b.nivel] || "estado-frio"), texto: NIVEL_TEXTO[b.nivel] || b.nivel }),
          el("code", { clase: "codigo", texto: b.evento }),
          el("span", { clase: "etiqueta etiqueta-contorno", texto: portal ? portal.corto : (b.portal || "sistema") })
        ]),
        el("div", { clase: "mt-1", texto: b.detalle }),
        el("div", { clase: "mini mt-1", texto: (p ? UI.nombre(p.id) + " · " + p.codigo + " · " + (ROL_CORTO[p.rol] || p.rol) : "Sistema") +
          (b.recurso ? " · " + b.recurso : "") + " · " + (b.ip || "—") })
      ]),
      el("span", { clase: "mini nowrap derecha" }, [
        el("div", { texto: UI.hh(b.ts) }),
        el("div", { texto: UI.fecha(b.ts) })
      ])
    ]);
  }

  function pintarRegistros(c, u, nav) {
    cabecera(c, "Registros");

    const busca = el("input", { type: "search", id: "logBusca", placeholder: "Busca por texto, código o recurso", value: filtroLog.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: RES-000103 o Quispe." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const selPortal = el("select", { id: "logPortal" }, [el("option", { value: "", texto: "Todos los portales" })]
      .concat(Object.keys(UI.PORTALES).map(function (p) {
        return el("option", { value: p, texto: UI.PORTALES[p].nombre });
      })));
    const selRol = el("select", { id: "logRol" }, [el("option", { value: "", texto: "Todos" })]
      .concat(UI.ORDEN_ROL.filter(function (r) { return r !== "SIN_ROL"; })
        .map(function (r) { return el("option", { value: r, texto: ROL_CORTO[r] || r }); }))
      .concat([el("option", { value: "SISTEMA", texto: "El sistema" })]));
    const selUsuario = el("select", { id: "logUsuario" });
    const selTipo = el("select", { id: "logTipo" }, [el("option", { value: "", texto: "Todos" })]
      .concat(Object.keys(TIPO_TEXTO).map(function (t) { return el("option", { value: t, texto: TIPO_TEXTO[t] }); })));

    function llenarUsuarios() {
      UI.vaciar(selUsuario);
      selUsuario.appendChild(el("option", { value: "", texto: filtroLog.rol && filtroLog.rol !== "SISTEMA" ? "Cualquiera de ese rol" : "Elige un rol primero" }));
      if (!filtroLog.rol || filtroLog.rol === "SISTEMA") { selUsuario.disabled = true; return; }
      selUsuario.disabled = false;
      D().usuarios.filter(function (p) { return p.rol === filtroLog.rol; }).forEach(function (p) {
        selUsuario.appendChild(el("option", { value: String(p.id), texto: UI.nombre(p.id) + " · " + p.codigo,
          selected: String(p.id) === String(filtroLog.usuarioId) }));
      });
    }
    selPortal.value = filtroLog.portal; selRol.value = filtroLog.rol; selTipo.value = filtroLog.tipo;
    llenarUsuarios();

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });

    c.appendChild(el("div", { clase: "filtros" }, [campoBusca,
      UI.campo(selPortal, { etiqueta: "Portal" }),
      UI.campo(selRol, { etiqueta: "Rol" }),
      UI.campo(selUsuario, { etiqueta: "Usuario" }),
      UI.campo(selTipo, { etiqueta: "Tipo de evento" })]));

    /* La pausa no deja de recibir: deja de repintar. Lo que llega mientras
       tanto se cuenta y se avisa, para que nadie crea que no pasó nada. */
    let pausado = false;
    let pendientes = 0;
    let ultimoVisto = "";

    const etiquetaPausa = el("span", { texto: " Pausar" });
    const botonPausa = el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
      pausado = !pausado;
      if (!pausado) { pendientes = 0; pintar(); }
      pintarBarra();
    } }, [UI.icono("fa-pause"), etiquetaPausa]);
    const estadoVivo = el("span", { clase: "mini", role: "status" });
    const barra = el("div", { clase: "entre mb-3" }, [
      el("span", { clase: "fila-apretada" }, [conteo, limpiar]),
      el("span", { clase: "fila-apretada" }, [estadoVivo, botonPausa])
    ]);
    c.appendChild(barra);

    const salida = el("div", {});
    c.appendChild(salida);

    function pintarBarra() {
      UI.vaciar(botonPausa);
      botonPausa.appendChild(UI.icono(pausado ? "fa-play" : "fa-pause"));
      botonPausa.appendChild(document.createTextNode(pausado ? " Reanudar" : " Pausar"));
      estadoVivo.textContent = pausado
        ? (pendientes ? plural(pendientes, "registro nuevo esperando", "registros nuevos esperando") : "En pausa")
        : "En vivo";
      botonPausa.classList.toggle("btn-primario", pausado);
      botonPausa.classList.toggle("btn-contorno", !pausado);
    }

    function pintar() {
      const lista = UI.registros(filtroLog);
      const filtrando = !!(filtroLog.portal || filtroLog.rol || filtroLog.usuarioId || filtroLog.tipo || filtroLog.q);
      conteo.textContent = plural(lista.length, "registro", "registros") + (filtrando ? " con estos filtros." : ".");
      limpiar.hidden = !filtrando;
      ultimoVisto = lista.length ? String(lista[0].ts) : "";

      if (!lista.length) {
        UI.poner(salida, UI.vacio("Ningún registro coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros", onclick: function () { limpiar.click(); } })));
        return;
      }
      UI.poner(salida, el("ul", { clase: "lista-filas" }, lista.slice(0, 120).map(filaRegistro)));
      if (lista.length > 120) {
        salida.appendChild(el("p", { clase: "mini mt-2", texto: "Se ven 120 de " + lista.length + ". Filtra." }));
      }
      pintarBarra();
    }

    function aplicar() {
      filtroLog.q = busca.value; filtroLog.portal = selPortal.value;
      filtroLog.rol = selRol.value; filtroLog.usuarioId = selUsuario.value; filtroLog.tipo = selTipo.value;
      pendientes = 0;
      pintar();
    }
    limpiar.onclick = function () {
      Object.keys(filtroLog).forEach(function (k) { filtroLog[k] = ""; });
      busca.value = ""; selPortal.value = ""; selRol.value = ""; selTipo.value = "";
      llenarUsuarios(); pintar(); busca.focus();
    };
    busca.addEventListener("input", aplicar);
    selPortal.addEventListener("change", aplicar);
    selRol.addEventListener("change", function () {
      filtroLog.rol = selRol.value; filtroLog.usuarioId = "";
      llenarUsuarios(); aplicar();
    });
    selUsuario.addEventListener("change", aplicar);
    selTipo.addEventListener("change", aplicar);
    pintar();

    /* El reloj muere solo cuando la vista deja de estar en la página, así
       que cambiar de pestaña no deja un intervalo corriendo por detrás. */
    const reloj = setInterval(function () {
      if (!salida.isConnected) { clearInterval(reloj); logVivo = null; return; }
      const lista = UI.registros(filtroLog);
      const ultimo = lista.length ? String(lista[0].ts) : "";
      if (ultimo === ultimoVisto) return;
      if (pausado) {
        pendientes = lista.filter(function (b) { return String(b.ts) > ultimoVisto; }).length;
        pintarBarra();
        return;
      }
      pintar();
    }, 2500);
    logVivo = reloj;
  }

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  const yo = UI.sesion("admin");
  let irA = function () {};

  /* La burbuja está en todas las pestañas menos en Mensajería, que ya es la
     vista completa. Al administrador la matriz le da coordinación, los
     encargados y el SAE. */
  const burbuja = yo ? UI.burbujaChat(yo) : null;
  function conBurbuja(id, pintar) {
    return function (c, u, nav) {
      irA = nav.ir;
      if (burbuja) burbuja.hidden = id === "mensajeria";
      if (id !== "mensajeria") mensajeriaViva = null;
      pintar(c, u, nav);
    };
  }

  const config = {
    portal: "admin",
    acciones: yo ? [
      el("button", { clase: "btn btn-linea btn-chico", type: "button", title: "Se abre por SSO, sin volver a iniciar sesión",
        onclick: function () { UI.abrirPorSso("logistica", "admin", yo); location.href = "../logistica/index.html"; } },
        [UI.icono("fa-boxes-stacked"), el("span", { clase: "accion-texto", texto: " Logística" })])
    ] : [],
    apartados: [
      { id: "general", nombre: "General", icono: "fa-heart-pulse", pintar: pintarGeneral,
        contador: function () {
          return UI.incidencias().filter(function (x) { return x.estado !== "RESUELTA"; }).length;
        },
        contadorTexto: function (n) { return n === 1 ? "incidencia sin resolver" : "incidencias sin resolver"; } },
      { id: "roles", nombre: "Roles", icono: "fa-user-shield", pintar: pintarRoles },
      { id: "ia", nombre: "Inteligencia artificial", icono: "fa-wand-magic-sparkles", pintar: pintarIA },
      { id: "bot", nombre: "Bot", icono: "fa-robot", pintar: pintarBot,
        contador: function () {
          return UI.alertasDelBot().filter(function (a) { return a.nivel === "ERROR"; }).length;
        },
        contadorTexto: function (n) { return n === 1 ? "alerta del bot" : "alertas del bot"; } },
      { id: "mensajeria", nombre: "Mensajería", icono: "fa-comments", pintar: pintarMensajeria,
        contador: function (u) { return UI.noLeidosDe(u.id); } },
      { id: "registros", nombre: "Registros", icono: "fa-list-ul", pintar: pintarRegistros }
    ]
  };
  config.apartados.forEach(function (ap) { ap.pintar = conBurbuja(ap.id, ap.pintar); });
  UI.iniciarPortal(config);
  if (burbuja) document.body.appendChild(burbuja);

})();
