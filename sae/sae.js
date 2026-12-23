/* sae.labs.example.org · Portal del gestor SAE
   La única oficina que le habla al alumno de frente. Nunca ve ni escribe la
   contraseña de nadie: manda un enlace para que la cree.

   Bloque 11: Inicio (quién está conectado), Cuentas y la mensajería de tres
   bandejas. Desde el 21/10, además, Finanzas / Caja, en `finanzas.js`. Todo lo que cambia datos vive en `ui.js` —`UI.crearCuenta()`,
   `UI.importarAlumnos()`, `UI.restablecerAcceso()`, `UI.desbloquearCuenta()`,
   `UI.quitarRol()`, `UI.guardarPermisos()`, `UI.notificarCobro()` y
   `UI.cerrarCobro()`—, con sus validaciones. Esta pantalla arma el
   formulario, pide la contraseña cuando toca y muestra el rechazo; no decide
   nada por su cuenta. */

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
  /* Con qué se pagó en caja. Va en todo lo que confirma un pago, para que
     la caja cuadre por método. */
  function selectorMetodo(id) {
    return el("select", { id: id }, [el("option", { value: "", texto: "Elige el método" })]
      .concat(UI.METODOS_PAGO.map(function (m) { return el("option", { value: m, texto: m }); })));
  }
  function avatarDe(p) {
    return el("span", { clase: "avatar" + (p.rol === "ALUMNO" ? "" : " avatar-rojo"), "aria-hidden": "true", texto: UI.iniciales(p) });
  }

  /* Todo formulario que cambia algo hace el mismo recorrido: valida en
     pantalla, pide la contraseña, llama a la operación de `ui.js` y, si esa
     rechaza, deja el error en el mismo modal con lo escrito intacto. Es el
     mismo armado que usa Logística. */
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
            if (op.confirmar) {
              const conf = op.confirmar(datosForm);
              UI.confirmarClave({ usuario: u, titulo: conf.titulo, detalle: conf.detalle, boton: op.boton }, aplicar);
            } else {
              aplicar();
            }
            return false;
          } }
      ]
    });
    return modal;
  }

  /* =======================================================================
     Apartado: Inicio
     -----------------------------------------------------------------------
     Quién del personal está trabajando ahora mismo. Las sesiones salen de
     `UI.conectados()`, que junta las sembradas con las de verdad de este
     navegador: si en otra pestaña hay un portal abierto, aparece acá.

     Los alumnos no se listan, y eso se dice en pantalla: la lista es para
     saber a quién se le puede escribir y quién está en qué, no para vigilar
     a nadie.
     ======================================================================= */
  /* Nombre, rol, portal y desde qué hora, que es lo que pide el documento.
     El portal va con su subdominio porque no es lo mismo que el rol: la
     misma coordinadora puede estar a la vez en su portal y en Logística, y
     esas son dos sesiones distintas. */
  function filaConectado(s) {
    const p = UI.usuario(s.usuarioId);
    const portal = UI.PORTALES[s.portal];
    return el("li", {}, [
      avatarDe(p),
      el("span", { clase: "crece" }, [
        el("span", { clase: "fila-apretada" }, [
          el("strong", { clase: "fuerte", texto: UI.nombre(p.id) }),
          el("code", { clase: "codigo", texto: p.codigo }),
          s.deEstaMaquina ? el("span", { clase: "etiqueta etiqueta-contorno", texto: "Esta computadora" }) : null
        ]),
        el("div", { clase: "mini", texto: ROL_LARGO[p.rol] || p.rol }),
        el("div", { clase: "mini fila-apretada" }, [
          UI.icono("fa-window-maximize"),
          document.createTextNode(" " + (portal ? portal.nombre : s.portal) + " "),
          el("code", { clase: "codigo", texto: portal ? portal.sub : s.portal })
        ]),
        el("div", { clase: "mini", texto: "Conectado desde las " + UI.hh(s.iniciadaEn) + ", " + UI.hace(s.iniciadaEn) })
      ]),
      el("span", { clase: "fila-apretada" }, [
        UI.estado("CONECTADO"),
        el("span", { clase: "mini nowrap", texto: "activo " + UI.hace(s.ultimaActividad) })
      ])
    ]);
  }

  function pintarInicio(c, u, nav) {
    cabecera(c, "Hola, " + u.nombres + ".");

    const bloqueadas = UI.cuentas({ estado: "BLOQUEADA" }).length;
    const acceso = C().hilosDeCanal("ALUMNO_SAE_ACCESO").filter(function (h) { return h.estado === "ABIERTA"; });
    const porNotificar = UI.reportesDano().filter(function (r) { return r.estado === "ENVIADO_SAE"; });
    const porCobrar = UI.reportesDano().filter(function (r) { return r.estado === "NOTIFICADO"; });

    const sancionables = UI.reportesSancionables();
    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(acceso.length, "pedidos de acceso abiertos"),
      metrica(bloqueadas, "cuentas bloqueadas"),
      metrica(porNotificar.length, "daños por notificar"),
      metrica(porCobrar.length, "cobros sin pagar"),
      /* Los plazos vencidos son lo único que caduca solo en este portal: si
         nadie los mira, el expediente se queda quieto y el alumno se queda
         sin sanción y sin cobro. Por eso van en la portada. */
      metrica(sancionables.length, sancionables.length === 1 ? "plazo vencido sin descargo" : "plazos vencidos")
    ]));
    if (sancionables.length) {
      c.appendChild(el("div", { clase: "aviso aviso-alto mb-4" }, [
        UI.icono("fa-hourglass-end"),
        el("span", { clase: "crece", texto: sancionables.length === 1
          ? "Un alumno dejó vencer su plazo de descargo sin responder: ya se puede iniciar el procedimiento de sanción."
          : sancionables.length + " alumnos dejaron vencer su plazo de descargo sin responder." }),
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ver los cobros",
          onclick: function () { bandeja = "cobros"; nav.ir("mensajeria"); } })
      ]));
    }

    if (porNotificar.length || acceso.length || bloqueadas) {
      const pendientes = el("div", { clase: "fila mb-5" }, [
        porNotificar.length ? el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { bandeja = "cobros"; nav.ir("mensajeria"); } },
          [UI.icono("fa-file-invoice-dollar"), document.createTextNode(" Notificar " + plural(porNotificar.length, "daño", "daños"))]) : null,
        acceso.length ? el("button", { clase: "btn btn-contorno btn-chico", type: "button",
          onclick: function () { bandeja = "acceso"; nav.ir("mensajeria"); } },
          [UI.icono("fa-key"), document.createTextNode(" Atender " + plural(acceso.length, "pedido de acceso", "pedidos de acceso"))]) : null,
        bloqueadas ? el("button", { clase: "btn btn-contorno btn-chico", type: "button",
          onclick: function () { filtro.estado = "BLOQUEADA"; filtro.rol = ""; filtro.q = ""; nav.ir("cuentas"); } },
          [UI.icono("fa-lock-open"), document.createTextNode(" Ver " + plural(bloqueadas, "cuenta bloqueada", "cuentas bloqueadas"))]) : null
      ].filter(Boolean));
      c.appendChild(pendientes);
    }

    /* ---------- Conectados ahora ---------- */
    const caja = el("section", { clase: "panel" });
    c.appendChild(caja);

    function pintarLista() {
      const lista = UI.conectados();
      UI.poner(caja, [
        el("div", { clase: "entre mb-3" }, [
          el("div", {}, [
            el("h3", { texto: "Conectados ahora" }),
            el("p", { clase: "mini mt-1", texto: "Se actualiza cada 30 s." })
          ]),
          el("button", { clase: "btn btn-linea btn-chico", type: "button", onclick: pintarLista },
            [UI.icono("fa-rotate"), document.createTextNode(" Actualizar")])
        ]),
        lista.length
          ? el("ul", { clase: "lista-filas", role: "list" }, lista.map(filaConectado))
          : UI.vacio("No hay nadie del personal conectado",
              "Fuera de horario es normal."),
        el("p", { clase: "mini mt-3", texto: "Solo personal, no alumnos." })
      ]);
    }
    pintarLista();

    const reloj = setInterval(function () {
      if (!caja.isConnected) { clearInterval(reloj); return; }
      pintarLista();
    }, 30000);

    /* ---------- Los dos chats del SAE ----------
       Salen de la matriz, no de una lista escrita a mano: `canalesDe("SAE")`
       da coordinación y administración, y con los encargados no hay canal,
       así que no se dibuja ni apagado. */
    const abiertos = C().canalesDe("SAE").filter(function (x) {
      return x.nivel === "ABIERTO" && x.otroRol !== "ALUMNO";
    });
    const gente = [];
    abiertos.forEach(function (canal) {
      D().usuarios.filter(function (p) { return p.rol === canal.otroRol && p.activo; })
        .forEach(function (p) { gente.push({ canal: canal, persona: p }); });
    });

    c.appendChild(el("h3", { clase: "mt-5 mb-1", texto: "Tus conversaciones del personal" }));
    c.appendChild(el("p", { clase: "sutil mb-3", texto: "Chats con el personal." }));

    c.appendChild(gente.length
      ? el("div", { clase: "rejilla rejilla-2" }, gente.map(function (g) {
          const h = C().conversacionEntre(g.canal.codigo, u.id, g.persona.id);
          const n = h ? UI.noLeidosEnHilo(h, u.id) : 0;
          const conectado = UI.conectados().some(function (s) { return s.usuarioId === g.persona.id; });
          return el("article", { clase: "tarjeta" }, [
            el("div", { clase: "tarjeta-cabeza" }, [
              el("div", { clase: "fila-apretada" }, [
                avatarDe(g.persona),
                el("div", {}, [
                  el("h4", { texto: UI.nombre(g.persona.id) }),
                  el("div", { clase: "mini", texto: ROL_LARGO[g.persona.rol] })
                ])
              ]),
              conectado ? UI.estado("CONECTADO") : UI.estado("DESOCUPADO", "Sin sesión")
            ]),
            el("p", { clase: "mini mt-2", texto: h
              ? plural(h.mensajes.length, "mensaje", "mensajes") + " · último " + UI.cuando(C().ultimoTs(h))
              : "Aún no se escribieron." }),
            el("div", { clase: "fila mt-3" }, [
              el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
                bandeja = "personal";
                personalElegido = { canal: g.canal.codigo, otroId: g.persona.id };
                nav.ir("mensajeria");
              } }, [
                UI.icono("fa-comments"),
                document.createTextNode(" Abrir el chat"),
                n ? el("span", { clase: "punto-aviso" }, [String(n), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null
              ])
            ])
          ]);
        }))
      : UI.vacio("No hay nadie del otro lado", "Nadie activo del personal."));
  }

  /* =======================================================================
     Apartado: Cuentas
     -----------------------------------------------------------------------
     Lo que el SAE hace todos los días. Dos cosas que no están y no es un
     olvido: no hay campo de contraseña en ninguna parte —el acceso se manda
     por enlace— y no hay forma de crear ni de tocar una cuenta de
     administrador. Las dos están escritas en pantalla, no solo omitidas.
     ======================================================================= */
  const filtro = { q: "", rol: "", estado: "" };

  function cuandoUltimoEnlace(p) {
    const e = UI.ultimoEnlace(p.id);
    if (!e) return null;
    const tipo = e.tipo === "ACTIVACION" ? "Enlace de activación" : "Enlace de acceso";
    return tipo + " enviado " + UI.cuando(e.enviadoEn) +
      (UI.enlaceVigente(e) ? " · vigente hasta las " + UI.hh(e.expiraEn) : " · ya venció");
  }

  /* ---------- Crear una cuenta del personal ---------- */
  function abrirCrearCuenta(u, alTerminar) {
    const selRol = el("select", { id: "ctRol" }, [el("option", { value: "", texto: "Elige el rol" })]
      .concat(UI.ROLES_QUE_CREA_EL_SAE.map(function (r) { return el("option", { value: r, texto: ROL_LARGO[r] }); })));
    const nombres = el("input", { type: "text", id: "ctNombres", placeholder: "Escribe los nombres", autocomplete: "off" });
    const apellidos = el("input", { type: "text", id: "ctApellidos", placeholder: "Escribe los apellidos", autocomplete: "off" });
    const correo = el("input", { type: "email", id: "ctCorreo", placeholder: "Escribe el correo institucional", autocomplete: "off" });
    const previaCodigo = el("p", { clase: "mini" , texto: "Lo asigna el sistema." });

    selRol.addEventListener("change", function () {
      previaCodigo.textContent = selRol.value
        ? "El sistema le va a dar el código " + UI.siguienteCodigoDeRol(selRol.value) + "."
        : "El código lo da el sistema al guardar.";
    });

    formularioCambio({
      antetitulo: "Cuentas", titulo: "Crear una cuenta del personal",
      bajada: "Nace sin contraseña.",
      boton: "Crear la cuenta",
      cuerpo: [
        UI.campo(selRol, { etiqueta: "Rol", ayuda: "Coordinación o encargados." }),
        previaCodigo,
        el("div", { clase: "campos-2" }, [
          UI.campo(nombres, { etiqueta: "Nombres", ayuda: "Ejemplo: María Elena." }),
          UI.campo(apellidos, { etiqueta: "Apellidos", ayuda: "Ejemplo: Demo 01." })
        ]),
        UI.campo(correo, { etiqueta: "Correo institucional", ayuda: "Ahí llega el enlace." }),
        aviso("fa-shield-halved", "Aquí no va contraseña.")
      ],
      validar: function () {
        if (!selRol.value) return "Elige si la cuenta es de coordinación o de encargado.";
        if (nombres.value.trim().length < 2) return "Escribe el nombre de la persona.";
        if (apellidos.value.trim().length < 2) return "Escribe los apellidos de la persona.";
        if (!correo.value.trim()) return "Escribe el correo institucional: ahí llega el enlace.";
        return { rol: selRol.value, nombres: nombres.value, apellidos: apellidos.value, correo: correo.value };
      },
      confirmar: function (dd) {
        return { titulo: "Crear la cuenta", detalle: "Se va a crear una cuenta de " +
          ROL_LARGO[dd.rol].toLowerCase() + " para " + dd.nombres.trim() + " " + dd.apellidos.trim() +
          " y se le va a mandar el enlace de activación a " + dd.correo.trim().toLowerCase() + "." };
      },
      aplicar: function (dd) { return UI.crearCuenta(dd, u); },
      exito: function (res) { return "Cuenta " + res.usuario.codigo + " creada. El enlace de activación salió a " + res.usuario.correo + "."; },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- El alta excepcional de un alumno ----------
     Los alumnos entran con la carga del padrón. Esta pantalla es la
     excepción, y está escrita para que se sienta como una excepción: dice en
     grande que el rol va a nacer sin validar, que coordinación lo va a ver y
     que crear la cuenta no le abre el laboratorio a nadie.

     Sirve para el caso real: a alguien no le aparece la matrícula el día que
     tiene práctica. El SAE puede resolverlo sin esperar la próxima carga, y
     el sistema se queda con la trazabilidad de que fue una excepción. */
  function abrirCrearAlumno(u, alTerminar) {
    const codigo = el("input", { type: "text", id: "caCodigo", autocomplete: "off", placeholder: "Escribe el código de alumno" });
    const nombres = el("input", { type: "text", id: "caNombres", autocomplete: "off", placeholder: "Escribe los nombres" });
    const apellidos = el("input", { type: "text", id: "caApellidos", autocomplete: "off", placeholder: "Escribe los apellidos" });
    const motivo = el("textarea", { id: "caMotivo", rows: "3", placeholder: "Explica por qué se crea por fuera del padrón" });
    /* La carrera decide qué laboratorios puede reservar. Si figura en el
       padrón vale la del padrón, que es el dato de la universidad. */
    const carrera = el("select", { id: "caCarrera" }, [el("option", { value: "", texto: "Elige la carrera" })]
      .concat((D().carreras || []).map(function (k) { return el("option", { value: k.codigo, texto: k.nombre }); })));
    const estadoPadron = el("div", { "aria-live": "polite" });

    /* Mientras se escribe el código se consulta el padrón. Enterarse acá de
       que la persona sí figura ahorra crear una cuenta que no hacía falta. */
    function revisarPadron() {
      const c = codigo.value.trim().toUpperCase();
      UI.vaciar(estadoPadron);
      if (!/^U\d{8}$/.test(c)) return;
      const fila = UI.padronDe(c);
      if (fila && fila.carrera) carrera.value = fila.carrera;
      carrera.disabled = !!(fila && fila.carrera);
      if (!fila) {
        estadoPadron.appendChild(aviso("fa-triangle-exclamation", c + " no figura en el padrón del ciclo " +
          D().ciclo.codigo + ". La cuenta se va a crear, pero esa persona no va a poder entrar al portal hasta " +
          "que su matrícula esté cargada. Si el caso es un retraso de matrícula, avísale que va a tener que esperar.",
          "aviso-alto"));
        return;
      }
      if (fila.estado === "MATRICULADO") {
        estadoPadron.appendChild(aviso("fa-circle-check", c + " sí figura en el padrón como " + fila.nombres + " " +
          fila.apellidos + ", matriculado. Antes de crear la cuenta a mano, prueba con «Cargar el padrón del ciclo»: " +
          "eso la crea validada y sin excepción.", "aviso-ok"));
        return;
      }
      estadoPadron.appendChild(aviso("fa-hourglass-half", c + " figura en el padrón como " + fila.nombres + " " +
        fila.apellidos + ", con la matrícula " + (fila.estado === "EN_PROCESO" ? "en trámite" : "retirada") +
        ". La cuenta va a entrar al portal, pero no va a poder reservar hasta que el padrón la confirme.",
        "aviso-espera"));
    }
    codigo.addEventListener("input", revisarPadron);

    formularioCambio({
      antetitulo: "Cuentas · caso excepcional", titulo: "Crear una cuenta de alumno a mano", ancho: true,
      bajada: "Si no figura en el padrón.",
      boton: "Crear la cuenta",
      cuerpo: [
        aviso("fa-shield-halved", "Nace sin validar.", "aviso-alto mb-3"),
        UI.campo(codigo, { etiqueta: "Código de alumno", ayuda: "Ejemplo: U99999999." }),
        estadoPadron,
        el("div", { clase: "campos-2" }, [
          UI.campo(nombres, { etiqueta: "Nombres", ayuda: "Como en su documento." }),
          UI.campo(apellidos, { etiqueta: "Apellidos", ayuda: "Ejemplo: Demo 17." })
        ]),
        UI.campo(carrera, { etiqueta: "Carrera", ayuda: "Si está en el padrón, va la suya." }),
        UI.campo(motivo, { etiqueta: "Por qué se crea por fuera del padrón",
          ayuda: "Lo leerá coordinación." }),
        aviso("fa-envelope", "Nace sin contraseña.")
      ],
      validar: function () {
        if (!codigo.value.trim()) return "Escribe el código de alumno.";
        if (nombres.value.trim().length < 2) return "Escribe el nombre de la persona.";
        if (apellidos.value.trim().length < 2) return "Escribe los apellidos de la persona.";
        if (!carrera.value) return "Elige la carrera: sin ella no puede reservar ningún laboratorio.";
        if (motivo.value.trim().length < 15) return "El motivo es obligatorio: coordinación lo va a leer para decidir si valida el rol.";
        return { codigo: codigo.value, nombres: nombres.value, apellidos: apellidos.value, carrera: carrera.value, motivo: motivo.value };
      },
      confirmar: function (dd) {
        const fila = UI.padronDe(dd.codigo.trim().toUpperCase());
        return { titulo: "Crear la cuenta a mano",
          detalle: dd.codigo.trim().toUpperCase() + " va a tener rol de alumno sin validar" +
            (fila ? "." : " y, como no figura en el padrón, no va a poder entrar al portal.") +
            " Coordinación lo va a revisar." };
      },
      aplicar: function (dd) { return UI.crearCuentaAlumnoExcepcional(dd, u); },
      exito: function (res) {
        return "Cuenta " + res.usuario.codigo + " creada sin validar. Coordinación ya fue avisada" +
          (res.validacion.estado === "NO_FIGURA" ? " y la cuenta todavía no puede entrar al portal." : ".");
      },
      alTerminar: alTerminar
    }, u);
    revisarPadron();
  }

  /* ---------- Reactivar una cuenta ----------
     La que perdió el rol, la que se dio de baja o la que nunca se activó.
     Es lo que el requisito pide como reactivación, y vive acá porque es el
     apartado donde el SAE ya maneja el ciclo de vida de las cuentas. */
  function abrirReactivar(p, u, alTerminar) {
    /* Con qué rol puede volver lo decide `UI.rolesParaReactivar()`, no esta
       pantalla: una cuenta de alumno vuelve como alumno y nada más. Antes se
       concatenaban siempre los roles que crea el SAE, así que al reactivar a
       un alumno el desplegable ofrecía «Coordinación de laboratorios» y
       «Encargado de laboratorio», que es un ascenso escondido en la pantalla
       de reactivar. */
    const roles = UI.rolesParaReactivar(p, u);
    const unico = roles.length === 1;
    const sel = el("select", { id: "reRol" }, roles.map(function (r) {
      return el("option", { value: r, texto: ROL_LARGO[r], selected: r === (p.rolAnterior || p.rol) });
    }));
    const comentario = el("textarea", { id: "reComentario", rows: "3", placeholder: "Explica por qué se reactiva" });
    const teniaClave = !!p.clave;

    formularioCambio({
      antetitulo: "Cuentas", titulo: "Reactivar la cuenta de " + UI.nombre(p.id),
      bajada: teniaClave
        ? "Vuelve a entrar con la contraseña que ya tenía."
        : "La cuenta nunca tuvo contraseña, así que al reactivarla sale el enlace de activación a su correo.",
      boton: "Reactivar la cuenta",
      cuerpo: [
        datos([
          ["Cuenta", [el("code", { clase: "codigo", texto: p.codigo }), document.createTextNode(" · " + UI.nombre(p.id))]],
          ["Estado", UI.estado(UI.estadoCuenta(p))],
          p.rolQuitado ? ["Se le quitó el rol", UI.cuando(p.rolQuitado.en) + " · " + UI.nombre(p.rolQuitado.por) +
            " · «" + p.rolQuitado.motivo + "»"] : null
        ].filter(Boolean)),
        UI.campo(sel, { etiqueta: "Vuelve como", ayuda: unico
          ? "Es el rol que tenía. Una cuenta de " + ROL_LARGO[roles[0]].toLowerCase() +
            " no vuelve con otro rol: reactivar devuelve el acceso, no lo cambia."
          : "Por defecto, el rol que tenía antes." }),
        UI.campo(comentario, { etiqueta: "Motivo", ayuda: "Obligatorio. Queda anotado." }),
        aviso("fa-user-check", "El rol vuelve sin validar.")
      ],
      validar: function () {
        if (!sel.value) return "Elige con qué rol vuelve la cuenta.";
        if (!comentario.value.trim()) return "Escribe por qué se reactiva: queda anotado en la cuenta.";
        return { rol: sel.value, comentario: comentario.value };
      },
      confirmar: function (dd) {
        return { titulo: "Reactivar la cuenta",
          detalle: UI.nombre(p.id) + " vuelve a ser " + ROL_LARGO[dd.rol].toLowerCase() +
            (teniaClave ? " y puede entrar con su contraseña de siempre." : " y recibe el enlace para crear su contraseña.") };
      },
      aplicar: function (dd) { return UI.reactivarCuenta(p.id, dd, u); },
      exito: function (res) {
        return "Cuenta de " + UI.nombre(p.id) + " reactivada como " + ROL_LARGO[res.rol].toLowerCase() +
          (res.enlace ? ". Salió el enlace de activación." : ".");
      },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- Carga del padrón ----------
     El documento dice "muestra el resultado de la carga", y el resultado es
     lo importante: correrla dos veces no duplica a nadie y la segunda vez
     tiene que poder decirlo. */
  const RESULTADO_CARGA = {
    NUEVA: { texto: "Cuenta creada", clase: "estado-ok" },
    REMATRICULADO: { texto: "Vuelve a estar matriculado", clase: "estado-ok" },
    SIN_CAMBIOS: { texto: "Ya estaba", clase: "estado-neutro" },
    RETIRADO: { texto: "Retirado del ciclo", clase: "estado-espera" },
    CONFLICTO: { texto: "Revisar a mano", clase: "estado-alto" }
  };

  function abrirImportacion(u, alTerminar) {
    const padron = D().padron || [];
    const salida = el("div", {});
    const m = UI.modal({
      antetitulo: "Cuentas", titulo: "Cargar el padrón del ciclo " + D().ciclo.codigo, ancho: true,
      bajada: "Crea las cuentas faltantes.",
      cuerpo: [
        datos([
          ["Ciclo", D().ciclo.codigo + " · " + UI.fecha(D().ciclo.inicio) + " a " + UI.fecha(D().ciclo.fin)],
          ["Padrón", plural(padron.length, "alumno", "alumnos")],
          ["Matriculados", plural(padron.filter(function (x) { return x.estado === "MATRICULADO"; }).length, "alumno", "alumnos")]
        ]),
        aviso("fa-rotate", "Repetirlo no duplica.", "mb-3"),
        salida
      ],
      acciones: [
        { texto: "Cerrar", clase: "btn-linea" },
        { texto: "Cargar el padrón", clase: "btn-primario", onclick: function () {
            UI.poner(salida, UI.cargando("Leyendo el padrón…"));
            /* Un respiro para que el estado de carga se vea: en el sistema
               real esto es una llamada que tarda. */
            setTimeout(function () {
              const res = UI.importarAlumnos(u);
              if (!res.ok) {
                UI.poner(salida, el("p", { clase: "campo-error", role: "alert", texto: UI.textoError(res) }));
                return;
              }
              UI.poner(salida, resultadoCarga(res));
              UI.tostada(res.resumen.nuevas
                ? plural(res.resumen.nuevas, "cuenta nueva creada", "cuentas nuevas creadas") + "."
                : "Nada que crear: ya estaba.", "ok");
              if (alTerminar) alTerminar(res);
            }, 400);
            return false;
          } }
      ]
    });
    return m;
  }

  function resultadoCarga(res) {
    const r = res.resumen;
    const cambios = res.detalle.filter(function (x) { return x.resultado !== "SIN_CAMBIOS"; });
    return el("div", { clase: "mt-3" }, [
      el("div", { clase: "metricas mb-3" }, [
        metrica(r.nuevas, "cuentas creadas"),
        metrica(r.sinCambios, "ya estaban"),
        metrica(r.rematriculados, "vuelven a matricularse"),
        metrica(r.retirados, "retirados del ciclo")
      ]),
      r.conflictos
        ? aviso("fa-triangle-exclamation", plural(r.conflictos, "código del padrón corresponde", "códigos del padrón corresponden") +
            " a una cuenta que no es de alumno. No se tocaron: revísalos a mano.", "aviso-alto")
        : null,
      el("p", { clase: "sutil", texto: "Padrón del ciclo " + res.ciclo + " · " + plural(r.total, "alumno leído", "alumnos leídos") + "." }),
      cambios.length
        ? el("div", { clase: "tabla-caja mt-2" }, [el("table", { clase: "tabla tabla-compacta tabla-apilable" }, [
            el("caption", { clase: "sr-solo", texto: "Lo que cambió con la carga del padrón" }),
            el("thead", {}, [el("tr", {}, ["Código", "Alumno", "Resultado"].map(function (t) {
              return el("th", { scope: "col", texto: t });
            }))]),
            el("tbody", {}, cambios.map(function (x) {
              const def = RESULTADO_CARGA[x.resultado];
              return el("tr", {}, [
                el("td", { "data-etiqueta": "Código" }, [el("code", { clase: "codigo", texto: x.codigo })]),
                el("td", { "data-etiqueta": "Alumno", texto: x.nombre }),
                el("td", { "data-etiqueta": "Resultado" }, [el("span", { clase: "estado " + def.clase, texto: def.texto })])
              ]);
            }))
          ])])
        : el("p", { clase: "mini mt-2", texto: "No cambió nada." })
    ]);
  }

  /* ---------- Permisos ----------
     Los del rol vienen marcados; lo que se aparta del rol queda anotado en
     la cuenta. Los de administración salen igual, apagados y con el motivo
     al lado: esconderlos haría creer que no existen. */
  function abrirPermisos(p, u, alTerminar) {
    const catalogo = D().permisos || [];
    const base = UI.permisosDelRol(p.rol);
    const vigentes = UI.permisosDe(p);
    const casillas = {};

    const grupos = [];
    catalogo.forEach(function (x) {
      let g = grupos.find(function (y) { return y.nombre === x.grupo; });
      if (!g) { g = { nombre: x.grupo, items: [] }; grupos.push(g); }
      g.items.push(x);
    });

    const cuerpo = [
      aviso("fa-user-shield", "Base del rol: " + plural(base.length, "permiso", "permisos") + "."),
      el("p", { clase: "mini mt-2", texto: "El SAE no da los de admin." })
    ];

    grupos.forEach(function (g) {
      cuerpo.push(el("h4", { clase: "mt-4 mb-2", texto: g.nombre }));
      cuerpo.push(el("ul", { clase: "lista-filas" }, g.items.map(function (x) {
        const bloqueado = !!x.soloAdmin && u.rol !== "ADMIN";
        const casilla = el("input", {
          type: "checkbox", id: "pm" + x.codigo, checked: vigentes.indexOf(x.codigo) !== -1,
          disabled: bloqueado
        });
        casillas[x.codigo] = casilla;
        const porDefecto = base.indexOf(x.codigo) !== -1;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("label", { clase: "fuerte", for: casilla.id, texto: x.descripcion }),
            el("div", { clase: "mini" }, [
              el("code", { clase: "codigo", texto: x.codigo }),
              document.createTextNode(" · " + (porDefecto ? "viene con el rol" : "no viene con el rol"))
            ]),
            bloqueado ? el("div", { clase: "mini rojo", texto: "Solo el administrador." }) : null
          ]),
          el("label", { clase: "interruptor" }, [casilla])
        ]);
      })));
    });

    formularioCambio({
      antetitulo: "Permisos de " + p.codigo, titulo: UI.nombre(p.id), ancho: true,
      bajada: "Cambiar pide contraseña.",
      boton: "Guardar los permisos",
      cuerpo: cuerpo,
      validar: function () {
        const cambios = {};
        let n = 0;
        catalogo.forEach(function (x) {
          const casilla = casillas[x.codigo];
          if (!casilla || casilla.disabled) return;
          const quiere = casilla.checked;
          if (quiere !== (vigentes.indexOf(x.codigo) !== -1)) n++;
          cambios[x.codigo] = quiere;
        });
        if (!n) return "No cambiaste ningún permiso.";
        return cambios;
      },
      confirmar: function () {
        return { titulo: "Cambiar los permisos", detalle: "Vas a cambiar qué puede hacer " + UI.nombre(p.id) + " dentro del sistema." };
      },
      aplicar: function (cambios) { return UI.guardarPermisos(p.id, cambios, u); },
      exito: function (res) {
        const partes = [];
        if (res.concedidos.length) partes.push(plural(res.concedidos.length, "permiso concedido", "permisos concedidos"));
        if (res.quitados.length) partes.push(plural(res.quitados.length, "permiso quitado", "permisos quitados"));
        return "Permisos de " + UI.nombre(p.id) + " guardados: " + partes.join(" y ") + ".";
      },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- Quitar el rol ---------- */
  function abrirQuitarRol(p, u, alTerminar) {
    const motivo = el("textarea", { id: "qrMotivo", rows: "3", placeholder: "Escribe por qué se le quita el rol" });
    formularioCambio({
      antetitulo: "Cuentas", titulo: "Quitarle el rol a " + UI.nombre(p.id),
      bajada: "No entra, pero no se borra.",
      boton: "Quitar el rol", clase: "btn-peligro",
      cuerpo: [
        datos([
          ["Cuenta", [el("code", { clase: "codigo", texto: p.codigo }), document.createTextNode(" · " + UI.nombre(p.id))]],
          ["Rol actual", ROL_LARGO[p.rol] || p.rol],
          ["Sesiones abiertas", plural(UI.sesionesAbiertas().filter(function (s) { return s.usuarioId === p.id; }).length, "sesión", "sesiones") + ", que se cierran al guardar"]
        ]),
        UI.campo(motivo, { etiqueta: "Motivo", ayuda: "Ejemplo: fin de contrato." })
      ],
      validar: function () {
        if (!motivo.value.trim()) return "Escribe por qué se le quita el rol: queda anotado en la cuenta.";
        return { motivo: motivo.value };
      },
      confirmar: function () {
        return { titulo: "Quitar el rol", detalle: UI.nombre(p.id) + " (" + p.codigo + ") deja de entrar a " +
          "cualquier portal desde este momento, y se le cierran las sesiones que tenga abiertas." };
      },
      aplicar: function (dd) { return UI.quitarRol(p.id, dd, u); },
      exito: function (res) { return UI.nombre(p.id) + " ya no es " + (ROL_LARGO[res.rolAnterior] || res.rolAnterior).toLowerCase() + "."; },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- El expediente del alumno ----------
     La misma ficha que ve coordinación, con dos acciones propias del SAE:
     cerrar una deuda que no salga de un reporte —las de los reportes se
     cierran desde el cobro, para que el reporte y la deuda no se
     contradigan— e iniciar la sanción de un plazo vencido. */
  function abrirExpediente(p, u, repintar) {
    let hoja = null;
    function tras() { if (hoja) hoja.cerrar(); repintar(); }

    const ficha = UI.fichaAcademica(p.id, {
      accionDeuda: function (x) {
        if (x.estado !== "PENDIENTE") return null;
        if (x.origen === "REPORTE_DANO" || x.origen === "SANCION") {
          return el("span", { clase: "mini nowrap", texto: "se cierra en el cobro" });
        }
        return el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Cerrar la deuda",
          onclick: function () { abrirCierreDeuda(x, u, tras); } });
      },
      accionReporte: function (rep) {
        if (!UI.plazoHabilitaSancion(rep)) return null;
        if (rep.sancion && rep.sancion.estado !== "ANULADA") return null;
        if (rep.estado === "PAGADO" || rep.estado === "EXONERADO") return null;
        return el("button", { clase: "btn btn-peligro btn-chico", type: "button",
          onclick: function () { abrirSancion(rep, u, tras); } },
          [UI.icono("fa-gavel"), document.createTextNode(" Iniciar la sanción")]);
      }
    });

    hoja = UI.hoja({
      antetitulo: "Expediente del estudiante",
      titulo: UI.nombre(p.id) + " · " + p.codigo,
      bajada: "Deudas, daños y sanciones.",
      cuerpo: [ficha],
      pie: [
        el("span", { clase: "mini", texto: "Coordinación da el acceso." }),
        el("button", { clase: "btn btn-linea", type: "button", texto: "Cerrar", onclick: function () { hoja.cerrar(); } })
      ]
    });
  }

  function abrirCierreDeuda(x, u, alTerminar) {
    const pagada = el("input", { type: "radio", name: "cdEstado", value: "PAGADA", checked: true });
    const exonerada = el("input", { type: "radio", name: "cdEstado", value: "EXONERADA" });
    const comentario = el("textarea", { id: "cdComentario", rows: "3", placeholder: "Escribe el comprobante o el motivo" });
    const ayuda = el("span", { clase: "campo-ayuda", texto: "Ejemplo: recibo 2026-04417." });
    const metodo = selectorMetodo("cdMetodo");
    const campoMetodo = UI.campo(metodo, { etiqueta: "Método de pago" });
    [pagada, exonerada].forEach(function (r) {
      r.addEventListener("change", function () {
        ayuda.textContent = pagada.checked
          ? "Ejemplo: recibo 2026-04417 de caja central."
          : "Ejemplo: la deuda era del ciclo anterior y ya se había pagado en caja.";
        campoMetodo.hidden = !pagada.checked;
      });
    });

    formularioCambio({
      antetitulo: "Deuda de " + UI.soles(x.monto), titulo: "Cerrar la deuda",
      bajada: "Solo con pago confirmado.",
      boton: "Cerrar la deuda",
      cuerpo: [
        datos([
          ["Estudiante", UI.nombre(x.alumnoId)],
          ["Concepto", x.concepto],
          ["Monto", el("strong", { clase: "fuerte mono", texto: UI.soles(x.monto) })],
          Number(x.abonado) > 0 ? ["Abonado en caja", UI.soles(x.abonado) + " · saldo " + UI.soles(UI.saldoDeuda(x))] : null,
          ["Acceso", x.bloqueaAcceso ? "Le está cerrando el acceso a los laboratorios" : "No le cierra el acceso"]
        ]),
        el("fieldset", { clase: "campo" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Cómo se cierra" }),
          el("label", { clase: "radio" }, [pagada, document.createTextNode(" Pagada en caja")]),
          el("label", { clase: "radio" }, [exonerada, document.createTextNode(" Exonerada")])
        ]),
        campoMetodo,
        el("div", { clase: "campo" }, [
          el("label", { for: comentario.id, texto: "Comprobante o motivo" }), comentario, ayuda
        ])
      ],
      validar: function () {
        if (pagada.checked && !metodo.value) return "Elige con qué pagó en caja.";
        if (!comentario.value.trim()) return "Escribe el comprobante de caja o el motivo de la exoneración.";
        return { estado: pagada.checked ? "PAGADA" : "EXONERADA", comentario: comentario.value, metodo: metodo.value };
      },
      confirmar: function (dd) {
        return { titulo: "Cerrar la deuda",
          detalle: "La deuda de " + UI.soles(x.monto) + " de " + UI.nombre(x.alumnoId) + " queda " +
            (dd.estado === "PAGADA" ? "pagada" : "exonerada") +
            (x.bloqueaAcceso ? " y el alumno recupera el acceso a los laboratorios." : ".") };
      },
      aplicar: function (dd) { return UI.cerrarDeuda(x.id, dd, u); },
      exito: function (res) {
        return "Deuda " + (res.deuda.estado === "PAGADA" ? "pagada" : "exonerada") + ". Al alumno ya se le avisó.";
      },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- La sanción ----------
     Solo con el plazo vencido y sin descargo: eso lo revisa
     `UI.iniciarSancion()`, y esta pantalla lo dice antes de que alguien
     escriba nada. La suspensión es la única que le cierra el laboratorio, y
     por eso el formulario lo avisa al elegirla. */
  function abrirSancion(rep, u, alTerminar) {
    const p = UI.usuario(rep.alumnoId);
    const tipos = D().motivos.SANCION || [];
    const sel = el("select", { id: "snTipo" }, [el("option", { value: "", texto: "Elige el tipo de sanción" })]
      .concat(tipos.map(function (t) { return el("option", { value: t, texto: t }); })));
    const comentario = el("textarea", { id: "snComentario", rows: "3", placeholder: "Escribe en qué se basa la sanción" });
    const nota = el("div", { "aria-live": "polite" });

    sel.addEventListener("change", function () {
      UI.vaciar(nota);
      if (sel.value === "Suspensión del acceso a laboratorios") {
        nota.appendChild(aviso("fa-ban", "Sin acceso hasta que pague.", "aviso-alto mt-2"));
      } else if (sel.value) {
        nota.appendChild(aviso("fa-circle-info", "No le cierra el acceso.", "mt-2"));
      }
    });

    formularioCambio({
      antetitulo: "Reporte N.º " + rep.id, titulo: "Iniciar el procedimiento de sanción",
      bajada: "Venció el " + UI.fechaLarga(UI.plazoVenceDe(rep)) + ".",
      boton: "Aplicar la sanción", clase: "btn-peligro",
      cuerpo: [
        datos([
          ["Estudiante", [document.createTextNode(UI.nombre(rep.alumnoId) + " "),
            el("code", { clase: "codigo", texto: p ? p.codigo : "—" })]],
          ["Daño", UI.soles(rep.total) + " · " + plural(rep.detalle.length, "material", "materiales")],
          ["Se le notificó", UI.fechaLarga(rep.notificadoEn) + " · " + UI.nombre(rep.notificadoPor)],
          ["Plazo vencido", UI.fechaLarga(UI.plazoVenceDe(rep)) + " · sin respuesta"]
        ]),
        aviso("fa-hourglass-end", "Tuvo " + UI.PLAZO_DESCARGO_DIAS + " días y no respondió.", "aviso-espera mb-3"),
        UI.campo(sel, { etiqueta: "Tipo de sanción" }),
        nota,
        UI.campo(comentario, { etiqueta: "En qué se basa",
          ayuda: "El alumno lo leerá." })
      ],
      validar: function () {
        if (!sel.value) return "Elige el tipo de sanción.";
        if (!comentario.value.trim()) return "Escribe en qué se basa la sanción: el alumno la va a leer.";
        return { tipo: sel.value, comentario: comentario.value };
      },
      confirmar: function (dd) {
        return { titulo: "Aplicar la sanción",
          detalle: UI.nombre(rep.alumnoId) + ": " + dd.tipo.toLowerCase() + ". Se le avisa en su hilo y por " +
            "notificación, y coordinación queda enterada." };
      },
      aplicar: function (dd) { return UI.iniciarSancion(rep.id, dd, u); },
      exito: function (res) {
        return "Sanción aplicada" + (res.deuda ? ". El alumno quedó sin acceso a los laboratorios." : ".");
      },
      alTerminar: alTerminar
    }, u);
  }

  /* ---------- La ficha de una cuenta ---------- */
  function abrirFicha(p, u, repintar) {
    let hoja = null;
    function tras() { if (hoja) hoja.cerrar(); repintar(); }

    const estado = UI.estadoCuenta(p);
    const sesiones = UI.sesionesAbiertas().filter(function (s) { return s.usuarioId === p.id; });
    const enlaces = UI.enlacesDe(p.id).slice(0, 3);
    const vigentes = UI.permisosDe(p);
    const base = UI.permisosDelRol(p.rol);
    const excepciones = vigentes.filter(function (x) { return base.indexOf(x) === -1; })
      .concat(base.filter(function (x) { return vigentes.indexOf(x) === -1; })).length;
    const esAdmin = p.rol === "ADMIN";
    const hilosAcceso = C().hilosDeCanal("ALUMNO_SAE_ACCESO")
      .filter(function (h) { return h.estado === "ABIERTA" && h.participantes.indexOf(p.id) !== -1; });

    /* Para un alumno, lo primero es si puede entrar al laboratorio y por
       qué: es la pregunta que trae a alguien a esta ficha. Para el personal
       no aplica, y no se dibuja. */
    const esAlumno = p.rol === "ALUMNO";
    const acceso = esAlumno ? UI.accesoDeAlumno(p) : null;
    const valid = esAlumno ? UI.validacionDe(p) : null;
    const asig = UI.asignacionDe(p);

    const cuerpo = [
      esAlumno
        ? el("div", { clase: acceso.ok ? "aviso aviso-ok mb-3" : "aviso aviso-alto mb-3", estilo: "display:block" }, [
            el("span", { clase: "fila-apretada" }, [
              UI.icono(acceso.ok ? "fa-circle-check" : "fa-ban"),
              el("strong", { clase: "fuerte", texto: acceso.ok
                ? "Puede reservar laboratorios"
                : acceso.nivel === "SIN_ACCESO" ? "No puede entrar al portal" : "Entra al portal, no puede reservar" })
            ]),
            acceso.ok ? null : el("ul", { clase: "lista-motivos mt-2" }, acceso.bloqueos.map(function (b) {
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("strong", { clase: "fuerte", texto: b.titulo }),
                  el("div", { clase: "mini mt-1", texto: b.queHacer })
                ])
              ]);
            }))
          ])
        : null,
      datos([
        ["Código", el("code", { clase: "codigo", texto: p.codigo })],
        ["Rol", ROL_LARGO[p.rol] || p.rol],
        ["Correo", p.correo || "—"],
        esAlumno ? ["Padrón del ciclo", [
          el("span", { clase: "estado " + UI.VALIDACION[valid.estado].clase, texto: UI.VALIDACION[valid.estado].texto }),
          el("div", { clase: "mini mt-1", texto: valid.detalle })
        ]] : null,
        ["Cómo se le dio el rol", [
          el("span", { clase: "fila-apretada" }, [
            el("span", { clase: "etiqueta etiqueta-contorno",
              texto: asig.origen === "MANUAL" ? "Asignado a mano" : "Carga del padrón" }),
            asig.validada ? UI.estado("ACTIVA", "Validado") : UI.estado("SIN_ACTIVAR", "Sin validar")
          ]),
          el("div", { clase: "mini mt-1", texto: (asig.por ? "Lo asignó " + UI.nombre(asig.por) : "Lo asignó el sistema") +
            (asig.en ? " · " + UI.cuando(asig.en) : "") +
            (!asig.validada ? " · lo revisa coordinación" : "") }),
          asig.motivo ? el("div", { clase: "sutil mt-1", texto: "«" + asig.motivo + "»" }) : null
        ]],
        ["Estado", [UI.estado(estado),
          estado === "BLOQUEADA" ? el("div", { clase: "mini", texto: "Se desbloquea sola en " + plural(UI.minutosDeBloqueo(p), "minuto", "minutos") + "." }) : null,
          estado === "SIN_ACTIVAR" ? el("div", { clase: "mini", texto: "Sin contraseña creada." }) : null]],
        ["Intentos fallidos", (p.intentosFallidos || 0) + " de " + UI.INTENTOS_PARA_BLOQUEO],
        /* La matrícula tiene dos fuentes y pueden no coincidir: lo que dice
           la cuenta en UTPLabs y lo que dice el padrón de la universidad.
           Cuando difieren hay que decirlo, porque esa diferencia *es* el
           problema —una cuenta creada a mano con la matrícula puesta a mano,
           o una sincronización que no llegó— y esconderla dejaría al SAE
           leyendo «matriculado» en una cuenta que no puede entrar. */
        esAlumno ? ["Matrícula", (function () {
          const dice = p.matriculado;
          const confirma = valid.estado === "VALIDADO";
          if (dice === confirma) {
            return dice ? "Matriculado en " + D().ciclo.codigo + ", confirmado por el padrón"
              : "Sin matrícula en " + D().ciclo.codigo + ", y el padrón tampoco la tiene";
          }
          return el("div", {}, [
            el("span", { clase: "fila-apretada" }, [
              UI.estado("SIN_MATRICULA", "No coinciden"),
              el("span", { clase: "mini", texto: dice ? "la cuenta dice matriculado" : "la cuenta dice sin matrícula" })
            ]),
            el("div", { clase: "mini mt-1", texto: dice
              ? "En UTPLabs figura matriculado, pero el padrón del ciclo no lo confirma. Es un dato puesto a mano o una " +
                "sincronización que no llegó: manda el padrón, así que no puede reservar."
              : "El padrón lo confirma pero la cuenta figura sin matrícula. Vuelve a cargar el padrón para alinearlos." })
          ]);
        })()] : null,
        ["Cuenta creada", UI.fechaLarga(p.creadoEn) + (p.creadoPor ? " por " + UI.nombre(p.creadoPor) : " con el sistema")],
        ["Sesiones abiertas", sesiones.length
          ? sesiones.map(function (s) {
              const portal = UI.PORTALES[s.portal];
              return el("div", { clase: "mini", texto: (portal ? portal.corto : s.portal) + " · desde las " + UI.hh(s.iniciadaEn) });
            })
          : "Ninguna ahora"],
        ["Permisos", [document.createTextNode(plural(vigentes.length, "permiso", "permisos")),
          el("div", { clase: "mini", texto: excepciones
            ? plural(excepciones, "excepción", "excepciones") + " sobre lo que trae el rol"
            : "Los que trae su rol, sin excepciones" })]]
      ]),

      p.rol === "SIN_ROL" && p.rolQuitado
        ? aviso("fa-user-slash", "Rol de " + (ROL_LARGO[p.rolAnterior] || p.rolAnterior).toLowerCase() + " quitado " +
            UI.cuando(p.rolQuitado.en) + " por " + UI.nombre(p.rolQuitado.por) + ". «" + p.rolQuitado.motivo + "»")
        : null,

      esAdmin
        ? aviso("fa-shield-halved", "El SAE no edita admins.", "aviso-alto")
        : null,

      hilosAcceso.length
        ? aviso("fa-key", "Pedidos abiertos: " + hilosAcceso.length + ".", "aviso-espera")
        : null,

      el("section", { clase: "mt-4" }, [
        el("h4", { texto: "Enlaces enviados" }),
        el("p", { clase: "mini mb-2", texto: "Nadie más ve la contraseña." }),
        enlaces.length
          ? el("ul", { clase: "lista-filas" }, enlaces.map(function (e) {
              return el("li", {}, [
                el("span", { clase: "crece" }, [
                  el("strong", { clase: "fuerte", texto: e.tipo === "ACTIVACION" ? "Activación de la cuenta" : "Contraseña nueva" }),
                  el("div", { clase: "mini", texto: "Enviado " + UI.cuando(e.enviadoEn) +
                    (e.enviadoPor ? " por " + UI.nombre(e.enviadoPor) : "") })
                ]),
                UI.enlaceVigente(e) ? UI.estado("ABIERTA", "Vigente") : UI.estado("CERRADA", "Vencido")
              ]);
            }))
          : el("p", { clase: "sutil", texto: "Nunca se le mandó enlace." })
      ])
    ].filter(Boolean);

    const pie = esAdmin
      ? [el("span", { clase: "mini", texto: "Admin: solo consulta." }),
         el("button", { clase: "btn btn-linea", type: "button", texto: "Cerrar", onclick: function () { hoja.cerrar(); } })]
      : [
          el("div", { clase: "fila-apretada" }, [
            p.rol !== "ALUMNO" && p.rol !== "SIN_ROL"
              ? el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Quitar el rol",
                  onclick: function () { abrirQuitarRol(p, u, tras); } })
              : null,
            /* Reactivar aparece solo cuando hay algo que reactivar: una
               cuenta sin rol o una que quedó inactiva. En una cuenta que ya
               está trabajando, el botón no tendría qué hacer. */
            p.rol === "SIN_ROL" || !p.activo
              ? el("button", { clase: "btn btn-contorno btn-chico", type: "button",
                  onclick: function () { abrirReactivar(p, u, tras); } },
                  [UI.icono("fa-user-check"), document.createTextNode(" Reactivar la cuenta")])
              : null
          ]),
          el("div", { clase: "fila-apretada" }, [
            /* El expediente académico del alumno: sus deudas, sus daños con
               su plazo y sus sanciones. Es la misma ficha que ve
               coordinación, y desde acá el SAE cierra las deudas que no
               salen de un reporte. */
            p.rol === "ALUMNO"
              ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Expediente",
                  onclick: function () { abrirExpediente(p, u, tras); } })
              : null,
            p.rol !== "SIN_ROL"
              ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Permisos",
                  onclick: function () { abrirPermisos(p, u, tras); } })
              : null,
            UI.cuentaBloqueada(p)
              ? el("button", { clase: "btn btn-contorno btn-chico", type: "button",
                  onclick: function () { confirmarDesbloqueo(p, u, tras); } },
                  [UI.icono("fa-lock-open"), document.createTextNode(" Desbloquear")])
              : null,
            p.rol !== "SIN_ROL"
              ? el("button", { clase: "btn btn-primario btn-chico", type: "button",
                  onclick: function () { confirmarRestablecer(p, u, tras); } },
                  [UI.icono("fa-paper-plane"), document.createTextNode(p.clave ? " Mandar el enlace" : " Reenviar la activación")])
              : null
          ])
        ];

    hoja = UI.hoja({
      antetitulo: ROL_LARGO[p.rol] || p.rol,
      titulo: UI.nombre(p.id) + " · " + p.codigo,
      cuerpo: cuerpo, pie: pie
    });
  }

  /* Restablecer y desbloquear no abren formulario: no hay nada que escribir.
     Pero sí piden contraseña, porque las dos le devuelven el acceso a
     alguien. */
  function confirmarRestablecer(p, u, alTerminar) {
    const tipo = p.clave ? "una contraseña nueva" : "activar la cuenta";
    UI.confirmarClave({
      usuario: u, titulo: "Mandar el enlace de acceso",
      detalle: "Se le manda a " + p.correo + " un enlace de un solo uso para " + tipo + ". " +
        (p.clave ? "Vence en " + UI.MINUTOS_RESTABLECER + " minutos y le cierra las sesiones abiertas." : "Vence en " + UI.HORAS_ACTIVACION + " horas.") +
        " El SAE no ve ni escribe ninguna contraseña.",
      boton: "Mandar el enlace"
    }, function () {
      const res = UI.restablecerAcceso(p.id, u);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
      UI.tostada("Enlace enviado a " + res.correo + "." +
        (res.sesionesCerradas ? " Se le cerraron " + plural(res.sesionesCerradas, "sesión", "sesiones") + "." : ""), "ok");
      if (alTerminar) alTerminar(res);
    });
  }

  function confirmarDesbloqueo(p, u, alTerminar) {
    UI.confirmarClave({
      usuario: u, titulo: "Desbloquear la cuenta",
      detalle: UI.nombre(p.id) + " (" + p.codigo + ") va a poder volver a intentar entrar con su contraseña de siempre. " +
        "Verifica antes que sea quien dice ser.",
      boton: "Desbloquear"
    }, function () {
      const res = UI.desbloquearCuenta(p.id, u);
      if (!res.ok) { UI.tostada(UI.textoError(res), "mal"); return; }
      UI.tostada("Cuenta de " + UI.nombre(p.id) + " desbloqueada.", "ok");
      if (alTerminar) alTerminar(res);
    });
  }

  function pintarCuentas(c, u, nav) {
    function repintar() { nav.ir("cuentas"); }

    cabecera(c, "Cuentas");

    c.appendChild(aviso("fa-shield-halved", "El SAE no ve contraseñas.", "mb-4"));

    c.appendChild(el("div", { clase: "fila mb-4" }, [
      el("button", { clase: "btn btn-primario btn-chico", type: "button",
        onclick: function () { abrirCrearCuenta(u, repintar); } },
        [UI.icono("fa-user-plus"), document.createTextNode(" Crear una cuenta del personal")]),
      el("button", { clase: "btn btn-contorno btn-chico", type: "button",
        onclick: function () { abrirImportacion(u, repintar); } },
        [UI.icono("fa-file-import"), document.createTextNode(" Cargar el padrón del ciclo")]),
      /* El alta de un alumno de a uno es la excepción, y el botón lo dice:
         va en tercer lugar, con el estilo más discreto de los tres y con la
         palabra «a mano» a la vista. La vía normal es la carga del padrón,
         que está al lado. */
      el("button", { clase: "btn btn-linea btn-chico", type: "button",
        title: "Caso excepcional: el rol nace sin validar y lo revisa coordinación",
        onclick: function () { abrirCrearAlumno(u, repintar); } },
        [UI.icono("fa-user-pen"), document.createTextNode(" Crear un alumno a mano")])
    ]));

    const busca = el("input", { type: "search", id: "cuBusca", placeholder: "Busca por nombre, código o correo", value: filtro.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: U99000000." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const selRol = el("select", { id: "cuRol" }, [el("option", { value: "", texto: "Todos los roles" })]
      .concat(UI.ORDEN_ROL.map(function (r) { return el("option", { value: r, texto: ROL_CORTO[r] || r }); })));
    const selEstado = el("select", { id: "cuEstado" }, [["", "Todos"], ["ACTIVA", "Activa"], ["SIN_ACTIVAR", "Sin activar"],
      ["BLOQUEADA", "Bloqueada"], ["SIN_MATRICULA", "Sin matrícula"], ["INACTIVA", "Inactiva"], ["SIN_ROL", "Sin rol"]]
      .map(function (o) { return el("option", { value: o[0], texto: o[1] }); }));
    selRol.value = filtro.rol; selEstado.value = filtro.estado;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });
    const resultados = el("div", {});

    c.appendChild(el("div", { clase: "filtros" }, [campoBusca,
      UI.campo(selRol, { etiqueta: "Rol" }), UI.campo(selEstado, { etiqueta: "Estado de la cuenta" })]));
    c.appendChild(el("div", { clase: "entre mb-3" }, [conteo, limpiar]));
    c.appendChild(resultados);

    function pintar() {
      filtro.q = busca.value; filtro.rol = selRol.value; filtro.estado = selEstado.value;
      const lista = UI.cuentas(filtro);
      const filtrando = !!(filtro.q || filtro.rol || filtro.estado);
      conteo.textContent = plural(lista.length, "cuenta", "cuentas") + (filtrando ? " con estos filtros." : " en el sistema.");
      limpiar.hidden = !filtrando;

      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Ninguna cuenta coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros", onclick: function () { limpiar.click(); } })));
        return;
      }

      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Cuentas del sistema, " + plural(lista.length, "cuenta", "cuentas") + ". El nombre abre la ficha." }),
        el("thead", {}, [el("tr", {}, ["Persona", "Rol", "Correo", "Estado", "Último enlace"].map(function (t) {
          return el("th", { scope: "col", texto: t });
        }))]),
        el("tbody", {}, lista.map(function (p) {
          const estado = UI.estadoCuenta(p);
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Persona" }, [el("div", { clase: "fila-apretada" }, [
              avatarDe(p),
              el("div", {}, [
                el("button", { clase: "enlace fuerte", type: "button", texto: UI.nombre(p.id),
                  "aria-label": "Abrir la ficha de " + UI.nombre(p.id) + ", " + p.codigo,
                  onclick: function () { abrirFicha(p, u, pintar); } }),
                el("div", {}, [el("code", { clase: "codigo", texto: p.codigo })])
              ])
            ])]),
            el("td", { "data-etiqueta": "Rol" }, [el("span", { clase: "etiqueta etiqueta-contorno", texto: ROL_CORTO[p.rol] || p.rol })]),
            el("td", { "data-etiqueta": "Correo" }, [el("span", { clase: "mini", texto: p.correo || "—" })]),
            el("td", { "data-etiqueta": "Estado" }, [el("div", {}, [
              UI.estado(estado),
              estado === "BLOQUEADA" ? el("div", { clase: "mini", texto: plural(UI.minutosDeBloqueo(p), "minuto", "minutos") + " para que se suelte" }) : null
            ])]),
            el("td", { "data-etiqueta": "Último enlace" }, [el("span", { clase: "mini", texto: cuandoUltimoEnlace(p) || "Nunca se le mandó" })])
          ]);
        }))
      ])]));
    }

    limpiar.onclick = function () {
      filtro.q = ""; filtro.rol = ""; filtro.estado = "";
      busca.value = ""; selRol.value = ""; selEstado.value = "";
      pintar(); busca.focus();
    };
    busca.addEventListener("input", pintar);
    selRol.addEventListener("change", pintar);
    selEstado.addEventListener("change", pintar);
    pintar();
  }

  /* =======================================================================
     Apartado: Mensajería
     -----------------------------------------------------------------------
     Tres bandejas, y cada una es un trámite distinto:

       cobros    los reportes que manda coordinación. El SAE le abre el hilo
                 al alumno, y lo cierra cuando caja confirma el pago.
       acceso    los pedidos de los alumnos que no pueden entrar, incluidos
                 los que se abrieron desde el login sin sesión.
       personal  coordinación y administración.

     Con los encargados no hay bandeja porque no hay canal: `canalesDe("SAE")`
     no devuelve ninguno, así que no se dibuja ni apagada.
     ======================================================================= */
  let bandeja = "cobros";
  let cobroElegido = null;     // id del reporte de daño
  let accesoElegido = null;    // id del hilo
  let personalElegido = null;  // { canal, otroId }
  let mensajeriaViva = null;

  /* La lista y el panel, que es la misma pieza en las tres bandejas. */
  function dosPaneles(caja, u, op) {
    const lista = el("div", { clase: "mensajeria-lista", role: "navigation", "aria-label": op.etiqueta });
    const panel = el("div", { clase: "mensajeria-panel" });
    const vista = el("div", { clase: "mensajeria" }, [lista, panel]);
    UI.poner(caja, vista);

    function pintarTodo() {
      vista.classList.toggle("viendo-hilo", op.hayElegido());
      op.pintarPanel(panel, volver);
      UI.vaciar(lista);
      op.pintarLista(lista);
      if (!lista.firstChild) {
        lista.appendChild(el("div", { clase: "hilo-grupo", texto: op.vacioLista }));
      }
    }
    function volver() {
      op.limpiar();
      pintarTodo();
      const primero = lista.querySelector("button");
      if (primero) primero.focus();
    }
    op.repintar = pintarTodo;
    pintarTodo();
    return { vista: vista, lista: lista, panel: panel, repintar: pintarTodo };
  }

  function itemLista(op) {
    return el("button", {
      clase: "hilo hilo-persona" + (op.activo ? " activo" : "") + (op.cerrado ? " hilo-cerrado" : ""),
      type: "button", "aria-current": op.activo ? "true" : null, onclick: op.onclick
    }, [
      op.avatar || null,
      el("span", { clase: "hilo-texto" }, [
        el("span", { clase: "hilo-linea" }, [
          el("span", { clase: "hilo-titulo", texto: op.titulo }),
          el("span", { clase: "fila-apretada" }, [
            op.noLeidos ? el("span", { clase: "punto-aviso" }, [String(op.noLeidos), el("span", { clase: "sr-solo", texto: " sin leer" })]) : null,
            op.cuando ? el("span", { clase: "mini nowrap", texto: op.cuando }) : null
          ])
        ]),
        el("span", { clase: "mini" }, [].concat(op.sub || [])),
        op.resumen ? el("span", { clase: "hilo-resumen", texto: op.resumen }) : null
      ])
    ]);
  }

  /* ---------- Bandeja 1 · Cobros por daños ----------
     La lista son los reportes, no los hilos: un reporte que acaba de llegar
     todavía no tiene hilo, y es justo el que hay que atender. */
  function detalleCobro(rep) {
    const r = UI.reserva(rep.reservaId);
    const lab = r ? UI.laboratorio(r.laboratorioId) : null;
    const galeria = UI.galeriaEvidencias(rep.id);
    return el("div", { clase: "aviso mt-3", estilo: "display:block" }, [
      el("div", { clase: "entre" }, [
        el("span", { clase: "etiqueta-campo", texto: "Reporte de daño N.º " + rep.id }),
        UI.estado(rep.estado)
      ]),
      el("p", { clase: "mini mt-1", texto: (r ? r.codigo + " · aula " + lab.aula + " · " + UI.rango(r.inicio, r.fin) : "") +
        " · lo envió " + UI.nombre(rep.reportadoPor) + " " + UI.cuando(rep.creadoEn) }),
      el("p", { clase: "mt-2", texto: "Responsable: " + UI.nombre(rep.alumnoId) +
        (r && r.anfitrionId === rep.alumnoId ? ", anfitrión del grupo." : ", integrante presente.") }),
      el("ul", { clase: "lista-filas mt-2" }, rep.detalle.map(function (x) {
        const m = UI.material(x.materialId), p = m ? UI.producto(m.productoId) : null;
        return el("li", {}, [
          el("span", { clase: "crece" }, [
            el("strong", { clase: "fuerte", texto: p ? p.nombre : "Material" }),
            el("div", { clase: "mini", texto: (m ? m.codigo + " · " : "") + UI.TIPO_DANO[x.tipo] }),
            el("div", { clase: "sutil mt-1", texto: "«" + x.comentario + "»" })
          ]),
          el("span", { clase: "mono nowrap", texto: UI.soles(x.monto) })
        ]);
      })),
      el("div", { clase: "entre mt-2" }, [
        el("strong", { clase: "fuerte", texto: "Total" }),
        el("span", { clase: "cifra-chica", texto: UI.soles(rep.total) })
      ]),
      (function () {
        const cb = UI.cobroCaja({ clase: "REPORTE", id: rep.id });
        return cb && cb.abonado && cb.abierto
          ? el("p", { clase: "mini mt-1", texto: "Abonó " + UI.soles(cb.abonado) + " en caja. Saldo: " + UI.soles(cb.saldo) + "." })
          : null;
      })(),
      galeria ? el("div", { clase: "mt-2" }, [el("span", { clase: "etiqueta-campo", texto: "Evidencia" }), galeria])
              : el("p", { clase: "mini mt-2", texto: "Llegó sin fotos." }),

      /* ---------- El plazo de descargo ----------
         Es lo que decide si este expediente termina en un cobro o en una
         sanción, así que va en la misma ficha y no en otra pantalla. Las
         cuatro fechas se muestran juntas porque la pregunta que importa es
         cuánto tiempo tuvo el alumno para responder y si respondió. */
      (function () {
        const est = UI.estadoPlazo(rep);
        const def = UI.PLAZO_TEXTO[est];
        const resta = UI.restaDePlazo(rep);
        const s = rep.sancion;
        return el("div", { clase: "filo mt-3" }, [
          el("div", { clase: "entre" }, [
            el("span", { clase: "etiqueta-campo", texto: "Plazo para el descargo" }),
            el("span", { clase: "estado " + def.clase, texto: def.texto })
          ]),
          el("ul", { clase: "lista-filas mt-2" }, [
            ["Ocurrió el daño", rep.incidenteEn ? UI.fechaLarga(rep.incidenteEn) : "—"],
            ["Lo reportó coordinación", rep.creadoEn ? UI.fechaLarga(rep.creadoEn) : "—"],
            ["Se le notificó", rep.notificadoEn ? UI.fechaLarga(rep.notificadoEn) : "todavía no"],
            ["Vence el plazo", rep.notificadoEn
              ? UI.fechaLarga(UI.plazoVenceDe(rep)) + (resta ? (resta.vencido ? " · venció hace " + resta.texto : " · quedan " + resta.texto) : "")
              : "no empezó a correr"]
          ].map(function (par) {
            return el("li", {}, [
              el("span", { clase: "crece mini", texto: par[0] }),
              el("span", { clase: "mini derecha", texto: par[1] })
            ]);
          })),
          rep.descargo
            ? el("div", { clase: "mt-2" }, [
                el("span", { clase: "etiqueta-campo", texto: "Descargo del alumno · " + UI.cuando(rep.descargo.en) +
                  (rep.descargo.dentroDePlazo ? " · dentro del plazo" : " · fuera del plazo") }),
                el("p", { clase: "mt-1", texto: "«" + rep.descargo.texto + "»" })
              ])
            : el("p", { clase: "mini mt-2", texto: est === "VENCIDO"
                ? "No presentó descargo en los " + UI.PLAZO_DESCARGO_DIAS + " días. Ya se puede iniciar la sanción."
                : est === "EN_PLAZO" ? "Todavía no respondió. Mientras el plazo corra no se puede sancionar."
                : "El plazo empieza cuando le abras el hilo del cobro." }),
          s
            ? el("div", { clase: "aviso mt-2" + (s.estado === "ANULADA" ? "" : " aviso-alto") }, [
                UI.icono(s.estado === "ANULADA" ? "fa-rotate-left" : "fa-gavel"),
                el("span", { texto: s.estado === "ANULADA"
                  ? "Sanción dejada sin efecto por " + UI.nombre(s.anuladaPor) + " " + UI.cuando(s.anuladaEn) + ": " + s.anulacion
                  : s.tipo + " · aplicada " + UI.cuando(s.aplicadaEn) + " por " + UI.nombre(s.aplicadaPor) + ". " + s.comentario })
              ])
            : null
        ]);
      })(),

      rep.cierreComentario
        ? el("p", { clase: "mini mt-2", texto: (rep.estado === "PAGADO" ? "Pago confirmado " : "Exonerado ") +
            UI.cuando(rep.cerradoEn) + " por " + UI.nombre(rep.cerradoPor) + ". «" + rep.cierreComentario + "»" })
        : null
    ]);
  }

  function abrirCierreCobro(rep, estadoNuevo, u, alTerminar) {
    const pagado = estadoNuevo === "PAGADO";
    const comentario = el("textarea", { id: "ccComentario", rows: "3",
      placeholder: pagado ? "Escribe el número de comprobante de caja" : "Escribe por qué se exonera el cobro" });
    const metodo = selectorMetodo("ccMetodo");
    const cb = UI.cobroCaja({ clase: "REPORTE", id: rep.id });
    formularioCambio({
      antetitulo: "Cobro por daño", titulo: pagado ? "Marcar el cobro como pagado" : "Exonerar el cobro",
      bajada: pagado
        ? "Se marca cuando caja confirma el pago, no cuando el alumno dice que pagó. El hilo queda de solo lectura."
        : "El alumno deja de deber el monto. El hilo queda de solo lectura y el motivo se lee en la conversación.",
      boton: pagado ? "Marcar como pagado" : "Exonerar el cobro",
      clase: pagado ? "btn-primario" : "btn-contorno",
      cuerpo: [
        datos([
          ["Reporte", "N.º " + rep.id + " · " + UI.nombre(rep.alumnoId)],
          ["Monto", el("strong", { clase: "fuerte mono", texto: UI.soles(rep.total) })],
          cb && cb.abonado ? ["Abonado en caja", UI.soles(cb.abonado) + " · " + (pagado ? "se cobra el saldo de " : "se exonera el saldo de ") + UI.soles(cb.saldo)] : null
        ]),
        pagado ? UI.campo(metodo, { etiqueta: "Método de pago", ayuda: "Por partes: usa Caja." }) : null,
        UI.campo(comentario, { etiqueta: pagado ? "Comprobante" : "Motivo de la exoneración",
          ayuda: pagado ? "Ejemplo: recibo 2026-04417 de caja central." : "Ejemplo: el material ya estaba dañado antes de la práctica." })
      ],
      validar: function () {
        if (pagado && !metodo.value) return "Elige con qué pagó en caja.";
        if (!comentario.value.trim()) {
          return pagado ? "Escribe con qué comprobante de caja se confirma el pago." : "Escribe por qué se exonera el cobro.";
        }
        return { estado: estadoNuevo, comentario: comentario.value, metodo: metodo.value };
      },
      confirmar: function () {
        return { titulo: pagado ? "Confirmar el pago" : "Exonerar el cobro",
          detalle: "El reporte N.º " + rep.id + " de " + UI.nombre(rep.alumnoId) + " (" + UI.soles(rep.total) + ") queda " +
            (pagado ? "pagado" : "exonerado") + " y el hilo se cierra para escribir." };
      },
      aplicar: function (dd) { return UI.cerrarCobro(rep.id, dd, u); },
      exito: function () { return "Reporte N.º " + rep.id + (pagado ? " marcado como pagado." : " exonerado."); },
      alTerminar: alTerminar
    }, u);
  }

  function panelCobro(panel, u, volver, repintar) {
    const rep = cobroElegido ? UI.reporteDano(cobroElegido) : null;
    if (!rep) {
      UI.poner(panel, UI.vacio("Elige un cobro",
        "Elige un reporte."));
      return;
    }
    const alumno = UI.usuario(rep.alumnoId);
    const h = UI.hiloDeReporte(rep.id);
    const cerrado = rep.estado === "PAGADO" || rep.estado === "EXONERADO";

    const botonVolver = el("button", { clase: "btn btn-fantasma btn-chico solo-movil mb-2", type: "button", onclick: volver },
      [UI.icono("fa-arrow-left"), document.createTextNode(" Volver a la lista")]);

    /* Todavía sin hilo: el SAE lo abre, y el mensaje viene escrito con todo
       el detalle para que no tenga que copiarlo del reporte. */
    if (!h) {
      const texto = el("textarea", { id: "cbPrimero", rows: "8" });
      texto.value = UI.textoCobro(rep);
      const error = el("p", { clase: "campo-error", hidden: true, role: "alert" });
      UI.poner(panel, el("div", { clase: "conversacion" }, [
        el("div", { clase: "conversacion-cabeza" }, [
          botonVolver,
          el("h3", { texto: "Abrirle el cobro a " + UI.nombre(alumno.id) }),
          el("p", { clase: "mini", texto: "Solo el alumno contesta." }),
          detalleCobro(rep)
        ]),
        el("div", { clase: "conversacion-cuerpo" }, [
          el("div", { clase: "burbuja-nuevo" }, [
            UI.vacio("El alumno todavía no sabe nada",
              "Este mensaje abre el hilo.")
          ])
        ]),
        el("div", { clase: "conversacion-pie" }, [
          el("form", { clase: "pila crece", estilo: "gap:var(--e2)", novalidate: true, onsubmit: function (ev) {
            ev.preventDefault();
            error.hidden = true;
            const res = UI.notificarCobro(rep.id, texto.value, u);
            if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
            UI.tostada("Cobro notificado a " + UI.nombre(alumno.id) + ".", "ok");
            repintar();
          } }, [
            UI.campo(texto, { etiqueta: "Mensaje para " + UI.nombre(alumno.id),
              ayuda: "Puedes editarlo." }),
            error,
            el("div", { clase: "entre" }, [
              el("span", { clase: "mini", texto: "También por correo." }),
              el("button", { clase: "btn btn-primario btn-chico", type: "submit" },
                [UI.icono("fa-paper-plane"), document.createTextNode(" Notificar el cobro")])
            ])
          ])
        ])
      ]));
      return;
    }

    if (UI.noLeidosEnHilo(h, u.id)) UI.marcarHiloVisto(h, u.id);
    const puedeSancionar = UI.plazoHabilitaSancion(rep) &&
      (!rep.sancion || rep.sancion.estado === "ANULADA") && !cerrado;
    const acciones = cerrado ? null : el("div", { clase: "fila-apretada mt-3" }, [
      el("button", { clase: "btn btn-primario btn-chico", type: "button",
        onclick: function () { abrirCierreCobro(rep, "PAGADO", u, repintar); } },
        [UI.icono("fa-circle-check"), document.createTextNode(" Marcar como pagado")]),
      el("button", { clase: "btn btn-contorno btn-chico", type: "button",
        onclick: function () { abrirCierreCobro(rep, "EXONERADO", u, repintar); } },
        [UI.icono("fa-hand-holding-heart"), document.createTextNode(" Exonerar")]),
      /* El botón de sancionar aparece recién cuando el plazo venció sin
         descargo. Antes no está: que exista un botón que siempre rechaza es
         peor que no tenerlo, y además invitaría a apretarlo. */
      puedeSancionar
        ? el("button", { clase: "btn btn-peligro btn-chico", type: "button",
            onclick: function () { abrirSancion(rep, u, repintar); } },
            [UI.icono("fa-gavel"), document.createTextNode(" Iniciar la sanción")])
        : null
    ]);

    UI.poner(panel, UI.vistaHilo(h, u, {
      titulo: UI.nombre(alumno.id),
      alVolver: volver,
      encabezado: el("div", {}, [detalleCobro(rep), acciones]),
      soloLectura: cerrado
        ? "El cobro figura como " + UI.ESTADOS[rep.estado].texto.toLowerCase() + ". El hilo quedó de solo lectura para los dos."
        : null,
      alCambiar: function () { repintar(); UI.avisar(); }
    }));
  }

  function bandejaCobros(caja, u, repintarTodo) {
    const reportes = UI.reportesDano();
    const orden = { ENVIADO_SAE: 0, NOTIFICADO: 1, PAGADO: 2, EXONERADO: 2 };

    const paneles = dosPaneles(caja, u, {
      etiqueta: "Cobros por daños",
      vacioLista: "Sin reportes de daño todavía",
      hayElegido: function () { return !!cobroElegido; },
      limpiar: function () { cobroElegido = null; },
      pintarPanel: function (panel, volver) { panelCobro(panel, u, volver, repintarTodo); },
      pintarLista: function (lista) {
        const ordenados = reportes.slice().sort(function (a, b) {
          return (orden[a.estado] - orden[b.estado]) || (b.id - a.id);
        });
        let grupoActual = null;
        ordenados.forEach(function (rep) {
          const grupo = rep.estado === "ENVIADO_SAE" ? "Por notificarle al alumno"
            : rep.estado === "NOTIFICADO" ? "Notificados, esperando el pago" : "Cerrados";
          if (grupo !== grupoActual) {
            grupoActual = grupo;
            lista.appendChild(el("div", { clase: "hilo-grupo", texto: grupo }));
          }
          const h = UI.hiloDeReporte(rep.id);
          const r = UI.reserva(rep.reservaId);
          const alumno = UI.usuario(rep.alumnoId);
          lista.appendChild(itemLista({
            activo: cobroElegido === rep.id,
            cerrado: rep.estado === "PAGADO" || rep.estado === "EXONERADO",
            avatar: alumno ? avatarDe(alumno) : null,
            titulo: alumno ? UI.nombre(alumno.id) : "Alumno " + rep.alumnoId,
            sub: [document.createTextNode("N.º " + rep.id + " · " + (r ? r.codigo + " · " : "") + UI.soles(rep.total) + " · "),
              UI.estado(rep.estado)],
            resumen: h && h.mensajes.length ? h.mensajes[h.mensajes.length - 1].texto : "Sin hilo abierto todavía",
            noLeidos: h ? UI.noLeidosEnHilo(h, u.id) : 0,
            cuando: h ? UI.cuando(C().ultimoTs(h)) : UI.cuando(rep.creadoEn),
            onclick: function () { cobroElegido = rep.id; paneles.repintar(); }
          }));
        });
      }
    });
    return paneles;
  }

  /* ---------- Bandeja 2 · Pedidos de acceso ----------
     El trámite entero en una pantalla: quién pide, en qué estado está su
     cuenta, los dos botones que lo resuelven —mandar el enlace, desbloquear—
     y el cierre del hilo con su resultado. El documento lo manda a Cuentas
     para eso; las operaciones son las mismas, traídas hasta acá. */
  function encabezadoAcceso(h, u, repintar) {
    const quien = UI.usuario(h.participantes.find(function (x) { return x !== u.id; }));
    if (!quien) return null;
    const estado = UI.estadoCuenta(quien);
    const enlace = UI.ultimoEnlace(quien.id);

    return el("div", { clase: "aviso mt-3", estilo: "display:block" }, [
      el("div", { clase: "entre" }, [
        el("span", { clase: "etiqueta-campo", texto: "La cuenta de quien pide" }),
        UI.estado(estado)
      ]),
      datos([
        ["Código", el("code", { clase: "codigo", texto: quien.codigo })],
        ["Correo", quien.correo],
        ["Intentos fallidos", (quien.intentosFallidos || 0) + " de " + UI.INTENTOS_PARA_BLOQUEO +
          (UI.cuentaBloqueada(quien) ? " · se suelta sola en " + plural(UI.minutosDeBloqueo(quien), "minuto", "minutos") : "")],
        ["Último enlace", cuandoUltimoEnlace(quien) || "Nunca se le mandó uno"]
      ]),
      el("p", { clase: "mini mt-2", texto: "Verifica quién es. Va a " + quien.correo + "." }),
      el("div", { clase: "fila-apretada mt-3" }, [
        UI.cuentaBloqueada(quien)
          ? el("button", { clase: "btn btn-contorno btn-chico", type: "button",
              onclick: function () { confirmarDesbloqueo(quien, u, repintar); } },
              [UI.icono("fa-lock-open"), document.createTextNode(" Desbloquear la cuenta")])
          : null,
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { confirmarRestablecer(quien, u, repintar); } },
          [UI.icono("fa-paper-plane"), document.createTextNode(quien.clave ? " Mandar el enlace de acceso" : " Reenviar la activación")]),
        enlace && UI.enlaceVigente(enlace)
          ? el("span", { clase: "mini", texto: "Vigente hasta las " + UI.hh(enlace.expiraEn) + "." })
          : null
      ])
    ]);
  }

  function bandejaAcceso(caja, u, repintarTodo) {
    const hilos = C().hilosDeCanal("ALUMNO_SAE_ACCESO")
      .filter(function (h) { return h.participantes.indexOf(u.id) !== -1; });

    const paneles = dosPaneles(caja, u, {
      etiqueta: "Pedidos de acceso",
      vacioLista: "Sin pedidos de acceso",
      hayElegido: function () { return !!accesoElegido; },
      limpiar: function () { accesoElegido = null; },
      pintarPanel: function (panel, volver) {
        const h = accesoElegido ? C().hilo(accesoElegido) : null;
        if (!h) {
          UI.poner(panel, UI.vacio("Elige un pedido",
            "Aquí llegan los pedidos."));
          return;
        }
        if (UI.noLeidosEnHilo(h, u.id)) UI.marcarHiloVisto(h, u.id);
        UI.poner(panel, UI.vistaHilo(h, u, {
          alVolver: volver,
          puedeCerrar: true,
          encabezado: encabezadoAcceso(h, u, repintarTodo),
          alCambiar: function () { repintarTodo(); UI.avisar(); }
        }));
      },
      pintarLista: function (lista) {
        const abiertos = hilos.filter(function (h) { return h.estado === "ABIERTA"; });
        const cerrados = hilos.filter(function (h) { return h.estado !== "ABIERTA"; });
        [["Esperando respuesta", abiertos], ["Cerrados", cerrados]].forEach(function (par) {
          if (!par[1].length) return;
          lista.appendChild(el("div", { clase: "hilo-grupo", texto: par[0] + " · " + par[1].length }));
          par[1].forEach(function (h) {
            const quien = UI.usuario(h.participantes.find(function (x) { return x !== u.id; }));
            const estado = quien ? UI.estadoCuenta(quien) : null;
            const ultimo = h.mensajes[h.mensajes.length - 1];
            lista.appendChild(itemLista({
              activo: accesoElegido === h.id,
              cerrado: h.estado !== "ABIERTA",
              avatar: quien ? avatarDe(quien) : null,
              titulo: quien ? UI.nombre(quien.id) : "Alumno",
              sub: [document.createTextNode((quien ? quien.codigo + " · " : "")),
                estado ? UI.estado(estado) : null,
                h.estado !== "ABIERTA" ? UI.estado(h.resultado || "CERRADA") : null].filter(Boolean),
              resumen: ultimo ? ultimo.texto : "",
              noLeidos: UI.noLeidosEnHilo(h, u.id),
              cuando: UI.cuando(C().ultimoTs(h)),
              onclick: function () { accesoElegido = h.id; paneles.repintar(); }
            }));
          });
        });
      }
    });
    return paneles;
  }

  /* ---------- Bandeja 3 · Personal ----------
     Coordinación y administración, y nadie más: la lista sale de
     `canalesDe("SAE")`. */
  function personasDelPersonal(u) {
    const salida = [];
    C().canalesDe(u.rol).filter(function (x) { return x.nivel === "ABIERTO" && x.otroRol !== "ALUMNO"; })
      .forEach(function (canal) {
        D().usuarios.filter(function (p) {
          return p.rol === canal.otroRol && (p.activo || C().conversacionEntre(canal.codigo, u.id, p.id));
        }).forEach(function (p) {
          salida.push({ canal: canal, persona: p, hilo: C().conversacionEntre(canal.codigo, u.id, p.id) });
        });
      });
    return salida;
  }

  function bandejaPersonal(caja, u, repintarTodo) {
    const gente = personasDelPersonal(u);
    if (personalElegido && !gente.some(function (g) {
      return g.canal.codigo === personalElegido.canal && g.persona.id === personalElegido.otroId;
    })) { personalElegido = null; }

    const paneles = dosPaneles(caja, u, {
      etiqueta: "Conversaciones con el personal",
      vacioLista: "No hay cuentas activas del otro lado",
      hayElegido: function () { return !!personalElegido; },
      limpiar: function () { personalElegido = null; },
      pintarPanel: function (panel, volver) {
        if (!personalElegido) {
          UI.poner(panel, UI.vacio("Elige una conversación",
            "Chats con el personal."));
          return;
        }
        const otro = UI.usuario(personalElegido.otroId);
        const h = C().conversacionEntre(personalElegido.canal, u.id, otro.id);
        if (h) {
          if (UI.noLeidosEnHilo(h, u.id)) UI.marcarHiloVisto(h, u.id);
          UI.poner(panel, UI.vistaHilo(h, u, {
            titulo: UI.nombre(otro.id), alVolver: volver,
            soloLectura: otro.activo ? null : "La cuenta de " + UI.nombre(otro.id) + " está inactiva: la conversación queda de consulta.",
            alCambiar: function () { repintarTodo(); UI.avisar(); }
          }));
          return;
        }
        const texto = el("textarea", { id: "saePrimero", rows: "2", placeholder: "Escribe el primer mensaje" });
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
            UI.vacio("Todavía no hay conversación",
              "Escríbele para empezar.")
          ]),
          el("div", { clase: "conversacion-pie" }, [
            el("form", { clase: "pila crece", estilo: "gap:var(--e2)", novalidate: true, onsubmit: function (ev) {
              ev.preventDefault();
              const res = C().abrirConversacion(u, personalElegido.canal, otro.id, texto.value);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); return; }
              UI.marcarHiloVisto(res.hilo, u.id);
              repintarTodo();
              UI.avisar();
            } }, [
              el("label", { clase: "sr-solo", for: texto.id, texto: "Primer mensaje para " + UI.nombre(otro.id) }),
              texto, error,
              el("div", { clase: "entre" }, [el("span", {}),
                el("button", { clase: "btn btn-primario btn-chico", type: "submit" },
                  [UI.icono("fa-paper-plane"), document.createTextNode(" Enviar")])])
            ])
          ])
        ]));
      },
      pintarLista: function (lista) {
        let rolActual = null;
        gente.sort(function (a, b) {
          if (a.persona.rol !== b.persona.rol) return a.persona.rol.localeCompare(b.persona.rol);
          if (a.hilo && b.hilo) return C().ultimoTs(b.hilo).localeCompare(C().ultimoTs(a.hilo));
          if (a.hilo || b.hilo) return a.hilo ? -1 : 1;
          return UI.nombre(a.persona.id).localeCompare(UI.nombre(b.persona.id));
        }).forEach(function (g) {
          if (g.persona.rol !== rolActual) {
            rolActual = g.persona.rol;
            lista.appendChild(el("div", { clase: "hilo-grupo", texto: ROL_CORTO[rolActual] || rolActual }));
          }
          const h = g.hilo;
          const ultimo = h ? h.mensajes.slice().sort(function (a, b) {
            return String(a.ts).localeCompare(String(b.ts));
          }).pop() : null;
          const autor = !ultimo ? "" : ultimo.emisor === "SISTEMA" ? "Bot: " : ultimo.emisor === u.id ? "Tú: " : "";
          lista.appendChild(itemLista({
            activo: !!personalElegido && personalElegido.canal === g.canal.codigo && personalElegido.otroId === g.persona.id,
            avatar: avatarDe(g.persona),
            titulo: UI.nombre(g.persona.id),
            sub: (ROL_LARGO[g.persona.rol] || g.persona.rol) + (g.persona.activo ? "" : " · cuenta inactiva"),
            resumen: ultimo ? autor + ultimo.texto : "Sin mensajes todavía",
            noLeidos: h ? UI.noLeidosEnHilo(h, u.id) : 0,
            cuando: h ? UI.cuando(C().ultimoTs(h)) : null,
            onclick: function () {
              personalElegido = { canal: g.canal.codigo, otroId: g.persona.id };
              paneles.repintar();
            }
          }));
        });
      }
    });
    return paneles;
  }

  function pintarMensajeria(c, u, nav) {
    function repintar() { nav.ir("mensajeria"); }

    cabecera(c, "Mensajería");

    const sinNotificar = UI.reportesDano().filter(function (r) { return r.estado === "ENVIADO_SAE"; }).length;
    const accesoAbiertos = C().hilosDeCanal("ALUMNO_SAE_ACCESO")
      .filter(function (h) { return h.estado === "ABIERTA" && h.participantes.indexOf(u.id) !== -1; }).length;

    const SUBS = [
      { id: "cobros", texto: "Cobros por daños" + (sinNotificar ? " · " + sinNotificar : "") },
      { id: "acceso", texto: "Pedidos de acceso" + (accesoAbiertos ? " · " + accesoAbiertos : "") },
      { id: "personal", texto: "Personal" }
    ];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === bandeja ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === bandeja ? "true" : "false", texto: s.texto,
        onclick: function () { bandeja = s.id; repintar(); } });
    })));

    const nota = {
      cobros: "Cobros por daños al alumno.",
      acceso: "Verifica y manda el enlace.",
      personal: "Chats con el personal."
    }[bandeja];
    c.appendChild(el("p", { clase: "sutil mt-3 mb-3", texto: nota }));

    const caja = el("div", {});
    c.appendChild(caja);

    const paneles = ({ cobros: bandejaCobros, acceso: bandejaAcceso, personal: bandejaPersonal })[bandeja](caja, u, repintar);

    /* Llega algo de otra pestaña o del sistema: se repinta la bandeja, salvo
       que haya algo escrito sin enviar o imágenes elegidas, que no se pueden
       trasladar a la vista nueva. */
    mensajeriaViva = function () {
      if (!paneles.vista.isConnected) { mensajeriaViva = null; return; }
      const campo = paneles.panel.querySelector("textarea");
      if (campo && (campo.value.trim() || paneles.panel.querySelector(".adjuntos-previa .adjunto-miniatura"))) return;
      paneles.repintar();
    };
  }

  window.addEventListener("utplabs:avisos", function () { if (mensajeriaViva) mensajeriaViva(); });

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  const yo = UI.sesion("sae");

  /* La burbuja está en Inicio y en Cuentas, no en Mensajería: ahí ya está la
     vista completa, y dos ventanas de la misma conversación abiertas a la vez
     no se enterarían una de la otra mientras se escribe. En la burbuja el SAE
     ve sus tres canales, los mismos de las bandejas. */
  const burbuja = yo ? UI.burbujaChat(yo) : null;
  function conBurbuja(id, pintar) {
    return function (c, u, nav) {
      if (burbuja) burbuja.hidden = id === "mensajeria";
      if (id !== "mensajeria") mensajeriaViva = null;
      pintar(c, u, nav);
    };
  }

  const config = {
    portal: "sae",
    apartados: [
      { id: "inicio", nombre: "Inicio", icono: "fa-house", pintar: pintarInicio },
      { id: "cuentas", nombre: "Cuentas", icono: "fa-users-gear", pintar: pintarCuentas,
        contador: function () { return UI.cuentas({ estado: "BLOQUEADA" }).length; },
        contadorTexto: function (n) { return n === 1 ? "cuenta bloqueada" : "cuentas bloqueadas"; } },
      { id: "mensajeria", nombre: "Mensajería", icono: "fa-comments", pintar: pintarMensajeria,
        contador: function (u) { return UI.noLeidosDe(u.id); } },
      /* La caja vive en su propio archivo, `finanzas.js`: es una pantalla
         entera con sus gráficos y su exportación. */
      { id: "finanzas", nombre: "Finanzas / Caja", icono: "fa-cash-register",
        pintar: function (c, u, nav) { window.UTPLabsFinanzas.pintar(c, u, nav); } }
    ]
  };
  config.apartados.forEach(function (ap) { ap.pintar = conBurbuja(ap.id, ap.pintar); });
  UI.iniciarPortal(config);
  if (burbuja) document.body.appendChild(burbuja);

})();
