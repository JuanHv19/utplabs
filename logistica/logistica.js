/* logistica.labs.example.org · Inventario completo y movimientos
   Sin login: entra coordinación desde su portal o administración desde el
   suyo, por SSO. La pantalla es la misma para las dos; lo que cambia es de
   dónde se vino, y eso se ve en la cabecera y en quién firma cada
   movimiento.

   Bloque 10: Inventario (objetos y catálogo) y Movimientos. */

(function () {
  "use strict";

  const el = UI.el;
  const D = function () { return window.UTPLabsDatos; };

  const yo = UI.sesion("logistica");
  const ORIGEN = yo && yo.rol === "ADMIN"
    ? { portal: "admin", nombre: "Administración" }
    : { portal: "coordinador", nombre: "Coordinación" };

  const ROL_CORTO = { ENCARGADO: "encargado", COORDINADOR: "coordinación", ADMIN: "administración", SAE: "SAE", ALUMNO: "alumno" };

  function quien(id) {
    const p = UI.usuario(id);
    return p ? UI.nombre(id) + " · " + (ROL_CORTO[p.rol] || p.rol) : "—";
  }
  function fechaHora(f) { return UI.fecha(f) + ", " + UI.hh(f); }
  function tipoDe(p) {
    return p && p.tipoId ? D().tiposLaboratorio.find(function (t) { return t.id === p.tipoId; }) : null;
  }
  function lugarCorto(labId) {
    const lab = labId ? UI.laboratorio(labId) : null;
    return lab ? lab.aula : "Almacén de repuestos";
  }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function listaCodigos(codigos) {
    if (codigos.length <= 3) return codigos.length > 1 ? codigos.slice(0, -1).join(", ") + " y " + codigos[codigos.length - 1] : codigos[0];
    return codigos[0] + " a " + codigos[codigos.length - 1];
  }
  function aviso(icono, texto, clase) {
    return el("div", { clase: "aviso" + (clase ? " " + clase : "") }, [UI.icono(icono), el("span", { clase: "crece", texto: texto })]);
  }
  function metrica(n, texto) {
    return el("div", { clase: "metrica" }, [el("div", { clase: "cifra", texto: String(n) }), el("p", { clase: "metrica-pie", texto: texto })]);
  }
  /* El parrafo de introduccion se fue: describia la pantalla a quien ya
     sabe para que sirve. Los portales del personal no se explican solos,
     se usan todos los dias. */
  function cabeceraVista(c, titulo) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: titulo }));
  }

  /* =======================================================================
     Formularios de cambio
     -----------------------------------------------------------------------
     Todos siguen el mismo camino: un modal que valida, pide la contraseña
     y recién entonces llama a la operación de `ui.js`. Si la operación
     rechaza, el error sale en el mismo modal, con lo escrito intacto.
     ======================================================================= */
  function formularioCambio(op) {
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });
    const modal = UI.modal({
      antetitulo: op.antetitulo, titulo: op.titulo, bajada: op.bajada, ancho: op.ancho,
      cuerpo: [].concat(op.cuerpo, [error]),
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: op.boton, clase: op.clase || "btn-primario", onclick: function () {
            error.hidden = true;
            const datos = op.validar();
            if (typeof datos === "string") {
              error.hidden = false; error.textContent = datos; error.focus();
              return false;
            }
            const conf = op.confirmar(datos);
            UI.confirmarClave({ usuario: yo, titulo: conf.titulo, detalle: conf.detalle, boton: op.boton }, function () {
              const res = op.aplicar(datos);
              if (!res.ok) { error.hidden = false; error.textContent = UI.textoError(res); error.focus(); return; }
              modal.cerrar();
              UI.tostada(op.exito(res, datos), "ok");
              if (op.alTerminar) op.alTerminar(res);
            });
            return false;
          } }
      ]
    });
    return modal;
  }

  function radio(nombre, valor, texto, marcado) {
    const r = el("input", { type: "radio", name: nombre, value: valor, checked: !!marcado });
    return { input: r, label: el("label", { clase: "radio" }, [r, document.createTextNode(" " + texto)]) };
  }
  function grupo(leyenda, opciones, ayuda) {
    return el("fieldset", { clase: "campo" }, [el("legend", { clase: "etiqueta-campo", texto: leyenda }),
      el("div", { clase: "opciones-fila" }, opciones.map(function (o) { return o.label; })),
      ayuda ? el("span", { clase: "campo-ayuda", texto: ayuda }) : null]);
  }
  function marcado(opciones) {
    const o = opciones.find(function (x) { return x.input.checked; });
    return o ? o.input.value : null;
  }
  function selectMotivo(id) {
    return el("select", { id: id }, [el("option", { value: "", texto: "Elige un motivo" })]
      .concat(D().motivos.BAJA.map(function (m) { return el("option", { value: m, texto: m }); })));
  }
  function enteroEntre(texto, min, max) {
    const t = String(texto || "").trim();
    return /^\d+$/.test(t) && Number(t) >= min && Number(t) <= max ? Number(t) : null;
  }

  /* ---------- Ingreso ---------- */
  function formularioIngreso(u, op) {
    op = op || {};
    const productos = D().productos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre); });
    function opciones(lista) {
      return lista.map(function (p) {
        return el("option", { value: String(p.id), selected: p.id === op.productoId,
          texto: p.nombre + " · " + p.sku + (p.venta ? " · " + (p.stock || 0) + " en stock" : "") });
      });
    }
    const selProducto = el("select", { id: "igProducto" }, [el("option", { value: "", texto: "Elige el producto" }),
      el("optgroup", { label: "Materiales de laboratorio · un código por unidad" }, opciones(productos.filter(function (p) { return !p.venta; }))),
      el("optgroup", { label: "Productos de venta · por stock" }, opciones(productos.filter(function (p) { return p.venta; })))]);
    const cantidad = el("input", { type: "text", id: "igCantidad", inputmode: "numeric", autocomplete: "off", placeholder: "Ingresa la cantidad" });
    const compra = radio("igOrigen", "COMPRA", "Compra, donación o retorno.", !op.pedidoId);
    const llegada = radio("igOrigen", "PEDIDO", "Llegada de un pedido.", !!op.pedidoId);
    const grupoOrigen = grupo("Origen", [compra, llegada]);
    const selPedido = el("select", { id: "igPedido" });
    const campoPedido = UI.campo(selPedido, { etiqueta: "Pedido", ayuda: "Cierra el pedido pendiente." });
    const comentario = el("textarea", { id: "igComentario", rows: "2", placeholder: "Indica de dónde viene" });
    const campoComentario = UI.campo(comentario, { etiqueta: "Detalle", ayuda: " " });
    const previa = el("div", { clase: "aviso", "aria-live": "polite", hidden: true });

    function refrescar() {
      const p = UI.producto(selProducto.value);
      const pendientes = p ? UI.pedidosPendientes().filter(function (x) { return x.productoId === p.id; }) : [];
      grupoOrigen.hidden = !pendientes.length;
      if (!pendientes.length) compra.input.checked = true;
      const esPedido = llegada.input.checked;
      campoPedido.hidden = !esPedido;
      const elegido = selPedido.value;
      UI.poner(selPedido, pendientes.map(function (x) {
        return el("option", { value: String(x.id), selected: String(x.id) === elegido || x.id === op.pedidoId,
          texto: "Pedido del " + UI.fecha(x.realizadoEn) + " · " + plural(x.cantidad, "unidad", "unidades") + " · " + UI.nombre(x.realizadoPor) });
      }));
      if (esPedido && !cantidad.value.trim()) {
        const ped = pendientes.find(function (x) { return String(x.id) === selPedido.value; });
        if (ped) cantidad.value = String(ped.cantidad);
      }
      campoComentario.querySelector(".campo-ayuda").textContent = esPedido
        ? "Opcional. Ejemplo: llegaron 18 de 20; el resto, la otra semana."
        : "Obligatorio. Ejemplo: compra de inicio de ciclo, orden 2026-114.";

      const n = enteroEntre(cantidad.value, 1, 50);
      UI.vaciar(previa);
      previa.hidden = !p || !n;
      if (!p || !n) return;
      previa.appendChild(UI.icono(p.venta ? "fa-cart-flatbed" : "fa-tags"));
      previa.appendChild(el("span", { clase: "crece", texto: p.venta
        ? "El stock de " + p.nombre + " pasa de " + (p.stock || 0) + " a " + ((p.stock || 0) + n) + "."
        : "Se " + (n === 1 ? "crea 1 material" : "crean " + n + " materiales") + " en el almacén de repuestos: " +
          listaCodigos(UI.siguientesCodigos(n)) + (n === 1 ? ". Es la etiqueta que se le pega." : ". Es la etiqueta que se le pega a cada uno.") }));
    }
    selProducto.addEventListener("change", refrescar);
    selPedido.addEventListener("change", function () { cantidad.value = ""; refrescar(); });
    [compra, llegada].forEach(function (o) { o.input.addEventListener("change", refrescar); });
    cantidad.addEventListener("input", refrescar);

    formularioCambio({
      antetitulo: "Ingreso", titulo: "Registrar un ingreso",
      bajada: "Todo entra al almacén.",
      cuerpo: [UI.campo(selProducto, { etiqueta: "Producto", ayuda: "Si no está, agrégalo antes." }),
        UI.campo(cantidad, { etiqueta: "Cantidad", ayuda: "Entre 1 y 50. Ejemplo: 3." }),
        grupoOrigen, campoPedido, campoComentario, previa],
      boton: "Registrar el ingreso",
      validar: function () {
        const p = UI.producto(selProducto.value);
        if (!p) return "Elige el producto que ingresa.";
        const n = enteroEntre(cantidad.value, 1, 50);
        if (!n) return "La cantidad tiene que ser un número entero entre 1 y 50.";
        const esPedido = llegada.input.checked && !grupoOrigen.hidden;
        if (esPedido && !selPedido.value) return "Elige el pedido que llegó.";
        if (!esPedido && !comentario.value.trim()) return "Indica de dónde viene el ingreso: una compra, una donación o una devolución.";
        return { p: p, n: n, pedidoId: esPedido ? Number(selPedido.value) : null };
      },
      confirmar: function (d) {
        return { titulo: "Registrar el ingreso", detalle: "Entran " + d.n + " × " + d.p.nombre + " al almacén de " + (d.p.venta ? "venta" : "repuestos") +
          (d.pedidoId ? ", por el pedido al Almacén UTP." : ".") };
      },
      aplicar: function (d) {
        return UI.registrarIngreso({ productoId: d.p.id, cantidad: d.n, pedidoId: d.pedidoId, comentario: comentario.value }, u);
      },
      exito: function (res, d) {
        return d.p.venta
          ? "Ingreso registrado: " + d.p.nombre + " tiene ahora " + res.producto.stock + " en stock."
          : (res.materiales.length === 1 ? "Ingresó " : "Ingresaron ") + listaCodigos(res.materiales.map(function (m) { return m.codigo; })) +
            " al almacén de repuestos.";
      },
      alTerminar: op.alTerminar
    });
    refrescar();
  }

  /* ---------- Asignar, mover o devolver ---------- */
  function formularioAsignar(m, u, alTerminar) {
    const p = UI.producto(m.productoId), tipo = tipoDe(p);
    const labs = D().laboratorios.slice().sort(function (a, b) { return a.aula.localeCompare(b.aula); });
    function opcion(l) {
      return el("option", { value: String(l.id), texto: l.aula + " · " + l.nombre +
        (l.estado !== "DISPONIBLE" ? " · " + UI.ESTADOS[l.estado].texto.toLowerCase() : "") +
        (l.id === m.laboratorioId ? " · donde está ahora" : "") });
    }
    /* Un material roto no va a un aula: solo se ofrece devolverlo. */
    const roto = m.estado === "ROTO";
    const mismos = roto ? [] : labs.filter(function (l) { return tipo && l.tipoId === tipo.id; });
    const otros = roto ? [] : labs.filter(function (l) { return mismos.indexOf(l) === -1; });
    const destino = el("select", { id: "asDestino" }, [el("option", { value: "", texto: "Elige a dónde va" })]
      .concat(m.laboratorioId ? [el("option", { value: "almacen", texto: "Almacén de repuestos" })] : [])
      .concat(mismos.length ? [el("optgroup", { label: "Aulas de " + tipo.nombre }, mismos.map(opcion))] : [])
      .concat(otros.length ? [el("optgroup", { label: mismos.length ? "Otras aulas" : "Aulas" }, otros.map(opcion))] : []));
    const entrega = radio("asEntrega", "SI", "Se entrega en cada reserva", m.laboratorioId ? m.reservado : true);
    const queda = radio("asEntrega", "NO", "Queda en el aula", m.laboratorioId ? !m.reservado : false);
    const grupoEntrega = grupo("En las reservas", [entrega, queda],
      "Lo que se entrega lo controla el encargado material por material; lo que queda, lo revisa como visible o no visible.");
    const nota = el("p", { clase: "campo-ayuda", "aria-live": "polite" });
    const comentario = el("textarea", { id: "asComentario", rows: "2", placeholder: "Escribe un comentario" });

    function refrescar() {
      const lab = destino.value && destino.value !== "almacen" ? UI.laboratorio(Number(destino.value)) : null;
      grupoEntrega.hidden = !lab;
      nota.textContent = lab && tipo && lab.tipoId !== tipo.id
        ? lab.aula + " es de " + D().tiposLaboratorio.find(function (t) { return t.id === lab.tipoId; }).nombre + " y el producto es de " + tipo.nombre + ". Se puede; revisa que sea lo que quieres."
        : "";
    }
    destino.addEventListener("change", refrescar);

    const lugar = m.laboratorioId ? "Hoy está en " + UI.laboratorio(m.laboratorioId).aula + "." : "Hoy está en el almacén de repuestos.";
    formularioCambio({
      antetitulo: m.codigo + " · " + p.nombre,
      titulo: m.laboratorioId ? "Mover o devolver al almacén" : "Asignar a un aula",
      bajada: lugar,
      cuerpo: [UI.campo(destino, { etiqueta: "Destino", ayuda: roto ? "Está roto: solo puede volver al almacén. Si lo repararon, primero cambia su estado."
          : tipo ? "Primero, las aulas de " + tipo.nombre + "." : " " }), nota, grupoEntrega,
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Opcional." })],
      boton: m.laboratorioId ? "Mover" : "Asignar",
      validar: function () {
        if (!destino.value) return "Elige a dónde va.";
        return { labId: destino.value === "almacen" ? null : Number(destino.value), reservado: entrega.input.checked };
      },
      confirmar: function (d) {
        return { titulo: (d.labId ? "Asignar " : "Devolver ") + m.codigo,
          detalle: m.codigo + " (" + p.nombre + ") va " + (d.labId ? "a " + UI.laboratorio(d.labId).aula : "al almacén de repuestos") + "." };
      },
      aplicar: function (d) { return UI.asignarMaterial(m.id, { laboratorioId: d.labId, reservado: d.reservado, comentario: comentario.value }, u); },
      exito: function (res, d) { return m.codigo + (d.labId ? " quedó en " + UI.laboratorio(d.labId).aula : " volvió al almacén de repuestos") + "."; },
      alTerminar: alTerminar
    });
    refrescar();
  }

  /* ---------- Estado ---------- */
  const GRAVEDAD = { BUEN_ESTADO: 0, GASTADO: 1, ROTO: 2 };

  function formularioEstado(m, u, alTerminar) {
    const p = UI.producto(m.productoId);
    const enAula = m.laboratorioId !== null;
    const estados = ["BUEN_ESTADO", "GASTADO", "ROTO"].map(function (e) { return radio("esEstado", e, UI.ESTADOS[e].texto, m.estado === e); });
    const aLaVista = radio("esVisible", "SI", "A la vista", m.visible !== false);
    const noVisible = radio("esVisible", "NO", "No visible", m.visible === false);
    const comentario = el("textarea", { id: "esComentario", rows: "2", placeholder: "Explica el cambio" });
    const nota = el("div", { clase: "aviso", "aria-live": "polite", hidden: true });

    function refrescar() {
      const estado = marcado(estados);
      const empeora = GRAVEDAD[estado] > GRAVEDAD[m.estado] || (enAula && m.visible !== false && noVisible.input.checked);
      UI.vaciar(nota);
      nota.hidden = !(empeora && enAula);
      if (nota.hidden) return;
      nota.appendChild(UI.icono("fa-bell"));
      nota.appendChild(el("span", { clase: "crece", texto: u.rol === "ADMIN"
        ? "Coordinación recibe el aviso en su chat con administración, con tu comentario."
        : "Va a aparecer en tu buzón para decidir si fue desgaste o un daño que se reporta al SAE." }));
    }
    estados.concat([aLaVista, noVisible]).forEach(function (o) { o.input.addEventListener("change", refrescar); });

    formularioCambio({
      antetitulo: m.codigo + " · " + p.nombre, titulo: "Cambiar el estado",
      bajada: "Cada cambio lleva motivo.",
      cuerpo: [grupo("Estado", estados),
        enAula ? grupo("En el aula", [aLaVista, noVisible], "No visible es que no está donde debería: puede estar mal guardado o haberse perdido.") : null,
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Obligatorio." }),
        nota].filter(Boolean),
      boton: "Guardar el estado",
      validar: function () {
        const estado = marcado(estados);
        const visible = enAula ? aLaVista.input.checked : true;
        if (estado === m.estado && visible === (m.visible !== false)) return "No cambiaste nada.";
        if (!comentario.value.trim()) return "Escribe el comentario: es obligatorio.";
        return { estado: estado, visible: visible };
      },
      confirmar: function (d) {
        return { titulo: "Cambiar el estado de " + m.codigo, detalle: m.codigo + " queda " + UI.ESTADOS[d.estado].texto.toLowerCase() +
          (enAula ? (d.visible ? ", a la vista" : ", no visible") : "") + "." };
      },
      aplicar: function (d) { return UI.cambiarEstadoMaterial(m.id, { estado: d.estado, visible: d.visible, comentario: comentario.value }, u); },
      exito: function (res) {
        return "Estado de " + m.codigo + " guardado." + (res.avisado ? " Coordinación recibió el aviso." : "");
      },
      alTerminar: alTerminar
    });
  }

  /* ---------- Bajas ---------- */
  function formularioBaja(m, u, alTerminar) {
    const p = UI.producto(m.productoId);
    const motivo = selectMotivo("bjMotivo");
    const comentario = el("textarea", { id: "bjComentario", rows: "2", placeholder: "Explica por qué se da de baja" });
    const rep = UI.reporteDeMaterial(m.id);
    formularioCambio({
      antetitulo: m.codigo + " · " + p.nombre, titulo: "Dar de baja", clase: "btn-peligro",
      bajada: "No se puede deshacer.",
      cuerpo: [UI.campo(motivo, { etiqueta: "Motivo" }),
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Obligatorio." }),
        rep ? aviso("fa-file-invoice-dollar", "Su cobro sigue (N.º " + rep.id + ").") : null].filter(Boolean),
      boton: "Dar de baja",
      validar: function () {
        if (!motivo.value) return "Elige el motivo de la baja.";
        if (!comentario.value.trim()) return "Escribe el comentario: es obligatorio.";
        return {};
      },
      confirmar: function () { return { titulo: "Dar de baja " + m.codigo, detalle: m.codigo + " (" + p.nombre + ") sale del inventario por: " + motivo.value.toLowerCase() + "." }; },
      aplicar: function () { return UI.darDeBajaMaterial(m.id, { motivo: motivo.value, comentario: comentario.value }, u); },
      exito: function () { return m.codigo + " quedó de baja."; },
      alTerminar: alTerminar
    });
  }

  function formularioBajaStock(p, u, alTerminar) {
    const cantidad = el("input", { type: "text", id: "bsCantidad", inputmode: "numeric", autocomplete: "off", placeholder: "Ingresa la cantidad" });
    const motivo = selectMotivo("bsMotivo");
    const comentario = el("textarea", { id: "bsComentario", rows: "2", placeholder: "Explica por qué se dan de baja" });
    const nota = el("p", { clase: "campo-ayuda", "aria-live": "polite" });
    const comprometidas = UI.comprometidasDe(p.id);
    cantidad.addEventListener("input", function () {
      const n = enteroEntre(cantidad.value, 1, p.stock || 0);
      nota.textContent = n && (p.stock - n) < comprometidas
        ? "Quedarían " + (p.stock - n) + " y hay " + comprometidas + " pagadas en boletas sin retirar: pide reposición al Almacén UTP."
        : "";
    });
    formularioCambio({
      antetitulo: p.nombre + " · " + p.sku, titulo: "Dar de baja unidades", clase: "btn-peligro",
      bajada: "Baja el stock con registro.",
      cuerpo: [UI.campo(cantidad, { etiqueta: "Cantidad", ayuda: "Hay " + (p.stock || 0) + " en stock. Ejemplo: 2." }), nota,
        UI.campo(motivo, { etiqueta: "Motivo" }),
        UI.campo(comentario, { etiqueta: "Comentario", ayuda: "Obligatorio." })],
      boton: "Dar de baja",
      validar: function () {
        const n = enteroEntre(cantidad.value, 1, 100000);
        if (!n) return "La cantidad tiene que ser un número entero mayor que cero.";
        if (n > (p.stock || 0)) return UI.textoError({ error: "SIN_STOCK", mensaje: "Hay " + (p.stock || 0) + " en stock: no se pueden dar de baja " + n + "." });
        if (!motivo.value) return "Elige el motivo de la baja.";
        if (!comentario.value.trim()) return "Escribe el comentario: es obligatorio.";
        return { n: n };
      },
      confirmar: function (d) { return { titulo: "Dar de baja " + d.n + " × " + p.nombre, detalle: "El stock pasa de " + p.stock + " a " + (p.stock - d.n) + "." }; },
      aplicar: function (d) { return UI.darDeBajaStock(p.id, { cantidad: d.n, motivo: motivo.value, comentario: comentario.value }, u); },
      exito: function (res, d) { return plural(d.n, "unidad dada", "unidades dadas") + " de baja. Quedan " + res.producto.stock + " en stock."; },
      alTerminar: alTerminar
    });
  }

  /* ---------- Pedido al Almacén UTP ---------- */
  function formularioPedido(u, productoId, alTerminar) {
    const selProducto = el("select", { id: "pdProducto" }, [el("option", { value: "", texto: "Elige el producto" })]
      .concat(D().productos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre); }).map(function (p) {
        return el("option", { value: String(p.id), selected: p.id === productoId, texto: p.nombre + " · " + p.sku });
      })));
    const cantidad = el("input", { type: "text", id: "pdCantidad", inputmode: "numeric", autocomplete: "off", placeholder: "Ingresa la cantidad" });
    const comentario = el("textarea", { id: "pdComentario", rows: "2", placeholder: "Explica para qué se necesita" });
    formularioCambio({
      antetitulo: "Almacén UTP", titulo: "Pedir al Almacén UTP",
      bajada: "El almacén no usa UTPLabs.",
      cuerpo: [UI.campo(selProducto, { etiqueta: "Producto" }),
        UI.campo(cantidad, { etiqueta: "Cantidad", ayuda: "Entre 1 y 100. Ejemplo: 20." }),
        UI.campo(comentario, { etiqueta: "Para qué", ayuda: "Opcional." })],
      boton: "Registrar el pedido",
      validar: function () {
        if (!selProducto.value) return "Elige el producto que se pide.";
        const n = enteroEntre(cantidad.value, 1, 100);
        if (!n) return "La cantidad tiene que ser un número entero entre 1 y 100.";
        return { p: UI.producto(selProducto.value), n: n };
      },
      confirmar: function (d) { return { titulo: "Registrar el pedido", detalle: "Se le piden " + d.n + " × " + d.p.nombre + " al Almacén UTP." }; },
      aplicar: function (d) { return UI.pedirAlAlmacenUtp({ productoId: d.p.id, cantidad: d.n, comentario: comentario.value }, u); },
      exito: function (res, d) { return "Pedido de " + d.n + " × " + d.p.nombre + " registrado. Confírmalo con el Almacén UTP."; },
      alTerminar: alTerminar
    });
  }

  /* ---------- Producto del catálogo: nuevo o edición ---------- */
  const EJEMPLO_SKU = { QUI: "QUI-PIP-20", FIS: "FIS-RES-01", MED: "MED-TER-01", CIR: "CIR-SOL-01",
    COM: "COM-MON-01", RED: "RED-SWI-01", VEN: "VEN-GOR-01" };

  function formularioProducto(u, p, alTerminar) {
    const nuevo = !p;
    const esMaterial = radio("prClase", "MATERIAL", "Material de laboratorio", true);
    const esVenta = radio("prClase", "VENTA", "Producto de venta", false);
    const selTipo = el("select", { id: "prTipo" }, [el("option", { value: "", texto: "Elige el tipo de laboratorio" })]
      .concat(D().tiposLaboratorio.map(function (t) { return el("option", { value: String(t.id), texto: t.nombre }); })));
    const campoTipo = UI.campo(selTipo, { etiqueta: "Tipo de laboratorio", ayuda: "Define sección y prefijo." });
    const sku = el("input", { type: "text", id: "prSku", autocomplete: "off", placeholder: "Ingresa el SKU" });
    const campoSku = UI.campo(sku, { etiqueta: "SKU", ayuda: " " });
    const nombre = el("input", { type: "text", id: "prNombre", autocomplete: "off", placeholder: "Ingresa el nombre del producto", value: p ? p.nombre : "" });
    const valor = el("input", { type: "text", id: "prValor", inputmode: "decimal", autocomplete: "off", placeholder: "Ingresa el valor",
      value: p ? (p.venta ? p.precio : p.reposicion).toFixed(2) : "" });
    const campoValor = UI.campo(valor, { etiqueta: " ", ayuda: " " });

    function refrescar() {
      const venta = p ? p.venta : esVenta.input.checked;
      campoTipo.hidden = !nuevo || venta;
      const tipo = D().tiposLaboratorio.find(function (t) { return String(t.id) === selTipo.value; });
      const prefijo = venta ? "VEN" : tipo ? tipo.codigo : null;
      campoSku.querySelector(".campo-ayuda").textContent = prefijo
        ? "Ejemplo: " + EJEMPLO_SKU[prefijo] + ". Empieza con " + prefijo + "-, " + (venta ? "el de los productos de venta." : "el código de " + tipo.nombre + ".")
        : "Ejemplo: QUI-PIP-20. El prefijo sale del tipo de laboratorio.";
      campoValor.querySelector("label").textContent = venta ? "Precio de venta (S/)" : "Valor de reposición (S/)";
      campoValor.querySelector(".campo-ayuda").textContent = venta
        ? "Es lo que paga el alumno al comprarlo con su reserva. Ejemplo: 15.00."
        : "Es lo que se le cobra al alumno si lo rompe. Ejemplo: 48.00.";
    }
    [esMaterial, esVenta].forEach(function (o) { o.input.addEventListener("change", refrescar); });
    selTipo.addEventListener("change", refrescar);

    const cuerpo = nuevo
      ? [grupo("Clase", [esMaterial, esVenta], "Los materiales llevan un código por unidad; los de venta se cuentan por stock."),
         campoTipo, campoSku,
         UI.campo(nombre, { etiqueta: "Nombre", ayuda: "Ejemplo: Pipeta 10 ml." }), campoValor,
         aviso("fa-circle-info", "Nace sin unidades.")]
      : [el("dl", { clase: "ficha-datos mb-4" }, [
          el("dt", { texto: "SKU" }), el("dd", {}, [el("code", { clase: "codigo", texto: p.sku })]),
          el("dt", { texto: "Clase" }), el("dd", { texto: p.venta ? "Producto de venta" : "Material de laboratorio" }),
          el("dt", { texto: "Sección" }), el("dd", { texto: p.seccion })]),
         UI.campo(nombre, { etiqueta: "Nombre", ayuda: "Ejemplo: Pipeta 10 ml." }), campoValor,
         aviso("fa-circle-info", p.venta
           ? "No cambia boletas pagadas."
           : "No toca reportes enviados.")];

    formularioCambio({
      antetitulo: "Catálogo", titulo: nuevo ? "Agregar un producto" : "Editar " + p.nombre,
      bajada: nuevo ? null : "El SKU, la clase y la sección no cambian: ya hay unidades, aulas y boletas que dependen de ellos.",
      cuerpo: cuerpo,
      boton: nuevo ? "Agregar al catálogo" : "Guardar los cambios",
      validar: function () {
        const venta = p ? p.venta : esVenta.input.checked;
        if (nuevo && !venta && !selTipo.value) return "Elige el tipo de laboratorio del producto.";
        if (nuevo && !sku.value.trim()) return "Ingresa el SKU.";
        if (!nombre.value.trim()) return "Ingresa el nombre del producto.";
        const v = UI.aSoles(valor.value);
        if (isNaN(v) || v <= 0) return (venta ? "El precio de venta" : "El valor de reposición") + " tiene que ser un monto mayor que cero, como 48.00.";
        if (p && nombre.value.trim() === p.nombre && v === (p.venta ? p.precio : p.reposicion)) return "No cambiaste nada.";
        return { venta: venta, v: v };
      },
      confirmar: function (d) {
        return nuevo
          ? { titulo: "Agregar al catálogo", detalle: nombre.value.trim() + " entra al catálogo con " + (d.venta ? "precio de venta " : "valor de reposición ") + UI.soles(d.v) + "." }
          : { titulo: "Editar " + p.sku, detalle: "Se guarda " + nombre.value.trim() + " con " + (d.venta ? "precio de venta " : "valor de reposición ") + UI.soles(d.v) + "." };
      },
      aplicar: function (d) {
        return UI.guardarEnCatalogo({ id: p ? p.id : null, sku: sku.value, nombre: nombre.value, tipoId: selTipo.value, venta: d.venta, valor: valor.value }, u);
      },
      exito: function (res) {
        return res.nuevo ? res.producto.nombre + " está en el catálogo. Registra su ingreso para tener unidades." : res.producto.nombre + " quedó guardado.";
      },
      alTerminar: alTerminar
    });
    refrescar();
  }

  /* =======================================================================
     La ficha de un objeto
     -----------------------------------------------------------------------
     Se abre desde la tabla en el panel que sube desde abajo: los datos, el
     valor explicado, lo que está pendiente sobre él y su historial. Las
     acciones van en el pie y abren su formulario encima.
     ======================================================================= */
  function datos(pares) {
    return el("dl", { clase: "ficha-datos" }, pares.filter(Boolean).reduce(function (a, par) {
      a.push(el("dt", { texto: par[0] }));
      a.push(el("dd", {}, [].concat(par[1])));
      return a;
    }, []));
  }

  function historial(lista, vacio) {
    return el("section", { clase: "pila", estilo: "gap:var(--e2)" }, [
      el("h4", { texto: "Historial · " + lista.length }),
      lista.length
        ? el("ul", { clase: "lista-filas" }, lista.map(function (mv) {
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("span", { clase: "fila-apretada" }, [
                  el("span", { clase: "etiqueta etiqueta-contorno", texto: UI.TIPOS_MOVIMIENTO[mv.tipo] || mv.tipo }),
                  el("span", { clase: "sutil", texto: lugarDe(mv) })
                ]),
                detalleDe(mv) !== "—" ? el("div", { clase: "mini mt-1", texto: detalleDe(mv) }) : null
              ]),
              el("span", { clase: "mini derecha", texto: fechaHora(mv.realizadoEn) + " · " + quien(mv.realizadoPor) })
            ]);
          }))
        : el("p", { clase: "sutil", texto: vacio })
    ]);
  }

  function abrirFicha(fila, u, repintar) {
    let hoja = null;
    function tras() { if (hoja) hoja.cerrar(); repintar(); }
    const m = fila.m, p = fila.p;

    if (m) {
      const lab = m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
      const tipo = tipoDe(p);
      const rep = UI.reporteDeMaterial(m.id);
      const enCurso = lab ? UI.reservaEnCurso(lab.id) : null;
      const deBaja = m.estado === "DE_BAJA";
      const cuerpo = [
        datos([
          ["Código", el("code", { clase: "codigo", texto: m.codigo })],
          ["Producto", p.nombre + " · " + p.sku],
          ["Sección", p.seccion + (tipo ? " · laboratorios de " + tipo.nombre : "")],
          ["Ubicación", deBaja ? "Fuera del inventario" : lab ? lab.aula + " · " + lab.nombre : "Almacén de repuestos"],
          ["Estado", [UI.estado(m.estado), lab && m.visible === false ? UI.estado("NO_VISIBLE") : null]],
          lab ? ["En las reservas", m.reservado ? "Se entrega al grupo" : "Queda en el aula sin entregarse"] : null,
          ["Valor de reposición", [el("strong", { clase: "fuerte mono", texto: UI.soles(p.reposicion) }),
            el("div", { clase: "mini", texto: "Se cobra si se rompe." })]]
        ]),
        rep ? aviso("fa-file-invoice-dollar", "Reporte N.º " + rep.id + ": " + UI.ESTADOS[rep.estado].texto.toLowerCase() + ".") : null,
        deBaja && m.baja ? aviso("fa-box-archive", "Dado de baja el " + UI.fechaLarga(m.baja.en) + " por " + quien(m.baja.por) + ": " +
          m.baja.motivo.toLowerCase() + (m.baja.laboratorioId ? ". Estaba en " + UI.laboratorio(m.baja.laboratorioId).aula : "") +
          ". «" + m.baja.comentario + "»") : null,
        !deBaja && m.ultimoCambio ? aviso("fa-pen", "Último cambio " + UI.cuando(m.ultimoCambio.en) + ". «" + m.ultimoCambio.comentario + "»") : null,
        enCurso ? aviso("fa-clock", lab.aula + " tiene " + enCurso.codigo + " en curso hasta las " + UI.hh(enCurso.fin) +
          ": hasta entonces no se puede sacar del aula ni dar de baja.", "aviso-espera") : null,
        historial(UI.movimientos().filter(function (mv) { return mv.materialId === m.id || mv.materialReemplazadoId === m.id; }),
          "Sin movimientos registrados: estaba en el inventario antes de UTPLabs.")
      ].filter(Boolean);

      const pie = deBaja
        ? [el("span", { clase: "mini", texto: "Dado de baja." }),
           el("button", { clase: "btn btn-linea", type: "button", texto: "Cerrar", onclick: function () { hoja.cerrar(); } })]
        : [el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Dar de baja",
             onclick: function () { formularioBaja(m, u, tras); } }),
           el("div", { clase: "fila-apretada" }, [
             el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Cambiar el estado",
               onclick: function () { formularioEstado(m, u, tras); } }),
             /* Roto y en el almacén no tiene a dónde ir hasta que lo reparen. */
             !lab && m.estado === "ROTO" ? null : el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: lab ? "Mover o devolver" : "Asignar a un aula",
               onclick: function () { formularioAsignar(m, u, tras); } })
           ])];

      hoja = UI.hoja({ antetitulo: "Material de laboratorio", titulo: m.codigo + " · " + p.nombre, cuerpo: cuerpo, pie: pie });
      return;
    }

    /* Producto de venta */
    const comprometidas = UI.comprometidasDe(p.id);
    const pendientes = UI.pedidosPendientes().filter(function (x) { return x.productoId === p.id; });
    const cuerpo = [
      datos([
        ["SKU", el("code", { clase: "codigo", texto: p.sku })],
        ["Ubicación", "Almacén de venta"],
        ["Stock", [p.stock > 0 ? UI.estado("DISPONIBLE", "En stock") : UI.estado("FALTANTE", "Sin stock"),
          el("div", { clase: "mini", texto: plural(p.stock || 0, "unidad", "unidades") })]],
        ["Comprometidas", comprometidas ? plural(comprometidas, "unidad pagada", "unidades pagadas") + " en boletas sin retirar" : "Ninguna boleta sin retirar"],
        ["Precio de venta", [el("strong", { clase: "fuerte mono", texto: UI.soles(p.precio) }),
          el("div", { clase: "mini", texto: "Lo que paga el alumno." })]]
      ]),
      (p.stock || 0) < comprometidas ? aviso("fa-triangle-exclamation", "Faltan " + (comprometidas - (p.stock || 0)) + " para las boletas.", "aviso-alto") : null,
      pendientes.map(function (x) {
        return aviso("fa-truck", "Pedidas: " + plural(x.cantidad, "unidad", "unidades") + ".", "aviso-espera");
      }),
      historial(UI.movimientos().filter(function (mv) { return mv.productoId === p.id && !mv.materialId; }),
        "Sin movimientos registrados todavía.")
    ].reduce(function (a, x) { return a.concat(x); }, []).filter(Boolean);

    hoja = UI.hoja({
      antetitulo: "Producto de venta", titulo: p.nombre, cuerpo: cuerpo,
      pie: [
        el("div", { clase: "fila-apretada" }, [
          (p.stock || 0) > 0 ? el("button", { clase: "btn btn-peligro btn-chico", type: "button", texto: "Dar de baja unidades",
            onclick: function () { formularioBajaStock(p, u, tras); } }) : null,
          el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Editar el precio",
            onclick: function () { formularioProducto(u, p, tras); } })
        ]),
        el("div", { clase: "fila-apretada" }, [
          el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Pedir al Almacén UTP",
            onclick: function () { formularioPedido(u, p.id, tras); } }),
          el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Registrar ingreso",
            onclick: function () { formularioIngreso(u, { productoId: p.id, alTerminar: tras }); } })
        ])
      ]
    });
  }

  /* =======================================================================
     Inventario
     ======================================================================= */
  let subInventario = "objetos";
  const filtroObjetos = { q: "", lugar: "", seccion: "", estado: "", clase: "" };
  const filtroCatalogo = { q: "", seccion: "", clase: "" };

  function secciones() {
    return D().productos.map(function (p) { return p.seccion; })
      .filter(function (s, i, a) { return a.indexOf(s) === i; }).sort();
  }

  function filasInventario() {
    const filas = D().materiales.map(function (m) {
      const baja = m.estado === "DE_BAJA";
      const labId = baja ? (m.baja ? m.baja.laboratorioId : null) : m.laboratorioId;
      return { m: m, p: UI.producto(m.productoId), estado: m.estado, lugar: labId ? "lab:" + labId : "repuestos",
        orden: baja ? "3" : labId ? "0" + UI.laboratorio(labId).aula : "1" };
    });
    D().productos.filter(function (p) { return p.venta; }).forEach(function (p) {
      filas.push({ m: null, p: p, estado: (p.stock || 0) > 0 ? "CON_STOCK" : "SIN_STOCK", lugar: "venta", orden: "2" });
    });
    return filas.sort(function (a, b) {
      return a.orden.localeCompare(b.orden) || a.p.nombre.localeCompare(b.p.nombre) ||
        String(a.m ? a.m.codigo : "").localeCompare(String(b.m ? b.m.codigo : ""));
    });
  }

  function pasaFiltro(f) {
    const F = filtroObjetos;
    if (F.clase === "venta" && f.m) return false;
    if (F.clase === "material" && !f.m) return false;
    if (F.seccion && f.p.seccion !== F.seccion) return false;
    if (F.lugar && f.lugar !== F.lugar) return false;
    if (!F.estado) { if (f.estado === "DE_BAJA") return false; }
    else if (F.estado === "NO_VISIBLE") { if (!f.m || f.m.visible !== false || f.estado === "DE_BAJA") return false; }
    else if (F.estado !== f.estado) return false;
    if (F.q) {
      const texto = UI.normalizar(f.p.nombre + " " + f.p.sku + " " + (f.m ? f.m.codigo : ""));
      if (texto.indexOf(UI.normalizar(F.q.trim())) === -1) return false;
    }
    return true;
  }

  function pintarInventario(c, u, nav) {
    function repintar() { nav.ir("inventario"); }
    cabeceraVista(c, "Inventario");

    const mats = D().materiales.filter(function (m) { return m.estado !== "DE_BAJA"; });
    c.appendChild(el("div", { clase: "metricas mb-4" }, [
      metrica(mats.filter(function (m) { return m.laboratorioId !== null; }).length, "materiales en aulas"),
      metrica(mats.filter(function (m) { return m.laboratorioId === null; }).length, "en el almacén de repuestos"),
      metrica(mats.filter(function (m) { return m.estado !== "BUEN_ESTADO" || m.visible === false; }).length, "gastados, rotos u ocultos"),
      metrica(D().productos.filter(function (p) { return p.venta && !(p.stock > 0); }).length, "ventas sin stock")
    ]));
    c.appendChild(aviso("fa-tag", "Valor: reposición o precio.", "mb-4"));

    const SUBS = [{ id: "objetos", texto: "Objetos" }, { id: "catalogo", texto: "Catálogo" }];
    c.appendChild(el("div", { clase: "sub-pestanas", role: "tablist" }, SUBS.map(function (s) {
      return el("button", { clase: "sub-pestana" + (s.id === subInventario ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": s.id === subInventario ? "true" : "false",
        onclick: function () { subInventario = s.id; repintar(); }, texto: s.texto });
    })));
    const caja = el("div", { clase: "mt-4" });
    c.appendChild(caja);
    (subInventario === "objetos" ? objetos : catalogo)(caja, u, repintar);
  }

  /* ---------- Objetos ---------- */
  function objetos(caja, u, repintar) {
    const busca = el("input", { type: "search", id: "obBusca", placeholder: "Busca por nombre o código", value: filtroObjetos.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: bureta o MAT-0102." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);

    const labs = D().laboratorios.slice().sort(function (a, b) { return a.aula.localeCompare(b.aula); });
    const selLugar = el("select", { id: "obLugar" }, [el("option", { value: "", texto: "Todos" }),
      el("optgroup", { label: "Aulas" }, labs.map(function (l) { return el("option", { value: "lab:" + l.id, texto: l.aula + " · " + l.nombre }); })),
      el("optgroup", { label: "Almacenes" }, [el("option", { value: "repuestos", texto: "Almacén de repuestos" }), el("option", { value: "venta", texto: "Almacén de venta" })])]);
    const selSeccion = el("select", { id: "obSeccion" }, [el("option", { value: "", texto: "Todas" })]
      .concat(secciones().map(function (s) { return el("option", { value: s, texto: s }); })));
    const selEstado = el("select", { id: "obEstado" }, [["", "Todos, sin los de baja"], ["BUEN_ESTADO", "Buen estado"], ["GASTADO", "Gastado"],
      ["ROTO", "Roto"], ["NO_VISIBLE", "No visible"], ["SIN_STOCK", "Venta sin stock"], ["DE_BAJA", "De baja"]].map(function (o) {
      return el("option", { value: o[0], texto: o[1] });
    }));
    const selClase = el("select", { id: "obClase" }, [["", "Todos"], ["material", "Materiales de laboratorio"], ["venta", "Productos de venta"]].map(function (o) {
      return el("option", { value: o[0], texto: o[1] });
    }));
    selLugar.value = filtroObjetos.lugar; selSeccion.value = filtroObjetos.seccion;
    selEstado.value = filtroObjetos.estado; selClase.value = filtroObjetos.clase;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros", onclick: function () {
      Object.keys(filtroObjetos).forEach(function (k) { filtroObjetos[k] = ""; });
      busca.value = ""; selLugar.value = ""; selSeccion.value = ""; selEstado.value = ""; selClase.value = "";
      pintar(); busca.focus();
    } });
    const resultados = el("div", {});

    UI.poner(caja, [
      el("div", { clase: "entre mb-3" }, [
        el("h3", { texto: "Objetos" }),
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { formularioIngreso(u, { alTerminar: repintar }); } }, [UI.icono("fa-plus"), document.createTextNode(" Registrar ingreso")])
      ]),
      el("div", { clase: "filtros" }, [campoBusca,
        UI.campo(selLugar, { etiqueta: "Laboratorio o almacén" }), UI.campo(selSeccion, { etiqueta: "Sección" }),
        UI.campo(selEstado, { etiqueta: "Estado" }), UI.campo(selClase, { etiqueta: "De venta" })]),
      el("div", { clase: "entre mb-3" }, [conteo, limpiar]),
      resultados
    ]);

    function pintar() {
      filtroObjetos.q = busca.value; filtroObjetos.lugar = selLugar.value; filtroObjetos.seccion = selSeccion.value;
      filtroObjetos.estado = selEstado.value; filtroObjetos.clase = selClase.value;
      const todas = filasInventario();
      const filas = todas.filter(pasaFiltro);
      const filtrando = Object.keys(filtroObjetos).some(function (k) { return filtroObjetos[k]; });
      const deBaja = todas.filter(function (f) { return f.estado === "DE_BAJA"; }).length;
      conteo.textContent = plural(filas.length, "objeto", "objetos") +
        (filtrando ? " con estos filtros" : "") +
        (!filtroObjetos.estado && deBaja ? " (sin bajas)." : ".");
      limpiar.hidden = !filtrando;

      if (!filas.length) {
        UI.poner(resultados, UI.vacio("Nada coincide", "Prueba otra palabra.",
          el("button", { clase: "btn btn-contorno", type: "button", texto: "Limpiar los filtros", onclick: limpiar.onclick || function () { limpiar.click(); } })));
        return;
      }
      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Inventario, " + plural(filas.length, "objeto", "objetos") + ". El nombre abre la ficha." }),
        el("thead", {}, [el("tr", {}, ["Objeto", "Sección", "Ubicación", "Estado", "Valor"].map(function (t) {
          return el("th", { scope: "col", clase: t === "Valor" ? "derecha" : null, texto: t });
        }))]),
        el("tbody", {}, filas.map(function (f) {
          const m = f.m, p = f.p;
          const lab = m && m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Objeto" }, [el("div", {}, [
              el("button", { clase: "enlace fuerte", type: "button", texto: p.nombre, "aria-label": "Abrir la ficha de " + p.nombre + " " + (m ? m.codigo : p.sku),
                onclick: function () { abrirFicha(f, u, repintar); } }),
              el("div", {}, [el("code", { clase: "codigo", texto: m ? m.codigo : p.sku })])
            ])]),
            el("td", { "data-etiqueta": "Sección" }, [el("span", { clase: "etiqueta etiqueta-contorno", texto: p.seccion })]),
            el("td", { "data-etiqueta": "Ubicación" }, [el("div", {}, !m
              ? [el("span", { texto: "Almacén de venta" })]
              : m.estado === "DE_BAJA"
                ? [el("span", { texto: "Fuera del inventario" }), m.baja && m.baja.laboratorioId ? el("div", { clase: "mini", texto: "Estaba en " + UI.laboratorio(m.baja.laboratorioId).aula }) : null]
                : lab
                  ? [el("span", { texto: lab.aula }), el("div", { clase: "mini", texto: m.reservado ? "Se entrega en las reservas" : "Queda en el aula" })]
                  : [el("span", { texto: "Almacén de repuestos" })])]),
            el("td", { "data-etiqueta": "Estado" }, [el("div", { clase: "fila-apretada" }, m
              ? [UI.estado(m.estado), lab && m.visible === false ? UI.estado("NO_VISIBLE") : null]
              : [(p.stock || 0) > 0 ? UI.estado("DISPONIBLE", p.stock + " en stock") : UI.estado("FALTANTE", "Sin stock")])]),
            el("td", { "data-etiqueta": "Valor", clase: "derecha" }, [el("div", {}, [
              el("span", { clase: "mono nowrap", texto: UI.soles(m ? p.reposicion : p.precio) }),
              el("div", { clase: "mini", texto: m ? "reposición" : "precio de venta" })
            ])])
          ]);
        }))
      ])]));
    }

    busca.addEventListener("input", pintar);
    [selLugar, selSeccion, selEstado, selClase].forEach(function (s) { s.addEventListener("change", pintar); });
    pintar();
  }

  /* ---------- Catálogo ---------- */
  function catalogo(caja, u, repintar) {
    const busca = el("input", { type: "search", id: "caBusca", placeholder: "Busca por nombre o SKU", value: filtroCatalogo.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: QUI-PIP-10." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    const selSeccion = el("select", { id: "caSeccion" }, [el("option", { value: "", texto: "Todas" })]
      .concat(secciones().map(function (s) { return el("option", { value: s, texto: s }); })));
    const selClase = el("select", { id: "caClase" }, [["", "Todos"], ["material", "Materiales de laboratorio"], ["venta", "Productos de venta"]].map(function (o) {
      return el("option", { value: o[0], texto: o[1] });
    }));
    selSeccion.value = filtroCatalogo.seccion; selClase.value = filtroCatalogo.clase;
    const conteo = el("p", { clase: "sutil mb-3", role: "status" });
    const resultados = el("div", {});

    UI.poner(caja, [
      el("div", { clase: "entre mb-3" }, [
        el("div", {}, [el("h3", { texto: "Catálogo" }),
          el("p", { clase: "sutil mt-1", texto: "Qué se tiene y cuánto vale." })]),
        el("button", { clase: "btn btn-primario btn-chico", type: "button",
          onclick: function () { formularioProducto(u, null, repintar); } }, [UI.icono("fa-plus"), document.createTextNode(" Agregar un producto")])
      ]),
      el("div", { clase: "filtros" }, [campoBusca, UI.campo(selSeccion, { etiqueta: "Sección" }), UI.campo(selClase, { etiqueta: "De venta" })]),
      conteo,
      resultados
    ]);

    function existencias(p) {
      if (p.venta) {
        const comp = UI.comprometidasDe(p.id);
        return [el("span", { texto: (p.stock || 0) + " en stock" }), comp ? el("div", { clase: "mini", texto: comp + " en boletas sin retirar" }) : null];
      }
      const mats = D().materiales.filter(function (m) { return m.productoId === p.id; });
      const enAulas = mats.filter(function (m) { return m.laboratorioId !== null; }).length;
      const enAlmacen = mats.filter(function (m) { return m.laboratorioId === null && m.estado !== "DE_BAJA"; }).length;
      const bajas = mats.filter(function (m) { return m.estado === "DE_BAJA"; }).length;
      return [el("span", { texto: enAulas + " en aulas · " + enAlmacen + " en almacén" }), bajas ? el("div", { clase: "mini", texto: plural(bajas, "de baja", "de baja") }) : null];
    }

    function pintar() {
      filtroCatalogo.q = busca.value; filtroCatalogo.seccion = selSeccion.value; filtroCatalogo.clase = selClase.value;
      const q = UI.normalizar(busca.value.trim());
      const lista = D().productos.filter(function (p) {
        return (!selSeccion.value || p.seccion === selSeccion.value) &&
          (!selClase.value || (selClase.value === "venta") === !!p.venta) &&
          (!q || UI.normalizar(p.nombre + " " + p.sku).indexOf(q) !== -1);
      }).sort(function (a, b) { return a.seccion.localeCompare(b.seccion) || a.nombre.localeCompare(b.nombre); });
      conteo.textContent = plural(lista.length, "producto", "productos") + ".";
      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Nada coincide", "Prueba otra palabra."));
        return;
      }
      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Catálogo, " + plural(lista.length, "producto", "productos") }),
        el("thead", {}, [el("tr", {}, ["Producto", "Sección", "Valor", "Existencias", "Acciones"].map(function (t) {
          return el("th", { scope: "col", texto: t });
        }))]),
        el("tbody", {}, lista.map(function (p) {
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Producto" }, [el("div", {}, [el("strong", { clase: "fuerte", texto: p.nombre }),
              el("div", {}, [el("code", { clase: "codigo", texto: p.sku })])])]),
            el("td", { "data-etiqueta": "Sección" }, [el("div", {}, [el("span", { clase: "etiqueta etiqueta-contorno", texto: p.seccion }),
              el("div", { clase: "mini mt-1", texto: p.venta ? "Producto de venta" : "Material de laboratorio" })])]),
            el("td", { "data-etiqueta": "Valor" }, [el("div", {}, [el("span", { clase: "mono nowrap", texto: UI.soles(p.venta ? p.precio : p.reposicion) }),
              el("div", { clase: "mini", texto: p.venta ? "precio de venta" : "reposición" })])]),
            el("td", { "data-etiqueta": "Existencias" }, [el("div", {}, existencias(p))]),
            el("td", { "data-etiqueta": "Acciones" }, [el("div", { clase: "fila-apretada" }, [
              el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Editar", "aria-label": "Editar " + p.nombre,
                onclick: function () { formularioProducto(u, p, repintar); } }),
              el("button", { clase: "btn btn-contorno btn-chico", type: "button", texto: "Ingreso", "aria-label": "Registrar ingreso de " + p.nombre,
                onclick: function () { formularioIngreso(u, { productoId: p.id, alTerminar: repintar }); } })
            ])])
          ]);
        }))
      ])]));
    }

    busca.addEventListener("input", pintar);
    [selSeccion, selClase].forEach(function (s) { s.addEventListener("change", pintar); });
    pintar();
  }

  /* =======================================================================
     Movimientos
     ======================================================================= */
  const filtroMovimientos = { tipo: "", lugar: "", desde: "", hasta: "", q: "" };

  function lugarDe(mv) {
    const p = UI.producto(mv.productoId);
    switch (mv.tipo) {
      case "ASIGNACION": return lugarCorto(mv.laboratorioOrigenId) + " → " + lugarCorto(mv.laboratorioId);
      case "BAJA": return !mv.materialId ? "Almacén de venta" : mv.laboratorioId ? "Sale de " + lugarCorto(mv.laboratorioId) : "Sale del almacén de repuestos";
      case "RETIRO_VENTA": return "Almacén de venta → " + lugarCorto(mv.laboratorioId);
      case "REEMPLAZO": return lugarCorto(mv.laboratorioId);
      case "PEDIDO_UTP": return "Almacén UTP";
      default: return p && p.venta ? "Almacén de venta" : "Almacén de repuestos";
    }
  }

  function detalleDe(mv) {
    const partes = [];
    if (mv.tipo === "REEMPLAZO") {
      const nuevo = UI.material(mv.materialId), viejo = UI.material(mv.materialReemplazadoId), r = UI.reserva(mv.reservaId);
      partes.push("Entra " + (nuevo ? nuevo.codigo : "—") + " por " + (viejo ? viejo.codigo : "—") + (r ? " durante " + r.codigo : ""));
    }
    if (mv.tipo === "RETIRO_VENTA") {
      const compra = D().compras.find(function (x) { return x.id === mv.compraId; }), r = UI.reserva(mv.reservaId);
      partes.push("Boleta " + (compra ? compra.boleta : "—") + (r ? " de " + r.codigo : ""));
    }
    if (mv.tipo === "REPOSICION_UTP" && mv.pedidoId) {
      const ped = UI.movimientos().find(function (x) { return x.id === mv.pedidoId; });
      if (ped) partes.push("Pedido del " + UI.fecha(ped.realizadoEn) + " por " + ped.cantidad + (ped.cantidad === 1 ? " unidad" : " unidades"));
    }
    if (mv.tipo === "BAJA" && mv.motivo) partes.push(mv.motivo);
    if (mv.comentario) partes.push("«" + mv.comentario + "»");
    return partes.length ? partes.join(". ") : "—";
  }

  function pasaFiltroMovimiento(mv) {
    const F = filtroMovimientos;
    if (F.tipo && mv.tipo !== F.tipo) return false;
    if (F.lugar === "almacen") {
      const tocaAlmacen = mv.laboratorioId === null || mv.laboratorioId === undefined ||
        (mv.tipo === "ASIGNACION" && mv.laboratorioOrigenId === null) || mv.tipo === "RETIRO_VENTA";
      if (!tocaAlmacen) return false;
    } else if (F.lugar) {
      const id = Number(F.lugar);
      if (mv.laboratorioId !== id && mv.laboratorioOrigenId !== id) return false;
    }
    const t = new Date(mv.realizadoEn).getTime();
    if (F.desde && t < new Date(F.desde + "T00:00:00").getTime()) return false;
    if (F.hasta && t > new Date(F.hasta + "T23:59:59.999").getTime()) return false;
    if (F.q) {
      const p = UI.producto(mv.productoId), m = mv.materialId ? UI.material(mv.materialId) : null;
      const texto = UI.normalizar([p ? p.nombre : "", p ? p.sku : "", m ? m.codigo : "", UI.nombre(mv.realizadoPor), detalleDe(mv)].join(" "));
      if (texto.indexOf(UI.normalizar(F.q.trim())) === -1) return false;
    }
    return true;
  }

  function pintarMovimientos(c, u, nav) {
    function repintar() { nav.ir("movimientos"); }
    cabeceraVista(c, "Movimientos");

    /* ---- Pedidos sin llegar ---- */
    const pendientes = UI.pedidosPendientes();
    c.appendChild(el("section", { clase: "bloque" }, [
      el("div", { clase: "entre mb-3" }, [
        el("h3", { texto: "Pedidos al Almacén UTP sin llegar · " + pendientes.length }),
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () { formularioPedido(u, null, repintar); } },
          [UI.icono("fa-plus"), document.createTextNode(" Nuevo pedido")])
      ]),
      pendientes.length
        ? el("ul", { clase: "lista-filas" }, pendientes.map(function (ped) {
            const p = UI.producto(ped.productoId);
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: ped.cantidad + " × " + (p ? p.nombre : "—") }),
                el("div", { clase: "mini", texto: "Pedido " + UI.cuando(ped.realizadoEn) + " por " + quien(ped.realizadoPor) }),
                ped.comentario ? el("div", { clase: "sutil mt-1", texto: "«" + ped.comentario + "»" }) : null
              ]),
              el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Registrar la llegada",
                onclick: function () { formularioIngreso(u, { productoId: ped.productoId, pedidoId: ped.id, alTerminar: repintar }); } })
            ]);
          }))
        : el("p", { clase: "sutil", texto: "No hay pedidos esperando." })
    ]));

    /* ---- Historial ---- */
    const selTipo = el("select", { id: "mvTipo" }, [el("option", { value: "", texto: "Todos" })]
      .concat(Object.keys(UI.TIPOS_MOVIMIENTO).map(function (k) { return el("option", { value: k, texto: UI.TIPOS_MOVIMIENTO[k] }); })));
    const selLugar = el("select", { id: "mvLugar" }, [el("option", { value: "", texto: "Todos" }), el("option", { value: "almacen", texto: "Almacenes" }),
      el("optgroup", { label: "Aulas" }, D().laboratorios.slice().sort(function (a, b) { return a.aula.localeCompare(b.aula); }).map(function (l) {
        return el("option", { value: String(l.id), texto: l.aula + " · " + l.nombre });
      }))]);
    const desde = el("input", { type: "date", id: "mvDesde", value: filtroMovimientos.desde });
    const hasta = el("input", { type: "date", id: "mvHasta", value: filtroMovimientos.hasta });
    const busca = el("input", { type: "search", id: "mvBusca", placeholder: "Busca por código, producto o persona", value: filtroMovimientos.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: MAT-0113 o Persona 21." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    selTipo.value = filtroMovimientos.tipo; selLugar.value = filtroMovimientos.lugar;

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });
    const errorFechas = el("p", { clase: "campo-error mb-3", hidden: true, role: "alert" });
    const resultados = el("div", {});

    c.appendChild(el("section", {}, [
      el("h3", { clase: "mb-3", texto: "Historial" }),
      el("div", { clase: "filtros" }, [
        UI.campo(selTipo, { etiqueta: "Tipo" }), UI.campo(selLugar, { etiqueta: "Laboratorio o almacén" }),
        UI.campo(desde, { etiqueta: "Desde", ayuda: "Ejemplo: 01/09/2026." }), UI.campo(hasta, { etiqueta: "Hasta", ayuda: "Ejemplo: 16/09/2026." }),
        campoBusca
      ]),
      errorFechas,
      el("div", { clase: "entre mb-3" }, [conteo, limpiar]),
      resultados
    ]));

    limpiar.addEventListener("click", function () {
      Object.keys(filtroMovimientos).forEach(function (k) { filtroMovimientos[k] = ""; });
      selTipo.value = ""; selLugar.value = ""; desde.value = ""; hasta.value = ""; busca.value = "";
      pintar(); selTipo.focus();
    });

    function pintar() {
      filtroMovimientos.tipo = selTipo.value; filtroMovimientos.lugar = selLugar.value;
      filtroMovimientos.desde = desde.value; filtroMovimientos.hasta = hasta.value; filtroMovimientos.q = busca.value;
      const filtrando = Object.keys(filtroMovimientos).some(function (k) { return filtroMovimientos[k]; });
      limpiar.hidden = !filtrando;

      const fechasMal = desde.value && hasta.value && desde.value > hasta.value;
      errorFechas.hidden = !fechasMal;
      [desde, hasta].forEach(function (x) { x.closest(".campo").classList.toggle("con-error", !!fechasMal); });
      if (fechasMal) {
        errorFechas.textContent = "La fecha Desde tiene que ser anterior o igual a la fecha Hasta.";
        conteo.textContent = "";
        UI.vaciar(resultados);
        return;
      }

      const todos = UI.movimientos();
      const lista = todos.filter(pasaFiltroMovimiento);
      conteo.textContent = plural(lista.length, "movimiento", "movimientos") + (filtrando ? " de " + todos.length : "") + ".";
      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Nada coincide", "Prueba otras fechas."));
        return;
      }
      UI.poner(resultados, el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Historial de movimientos, del más reciente al más antiguo" }),
        el("thead", {}, [el("tr", {}, ["Cuándo", "Tipo", "Objeto", "Cantidad", "Lugar", "Detalle", "Quién"].map(function (t) {
          return el("th", { scope: "col", texto: t });
        }))]),
        el("tbody", {}, lista.map(function (mv) {
          const p = UI.producto(mv.productoId), m = mv.materialId ? UI.material(mv.materialId) : null;
          return el("tr", {}, [
            el("td", { "data-etiqueta": "Cuándo", clase: "nowrap", texto: fechaHora(mv.realizadoEn) }),
            el("td", { "data-etiqueta": "Tipo" }, [el("span", { clase: "etiqueta etiqueta-contorno", texto: UI.TIPOS_MOVIMIENTO[mv.tipo] || mv.tipo })]),
            el("td", { "data-etiqueta": "Objeto" }, [el("div", {}, [el("span", { texto: p ? p.nombre : "—" }),
              m ? el("div", {}, [el("code", { clase: "codigo", texto: m.codigo })]) : null])]),
            el("td", { "data-etiqueta": "Cantidad", clase: "mono", texto: String(mv.cantidad || 1) }),
            el("td", { "data-etiqueta": "Lugar", texto: lugarDe(mv) }),
            el("td", { "data-etiqueta": "Detalle", clase: "mini", texto: detalleDe(mv) }),
            el("td", { "data-etiqueta": "Quién", texto: quien(mv.realizadoPor) })
          ]);
        }))
      ])]));
    }

    [selTipo, selLugar, desde, hasta].forEach(function (x) { x.addEventListener("change", pintar); });
    busca.addEventListener("input", pintar);
    pintar();
  }

  /* =======================================================================
     Armazón del portal
     ======================================================================= */
  UI.iniciarPortal({
    portal: "logistica",
    acciones: yo ? [
      el("a", { clase: "btn btn-linea btn-chico", href: "../" + ORIGEN.portal + "/index.html", title: "Volver a " + ORIGEN.nombre },
        [UI.icono("fa-arrow-left"), el("span", { clase: "accion-texto", texto: " " + ORIGEN.nombre })])
    ] : [],
    apartados: [
      { id: "inventario", nombre: "Inventario", icono: "fa-boxes-stacked", pintar: pintarInventario },
      { id: "movimientos", nombre: "Movimientos", icono: "fa-right-left", pintar: pintarMovimientos,
        contador: function () { return UI.pedidosPendientes().length; },
        contadorTexto: function (n) { return n === 1 ? "pedido sin llegar" : "pedidos sin llegar"; } }
    ]
  });
})();
