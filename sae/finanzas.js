/* sae.labs.example.org · Finanzas / Caja del SAE
   La plata que entra y sale por el laboratorio: ventas de materiales, pagos
   por daños y reparaciones, otros servicios, devoluciones y gastos.

   Esta pantalla no calcula nada por su cuenta. Las filas salen de
   `UI.movimientosCaja()`, las cifras de `UI.resumenCaja()` y los cambios
   de `UI.registrarAbonoCaja()`, `UI.registrarEgresoCaja()` y
   `UI.corregirMovimientoCaja()`, que validan como validaría el servidor.
   Lo que se hace acá es mostrarlo: el período, los filtros, los gráficos,
   las tablas, el detalle de cada transacción y la exportación.

   Cinco vistas, en sub-pestañas, como la mensajería:
     tablero      las cifras del período y los cinco gráficos.
     movimientos  la historia completa, con filtros y búsqueda.
     ventas       qué se vendió, cuánto y qué falta retirar.
     danos        los cobros por daño y los de otros servicios, con su saldo.
     reportes     el resumen del período para exportar a Excel o a PDF.

   Los gráficos se dibujan en SVG sin librerías y siguen tres reglas: un
   color por lo que significa (ingreso, egreso, o el estado de un cobro),
   nunca dos escalas en el mismo gráfico, y cada uno con su tabla de datos
   debajo, porque el valor no puede quedar escondido en un tooltip. */

(function () {
  "use strict";

  const el = UI.el;

  /* ---------- Estado de la pantalla ----------
     Vive mientras la pestaña esté abierta, como la bandeja elegida en
     mensajería: volver a Finanzas deja todo como estaba. */
  const VISTAS = [
    { id: "tablero", texto: "Dashboard" },
    { id: "movimientos", texto: "Movimientos" },
    { id: "ventas", texto: "Ventas" },
    { id: "danos", texto: "Daños y reparaciones" },
    { id: "reportes", texto: "Reportes" }
  ];
  const PERIODOS = [
    { id: "hoy", texto: "Hoy" },
    { id: "semana", texto: "Esta semana" },
    { id: "mes", texto: "Este mes" },
    { id: "anio", texto: "Este año" },
    { id: "rango", texto: "Rango" }
  ];
  const st = {
    vista: "tablero", periodo: "mes", desde: "", hasta: "",
    tipo: "", estado: "", metodo: "", sentido: "", q: "", limite: 50,
    estadoCobro: "", qCobro: ""
  };
  let refrescar = null;

  /* ---------- Formato ---------- */
  function dinero(n) {
    return "S/ " + Number(n || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  /* Para los ejes: sin decimales y compacto desde mil. */
  function dineroCorto(n) {
    return n >= 1000 ? "S/ " + (n / 1000).toLocaleString("es-PE", { maximumFractionDigits: 1 }) + " mil" : "S/ " + Math.round(n);
  }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function inicioDelDia(x) { const f = new Date(x); f.setHours(0, 0, 0, 0); return f; }
  function masDias(x, n) { const f = new Date(x); f.setDate(f.getDate() + n); return f; }
  function aInput(x) {
    const f = new Date(x);
    return f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0") + "-" + String(f.getDate()).padStart(2, "0");
  }
  function deInput(t) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t || ""));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function fechaCorta(x) { const f = new Date(x); return f.getDate() + " " + UI.MESES[f.getMonth()] + " " + f.getFullYear(); }
  function persona(id) {
    const p = id ? UI.usuario(id) : null;
    return p ? { nombre: UI.nombre(p.id), codigo: p.codigo } : null;
  }
  function responsable(m) {
    if (m.registradoPor) return UI.nombre(m.registradoPor);
    if (m.tipo === "VENTA" || (m.tipo === "DEVOLUCION" && m.origen.clase === "COMPRA")) return "Portal de pagos (automático)";
    return "Sistema";
  }
  function textoItems(m) {
    if (!m.items || !m.items.length) return "—";
    const primero = m.items[0].nombre + (m.items[0].codigo ? " (" + m.items[0].codigo + ")" : "");
    return m.items.length > 1 ? primero + " y " + plural(m.items.length - 1, "más", "más") : primero;
  }
  function montoConSigno(m) {
    if (m.sentido === "EGRESO") return "−" + dinero(m.monto);
    return dinero(m.monto);
  }
  function laboratorioDe(m) {
    const lab = m.laboratorioId ? UI.laboratorio(m.laboratorioId) : null;
    return lab ? lab.aula + " · " + lab.nombre : "—";
  }

  /* ---------- El período ----------
     [desde, hasta) siempre, con hasta exclusivo: «este mes» va del 1 a las
     00:00 hasta el 1 del mes siguiente. */
  function rangoActual() {
    const hoy = inicioDelDia(new Date());
    if (st.periodo === "hoy") return { desde: hoy, hasta: masDias(hoy, 1), texto: "hoy, " + fechaCorta(hoy) };
    if (st.periodo === "semana") {
      const lunes = UI.lunesDe(hoy);
      return { desde: lunes, hasta: masDias(lunes, 7), texto: "semana del " + fechaCorta(lunes) };
    }
    if (st.periodo === "anio") {
      return { desde: new Date(hoy.getFullYear(), 0, 1), hasta: new Date(hoy.getFullYear() + 1, 0, 1), texto: "año " + hoy.getFullYear() };
    }
    if (st.periodo === "rango") {
      const a = deInput(st.desde) || masDias(hoy, -29);
      const b = deInput(st.hasta) || hoy;
      const desde = a <= b ? a : b, hasta = a <= b ? b : a;
      return { desde: desde, hasta: masDias(hasta, 1), texto: "del " + fechaCorta(desde) + " al " + fechaCorta(hasta) };
    }
    const mes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    return { desde: mes, hasta: new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1),
      texto: UI.MESES[hoy.getMonth()] + " " + hoy.getFullYear() };
  }

  /* Los cortes del eje de tiempo: por hora si es un día, por mes si pasa de
     dos meses, y por día en lo demás. El último corte no pasa de hoy. */
  function cortes(rango) {
    const dias = Math.round((rango.hasta - rango.desde) / 86400000);
    const fin = Math.min(rango.hasta.getTime(), masDias(inicioDelDia(new Date()), 1).getTime());
    const lista = [];
    if (dias <= 1) {
      for (let h = 7; h <= 22; h++) {
        const a = new Date(rango.desde); a.setHours(h, 0, 0, 0);
        const b = new Date(a); b.setHours(h + 1);
        lista.push({ desde: a, hasta: b, etiqueta: String(h).padStart(2, "0") + ":00", largo: "de " + h + ":00 a " + (h + 1) + ":00" });
      }
      return { lista: lista, unidad: "hora" };
    }
    if (dias > 62) {
      let a = new Date(rango.desde.getFullYear(), rango.desde.getMonth(), 1);
      while (a.getTime() < fin) {
        const b = new Date(a.getFullYear(), a.getMonth() + 1, 1);
        lista.push({ desde: a, hasta: b, etiqueta: UI.MESES[a.getMonth()], largo: UI.MESES[a.getMonth()] + " " + a.getFullYear() });
        a = b;
      }
      return { lista: lista, unidad: "mes" };
    }
    let a = new Date(rango.desde);
    while (a.getTime() < fin) {
      const b = masDias(a, 1);
      lista.push({ desde: a, hasta: b, etiqueta: String(a.getDate()), largo: UI.DIAS_CORTOS[a.getDay()] + " " + a.getDate() + " " + UI.MESES[a.getMonth()] });
      a = b;
    }
    return { lista: lista, unidad: "día" };
  }

  /* =======================================================================
     Gráficos en SVG
     -----------------------------------------------------------------------
     Columnas, barras horizontales y una barra apilada. Marcas finas (24 px
     como máximo), el extremo de dato redondeado y la base recta, 2 px de
     separación entre piezas que se tocan, cuadrícula de un trazo y el texto
     siempre en tinta, nunca del color de la serie. Se redibujan al cambiar
     el ancho. El tooltip repite lo que ya está en la tabla de datos.
     ======================================================================= */
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, hijos) {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]); });
    (hijos || []).forEach(function (h) { if (h) n.appendChild(h); });
    return n;
  }
  function texto(x, y, t, attrs) {
    const n = svg("text", Object.assign({ x: x, y: y }, attrs || {}));
    n.textContent = t;
    return n;
  }
  /* Columna con las dos esquinas de arriba redondeadas y la base recta. */
  function columna(x, y, w, h, r) {
    r = Math.min(r, h, w / 2);
    return "M" + x + "," + (y + h) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y +
      "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + h) + "Z";
  }
  /* Barra horizontal: base recta a la izquierda, punta redondeada. */
  function barra(x, y, w, h, r, redondear) {
    if (!redondear) return "M" + x + "," + y + "H" + (x + w) + "V" + (y + h) + "H" + x + "Z";
    r = Math.min(r, w, h / 2);
    return "M" + x + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) +
      "V" + (y + h - r) + "Q" + (x + w) + "," + (y + h) + " " + (x + w - r) + "," + (y + h) + "H" + x + "Z";
  }
  function escalaLimpia(max) {
    if (max <= 0) return { tope: 10, paso: 5 };
    const crudo = max / 4;
    const p = Math.pow(10, Math.floor(Math.log10(crudo)));
    const paso = [1, 2, 2.5, 5, 10].map(function (k) { return k * p; }).find(function (s) { return s >= crudo; });
    return { tope: Math.ceil(max / paso) * paso, paso: paso };
  }

  /* Contenedor de un gráfico: el lienzo, el tooltip y el redibujo al cambiar
     de ancho. `dibujar(ancho)` devuelve el SVG. */
  function lienzo(alto, dibujar, etiqueta) {
    const caja = el("div", { clase: "grafico", role: "img", "aria-label": etiqueta });
    const tip = el("div", { clase: "grafico-tip", hidden: true, role: "presentation" });
    let ancho = 0;
    function pintar() {
      const w = Math.floor(caja.clientWidth);
      if (!w || w === ancho) return;
      ancho = w;
      UI.vaciar(caja);
      caja.appendChild(dibujar(w, alto, mostrar, ocultar));
      caja.appendChild(tip);
    }
    function mostrar(x, y, lineas) {
      UI.vaciar(tip);
      lineas.forEach(function (l, i) {
        tip.appendChild(el("div", { clase: i === 0 ? "grafico-tip-titulo" : "grafico-tip-fila" }, [
          l.color ? el("span", { clase: "grafico-tip-clave", estilo: "background:" + l.color }) : null,
          l.valor ? el("strong", { texto: l.valor }) : null,
          el("span", { texto: (l.valor ? " " : "") + l.texto })
        ]));
      });
      tip.hidden = false;
      const izq = Math.max(4, Math.min(x + 12, ancho - tip.offsetWidth - 4));
      tip.style.left = izq + "px";
      tip.style.top = Math.max(0, y - tip.offsetHeight - 8) + "px";
    }
    function ocultar() { tip.hidden = true; }
    if (window.ResizeObserver) new ResizeObserver(pintar).observe(caja);
    requestAnimationFrame(pintar);
    return caja;
  }

  /* Columnas por corte de tiempo, con una o dos series en el mismo eje (las
     dos en soles). Todo el ancho del corte es zona de hover: el lector
     apunta a un día, no a una barra de 6 px. */
  function graficoColumnas(datos, series, etiqueta) {
    return lienzo(220, function (W, H, mostrar, ocultar) {
      const m = { arriba: 14, abajo: 26, izq: 64, der: 8 };
      const ancho = W - m.izq - m.der, alto = H - m.arriba - m.abajo;
      const max = Math.max.apply(null, datos.map(function (d) { return Math.max.apply(null, d.valores); }).concat([0]));
      const esc = escalaLimpia(max);
      const banda = ancho / Math.max(1, datos.length);
      const grosor = Math.min(24, Math.max(3, (banda * 0.7 - 2 * (series.length - 1)) / series.length));
      const raiz = svg("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, class: "grafico-svg" });
      for (let v = 0; v <= esc.tope + 0.001; v += esc.paso) {
        const y = m.arriba + alto - (v / esc.tope) * alto;
        raiz.appendChild(svg("line", { x1: m.izq, x2: W - m.der, y1: y, y2: y, class: v === 0 ? "eje-base" : "eje-rejilla" }));
        raiz.appendChild(texto(m.izq - 8, y + 4, dineroCorto(v), { class: "eje-texto", "text-anchor": "end" }));
      }
      const cada = Math.max(1, Math.ceil(datos.length / Math.max(1, Math.floor(ancho / 34))));
      const maxIdx = datos.reduce(function (mi, d, i) { return d.valores[0] > datos[mi].valores[0] ? i : mi; }, 0);
      datos.forEach(function (d, i) {
        const x0 = m.izq + i * banda;
        const grupo = grosor * series.length + 2 * (series.length - 1);
        const xi = x0 + (banda - grupo) / 2;
        d.valores.forEach(function (v, s) {
          if (v <= 0) return;
          const h = Math.max(1.5, (v / esc.tope) * alto);
          raiz.appendChild(svg("path", { d: columna(xi + s * (grosor + 2), m.arriba + alto - h, grosor, h, 4),
            fill: series[s].color, class: "marca" }));
        });
        if (i % cada === 0) raiz.appendChild(texto(x0 + banda / 2, H - 8, d.etiqueta, { class: "eje-texto", "text-anchor": "middle" }));
        /* La cifra se escribe solo en el pico: una por gráfico. */
        if (i === maxIdx && d.valores[0] > 0) {
          const h = (d.valores[0] / esc.tope) * alto;
          raiz.appendChild(texto(xi + grosor / 2, m.arriba + alto - h - 5, dineroCorto(d.valores[0]), { class: "valor-texto", "text-anchor": "middle" }));
        }
        const zona = svg("rect", { x: x0, y: m.arriba, width: banda, height: alto, class: "zona" });
        function ver() {
          mostrar(x0 + banda / 2, m.arriba + 10, [{ texto: d.largo }].concat(series.map(function (s, k) {
            return { color: s.color, valor: dinero(d.valores[k]), texto: s.nombre };
          })));
        }
        zona.addEventListener("pointermove", ver);
        zona.addEventListener("pointerleave", ocultar);
        raiz.appendChild(zona);
      });
      return raiz;
    }, etiqueta);
  }

  /* Barras horizontales de una sola serie: el nombre en su propia línea,
     encima de la barra, para que no se corte en un panel angosto, y el
     valor en la punta. Cada fila es focusable si son pocas. */
  function graficoBarras(filas, color, etiqueta) {
    const alto = filas.length * 46 + 4;
    return lienzo(alto, function (W, H, mostrar, ocultar) {
      const valorAncho = 104;
      const ancho = Math.max(40, W - valorAncho);
      const max = Math.max.apply(null, filas.map(function (f) { return f.valor; }).concat([0.0001]));
      const raiz = svg("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, class: "grafico-svg" });
      filas.forEach(function (f, i) {
        const y = i * 46;
        const w = f.valor > 0 ? Math.max(2, (f.valor / max) * ancho) : 0;
        raiz.appendChild(texto(0, y + 13, recortar(f.etiqueta, W / 6.5), { class: "eje-texto eje-texto-fuerte" }));
        raiz.appendChild(svg("line", { x1: 0, x2: 0, y1: y + 19, y2: y + 39, class: "eje-base" }));
        if (w) raiz.appendChild(svg("path", { d: barra(0, y + 20, w, 18, 4, true), fill: color, class: "marca" }));
        raiz.appendChild(texto(w + 8, y + 33, f.texto, { class: "valor-texto" }));
        const zona = svg("rect", { x: 0, y: y, width: W, height: 42, class: "zona", tabindex: filas.length <= 8 ? "0" : null,
          "aria-label": f.etiqueta + ": " + f.texto });
        function ver() { mostrar(w / 2, y + 18, [{ texto: f.etiqueta }, { color: color, valor: f.texto, texto: f.detalle || "" }]); }
        zona.addEventListener("pointermove", ver);
        zona.addEventListener("focus", ver);
        zona.addEventListener("pointerleave", ocultar);
        zona.addEventListener("blur", ocultar);
        raiz.appendChild(zona);
      });
      return raiz;
    }, etiqueta);
  }
  function recortar(t, n) { n = Math.floor(n); return t.length > n ? t.slice(0, n - 1) + "…" : t; }

  /* Una barra apilada al 100 %: partes de un total. Con la leyenda debajo,
     que dice cada parte con su cifra, porque los colores de estado nunca
     van solos. */
  function graficoApilado(partes, etiqueta) {
    const total = partes.reduce(function (t, p) { return t + p.valor; }, 0);
    const caja = el("div", {});
    caja.appendChild(lienzo(44, function (W, H, mostrar, ocultar) {
      const raiz = svg("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, class: "grafico-svg" });
      const visibles = partes.filter(function (p) { return p.valor > 0; });
      let x = 0;
      const util = W - 2 * Math.max(0, visibles.length - 1);
      visibles.forEach(function (p, i) {
        const w = total ? (p.valor / total) * util : 0;
        raiz.appendChild(svg("path", { d: barra(x, 8, w, 28, 4, i === visibles.length - 1), fill: p.color, class: "marca" }));
        const zona = svg("rect", { x: x, y: 0, width: w, height: H, class: "zona", tabindex: "0",
          "aria-label": p.etiqueta + ": " + dinero(p.valor) });
        const xm = x + w / 2;
        function ver() {
          mostrar(xm, 8, [{ texto: p.etiqueta }, { color: p.color, valor: dinero(p.valor),
            texto: total ? "(" + Math.round(p.valor / total * 100) + " %)" : "" }]);
        }
        zona.addEventListener("pointermove", ver);
        zona.addEventListener("focus", ver);
        zona.addEventListener("pointerleave", ocultar);
        zona.addEventListener("blur", ocultar);
        raiz.appendChild(zona);
        x += w + 2;
      });
      if (!visibles.length) raiz.appendChild(svg("rect", { x: 0, y: 8, width: W, height: 28, rx: 4, class: "eje-vacio" }));
      return raiz;
    }, etiqueta));
    caja.appendChild(leyenda(partes.map(function (p) {
      return { color: p.color, texto: p.etiqueta, valor: dinero(p.valor) +
        (total ? " · " + Math.round(p.valor / total * 100) + " %" : "") };
    })));
    return caja;
  }

  function leyenda(items) {
    return el("ul", { clase: "grafico-leyenda" }, items.map(function (x) {
      return el("li", {}, [
        el("span", { clase: "grafico-clave", estilo: "background:" + x.color, "aria-hidden": "true" }),
        el("span", { texto: x.texto }),
        x.valor ? el("strong", { texto: x.valor }) : null
      ]);
    }));
  }

  /* La tabla gemela de cada gráfico. */
  function tablaDatos(encabezados, filas) {
    return el("details", { clase: "grafico-datos" }, [
      el("summary", { texto: "Ver los datos" }),
      el("div", { clase: "tabla-scroll" }, [el("table", { clase: "tabla tabla-compacta" }, [
        el("thead", {}, [el("tr", {}, encabezados.map(function (t, i) {
          return el("th", { scope: "col", clase: i ? "derecha" : null, texto: t });
        }))]),
        el("tbody", {}, filas.map(function (f) {
          return el("tr", {}, f.map(function (c, i) { return el("td", { clase: i ? "derecha mono" : null, texto: c }); }));
        }))
      ])])
    ]);
  }

  function tarjetaGrafico(titulo, bajada, cuerpo) {
    return el("section", { clase: "panel grafico-panel" }, [
      el("h3", { texto: titulo }),
      bajada ? el("p", { clase: "mini mt-1 mb-3", texto: bajada }) : null
    ].concat(cuerpo));
  }

  /* Los colores salen de la hoja de estilos: un lugar para cambiarlos. */
  function color(variable) {
    return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || "#2f6f9f";
  }

  /* =======================================================================
     Cálculos de presentación sobre la lista de movimientos
     ======================================================================= */
  function serieTemporal(movs, rango) {
    const c = cortes(rango);
    return {
      unidad: c.unidad,
      puntos: c.lista.map(function (k) {
        let ing = 0, egr = 0;
        movs.forEach(function (m) {
          if (!UI.seMueve(m)) return;
          const t = new Date(m.fecha).getTime();
          if (t < k.desde.getTime() || t >= k.hasta.getTime()) return;
          if (m.sentido === "INGRESO") ing += m.monto; else egr += m.monto;
        });
        return { etiqueta: k.etiqueta, largo: k.largo, ingresos: Math.round(ing * 100) / 100, egresos: Math.round(egr * 100) / 100 };
      })
    };
  }

  /* Por producto: unidades netas de devoluciones, ingreso neto y stock. */
  function ventasPorProducto(movs) {
    const porId = {};
    movs.forEach(function (m) {
      if (m.estado === "ANULADO" || !m.items || m.origen.clase !== "COMPRA") return;
      const signo = m.tipo === "VENTA" ? 1 : m.tipo === "DEVOLUCION" ? -1 : 0;
      if (!signo) return;
      m.items.forEach(function (x) {
        const p = porId[x.productoId] = porId[x.productoId] || { productoId: x.productoId, nombre: x.nombre, sku: x.codigo, unidades: 0, monto: 0, boletas: 0 };
        p.unidades += signo * x.cantidad;
        p.monto += signo * x.total;
        if (signo > 0) p.boletas++;
      });
    });
    return Object.keys(porId).map(function (k) { return porId[k]; })
      .filter(function (p) { return p.unidades > 0 || p.monto > 0; })
      .sort(function (a, b) { return b.monto - a.monto; });
  }

  /* Quién pagó más en el período, sumando todo lo que entró a su nombre.
     Una venta que después se devolvió no cuenta como pago suyo. */
  function pagosPorEstudiante(movs) {
    const porId = {};
    movs.forEach(function (m) {
      if (!UI.seMueve(m) || m.sentido !== "INGRESO" || !m.alumnoId || m.estado === "DEVUELTA") return;
      const x = porId[m.alumnoId] = porId[m.alumnoId] || { alumnoId: m.alumnoId, monto: 0, pagos: 0 };
      x.monto += m.monto; x.pagos++;
    });
    return Object.keys(porId).map(function (k) { return porId[k]; }).sort(function (a, b) { return b.monto - a.monto; });
  }
  function porMetodo(movs) {
    const porId = {};
    movs.forEach(function (m) {
      if (!UI.seMueve(m) || m.sentido !== "INGRESO") return;
      const k = m.metodo || "Sin registrar";
      const x = porId[k] = porId[k] || { metodo: k, monto: 0, pagos: 0 };
      x.monto += m.monto; x.pagos++;
    });
    return Object.keys(porId).map(function (k) { return porId[k]; }).sort(function (a, b) { return b.monto - a.monto; });
  }
  function mejorDia(movs) {
    const porDia = {};
    movs.forEach(function (m) {
      if (!UI.seMueve(m) || m.sentido !== "INGRESO") return;
      const k = aInput(m.fecha);
      porDia[k] = (porDia[k] || 0) + m.monto;
    });
    const k = Object.keys(porDia).sort(function (a, b) { return porDia[b] - porDia[a]; })[0];
    return k ? { fecha: deInput(k), monto: porDia[k] } : null;
  }

  /* El estado de todos los cobros por daño, sin importar el período: es lo
     que se debe hoy. */
  function estadoDeDanos() {
    const r = { cobrado: 0, porCobrar: 0, exonerado: 0, abiertos: 0, cerrados: 0, cobros: [] };
    UI.reportesDano().forEach(function (rep) {
      const cb = UI.cobroCaja({ clase: "REPORTE", id: rep.id });
      r.cobrado += cb.pagado; r.porCobrar += cb.saldo; r.exonerado += cb.exonerado;
      if (cb.abierto) r.abiertos++; else r.cerrados++;
      r.cobros.push(cb);
    });
    return r;
  }

  /* =======================================================================
     Formularios: el mismo recorrido que el resto del SAE
     -----------------------------------------------------------------------
     Valida en pantalla, pide la contraseña, llama a la operación de `ui.js`
     y, si esa rechaza, deja el error en el mismo modal con lo escrito. */
  function formulario(op, u) {
    const error = el("p", { clase: "campo-error", hidden: true, role: "alert", tabindex: "-1" });
    const modal = UI.modal({
      antetitulo: op.antetitulo, titulo: op.titulo, bajada: op.bajada, ancho: op.ancho,
      cuerpo: [].concat(op.cuerpo, [error]),
      acciones: [
        { texto: "Cancelar", clase: "btn-linea" },
        { texto: op.boton, clase: op.clase || "btn-primario", onclick: function () {
            error.hidden = true;
            const datos = op.validar();
            if (typeof datos === "string") { error.hidden = false; error.textContent = datos; error.focus(); return false; }
            const conf = op.confirmar(datos);
            UI.confirmarClave({ usuario: u, titulo: conf.titulo, detalle: conf.detalle, boton: op.boton }, function () {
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
  function selectorMetodo(id, valor) {
    const s = el("select", { id: id }, [el("option", { value: "", texto: "Elige el método" })]
      .concat(UI.METODOS_PAGO.map(function (m) { return el("option", { value: m, texto: m }); })));
    if (valor) s.value = valor;
    return s;
  }
  function ficha(pares) {
    return el("dl", { clase: "ficha-datos" }, pares.filter(Boolean).reduce(function (a, par) {
      a.push(el("dt", { texto: par[0] }));
      a.push(el("dd", {}, [].concat(par[1])));
      return a;
    }, []));
  }

  /* Registrar un pago, completo o parcial. Viene escrito con el saldo: es
     lo más común, y si paga una parte se cambia el número. */
  function abrirPago(ref, u, alTerminar) {
    const cb = UI.cobroCaja(ref);
    if (!cb) return;
    const obj = cb.objeto;
    const monto = el("input", { type: "text", id: "cjMonto", inputmode: "decimal", autocomplete: "off", value: cb.saldo.toFixed(2) });
    const metodo = selectorMetodo("cjMetodo");
    const comprobante = el("input", { type: "text", id: "cjComprobante", autocomplete: "off", placeholder: "Ingresa el comprobante" });
    const esReporte = ref.clase === "REPORTE";
    formulario({
      antetitulo: esReporte ? "Reporte de daño N.º " + obj.id : "Otros servicios",
      titulo: "Registrar un pago",
      bajada: "Solo con pago confirmado.",
      boton: "Registrar el pago",
      cuerpo: [
        ficha([
          ["Estudiante", UI.nombre(obj.alumnoId) + " · " + (UI.usuario(obj.alumnoId) || {}).codigo],
          ["Concepto", esReporte ? obj.detalle.map(function (x) {
            const m = UI.material(x.materialId), p = m ? UI.producto(m.productoId) : null;
            return (p ? p.nombre : "Material") + (m ? " (" + m.codigo + ")" : "");
          }).join(", ") : obj.concepto],
          ["Total", dinero(cb.total)],
          ["Pagado", dinero(cb.abonado)],
          ["Saldo", el("strong", { clase: "fuerte mono", texto: dinero(cb.saldo) })]
        ]),
        el("div", { clase: "campos-2 mt-3" }, [
          UI.campo(monto, { etiqueta: "Monto que se paga", ayuda: "Hasta " + dinero(cb.saldo) + ". Ejemplo: 50.00" }),
          UI.campo(metodo, { etiqueta: "Método de pago" })
        ]),
        UI.campo(comprobante, { etiqueta: "Comprobante u operación", ayuda: "Ejemplo: recibo 2026-04417." })
      ],
      validar: function () {
        const n = UI.aSoles(monto.value);
        if (isNaN(n) || n <= 0) return "Escribe el monto con números, como 50.00.";
        if (n > cb.saldo + 0.004) return "El saldo es " + dinero(cb.saldo) + ": no se cobra más de lo que se debe.";
        if (!metodo.value) return "Elige con qué pagó.";
        if (comprobante.value.trim().length < 3) return "Escribe el comprobante o el número de operación.";
        return { monto: monto.value, metodo: metodo.value, comprobante: comprobante.value, n: n };
      },
      confirmar: function (dd) {
        return { titulo: "Registrar el pago",
          detalle: dinero(dd.n) + " por " + dd.metodo + " de " + UI.nombre(obj.alumnoId) + "." +
            (dd.n >= cb.saldo - 0.004 ? " Con esto el cobro queda pagado y se cierra." : " El cobro queda parcial: falta " + dinero(cb.saldo - dd.n) + ".") };
      },
      aplicar: function (dd) { return UI.registrarAbonoCaja(ref, dd, u); },
      exito: function (res) {
        return res.completo ? "Cobro pagado por completo. Se cerró y se le avisó al alumno."
          : "Pago parcial registrado. Saldo: " + dinero(res.cobro.saldo) + ".";
      },
      alTerminar: alTerminar
    }, u);
  }

  /* Un egreso escrito a mano: un gasto de caja o una devolución a un alumno. */
  function abrirEgreso(u, alTerminar) {
    const gasto = el("input", { type: "radio", name: "egTipo", value: "GASTO", checked: true });
    const devolucion = el("input", { type: "radio", name: "egTipo", value: "DEVOLUCION" });
    const alumnos = window.UTPLabsDatos.usuarios.filter(function (p) { return p.rol === "ALUMNO"; })
      .sort(function (a, b) { return UI.nombre(a.id).localeCompare(UI.nombre(b.id)); });
    const alumno = el("select", { id: "egAlumno" }, [el("option", { value: "", texto: "Elige al alumno" })]
      .concat(alumnos.map(function (p) { return el("option", { value: String(p.id), texto: UI.nombre(p.id) + " · " + p.codigo }); })));
    const campoAlumno = UI.campo(alumno, { etiqueta: "A quién se le devuelve" });
    campoAlumno.hidden = true;
    const concepto = el("input", { type: "text", id: "egConcepto", autocomplete: "off", placeholder: "Ingresa el concepto" });
    const monto = el("input", { type: "text", id: "egMonto", inputmode: "decimal", autocomplete: "off", placeholder: "0.00" });
    const metodo = selectorMetodo("egMetodo");
    const comprobante = el("input", { type: "text", id: "egComprobante", autocomplete: "off", placeholder: "Ingresa el comprobante" });
    [gasto, devolucion].forEach(function (r) {
      r.addEventListener("change", function () { campoAlumno.hidden = !devolucion.checked; });
    });
    formulario({
      antetitulo: "Caja del SAE", titulo: "Registrar un egreso",
      bajada: "Gastos o devoluciones.",
      boton: "Registrar el egreso",
      cuerpo: [
        el("fieldset", { clase: "campo" }, [
          el("legend", { clase: "etiqueta-campo", texto: "Tipo de egreso" }),
          el("label", { clase: "radio" }, [gasto, document.createTextNode(" Gasto de caja")]),
          el("label", { clase: "radio" }, [devolucion, document.createTextNode(" Devolución a un alumno")])
        ]),
        campoAlumno,
        UI.campo(concepto, { etiqueta: "Concepto", ayuda: "Ejemplo: repuesto MAT-0105." }),
        el("div", { clase: "campos-2" }, [
          UI.campo(monto, { etiqueta: "Monto", ayuda: "Ejemplo: 18.00" }),
          UI.campo(metodo, { etiqueta: "Método" })
        ]),
        UI.campo(comprobante, { etiqueta: "Comprobante", ayuda: "Ejemplo: boleta 001-2231." })
      ],
      validar: function () {
        if (devolucion.checked && !alumno.value) return "Elige a qué alumno se le devuelve.";
        if (concepto.value.trim().length < 5) return "Escribe en qué se usó la plata.";
        const n = UI.aSoles(monto.value);
        if (isNaN(n) || n <= 0) return "Escribe el monto con números, como 18.00.";
        if (!metodo.value) return "Elige cómo salió la plata.";
        if (comprobante.value.trim().length < 3) return "Escribe el número del comprobante.";
        return { tipo: devolucion.checked ? "DEVOLUCION" : "GASTO", alumnoId: alumno.value, concepto: concepto.value,
          monto: monto.value, metodo: metodo.value, comprobante: comprobante.value, n: n };
      },
      confirmar: function (dd) {
        return { titulo: "Registrar el egreso", detalle: (dd.tipo === "GASTO" ? "Gasto de caja" : "Devolución a " + UI.nombre(dd.alumnoId)) +
          " por " + dinero(dd.n) + ". Queda en la historia de caja y no se puede borrar: si te equivocas, se corrige o se anula." };
      },
      aplicar: function (dd) { return UI.registrarEgresoCaja(dd, u); },
      exito: function (res) { return "Egreso " + res.movimiento.id + " registrado."; },
      alTerminar: alTerminar
    }, u);
  }

  /* Corregir un movimiento. Solo se ofrece lo que la fila deja tocar, y el
     motivo es obligatorio: es lo que se lee en el registro de correcciones. */
  function abrirCorreccion(m, u, alTerminar) {
    const puede = m.corregible || {};
    const metodo = puede.metodo ? selectorMetodo("coMetodo", m.metodo) : null;
    const comprobante = puede.comprobante ? el("input", { type: "text", id: "coComprobante", autocomplete: "off", value: m.comprobante || "" }) : null;
    const monto = puede.monto ? el("input", { type: "text", id: "coMonto", inputmode: "decimal", autocomplete: "off", value: m.monto.toFixed(2) }) : null;
    const anular = puede.anular ? el("input", { type: "checkbox", id: "coAnular" }) : null;
    const motivo = el("textarea", { id: "coMotivo", rows: "3", placeholder: "Escribe el motivo de la corrección" });
    const editables = [metodo, comprobante, monto].filter(Boolean);
    if (anular) {
      anular.addEventListener("change", function () {
        editables.forEach(function (c) { c.disabled = anular.checked; });
      });
    }
    formulario({
      antetitulo: "Transacción " + m.id, titulo: "Corregir el movimiento",
      bajada: "El original no se borra.",
      boton: "Guardar la corrección",
      cuerpo: [
        metodo ? UI.campo(metodo, { etiqueta: "Método de pago" }) : null,
        comprobante ? UI.campo(comprobante, { etiqueta: "Comprobante" }) : null,
        monto ? UI.campo(monto, { etiqueta: "Monto", ayuda: "Solo con el cobro abierto." }) : null,
        anular ? el("label", { clase: "check mb-3" }, [anular, document.createTextNode(" Anular este registro (no suma en caja, pero se sigue viendo)")]) : null,
        UI.campo(motivo, { etiqueta: "Motivo", ayuda: "Ejemplo: era Yape, no Plin." })
      ].filter(Boolean),
      validar: function () {
        if (motivo.value.trim().length < 5) return "Escribe por qué se corrige.";
        const cambios = {};
        if (anular && anular.checked) cambios.anular = true;
        else {
          if (metodo && metodo.value !== m.metodo) cambios.metodo = metodo.value;
          if (comprobante && comprobante.value.trim() !== (m.comprobante || "")) cambios.comprobante = comprobante.value;
          if (monto && UI.aSoles(monto.value) !== m.monto) cambios.monto = monto.value;
        }
        if (!Object.keys(cambios).length) return "No cambiaste nada.";
        return { cambios: cambios, motivo: motivo.value };
      },
      confirmar: function (dd) {
        return { titulo: dd.cambios.anular ? "Anular el movimiento" : "Corregir el movimiento",
          detalle: m.id + (dd.cambios.anular ? " deja de sumar en caja. Se sigue viendo, tachado, con el motivo." : ": la corrección queda en el registro con tu nombre.") };
      },
      aplicar: function (dd) { return UI.corregirMovimientoCaja(m.id, dd.cambios, dd.motivo, u); },
      exito: function () { return "Corrección guardada en " + m.id + "."; },
      alTerminar: alTerminar
    }, u);
  }

  /* =======================================================================
     El detalle de una transacción, con su recorrido
     -----------------------------------------------------------------------
     La trazabilidad que pide el SAE: de dónde salió el movimiento y qué
     pasó con él. Una venta lleva su compra, su boleta, el retiro del
     almacén con el stock que se descontó y, si la boleta se anuló, la
     devolución. Un daño lleva el reporte, la notificación, cada abono y el
     cierre. */
  function recorrido(m) {
    const pasos = [];
    function paso(cuando, titulo, detalle) { pasos.push({ cuando: cuando, titulo: titulo, detalle: detalle }); }
    if (m.origen.clase === "COMPRA") {
      const c = UI.compra(m.origen.id);
      if (c) {
        paso(c.resueltaEn, "Compra aceptada", (c.metodo ? "Pagada con " + c.metodo + ". " : "") + "Boleta " + (c.boleta || "sin código") + ".");
        if (c.retirada) {
          const salidas = UI.movimientos().filter(function (mv) { return mv.tipo === "RETIRO_VENTA" && mv.compraId === c.id; });
          paso(c.retiradaEn, "Retirada del almacén por " + UI.nombre(c.retiradaPor),
            salidas.length ? "Stock descontado: " + salidas.map(function (mv) {
              const p = UI.producto(mv.productoId);
              return (p ? p.nombre : "Producto") + " × " + mv.cantidad;
            }).join(", ") + "." : "Entregada al abrir el aula.");
        } else if (c.estado === "ACEPTADA") {
          paso(null, "Por retirar", "Se retira con la boleta.");
        }
        if (c.estado === "ANULADA") {
          paso(c.anuladaEn, "Boleta anulada", "Devuelto en DEV-" + String(c.id).padStart(4, "0") + ".");
        }
      }
    } else if (m.origen.clase === "REPORTE") {
      const rep = UI.reporteDano(m.origen.id);
      if (rep) {
        paso(rep.incidenteEn, "Daño durante la práctica", "Lo registró el encargado.");
        paso(rep.creadoEn, "Reporte enviado al SAE por " + UI.nombre(rep.reportadoPor), "Reporte de daño N.º " + rep.id + " por " + dinero(rep.total) + ".");
        if (rep.notificadoEn) paso(rep.notificadoEn, "Notificado al alumno por " + UI.nombre(rep.notificadoPor), "Desde aquí corre el plazo.");
        else paso(null, "Sin notificar", "Aún no se le puede cobrar.");
        if (rep.descargo) paso(rep.descargo.en, "Descargo del alumno", "«" + rep.descargo.texto + "»");
        const cb = UI.cobroCaja(m.origen);
        cb.abonos.forEach(function (a) {
          paso(a.fecha, (a.estado === "ANULADO" ? "Abono anulado " : "Abono ") + a.id, dinero(a.monto) + " por " + (a.metodo || "—") +
            " (" + (a.comprobante || "sin comprobante") + "), registrado por " + UI.nombre(a.registradoPor) + ".");
        });
        if (rep.estado === "PAGADO") paso(rep.cerradoEn, "Cobro pagado y cerrado por " + UI.nombre(rep.cerradoPor), "«" + rep.cierreComentario + "»");
        if (rep.estado === "EXONERADO") paso(rep.cerradoEn, "Cobro exonerado por " + UI.nombre(rep.cerradoPor), "«" + rep.cierreComentario + "»");
      }
    } else if (m.origen.clase === "DEUDA") {
      const x = UI.deuda(m.origen.id);
      if (x) {
        paso(x.creadaEn, "Deuda registrada por " + UI.nombre(x.creadaPor), x.concepto + " · " + dinero(x.monto) + ".");
        UI.cobroCaja(m.origen).abonos.forEach(function (a) {
          paso(a.fecha, (a.estado === "ANULADO" ? "Abono anulado " : "Abono ") + a.id, dinero(a.monto) + " por " + (a.metodo || "—") +
            " (" + (a.comprobante || "sin comprobante") + "), registrado por " + UI.nombre(a.registradoPor) + ".");
        });
        if (x.estado === "PAGADA") paso(x.cerradaEn, "Deuda pagada y cerrada", x.cierreComentario ? "«" + x.cierreComentario + "»" : "");
        if (x.estado === "EXONERADA") paso(x.cerradaEn, "Deuda exonerada", x.cierreComentario ? "«" + x.cierreComentario + "»" : "");
      }
    } else {
      paso(m.fecha, "Egreso registrado por " + responsable(m), m.concepto);
    }
    return el("ol", { clase: "recorrido" }, pasos.map(function (p) {
      return el("li", {}, [
        el("strong", { clase: "fuerte", texto: p.titulo }),
        el("div", { clase: "mini", texto: p.cuando ? UI.fechaLarga(p.cuando) + ", " + UI.hh(p.cuando) : "Pendiente" }),
        p.detalle ? el("div", { clase: "sutil mt-1", texto: p.detalle }) : null
      ]);
    }));
  }

  function listaCorrecciones(lista, conMovimiento) {
    if (!lista.length) return null;
    return el("ul", { clase: "lista-filas" }, lista.map(function (c) {
      return el("li", {}, [
        el("span", { clase: "crece" }, [
          el("strong", { clase: "fuerte", texto: (conMovimiento ? c.movimientoId + " · " : "") + UI.CAMPOS_CORRECCION[c.campo] + ": " +
            textoValor(c.campo, c.anterior) + " → " + textoValor(c.campo, c.nuevo) }),
          el("div", { clase: "mini mt-1", texto: UI.nombre(c.por) + " · " + UI.fechaLarga(c.en) + ", " + UI.hh(c.en) }),
          el("div", { clase: "sutil mt-1", texto: "«" + c.motivo + "»" })
        ])
      ]);
    }));
  }
  function textoValor(campo, v) {
    if (v === null || v === undefined || v === "") return "—";
    if (campo === "monto") return dinero(v);
    if (campo === "estado") return (UI.ESTADOS[v] || { texto: v }).texto;
    return String(v);
  }

  function abrirDetalle(m, u) {
    const p = persona(m.alumnoId);
    const unItem = m.items && m.items.length === 1 ? m.items[0] : null;
    const cb = m.origen.clase === "REPORTE" || m.origen.clase === "DEUDA" ? UI.cobroCaja(m.origen) : null;
    const puedeCorregir = m.estado !== "ANULADO" && Object.keys(m.corregible || {}).length > 0;
    const puedeCobrar = cb && cb.abierto && cb.cobrable;
    let modal = null;
    function tras() { if (modal) modal.cerrar(); if (refrescar) refrescar(); }

    const acciones = [{ texto: "Cerrar", clase: "btn-linea" }];
    if (puedeCorregir) acciones.unshift({ texto: "Corregir", clase: "btn-contorno", onclick: function () { abrirCorreccion(m, u, tras); return false; } });
    if (puedeCobrar) acciones.unshift({ texto: "Registrar un pago", clase: "btn-primario", onclick: function () { abrirPago(m.origen, u, tras); return false; } });

    modal = UI.modal({
      ancho: true,
      antetitulo: UI.TIPOS_CAJA[m.tipo].texto + " · " + UI.SENTIDOS_CAJA[m.sentido],
      titulo: "Transacción " + m.id,
      cuerpo: [
        el("div", { clase: "entre mb-3" }, [
          el("span", { clase: "cifra-chica" + (m.estado === "ANULADO" ? " tachado" : ""), texto: montoConSigno(m) }),
          UI.estado(m.estado)
        ]),
        m.nota ? el("div", { clase: "aviso aviso-espera mb-3" }, [UI.icono("fa-circle-info"), el("span", { texto: m.nota })]) : null,
        ficha([
          ["Número", el("code", { clase: "codigo", texto: m.id })],
          ["Fecha", UI.fechaLarga(m.fecha) + " de " + new Date(m.fecha).getFullYear()],
          ["Hora", UI.hh(m.fecha)],
          ["Estudiante", p ? p.nombre : "—"],
          ["Código del estudiante", p ? el("code", { clase: "codigo", texto: p.codigo }) : "—"],
          ["Tipo", UI.TIPOS_CAJA[m.tipo].texto],
          ["Concepto", m.concepto],
          ["Material o servicio", textoItems(m)],
          ["Cantidad", String(m.cantidad || 1)],
          unItem ? ["Precio unitario", dinero(unItem.precio)] : null,
          ["Total", dinero(m.monto)],
          cb ? ["Cobro", dinero(cb.total) + " en total · pagado " + dinero(cb.pagado) + " · saldo " + dinero(cb.saldo)] : null,
          ["Método de pago", m.metodo || "—"],
          ["Comprobante", m.comprobante || "—"],
          ["Estado", UI.estado(m.estado)],
          ["Responsable que registró", responsable(m)],
          ["Laboratorio", laboratorioDe(m)]
        ]),
        m.items && m.items.length > 1 ? el("div", { clase: "tabla-caja mt-3" }, [el("table", { clase: "tabla tabla-compacta" }, [
          el("thead", {}, [el("tr", {}, ["Material o servicio", "Cantidad", "Precio", "Total"].map(function (t, i) {
            return el("th", { scope: "col", clase: i ? "derecha" : null, texto: t });
          }))]),
          el("tbody", {}, m.items.map(function (x) {
            return el("tr", {}, [
              el("td", {}, [el("span", { texto: x.nombre }), x.codigo ? el("div", { clase: "mini", texto: x.codigo + (x.detalle ? " · " + x.detalle : "") }) : null]),
              el("td", { clase: "derecha mono", texto: String(x.cantidad) }),
              el("td", { clase: "derecha mono", texto: dinero(x.precio) }),
              el("td", { clase: "derecha mono", texto: dinero(x.total) })
            ]);
          }))
        ])]) : null,
        el("h4", { clase: "mt-4 mb-2", texto: "Recorrido" }),
        recorrido(m),
        m.correcciones && m.correcciones.length ? el("h4", { clase: "mt-4 mb-2", texto: "Correcciones" }) : null,
        listaCorrecciones(m.correcciones || [], false)
      ].filter(Boolean),
      acciones: acciones
    });
    /* El foco va al primer botón, que está abajo; la lectura empieza arriba. */
    modal.caja.scrollTop = 0;
  }

  /* =======================================================================
     Exportar: Excel y PDF
     -----------------------------------------------------------------------
     Un .xlsx es un zip con unos pocos XML. Se arma acá, sin depender de una
     librería ni de un CDN: el zip va sin comprimir (método 0), que Excel y
     LibreOffice abren igual. El PDF es la vista de impresión del navegador
     con «Guardar como PDF»: así sale con la tipografía y los acentos bien. */
  const TABLA_CRC = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(archivos, tipo) {
    const enc = new TextEncoder();
    const partes = [], central = [];
    let offset = 0;
    archivos.forEach(function (a) {
      const nombre = enc.encode(a.nombre), datos = enc.encode(a.texto), crc = crc32(datos);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true); local.setUint32(18, datos.length, true); local.setUint32(22, datos.length, true);
      local.setUint16(26, nombre.length, true); local.setUint16(28, 0, true);
      partes.push(new Uint8Array(local.buffer), nombre, datos);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, 0, true); cen.setUint16(14, 0x21, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, datos.length, true); cen.setUint32(24, datos.length, true);
      cen.setUint16(28, nombre.length, true); cen.setUint16(30, 0, true); cen.setUint16(32, 0, true);
      cen.setUint16(34, 0, true); cen.setUint16(36, 0, true); cen.setUint32(38, 0, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nombre);
      offset += 30 + nombre.length + datos.length;
    });
    const tamCentral = central.reduce(function (t, x) { return t + x.length; }, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
    return new Blob(partes.concat(central, [new Uint8Array(fin.buffer)]), { type: tipo });
  }
  function xml(t) {
    return String(t === null || t === undefined ? "" : t)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function columnaExcel(i) { let s = ""; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }

  /* hojas: [{ nombre, columnas: [{ titulo, ancho, tipo: "texto"|"numero"|"dinero" }], filas: [[...]] }] */
  function libroExcel(hojas) {
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const archivos = [];
    archivos.push({ nombre: "[Content_Types].xml", texto: H +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      hojas.map(function (h, i) {
        return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      }).join("") + '</Types>' });
    archivos.push({ nombre: "_rels/.rels", texto: H +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>' });
    archivos.push({ nombre: "xl/workbook.xml", texto: H +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      hojas.map(function (h, i) { return '<sheet name="' + xml(h.nombre.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") +
      '</sheets></workbook>' });
    archivos.push({ nombre: "xl/_rels/workbook.xml.rels", texto: H +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      hojas.map(function (h, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      }).join("") +
      '<Relationship Id="rId' + (hojas.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>' });
    /* Tres estilos: normal, encabezado en negrita y soles con dos decimales. */
    archivos.push({ nombre: "xl/styles.xml", texto: H +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;S/&quot; #,##0.00"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>' });
    hojas.forEach(function (h, i) {
      const filas = [h.columnas.map(function (c) { return c.titulo; })].concat(h.filas);
      const cuerpo = filas.map(function (fila, r) {
        return '<row r="' + (r + 1) + '">' + fila.map(function (v, k) {
          const ref = columnaExcel(k) + (r + 1);
          const tipo = r === 0 ? "titulo" : (h.columnas[k] || {}).tipo;
          if (r > 0 && (tipo === "numero" || tipo === "dinero") && typeof v === "number" && isFinite(v)) {
            return '<c r="' + ref + '"' + (tipo === "dinero" ? ' s="2"' : "") + '><v>' + v + '</v></c>';
          }
          return '<c r="' + ref + '" t="inlineStr"' + (r === 0 ? ' s="1"' : "") + '><is><t xml:space="preserve">' + xml(v) + '</t></is></c>';
        }).join("") + '</row>';
      }).join("");
      archivos.push({ nombre: "xl/worksheets/sheet" + (i + 1) + ".xml", texto: H +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<cols>' + h.columnas.map(function (c, k) {
          return '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + (c.ancho || 14) + '" customWidth="1"/>';
        }).join("") + '</cols><sheetData>' + cuerpo + '</sheetData></worksheet>' });
    });
    return zip(archivos, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }
  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: nombre });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function nombreArchivo(base) {
    const r = rangoActual();
    return "utplabs-caja-" + base + "-" + aInput(r.desde) + "-al-" + aInput(masDias(r.hasta, -1));
  }

  function hojaMovimientos(movs) {
    return {
      nombre: "Movimientos",
      columnas: [
        { titulo: "N.º", ancho: 14 }, { titulo: "Fecha", ancho: 12 }, { titulo: "Hora", ancho: 7 },
        { titulo: "Estudiante", ancho: 26 }, { titulo: "Código", ancho: 12 }, { titulo: "Tipo", ancho: 20 },
        { titulo: "Movimiento", ancho: 11 }, { titulo: "Concepto", ancho: 40 }, { titulo: "Material o servicio", ancho: 36 },
        { titulo: "Cantidad", ancho: 9, tipo: "numero" }, { titulo: "Monto", ancho: 13, tipo: "dinero" },
        { titulo: "Método", ancho: 13 }, { titulo: "Comprobante", ancho: 22 }, { titulo: "Estado", ancho: 11 },
        { titulo: "Responsable", ancho: 26 }, { titulo: "Laboratorio", ancho: 28 }
      ],
      filas: movs.map(function (m) {
        const p = persona(m.alumnoId);
        return [m.id, aInput(m.fecha), UI.hh(m.fecha), p ? p.nombre : "", p ? p.codigo : "", UI.TIPOS_CAJA[m.tipo].texto,
          UI.SENTIDOS_CAJA[m.sentido], m.concepto, (m.items || []).map(function (x) { return x.nombre + " × " + x.cantidad; }).join("; "),
          m.cantidad || 1, m.sentido === "EGRESO" ? -m.monto : m.monto, m.metodo || "", m.comprobante || "",
          (UI.ESTADOS[m.estado] || { texto: m.estado }).texto, responsable(m), m.laboratorioId ? laboratorioDe(m) : ""];
      })
    };
  }
  function hojaCorrecciones(lista) {
    return {
      nombre: "Correcciones",
      columnas: [{ titulo: "Movimiento", ancho: 14 }, { titulo: "Campo", ancho: 16 }, { titulo: "Valor anterior", ancho: 18 },
        { titulo: "Valor nuevo", ancho: 18 }, { titulo: "Motivo", ancho: 50 }, { titulo: "Quién", ancho: 26 },
        { titulo: "Fecha", ancho: 12 }, { titulo: "Hora", ancho: 7 }],
      filas: lista.map(function (c) {
        return [c.movimientoId, UI.CAMPOS_CORRECCION[c.campo], textoValor(c.campo, c.anterior), textoValor(c.campo, c.nuevo),
          c.motivo, UI.nombre(c.por), aInput(c.en), UI.hh(c.en)];
      })
    };
  }

  /* La vista de impresión: un documento aparte, armado con nodos y no con
     HTML de texto, igual que el resto del sistema. */
  function imprimir(titulo, construir) {
    const marco = el("iframe", { title: "Vista de impresión", estilo: "position:fixed;right:0;bottom:0;width:0;height:0;border:0" });
    document.body.appendChild(marco);
    const doc = marco.contentDocument;
    doc.open();
    doc.write('<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title></title><style>' +
      'body{font-family:"Libre Franklin",Arial,sans-serif;color:#050505;margin:24px;font-size:11px}' +
      'h1{font-size:18px;margin:0 0 4px}h2{font-size:13px;margin:20px 0 6px;border-bottom:1px solid #d0d0d0;padding-bottom:4px}' +
      '.sub{color:#6b6b6b;margin:0 0 12px}.marca{color:#d3052d;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:10px}' +
      'table{width:100%;border-collapse:collapse;margin-top:4px}th{text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:.06em;' +
      'color:#444;border-bottom:1px solid #d0d0d0;padding:4px 6px}td{padding:4px 6px;border-bottom:1px solid #eee;vertical-align:top}' +
      '.num{text-align:right;white-space:nowrap;font-family:"IBM Plex Mono",Consolas,monospace}.cifras{display:flex;flex-wrap:wrap;gap:8px}' +
      '.cifra{border:1px solid #e2e2e2;border-radius:6px;padding:8px 10px;min-width:120px}.cifra b{display:block;font-size:15px}' +
      '.pie{margin-top:24px;color:#8f8f8f;font-size:9px}@page{margin:14mm}</style></head><body></body></html>');
    doc.close();
    doc.title = titulo;
    function n(tag, txt, clase) { const x = doc.createElement(tag); if (txt !== undefined) x.textContent = txt; if (clase) x.className = clase; return x; }
    function tabla(encabezados, filas, numericas) {
      const t = n("table"), th = n("thead"), tr = n("tr");
      encabezados.forEach(function (e, i) { const c = n("th", e); if ((numericas || []).indexOf(i) !== -1) c.className = "num"; tr.appendChild(c); });
      th.appendChild(tr); t.appendChild(th);
      const tb = n("tbody");
      filas.forEach(function (f) {
        const r = n("tr");
        f.forEach(function (v, i) { r.appendChild(n("td", String(v), (numericas || []).indexOf(i) !== -1 ? "num" : null)); });
        tb.appendChild(r);
      });
      t.appendChild(tb);
      return t;
    }
    construir(doc.body, n, tabla);
    doc.body.appendChild(n("p", "Generado por " + UI.nombre(UI.sesion("sae").id) + " el " + UI.fechaLarga(new Date()) + ", " +
      UI.hh(new Date()) + " · UTPLabs, Caja del SAE. Los montos salen de la historia de caja y no se pueden borrar.", "pie"));
    setTimeout(function () {
      marco.contentWindow.focus();
      marco.contentWindow.print();
      setTimeout(function () { marco.remove(); }, 1500);
    }, 50);
  }

  function pdfMovimientos(movs, rango, titulo) {
    imprimir("UTPLabs - Caja del SAE - " + titulo, function (body, n, tabla) {
      body.appendChild(n("div", "UTPLabs · Caja del SAE", "marca"));
      body.appendChild(n("h1", titulo));
      body.appendChild(n("p", "Período: " + rango.texto + " · " + plural(movs.length, "movimiento", "movimientos"), "sub"));
      body.appendChild(tabla(["N.º", "Fecha", "Estudiante", "Tipo", "Concepto", "Método", "Monto", "Estado"],
        movs.map(function (m) {
          const p = persona(m.alumnoId);
          return [m.id, aInput(m.fecha) + " " + UI.hh(m.fecha), p ? p.nombre + " (" + p.codigo + ")" : "—", UI.TIPOS_CAJA[m.tipo].texto,
            m.concepto, m.metodo || "—", (m.sentido === "EGRESO" ? "-" : "") + dinero(m.monto), (UI.ESTADOS[m.estado] || { texto: m.estado }).texto];
        }), [6]));
    });
  }

  /* =======================================================================
     Las piezas de cada vista
     ======================================================================= */
  function metrica(valor, texto, extra) {
    return el("div", { clase: "metrica" }, [
      el("div", { clase: "cifra cifra-caja", texto: valor }),
      el("p", { clase: "metrica-pie", texto: texto }),
      extra ? el("p", { clase: "mini mt-1", texto: extra }) : null
    ]);
  }

  function barraPeriodo(alCambiar) {
    const desde = el("input", { type: "date", id: "cjDesde", value: st.desde || aInput(masDias(new Date(), -29)) });
    const hasta = el("input", { type: "date", id: "cjHasta", value: st.hasta || aInput(new Date()) });
    const rango = el("div", { clase: "periodo-rango", hidden: st.periodo !== "rango" }, [
      UI.campo(desde, { etiqueta: "Desde" }), UI.campo(hasta, { etiqueta: "Hasta" })
    ]);
    function cambiarFechas() { st.desde = desde.value; st.hasta = hasta.value; alCambiar(); }
    desde.addEventListener("change", cambiarFechas);
    hasta.addEventListener("change", cambiarFechas);
    const botones = el("div", { clase: "segmentado", role: "group", "aria-label": "Período" }, PERIODOS.map(function (p) {
      return el("button", { type: "button", clase: "segmento" + (p.id === st.periodo ? " activo" : ""),
        "aria-pressed": p.id === st.periodo ? "true" : "false", texto: p.texto,
        onclick: function () {
          st.periodo = p.id;
          if (p.id === "rango") { st.desde = desde.value; st.hasta = hasta.value; }
          Array.prototype.forEach.call(botones.children, function (b) {
            const activo = b === this; b.classList.toggle("activo", activo); b.setAttribute("aria-pressed", activo ? "true" : "false");
          }, this);
          rango.hidden = p.id !== "rango";
          alCambiar();
        } });
    }));
    return el("div", { clase: "periodo-barra mb-4" }, [
      el("div", {}, [el("span", { clase: "etiqueta-campo", texto: "Período" }), botones]),
      rango
    ]);
  }

  /* ---------- Vista 1 · Dashboard ---------- */
  function vistaTablero(caja) {
    const rango = rangoActual();
    const lista = UI.movimientosCaja();
    const r = UI.resumenCaja(rango.desde, rango.hasta, lista);
    const hoy = inicioDelDia(new Date());
    const deHoy = UI.resumenCaja(hoy, masDias(hoy, 1), lista);
    const delMes = UI.resumenCaja(new Date(hoy.getFullYear(), hoy.getMonth(), 1), new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1), lista);
    const danos = estadoDeDanos();
    const serie = serieTemporal(r.movimientos, rango);
    const productos = ventasPorProducto(r.movimientos);
    const ING = color("--serie-ingreso"), EGR = color("--serie-egreso");

    UI.poner(caja, [
      el("section", { clase: "panel panel-tinta caja-hero mb-4" }, [
        el("span", { clase: "antetitulo", texto: "Ingresos totales · " + rango.texto }),
        el("div", { clase: "caja-hero-cifra", texto: dinero(r.ingresos) }),
        el("p", { clase: "sutil mt-2", texto: "Saldo de caja: " + dinero(r.saldo) })
      ]),
      el("div", { clase: "metricas metricas-diez mb-4" }, [
        metrica(dinero(deHoy.ingresos), "ingresos de hoy"),
        metrica(dinero(delMes.ingresos), "ingresos del mes"),
        metrica(String(r.transacciones), "transacciones registradas"),
        metrica(dinero(r.ventas), "ventas de materiales"),
        metrica(dinero(r.danos), "pagos por daños"),
        metrica(dinero(r.servicios), "otros servicios"),
        metrica(dinero(r.valorVendido), "valor vendido", plural(r.unidadesVendidas, "unidad neta", "unidades netas")),
        metrica(dinero(r.egresos), "egresos"),
        metrica(dinero(r.saldo), "saldo de caja"),
        metrica(dinero(r.porCobrar), "por cobrar hoy", "a la fecha de hoy")
      ]),
      el("div", { clase: "rejilla rejilla-2" }, [
        tarjetaGrafico("Ingresos por " + serie.unidad, rango.texto + ".", [
          graficoColumnas(serie.puntos.map(function (p) { return { etiqueta: p.etiqueta, largo: p.largo, valores: [p.ingresos] }; }),
            [{ nombre: "Ingresos", color: ING }], "Ingresos por " + serie.unidad + ", " + rango.texto),
          tablaDatos([serie.unidad === "hora" ? "Hora" : serie.unidad === "mes" ? "Mes" : "Día", "Ingresos"],
            serie.puntos.filter(function (p) { return p.ingresos; }).map(function (p) { return [p.largo, dinero(p.ingresos)]; }))
        ]),
        tarjetaGrafico("Ingresos y egresos", "Mismo eje, en soles.", [
          graficoColumnas(serie.puntos.map(function (p) { return { etiqueta: p.etiqueta, largo: p.largo, valores: [p.ingresos, p.egresos] }; }),
            [{ nombre: "Ingresos", color: ING }, { nombre: "Egresos", color: EGR }], "Ingresos y egresos, " + rango.texto),
          leyenda([{ color: ING, texto: "Ingresos", valor: dinero(r.ingresos) }, { color: EGR, texto: "Egresos", valor: dinero(r.egresos) }]),
          tablaDatos(["Corte", "Ingresos", "Egresos"], serie.puntos.filter(function (p) { return p.ingresos || p.egresos; })
            .map(function (p) { return [p.largo, dinero(p.ingresos), dinero(p.egresos)]; }))
        ]),
        tarjetaGrafico("Ingresos por tipo", "De dónde entró la plata.", [
          graficoBarras([
            { etiqueta: "Ventas de materiales", valor: r.ventas, texto: dinero(r.ventas) },
            { etiqueta: "Daños y reparaciones", valor: r.danos, texto: dinero(r.danos) },
            { etiqueta: "Otros servicios", valor: r.servicios, texto: dinero(r.servicios) }
          ], ING, "Ingresos por tipo de transacción"),
          tablaDatos(["Tipo", "Ingresos"], [["Ventas de materiales", dinero(r.ventas)], ["Daños y reparaciones", dinero(r.danos)], ["Otros servicios", dinero(r.servicios)]])
        ]),
        tarjetaGrafico("Cobros por daños", "Estado actual de cobros.", [
          graficoApilado([
            { etiqueta: "Cobrado", valor: danos.cobrado, color: color("--serie-ok") },
            { etiqueta: "Por cobrar", valor: danos.porCobrar, color: color("--serie-espera") },
            { etiqueta: "Exonerado", valor: danos.exonerado, color: color("--serie-neutro") }
          ], "Cobros por daños: cobrado, por cobrar y exonerado"),
          el("p", { clase: "mini mt-2", texto: plural(danos.abiertos, "abierto", "abiertos") + ", " + plural(danos.cerrados, "cerrado", "cerrados") + "." })
        ]),
        tarjetaGrafico("Ventas de materiales", "Sin contar lo devuelto.", productos.length ? [
          graficoBarras(productos.map(function (p) {
            return { etiqueta: p.nombre, valor: p.monto, texto: dinero(p.monto), detalle: plural(p.unidades, "unidad", "unidades") };
          }), ING, "Ventas por material"),
          tablaDatos(["Material", "Unidades", "Ventas"], productos.map(function (p) { return [p.nombre, String(p.unidades), dinero(p.monto)]; }))
        ] : [UI.vacio("Sin ventas en el período", "Prueba un período mayor.")])
      ])
    ]);
  }

  /* ---------- Vista 2 · Movimientos ---------- */
  const OPCIONES_TIPO = [["", "Todos los tipos"]].concat(Object.keys(UI.TIPOS_CAJA).map(function (k) { return [k, UI.TIPOS_CAJA[k].texto]; }));
  const OPCIONES_ESTADO = [["", "Todos"], ["PAGADO", "Pagado"], ["PARCIAL", "Parcial"], ["PENDIENTE", "Pendiente"],
    ["CANCELADO", "Cancelado"], ["DEVUELTA", "Devuelta"], ["ANULADO", "Anulado"]];
  const OPCIONES_SENTIDO = [["", "Todos"], ["INGRESO", "Ingresos"], ["EGRESO", "Egresos"], ["POR_COBRAR", "Por cobrar"], ["SIN_COBRO", "Sin cobro"]];

  function opciones(sel, lista, valor) {
    lista.forEach(function (o) { sel.appendChild(el("option", { value: o[0], texto: o[1] })); });
    sel.value = valor || "";
    return sel;
  }

  function filtrarMovimientos(lista) {
    const q = UI.normalizar(st.q).trim();
    return lista.filter(function (m) {
      if (st.tipo && m.tipo !== st.tipo) return false;
      if (st.estado && m.estado !== st.estado) return false;
      if (st.metodo && m.metodo !== st.metodo) return false;
      if (st.sentido && m.sentido !== st.sentido) return false;
      if (q) {
        const p = persona(m.alumnoId);
        const t = UI.normalizar([m.id, m.concepto, m.comprobante, m.metodo, p ? p.nombre + " " + p.codigo : "",
          (m.items || []).map(function (x) { return x.nombre + " " + x.codigo; }).join(" ")].join(" "));
        if (t.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function tablaMovimientos(movs, u, conAcciones) {
    return el("div", { clase: "tabla-caja tabla-scroll" }, [el("table", { clase: "tabla tabla-apilable tabla-caja-movs" }, [
      el("caption", { clase: "sr-solo", texto: "Movimientos de caja. El número abre el detalle." }),
      el("thead", {}, [el("tr", {}, ["N.º", "Fecha", "Estudiante", "Tipo", "Concepto", "Material o servicio", "Cant.", "Monto", "Estado"]
        .map(function (t, i) { return el("th", { scope: "col", clase: i === 6 || i === 7 ? "derecha" : null, texto: t }); }))]),
      el("tbody", {}, movs.map(function (m) {
        const p = persona(m.alumnoId);
        return el("tr", { clase: m.estado === "ANULADO" ? "fila-anulada" : null }, [
          el("td", { "data-etiqueta": "N.º" }, [el("button", { clase: "enlace mono nowrap", type: "button", texto: m.id,
            "aria-label": "Ver el detalle de " + m.id, onclick: function () { abrirDetalle(m, u); } })]),
          el("td", { "data-etiqueta": "Fecha" }, [el("span", { clase: "nowrap", texto: UI.fecha(m.fecha) }), el("div", { clase: "mini", texto: UI.hh(m.fecha) })]),
          el("td", { "data-etiqueta": "Estudiante" }, p ? [el("span", { texto: p.nombre }), el("div", {}, [el("code", { clase: "codigo", texto: p.codigo })])]
            : [el("span", { clase: "mini", texto: responsable(m) })]),
          el("td", { "data-etiqueta": "Tipo" }, [el("span", { texto: UI.TIPOS_CAJA[m.tipo].texto }),
            el("div", { clase: "mini", texto: UI.SENTIDOS_CAJA[m.sentido] + (m.metodo ? " · " + m.metodo : "") })]),
          el("td", { "data-etiqueta": "Concepto" }, [el("span", { clase: "sutil", texto: m.concepto })]),
          el("td", { "data-etiqueta": "Material o servicio" }, [el("span", { clase: "sutil", texto: textoItems(m) })]),
          el("td", { "data-etiqueta": "Cantidad", clase: "derecha mono", texto: String(m.cantidad || 1) }),
          el("td", { "data-etiqueta": "Monto", clase: "derecha mono nowrap monto-" + m.sentido.toLowerCase() + (m.estado === "ANULADO" ? " tachado" : ""),
            texto: montoConSigno(m) }),
          el("td", { "data-etiqueta": "Estado" }, [UI.estado(m.estado)])
        ]);
      }))
    ])]);
  }

  function vistaMovimientos(caja, u) {
    const rango = rangoActual();
    const enRango = UI.resumenCaja(rango.desde, rango.hasta).movimientos;

    const busca = el("input", { type: "search", id: "cjBusca", placeholder: "Busca por estudiante, código, N.º o material", value: st.q });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar", ayuda: "Ejemplo: VTA-0021." });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    const selTipo = opciones(el("select", { id: "cjTipo" }), OPCIONES_TIPO, st.tipo);
    const selSentido = opciones(el("select", { id: "cjSentido" }), OPCIONES_SENTIDO, st.sentido);
    const selEstado = opciones(el("select", { id: "cjEstado" }), OPCIONES_ESTADO, st.estado);
    const selMetodo = opciones(el("select", { id: "cjMetodo" }), [["", "Todos"]].concat(UI.METODOS_PAGO.map(function (m) { return [m, m]; })), st.metodo);

    const conteo = el("p", { clase: "sutil", role: "status" });
    const limpiar = el("button", { clase: "enlace", type: "button", texto: "Limpiar los filtros" });
    const resultados = el("div", {});

    UI.poner(caja, [
      el("div", { clase: "fila mb-4" }, [
        el("button", { clase: "btn btn-primario btn-chico", type: "button", onclick: function () { abrirEgreso(u, refrescar); } },
          [UI.icono("fa-arrow-right-from-bracket"), document.createTextNode(" Registrar un egreso")]),
        el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: function () {
            const lista = filtrarMovimientos(enRango);
            descargar(libroExcel([hojaMovimientos(lista)]), nombreArchivo("movimientos") + ".xlsx");
          } }, [UI.icono("fa-file-excel"), document.createTextNode(" Exportar a Excel")]),
        el("button", { clase: "btn btn-linea btn-chico", type: "button", onclick: function () {
            pdfMovimientos(filtrarMovimientos(enRango), rango, "Movimientos de caja");
          } }, [UI.icono("fa-file-pdf"), document.createTextNode(" Exportar a PDF")])
      ]),
      el("div", { clase: "filtros" }, [campoBusca,
        UI.campo(selTipo, { etiqueta: "Tipo" }), UI.campo(selSentido, { etiqueta: "Movimiento" }),
        UI.campo(selEstado, { etiqueta: "Estado" }), UI.campo(selMetodo, { etiqueta: "Método de pago" })]),
      el("div", { clase: "entre mb-3" }, [conteo, limpiar]),
      resultados
    ]);

    function pintar() {
      st.q = busca.value; st.tipo = selTipo.value; st.sentido = selSentido.value; st.estado = selEstado.value; st.metodo = selMetodo.value;
      const lista = filtrarMovimientos(enRango);
      const filtrando = !!(st.q || st.tipo || st.sentido || st.estado || st.metodo);
      conteo.textContent = plural(lista.length, "movimiento", "movimientos") + " · " + rango.texto;
      limpiar.hidden = !filtrando;
      if (!lista.length) {
        UI.poner(resultados, UI.vacio("Ningún movimiento coincide", "Prueba otros filtros."));
        return;
      }
      const visibles = lista.slice(0, st.limite);
      UI.poner(resultados, [
        tablaMovimientos(visibles, u),
        lista.length > visibles.length
          ? el("div", { clase: "fila mt-3", estilo: "justify-content:center" }, [
              el("button", { clase: "btn btn-contorno btn-chico", type: "button",
                texto: "Mostrar " + Math.min(50, lista.length - visibles.length) + " más de " + (lista.length - visibles.length),
                onclick: function () { st.limite += 50; pintar(); } })])
          : null
      ]);
    }
    limpiar.onclick = function () {
      busca.value = ""; selTipo.value = ""; selSentido.value = ""; selEstado.value = ""; selMetodo.value = "";
      st.limite = 50; pintar(); busca.focus();
    };
    busca.addEventListener("input", function () { st.limite = 50; pintar(); });
    [selTipo, selSentido, selEstado, selMetodo].forEach(function (s) { s.addEventListener("change", function () { st.limite = 50; pintar(); }); });
    pintar();
  }

  /* ---------- Vista 3 · Ventas ---------- */
  function vistaVentas(caja, u) {
    const rango = rangoActual();
    const r = UI.resumenCaja(rango.desde, rango.hasta);
    const ventas = r.movimientos.filter(function (m) { return m.tipo === "VENTA"; });
    const productos = ventasPorProducto(r.movimientos);
    const porRetirar = UI.compras().filter(function (c) { return c.estado === "ACEPTADA" && !c.retirada; });
    const aceptadas = ventas.filter(function (m) { return m.estado !== "ANULADO"; });
    const ticket = aceptadas.length ? r.ventas / aceptadas.length : 0;
    const catalogo = window.UTPLabsDatos.productos.filter(function (p) { return p.venta; });

    UI.poner(caja, [
      el("div", { clase: "metricas mb-4" }, [
        metrica(dinero(r.ventas), "ventas de materiales"),
        metrica(String(r.unidadesVendidas), "unidades vendidas", "netas"),
        metrica(String(aceptadas.length), aceptadas.length === 1 ? "boleta" : "boletas"),
        metrica(dinero(ticket), "por boleta, en promedio"),
        metrica(String(porRetirar.length), porRetirar.length === 1 ? "boleta por retirar" : "boletas por retirar", "a la fecha de hoy")
      ]),
      el("div", { clase: "rejilla rejilla-2 mb-4" }, [
        tarjetaGrafico("Materiales más vendidos", rango.texto + ".", productos.length ? [
          graficoBarras(productos.map(function (p) {
            return { etiqueta: p.nombre, valor: p.unidades, texto: plural(p.unidades, "unidad", "unidades"), detalle: dinero(p.monto) };
          }), color("--serie-ingreso"), "Unidades vendidas por material"),
          tablaDatos(["Material", "Unidades", "Ventas"], productos.map(function (p) { return [p.nombre, String(p.unidades), dinero(p.monto)]; }))
        ] : [UI.vacio("Sin ventas en el período", "Prueba un período mayor.")]),
        el("section", { clase: "panel" }, [
          el("h3", { texto: "Stock de venta" }),
          el("p", { clase: "mini mt-1 mb-3", texto: "Baja al retirar la boleta." }),
          el("ul", { clase: "lista-filas" }, catalogo.map(function (p) {
            const comprometido = porRetirar.reduce(function (t, c) {
              return t + c.detalle.filter(function (x) { return x.productoId === p.id; }).reduce(function (s, x) { return s + x.cantidad; }, 0);
            }, 0);
            const bajo = (p.stock || 0) - comprometido < 10;
            return el("li", {}, [
              el("span", { clase: "crece" }, [
                el("strong", { clase: "fuerte", texto: p.nombre }),
                el("div", { clase: "mini", texto: p.sku + " · " + dinero(p.precio) + " c/u" + (comprometido ? " · " + comprometido + " por retirar" : "") })
              ]),
              el("span", { clase: "mono nowrap", texto: (p.stock || 0) + " en stock" }),
              bajo ? UI.estado("GASTADO", "Stock bajo") : UI.estado("BUEN_ESTADO", "Suficiente")
            ]);
          }))
        ])
      ]),
      el("h3", { clase: "mb-3", texto: "Boletas del período" }),
      ventas.length ? el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: "Boletas vendidas en el período. El número abre el detalle." }),
        el("thead", {}, [el("tr", {}, ["N.º", "Fecha", "Estudiante", "Boleta", "Productos", "Total", "Método", "Retiro"].map(function (t, i) {
          return el("th", { scope: "col", clase: i === 5 ? "derecha" : null, texto: t });
        }))]),
        el("tbody", {}, ventas.map(function (m) {
          const c = UI.compra(m.origen.id);
          const p = persona(m.alumnoId);
          return el("tr", {}, [
            el("td", { "data-etiqueta": "N.º" }, [el("button", { clase: "enlace mono nowrap", type: "button", texto: m.id, onclick: function () { abrirDetalle(m, u); } })]),
            el("td", { "data-etiqueta": "Fecha" }, [el("span", { clase: "nowrap", texto: UI.fecha(m.fecha) + ", " + UI.hh(m.fecha) })]),
            el("td", { "data-etiqueta": "Estudiante", texto: p ? p.nombre : "—" }),
            el("td", { "data-etiqueta": "Boleta" }, [el("code", { clase: "codigo", texto: c && c.boleta ? c.boleta : "—" })]),
            el("td", { "data-etiqueta": "Productos" }, [el("span", { clase: "sutil", texto: m.items.map(function (x) { return x.nombre + " × " + x.cantidad; }).join(", ") })]),
            el("td", { "data-etiqueta": "Total", clase: "derecha mono nowrap", texto: dinero(m.monto) }),
            el("td", { "data-etiqueta": "Método", texto: m.metodo || "—" }),
            el("td", { "data-etiqueta": "Retiro" }, [c && c.estado === "ANULADA" ? UI.estado("DEVUELTA", "Anulada y devuelta")
              : c && c.retirada ? UI.estado("PAGADO", "Retirada " + UI.fecha(c.retiradaEn)) : UI.estado("PENDIENTE", "Por retirar")])
          ]);
        }))
      ])]) : UI.vacio("Sin ventas en el período", "Prueba un período mayor.")
    ]);
  }

  /* ---------- Vista 4 · Daños y reparaciones ---------- */
  function vistaDanos(caja, u) {
    const danos = estadoDeDanos();
    const servicios = UI.deudas().filter(function (x) { return x.origen === "OTRO"; })
      .map(function (x) { return UI.cobroCaja({ clase: "DEUDA", id: x.id }); });

    const busca = el("input", { type: "search", id: "cjBuscaCobro", placeholder: "Busca por estudiante, código o material", value: st.qCobro });
    const campoBusca = UI.campo(busca, { etiqueta: "Buscar" });
    campoBusca.classList.add("buscador");
    campoBusca.insertBefore(UI.icono("fa-magnifying-glass"), busca);
    const selEstado = opciones(el("select", { id: "cjEstadoCobro" }),
      [["", "Todos"], ["PENDIENTE", "Pendiente"], ["PARCIAL", "Parcial"], ["PAGADO", "Pagado"], ["CANCELADO", "Cancelado"]], st.estadoCobro);
    const resultados = el("div", {});

    UI.poner(caja, [
      el("div", { clase: "metricas mb-4" }, [
        metrica(dinero(danos.porCobrar), "por cobrar en daños"),
        metrica(dinero(danos.cobrado), "cobrado por daños"),
        metrica(dinero(danos.exonerado), "exonerado"),
        metrica(String(danos.abiertos), danos.abiertos === 1 ? "cobro abierto" : "cobros abiertos")
      ]),
      el("p", { clase: "sutil mb-3", texto: "Lo que falta cobrar." }),
      el("div", { clase: "filtros" }, [campoBusca, UI.campo(selEstado, { etiqueta: "Estado del cobro" })]),
      resultados
    ]);

    function coincide(cb, materiales) {
      if (st.estadoCobro && cb.estado !== st.estadoCobro) return false;
      const q = UI.normalizar(st.qCobro).trim();
      if (!q) return true;
      const p = persona(cb.objeto.alumnoId);
      return UI.normalizar((p ? p.nombre + " " + p.codigo : "") + " " + materiales + " " + cb.prefijo).indexOf(q) !== -1;
    }
    function filaCobro(cb, materiales, tipo, referencia) {
      const p = persona(cb.objeto.alumnoId);
      const mov = UI.movimientosCaja().find(function (m) { return m.origen.clase === cb.ref.clase && m.origen.id === cb.ref.id; });
      return el("tr", {}, [
        el("td", { "data-etiqueta": "Cobro" }, [el("code", { clase: "codigo", texto: cb.prefijo }), el("div", { clase: "mini", texto: referencia })]),
        el("td", { "data-etiqueta": "Estudiante" }, [el("span", { texto: p ? p.nombre : "—" }), p ? el("div", {}, [el("code", { clase: "codigo", texto: p.codigo })]) : null]),
        el("td", { "data-etiqueta": "Material o servicio" }, [el("span", { clase: "sutil", texto: materiales })]),
        el("td", { "data-etiqueta": "Tipo", texto: tipo }),
        el("td", { "data-etiqueta": "Total", clase: "derecha mono nowrap", texto: dinero(cb.total) }),
        el("td", { "data-etiqueta": "Pagado", clase: "derecha mono nowrap", texto: dinero(cb.pagado) }),
        el("td", { "data-etiqueta": "Saldo", clase: "derecha mono nowrap fuerte", texto: dinero(cb.saldo) }),
        el("td", { "data-etiqueta": "Estado" }, [UI.estado(cb.estado)]),
        el("td", { "data-etiqueta": "Acción" }, [el("div", { clase: "fila-apretada" }, [
          cb.abierto && cb.cobrable ? el("button", { clase: "btn btn-primario btn-chico", type: "button", texto: "Registrar pago",
            onclick: function () { abrirPago(cb.ref, u, refrescar); } }) : null,
          cb.abierto && !cb.cobrable ? el("span", { clase: "mini", texto: "Falta notificarlo" }) : null,
          mov ? el("button", { clase: "btn btn-linea btn-chico", type: "button", texto: "Ver", onclick: function () { abrirDetalle(mov, u); } }) : null
        ])])
      ]);
    }
    function tabla(filas, titulo) {
      return el("div", { clase: "tabla-caja" }, [el("table", { clase: "tabla tabla-apilable" }, [
        el("caption", { clase: "sr-solo", texto: titulo }),
        el("thead", {}, [el("tr", {}, ["Cobro", "Estudiante", "Material o servicio", "Tipo", "Total", "Pagado", "Saldo", "Estado", ""].map(function (t, i) {
          return el("th", { scope: "col", clase: i >= 4 && i <= 6 ? "derecha" : null, texto: t });
        }))]),
        el("tbody", {}, filas)
      ])]);
    }
    function pintar() {
      st.qCobro = busca.value; st.estadoCobro = selEstado.value;
      const filasDanos = danos.cobros.slice().sort(function (a, b) {
        return (b.abierto - a.abierto) || (b.objeto.id - a.objeto.id);
      }).map(function (cb) {
        const rep = cb.objeto;
        const materiales = rep.detalle.map(function (x) {
          const m = UI.material(x.materialId), p = m ? UI.producto(m.productoId) : null;
          return (p ? p.nombre : "Material") + (m ? " (" + m.codigo + ")" : "");
        }).join(", ");
        if (!coincide(cb, materiales)) return null;
        const r = UI.reserva(rep.reservaId);
        return filaCobro(cb, materiales, rep.detalle.some(function (x) { return x.tipo === "ROTO_TOTAL"; }) ? "Reposición" : "Reparación",
          "Reporte N.º " + rep.id + (r ? " · " + r.codigo : ""));
      }).filter(Boolean);
      const filasServicios = servicios.map(function (cb) {
        if (!coincide(cb, cb.objeto.concepto)) return null;
        return filaCobro(cb, cb.objeto.concepto, "Otros servicios", "Registrada por " + UI.nombre(cb.objeto.creadaPor));
      }).filter(Boolean);
      UI.poner(resultados, [
        el("h3", { clase: "mb-3", texto: "Daños y reparaciones" }),
        filasDanos.length ? tabla(filasDanos, "Cobros por daños") : UI.vacio("Ningún cobro coincide", "Prueba otra palabra."),
        el("h3", { clase: "mt-5 mb-1", texto: "Otros servicios" }),
        el("p", { clase: "sutil mb-3", texto: "Deudas que no son daños." }),
        filasServicios.length ? tabla(filasServicios, "Cobros de otros servicios") : UI.vacio("Ningún cobro coincide", "Prueba otra palabra.")
      ]);
    }
    busca.addEventListener("input", pintar);
    selEstado.addEventListener("change", pintar);
    pintar();
  }

  /* ---------- Vista 5 · Reportes ---------- */
  function vistaReportes(caja, u) {
    const rango = rangoActual();
    const r = UI.resumenCaja(rango.desde, rango.hasta);
    const productos = ventasPorProducto(r.movimientos);
    const estudiantes = pagosPorEstudiante(r.movimientos);
    const metodos = porMetodo(r.movimientos);
    const dia = mejorDia(r.movimientos);
    const correcciones = UI.correccionesCaja().filter(function (c) {
      const t = new Date(c.en).getTime(); return t >= rango.desde.getTime() && t < rango.hasta.getTime();
    }).reverse();
    const top = productos.slice().sort(function (a, b) { return b.unidades - a.unidades; })[0];
    const mejor = estudiantes[0];

    function excel() {
      descargar(libroExcel([
        { nombre: "Resumen", columnas: [{ titulo: "Concepto", ancho: 36 }, { titulo: "Valor", ancho: 18, tipo: "dinero" }, { titulo: "Detalle", ancho: 40 }],
          filas: [
            ["Período", rango.texto, ""],
            ["Ingresos totales", r.ingresos, plural(r.transacciones, "transacción", "transacciones")],
            ["Ventas de materiales", r.ventas, ""],
            ["Daños y reparaciones", r.danos, ""],
            ["Otros servicios", r.servicios, ""],
            ["Egresos", r.egresos, ""],
            ["Saldo de caja", r.saldo, ""],
            ["Valor de materiales vendidos", r.valorVendido, plural(r.unidadesVendidas, "unidad", "unidades")],
            ["Por cobrar hoy", r.porCobrar, "sin importar el período"],
            ["Material más vendido", top ? top.monto : "", top ? top.nombre + ", " + plural(top.unidades, "unidad", "unidades") : "—"],
            ["Estudiante con más pagos", mejor ? mejor.monto : "", mejor ? UI.nombre(mejor.alumnoId) + ", " + plural(mejor.pagos, "pago", "pagos") : "—"],
            ["Día con más ingresos", dia ? dia.monto : "", dia ? UI.fechaLarga(dia.fecha) : "—"]
          ] },
        { nombre: "Por método", columnas: [{ titulo: "Método", ancho: 18 }, { titulo: "Pagos", ancho: 10, tipo: "numero" }, { titulo: "Monto", ancho: 16, tipo: "dinero" }],
          filas: metodos.map(function (x) { return [x.metodo, x.pagos, x.monto]; }) },
        { nombre: "Materiales", columnas: [{ titulo: "Material", ancho: 32 }, { titulo: "SKU", ancho: 14 }, { titulo: "Unidades", ancho: 10, tipo: "numero" }, { titulo: "Ventas", ancho: 16, tipo: "dinero" }],
          filas: productos.map(function (p) { return [p.nombre, p.sku, p.unidades, p.monto]; }) },
        { nombre: "Estudiantes", columnas: [{ titulo: "Estudiante", ancho: 30 }, { titulo: "Código", ancho: 12 }, { titulo: "Pagos", ancho: 10, tipo: "numero" }, { titulo: "Monto", ancho: 16, tipo: "dinero" }],
          filas: estudiantes.map(function (x) { const p = persona(x.alumnoId); return [p ? p.nombre : "", p ? p.codigo : "", x.pagos, x.monto]; }) },
        hojaMovimientos(r.movimientos),
        hojaCorrecciones(correcciones)
      ]), nombreArchivo("reporte") + ".xlsx");
    }
    function pdf() {
      imprimir("UTPLabs - Reporte de caja - " + rango.texto, function (body, n, tabla) {
        body.appendChild(n("div", "UTPLabs · Caja del SAE", "marca"));
        body.appendChild(n("h1", "Reporte de caja"));
        body.appendChild(n("p", "Período: " + rango.texto, "sub"));
        const cifras = n("div", undefined, "cifras");
        [["Ingresos totales", r.ingresos], ["Ventas de materiales", r.ventas], ["Daños y reparaciones", r.danos], ["Otros servicios", r.servicios],
          ["Egresos", r.egresos], ["Saldo de caja", r.saldo], ["Por cobrar hoy", r.porCobrar]].forEach(function (c) {
          const x = n("div", undefined, "cifra"); x.appendChild(n("b", dinero(c[1]))); x.appendChild(n("span", c[0])); cifras.appendChild(x);
        });
        body.appendChild(cifras);
        body.appendChild(n("h2", "Lo más destacado"));
        body.appendChild(tabla(["", "Valor"], [
          ["Material más vendido", top ? top.nombre + " · " + plural(top.unidades, "unidad", "unidades") + " · " + dinero(top.monto) : "—"],
          ["Estudiante con más pagos", mejor ? UI.nombre(mejor.alumnoId) + " · " + dinero(mejor.monto) : "—"],
          ["Día con más ingresos", dia ? UI.fechaLarga(dia.fecha) + " · " + dinero(dia.monto) : "—"],
          ["Transacciones", String(r.transacciones)]
        ]));
        body.appendChild(n("h2", "Ingresos por método de pago"));
        body.appendChild(tabla(["Método", "Pagos", "Monto"], metodos.map(function (x) { return [x.metodo, x.pagos, dinero(x.monto)]; }), [1, 2]));
        body.appendChild(n("h2", "Materiales vendidos"));
        body.appendChild(tabla(["Material", "Unidades", "Ventas"], productos.map(function (p) { return [p.nombre, p.unidades, dinero(p.monto)]; }), [1, 2]));
        body.appendChild(n("h2", "Movimientos"));
        body.appendChild(tabla(["N.º", "Fecha", "Estudiante", "Tipo", "Método", "Monto", "Estado"], r.movimientos.map(function (m) {
          const p = persona(m.alumnoId);
          return [m.id, aInput(m.fecha) + " " + UI.hh(m.fecha), p ? p.nombre : "—", UI.TIPOS_CAJA[m.tipo].texto, m.metodo || "—",
            (m.sentido === "EGRESO" ? "-" : "") + dinero(m.monto), (UI.ESTADOS[m.estado] || { texto: m.estado }).texto];
        }), [5]));
        if (correcciones.length) {
          body.appendChild(n("h2", "Correcciones"));
          body.appendChild(tabla(["Movimiento", "Campo", "Antes", "Después", "Motivo", "Quién", "Cuándo"], correcciones.map(function (c) {
            return [c.movimientoId, UI.CAMPOS_CORRECCION[c.campo], textoValor(c.campo, c.anterior), textoValor(c.campo, c.nuevo), c.motivo,
              UI.nombre(c.por), aInput(c.en) + " " + UI.hh(c.en)];
          })));
        }
      });
    }

    function filaDestacada(titulo, valor, detalle) {
      return el("li", {}, [
        el("span", { clase: "crece" }, [el("span", { clase: "etiqueta-campo", texto: titulo }), el("div", { clase: "fuerte mt-1", texto: valor })]),
        detalle ? el("span", { clase: "mono nowrap", texto: detalle }) : null
      ]);
    }
    function tablaSimple(titulo, encabezados, filas) {
      return el("section", { clase: "panel" }, [
        el("h3", { clase: "mb-3", texto: titulo }),
        filas.length ? el("div", { clase: "tabla-scroll" }, [el("table", { clase: "tabla tabla-compacta" }, [
          el("thead", {}, [el("tr", {}, encabezados.map(function (t, i) { return el("th", { scope: "col", clase: i ? "derecha" : null, texto: t }); }))]),
          el("tbody", {}, filas.map(function (f) {
            return el("tr", {}, f.map(function (c, i) { return el("td", { clase: i ? "derecha mono" : null, texto: c }); }));
          }))
        ])]) : el("p", { clase: "sutil", texto: "Nada en este período." })
      ]);
    }

    UI.poner(caja, [
      el("div", { clase: "entre mb-4" }, [
        el("div", {}, [el("h3", { texto: "Reporte del período" }), el("p", { clase: "sutil mt-1", texto: rango.texto + "." })]),
        el("div", { clase: "fila-apretada" }, [
          el("button", { clase: "btn btn-primario btn-chico", type: "button", onclick: excel }, [UI.icono("fa-file-excel"), document.createTextNode(" Exportar a Excel")]),
          el("button", { clase: "btn btn-contorno btn-chico", type: "button", onclick: pdf }, [UI.icono("fa-file-pdf"), document.createTextNode(" Exportar a PDF")])
        ])
      ]),
      el("div", { clase: "metricas mb-4" }, [
        metrica(dinero(r.ingresos), "ingresos totales"),
        metrica(dinero(r.egresos), "egresos"),
        metrica(dinero(r.saldo), "saldo de caja"),
        metrica(String(r.transacciones), "transacciones")
      ]),
      el("div", { clase: "rejilla rejilla-2 mb-4" }, [
        el("section", { clase: "panel" }, [
          el("h3", { clase: "mb-3", texto: "Lo más destacado" }),
          el("ul", { clase: "lista-filas" }, [
            filaDestacada("Material más vendido", top ? top.nombre : "Sin ventas", top ? plural(top.unidades, "unidad", "unidades") + " · " + dinero(top.monto) : null),
            filaDestacada("Estudiante con más pagos", mejor ? UI.nombre(mejor.alumnoId) : "Sin pagos", mejor ? plural(mejor.pagos, "pago", "pagos") + " · " + dinero(mejor.monto) : null),
            filaDestacada("Día con más ingresos", dia ? UI.fechaLarga(dia.fecha) : "Sin ingresos", dia ? dinero(dia.monto) : null),
            filaDestacada("Ingresos por tipo", "Ventas " + dinero(r.ventas) + " · daños " + dinero(r.danos) + " · servicios " + dinero(r.servicios), null)
          ])
        ]),
        tablaSimple("Ingresos por método de pago", ["Método", "Pagos", "Monto"], metodos.map(function (x) { return [x.metodo, String(x.pagos), dinero(x.monto)]; })),
        tablaSimple("Materiales vendidos", ["Material", "Unidades", "Ventas"], productos.map(function (p) { return [p.nombre, String(p.unidades), dinero(p.monto)]; })),
        tablaSimple("Estudiantes con más pagos", ["Estudiante", "Pagos", "Monto"], estudiantes.slice(0, 8).map(function (x) {
          return [UI.nombre(x.alumnoId), String(x.pagos), dinero(x.monto)];
        }))
      ]),
      el("section", { clase: "panel" }, [
        el("h3", { texto: "Registro de correcciones" }),
        el("p", { clase: "mini mt-1 mb-3", texto: "Nada se borra en caja." }),
        correcciones.length ? listaCorrecciones(correcciones, true) : el("p", { clase: "sutil", texto: "Sin correcciones." })
      ])
    ]);
  }

  /* =======================================================================
     El apartado
     ======================================================================= */
  function pintar(c, u, nav) {
    c.appendChild(el("h2", { clase: "vista-titulo", texto: "Finanzas / Caja" }));
    c.appendChild(el("div", { clase: "sub-pestanas mb-4", role: "tablist", "aria-label": "Vistas de caja" }, VISTAS.map(function (v) {
      return el("button", { clase: "sub-pestana" + (v.id === st.vista ? " activa" : ""), type: "button", role: "tab",
        "aria-selected": v.id === st.vista ? "true" : "false", texto: v.texto,
        onclick: function () { st.vista = v.id; nav.ir("finanzas"); } });
    })));

    const cuerpo = el("div", {});
    if (st.vista !== "danos") c.appendChild(barraPeriodo(function () { pintarCuerpo(); }));
    c.appendChild(cuerpo);

    function pintarCuerpo() {
      const vista = { tablero: vistaTablero, movimientos: vistaMovimientos, ventas: vistaVentas, danos: vistaDanos, reportes: vistaReportes }[st.vista];
      vista(cuerpo, u);
    }
    refrescar = function () {
      if (!cuerpo.isConnected) { refrescar = null; return; }
      firmaPintada = firma();
      pintarCuerpo();
    };
    firmaPintada = firma();
    pintarCuerpo();
  }

  /* Lo que, si cambia, cambia la caja. El sistema avisa por cualquier cosa
     (un mensaje, el reloj de las reservas), y repintar por eso le borraría
     el foco a quien está escribiendo en el buscador. */
  let firmaPintada = "";
  function firma() {
    const movs = UI.movimientosCaja();
    return movs.length + "|" + movs.reduce(function (t, m) { return t + m.monto; }, 0).toFixed(2) + "|" +
      movs.map(function (m) { return m.estado.charAt(0) + (m.metodo || "").charAt(0); }).join("") + "|" + UI.correccionesCaja().length;
  }

  /* Si otra pestaña registra un pago, se repinta, salvo que haya un modal
     abierto o que nada de la caja haya cambiado. */
  window.addEventListener("utplabs:avisos", function () {
    if (!refrescar || document.querySelector(".modal-fondo")) return;
    if (firma() === firmaPintada) return;
    refrescar();
  });

  window.UTPLabsFinanzas = { pintar: pintar };
})();
