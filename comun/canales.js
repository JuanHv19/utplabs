/* UTPLabs · Matriz de canales de mensajería
   ------------------------------------------------------------------
   Esta es la pieza que decide quién le puede escribir a quién, y sale
   entera del Bizagi: si en el diagrama hay una flecha entre dos carriles,
   acá hay un canal; si no la hay, no existe y se responde
   CANAL_NO_PERMITIDO.

   En el sistema real esto vive en la tabla `canal_mensajeria` y lo valida
   `CanalService` en el backend. Acá está en el cliente porque no hay
   backend todavía, pero está aislado en un solo archivo justamente para
   que el día que exista la API se borre este archivo y no se toque nada
   más. Que el botón no aparezca en la pantalla NO es la protección: la
   protección es esta comprobación, y por eso todas las pantallas la
   llaman antes de abrir cualquier hilo. */

(function () {
  "use strict";

  const CANALES = [
    { codigo: "ENCARGADO_COORDINADOR", origen: "ENCARGADO", destino: "COORDINADOR", nivel: "ABIERTO", quienAbre: "AMBOS",
      titulo: "Encargado y coordinación",
      bizagi: "Cancelar con motivo y comentario obligatorio → Revisar la cancelación en el buzón prioritario" },
    { codigo: "COORDINADOR_SAE", origen: "COORDINADOR", destino: "SAE", nivel: "ABIERTO", quienAbre: "AMBOS",
      titulo: "Coordinación y SAE",
      bizagi: "Reportar a SAE: materiales, tipo de daño, monto, comentario y fotos" },
    { codigo: "COORDINADOR_ADMIN", origen: "COORDINADOR", destino: "ADMIN", nivel: "ABIERTO", quienAbre: "AMBOS",
      titulo: "Coordinación y administración",
      bizagi: "Carril del administrador web como soporte técnico" },
    { codigo: "ENCARGADO_ADMIN", origen: "ENCARGADO", destino: "ADMIN", nivel: "ABIERTO", quienAbre: "AMBOS",
      titulo: "Encargado y administración",
      bizagi: "Nota: la incidencia queda registrada y también la ve el administrador" },
    { codigo: "SAE_ADMIN", origen: "SAE", destino: "ADMIN", nivel: "ABIERTO", quienAbre: "AMBOS",
      titulo: "SAE y administración",
      bizagi: "Carril del SAE en la apertura del ciclo" },

    { codigo: "ALUMNO_SAE_ACCESO", origen: "ALUMNO", destino: "SAE", nivel: "GUIADO", quienAbre: "ORIGEN",
      titulo: "No puedo entrar a mi cuenta", motivo: "ACCESO", referencia: "NINGUNA", sinSesion: true,
      bizagi: "Pedir al SAE que restablezca su acceso → Verificar la identidad y enviar el enlace de restablecimiento" },
    { codigo: "ALUMNO_ENCARGADO_MATERIAL", origen: "ALUMNO", destino: "ENCARGADO", nivel: "GUIADO", quienAbre: "ORIGEN",
      titulo: "Material defectuoso", motivo: "MATERIAL", referencia: "RESERVA", estadoReserva: ["EN_CURSO"],
      bizagi: "Reportar el material defectuoso desde el panel → Reemplazar el material desde almacén" },
    { codigo: "ALUMNO_ADMIN_FALLA", origen: "ALUMNO", destino: "ADMIN", nivel: "GUIADO", quienAbre: "ORIGEN",
      titulo: "Falla del sistema", motivo: "FALLA", referencia: "RESERVA",
      bizagi: "Reportar la falla al soporte técnico → Notificar la solución al alumno" },

    { codigo: "SAE_ALUMNO_COBRO", origen: "SAE", destino: "ALUMNO", nivel: "DIRIGIDO", quienAbre: "ORIGEN",
      titulo: "Cobro por daño", referencia: "REPORTE_DANO",
      bizagi: "Notificar al alumno el monto a pagar y el detalle → Recibir la notificación y pagar" },

    /* Agregado el 23/09. Cuando el grupo devuelve un elemento dañado o roto,
       el encargado le escribe al alumno responsable para que cuente qué pasó
       y mande sus fotos. Sale de la corrección 6 de la profesora, «notificar
       al estudiante su incidencia por dañar un equipo», que en el Bizagi es
       «Registrar gastado, roto o no visible con comentario». El cobro sigue
       siendo del SAE: este hilo es la conversación, no el monto.

       Lo abre el encargado del aula, o coordinación por él cuando el daño
       le llega sin hilo. Aun así los que hablan son el encargado y el
       alumno: coordinación no entra, porque con el alumno no tiene canal.
       Lo cierra el encargado con un resultado. */
    { codigo: "ENCARGADO_ALUMNO_DANO", origen: "ENCARGADO", destino: "ALUMNO", nivel: "DIRIGIDO", quienAbre: "ORIGEN",
      titulo: "Elemento dañado", referencia: "RESERVA", abreEnSuNombre: ["COORDINADOR"], cierraOrigen: true,
      bizagi: "Registrar gastado, roto o no visible con comentario → ¿Lo dañó un alumno? (corrección 6)" }
  ];

  /* Los que NO existen, escritos a propósito para poder explicarlos.
     No hacen falta para la lógica: todo lo que no está en CANALES ya está
     prohibido. Están acá porque son la pregunta que van a hacer. */
  const CERRADOS = [
    { par: "ALUMNO ↔ ALUMNO", porque: "La coordinación del grupo la hacen por fuera; al sistema solo le hacen falta los códigos." },
    { par: "ALUMNO ↔ COORDINADOR", porque: "En el Bizagi el coordinador nunca le habla al alumno: le responde por el SAE o por el encargado del aula." },
    { par: "ENCARGADO ↔ ENCARGADO", porque: "No hay ninguna flecha entre dos encargados en el diagrama." },
    { par: "ENCARGADO ↔ SAE", porque: "Todo lo que tengan que decirse pasa por el coordinador, que es quien asigna y quien reporta." },
    { par: "CUALQUIERA ↔ ALMACÉN UTP", porque: "Es un carril externo y no usa UTPLabs." }
  ];

  const MOTIVOS = {
    ACCESO: { codigo: "ACCESO", texto: "No puedo entrar a mi cuenta", canal: "ALUMNO_SAE_ACCESO",
      ayuda: "Se abre desde el login." },
    MATERIAL: { codigo: "MATERIAL", texto: "Material defectuoso", canal: "ALUMNO_ENCARGADO_MATERIAL",
      ayuda: "Le llega al encargado." },
    FALLA: { codigo: "FALLA", texto: "Falla del sistema", canal: "ALUMNO_ADMIN_FALLA",
      ayuda: "Le llega a soporte técnico." }
  };

  const LIMITE_HILOS = 3;
  const LIMITE_MENSAJES = 5;
  const VENTANA_MENSAJES_MIN = 10;

  /* ---------- Almacenamiento (hace de Mongo) ---------- */
  const CLAVE = "utplabs_mensajeria";
  let memoria = null;

  function leer() {
    if (memoria) return memoria;
    try {
      const crudo = localStorage.getItem(CLAVE);
      if (crudo) { memoria = JSON.parse(crudo); return memoria; }
    } catch (e) { /* file:// sin permisos: se trabaja en memoria */ }
    memoria = { conversaciones: sembrar(), siguienteId: 100 };
    guardar();
    return memoria;
  }

  /* Lo que otra pestaña escribió: se vuelve a leer en el próximo acceso. */
  window.addEventListener("storage", function (ev) {
    if (ev.key === null || ev.key === CLAVE) memoria = null;
  });

  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(memoria)); } catch (e) { /* en memoria */ }
  }

  function reiniciar() {
    memoria = { conversaciones: sembrar(), siguienteId: 100 };
    guardar();
  }

  function ahora() { return new Date().toISOString(); }

  /* ---------- Conversaciones de ejemplo ---------- */
  function sembrar() {
    const D = window.UTPLabsDatos;
    const h = (off, hh, mm) => D.dia(off, hh, mm).toISOString();
    return [
      { id: 1, canal: "ENCARGADO_COORDINADOR", nivel: "ABIERTO", estado: "ABIERTA",
        participantes: [10, 20], referencia: null, motivo: null, abiertaPor: 10, abiertaEn: h(-5, 8, 0),
        mensajes: [
          { emisor: "SISTEMA", texto: "Cancelación de RES-000106 (M-310, Simulación Clínica). Motivo: falla de equipos o instalaciones. Comentario del encargado: dos simuladores fuera de servicio, no alcanza para el grupo.", ts: h(-1, 17, 40), prioritario: true, automatico: true },
          { emisor: 10, texto: "Persona 24, ya avisé a mantenimiento. Si llegan mañana temprano igual no alcanza para seis puestos.", ts: h(-1, 17, 45) },
          { emisor: "SISTEMA", texto: "Material MAT-0106 (Multímetro de banco, C-402) pasó de BUEN_ESTADO a ROTO. Comentario: carcasa partida, no da lectura.", ts: h(-2, 16, 20), prioritario: true, automatico: true }
        ] },
      { id: 2, canal: "COORDINADOR_SAE", nivel: "ABIERTO", estado: "ABIERTA",
        participantes: [20, 30], referencia: null, motivo: null, abiertaPor: 20, abiertaEn: h(-2, 17, 0),
        mensajes: [
          { emisor: 20, texto: "Persona 25, va reporte de daño de RES-000104. Multímetro MAT-0106 roto, S/ 420.00, responsable la anfitriona U99000000.", ts: h(-2, 17, 2), prioritario: true, referencia: { tipo: "REPORTE_DANO", id: 1 } },
          { emisor: 30, texto: "Recibido. Le abro el hilo a la alumna hoy mismo.", ts: h(-2, 17, 30) }
        ] },
      { id: 3, canal: "SAE_ALUMNO_COBRO", nivel: "DIRIGIDO", estado: "ABIERTA",
        participantes: [30, 1], referencia: { tipo: "REPORTE_DANO", id: 1 }, motivo: null, abiertaPor: 30, abiertaEn: h(-1, 9, 30),
        mensajes: [
          { emisor: 30, texto: "Buenos días. Por la reserva RES-000104 del aula C-402 se registró un daño: multímetro de banco MAT-0106, roto completamente. Monto a pagar: S/ 420.00, que es su valor de reposición. El detalle está en el reporte. El pago se hace en caja de la universidad.", ts: h(-1, 9, 30), prioritario: true },
          { emisor: 1, texto: "Buenos días. El multímetro ya estaba con la carcasa rajada cuando lo recibimos, ¿puedo mandar la foto que le tomé al inicio de la práctica?", ts: h(-1, 10, 15) }
        ] },
      { id: 4, canal: "ALUMNO_ENCARGADO_MATERIAL", nivel: "GUIADO", estado: "ABIERTA",
        participantes: [1, 10], referencia: { tipo: "RESERVA", id: 1 }, motivo: "MATERIAL", abiertaPor: 1, abiertaEn: h(0, 9, 20),
        mensajes: [
          { emisor: 1, texto: "La bureta MAT-0102 llegó con la escala borrada, no se puede leer el volumen.", ts: h(0, 9, 20) }
        ] },
      { id: 5, canal: "ALUMNO_ADMIN_FALLA", nivel: "GUIADO", estado: "CERRADA", resultado: "RESUELTO",
        participantes: [1, 40], referencia: { tipo: "RESERVA", id: 3 }, motivo: "FALLA", abiertaPor: 1, abiertaEn: h(-1, 20, 5),
        cerradaPor: 40, cerradaEn: h(-1, 21, 0),
        mensajes: [
          { emisor: 1, texto: "El contador de la retención se quedó en 00:00 y no me dejó enviar la solicitud.", ts: h(-1, 20, 5) },
          { emisor: 40, texto: "Era el reloj del servidor, ya está corregido. Vuelve a intentar la reserva, el horario quedó libre.", ts: h(-1, 20, 50) },
          { emisor: "SISTEMA", texto: "Hilo cerrado con resultado RESUELTO.", ts: h(-1, 21, 0), automatico: true }
        ] },
      /* Los dos pedidos de acceso con los que abre la bandeja del SAE.
         Agregados el 16/09 para el bloque 11: el canal existía desde el
         bloque 1 y `pedirAyudaAcceso()` sabía abrirlo, pero sin sembrar
         ninguno la bandeja nacía vacía y no se podía mostrar el trámite
         entero —verificar, mandar el enlace y cerrar— sin fabricar uno a
         mano en la demo.

         Los dos casos son los que la pantalla de Cuentas resuelve de
         distinta manera: uno no activó su cuenta y necesita otro enlace de
         activación; el otro se quedó bloqueado por intentos fallidos y
         necesita que lo desbloqueen. */
      { id: 6, canal: "ALUMNO_SAE_ACCESO", nivel: "GUIADO", estado: "ABIERTA",
        participantes: [6, 30], referencia: null, motivo: "ACCESO", abiertaPor: 6, abiertaEn: h(-1, 11, 5),
        mensajes: [
          { emisor: 6, texto: "No puedo entrar a mi cuenta. Pido que me restablezcan el acceso.", ts: h(-1, 11, 5) },
          { emisor: 6, texto: "Me dice que la cuenta no está activada. El correo del enlace nunca me llegó, revisé también no deseados.", ts: h(-1, 11, 7) }
        ] },
      { id: 7, canal: "ALUMNO_SAE_ACCESO", nivel: "GUIADO", estado: "ABIERTA",
        participantes: [4, 30], referencia: null, motivo: "ACCESO", abiertaPor: 4, abiertaEn: h(0, 7, 40),
        mensajes: [
          { emisor: 4, texto: "No puedo entrar a mi cuenta. Pido que me restablezcan el acceso.", ts: h(0, 7, 40) },
          { emisor: 4, texto: "Me equivoqué varias veces con la contraseña y ahora no me deja ni intentar. Tengo laboratorio de Medicina pasado mañana.", ts: h(0, 7, 42) }
        ] },
      /* La falla abierta con la que trabaja el administrador. Agregada el
         17/09 para el bloque 12: el hilo 5 es una falla ya resuelta, así que
         su bandeja de incidencias nacía sin nada que atender. Esta es de las
         que se escalan: arreglarla pide tocar código, y eso ya no es de la
         web. */
      { id: 8, canal: "ALUMNO_ADMIN_FALLA", nivel: "GUIADO", estado: "ABIERTA",
        participantes: [3, 40], referencia: { tipo: "RESERVA", id: 3 }, motivo: "FALLA", abiertaPor: 3, abiertaEn: h(0, 8, 25),
        mensajes: [
          { emisor: 3, texto: "Descargué el archivo de calendario de RES-000103 y baja vacío, 0 KB. Lo intenté en Chrome y en el celular, igual.", ts: h(0, 8, 25) }
        ] },
      /* El hilo del multímetro roto de RES-000104. Agregado el 23/09 con el
         canal: lo abrió el encargado al recibirlo roto, y cuadra con lo que
         la alumna le contesta después al SAE en el hilo de cobro. */
      { id: 9, canal: "ENCARGADO_ALUMNO_DANO", nivel: "DIRIGIDO", estado: "ABIERTA",
        participantes: [10, 1], referencia: { tipo: "RESERVA", id: 4 }, motivo: null, abiertaPor: 10, abiertaEn: h(-2, 16, 41),
        mensajes: [
          { emisor: "SISTEMA", texto: "Durante tu reserva RES-000104 (aula C-402) el encargado registró este elemento como roto: multímetro de banco × 1. Figuras como responsable. Por acá te escribe el encargado del aula con el detalle y las fotos; responde con tu versión y tus propias fotos si las tienes. El monto, si corresponde, te lo avisa el SAE aparte.", ts: h(-2, 16, 41), prioritario: true, automatico: true },
          { emisor: 10, texto: "Persona 01, al recibir los materiales el multímetro estaba en el suelo con la carcasa partida y ya no da lectura. ¿Qué pasó?", ts: h(-2, 16, 43) },
          { emisor: 1, texto: "Cuando nos lo dieron ya tenía una rajadura en la carcasa. Al mover el protoboard se resbaló de la mesa y terminó de partirse. Tengo una foto del inicio de la práctica.", ts: h(-2, 16, 55) },
          { emisor: 10, texto: "Mándala por acá, por favor. Ya lo pasé a coordinación y el SAE te va a escribir por el monto.", ts: h(-2, 17, 1) }
        ] }
    ];
  }

  /* ---------- El portero ---------- */
  /* Entre dos roles puede haber más de un canal: alumno y SAE tienen el de
     acceso (lo abre el alumno) y el de cobro (lo abre el SAE). Por eso esto
     devuelve la lista y no el primero que aparezca. */
  function canalesEntre(rolA, rolB) {
    return CANALES.filter(c =>
      (c.origen === rolA && c.destino === rolB) ||
      (c.destino === rolA && c.origen === rolB));
  }

  function buscarCanal(rolA, rolB) {
    const lista = canalesEntre(rolA, rolB);
    return lista.length ? lista[0] : null;
  }

  function porCodigo(codigo) { return CANALES.find(c => c.codigo === codigo) || null; }

  /* Devuelve { ok: true, canal } o { ok: false, error, mensaje }.
     Nunca lanza: quien llama decide cómo mostrar el rechazo. */
  function puedeAbrir(rolOrigen, rolDestino) {
    const lista = canalesEntre(rolOrigen, rolDestino);
    if (!lista.length) {
      return { ok: false, error: "CANAL_NO_PERMITIDO",
        mensaje: "No existe conversación entre " + rolOrigen + " y " + rolDestino + ". El Bizagi no une esos dos carriles." };
    }
    /* De los canales que unen a esos dos roles, se busca uno donde este
       lado sea el que puede abrir. */
    const abrible = lista.find(c => c.quienAbre === "AMBOS" || c.origen === rolOrigen);
    if (!abrible) {
      const c = lista[0];
      return { ok: false, error: "CANAL_NO_PERMITIDO",
        mensaje: "Este canal solo lo abre " + c.origen + ". " + rolOrigen + " únicamente puede responder." };
    }
    return { ok: true, canal: abrible };
  }

  function puedeEscribir(rolA, rolB) {
    return buscarCanal(rolA, rolB) !== null;
  }

  /* Canales visibles para un rol, con el papel que le toca. */
  function canalesDe(rol) {
    return CANALES.filter(c => c.origen === rol || c.destino === rol).map(c => ({
      codigo: c.codigo, titulo: c.titulo, nivel: c.nivel, bizagi: c.bizagi,
      otroRol: c.origen === rol ? c.destino : c.origen,
      puedeAbrirlo: c.quienAbre === "AMBOS" || c.origen === rol
    }));
  }

  function motivosDe(rol) {
    if (rol !== "ALUMNO") return [];
    return Object.keys(MOTIVOS).map(k => MOTIVOS[k]);
  }

  /* ---------- Resolución del destinatario ----------
     El cliente nunca elige a quién le escribe. Si manda un destinatario,
     se ignora: lo calcula esta función, igual que lo haría el service.

     `autor` es opcional para no romper el uso de solo lectura —la vista
     previa de «a quién le llega»—, pero cuando llega (es decir, cuando de
     verdad se está abriendo un hilo) es la única defensa que impide escribir
     sobre la reserva de otro. La pantalla solo ofrece las reservas propias,
     pero eso no protege nada: la comprobación tiene que estar acá, igual que
     la haría el service, porque una petición armada a mano no pasa por el
     `<select>`. Un alumno solo abre un hilo referido a una reserva en la que
     figura como integrante. */
  function resolverDestinatario(motivoCodigo, contexto, autor) {
    const D = window.UTPLabsDatos;
    const motivo = MOTIVOS[motivoCodigo];
    if (!motivo) return { ok: false, error: "MOTIVO_REQUERIDO", mensaje: "Elige un motivo de la lista." };
    const canal = porCodigo(motivo.canal);

    if (canal.referencia === "RESERVA") {
      const reserva = D.reservas.find(r => r.id === Number(contexto && contexto.reservaId));
      if (!reserva) {
        return { ok: false, error: "REFERENCIA_REQUERIDA", mensaje: "Este motivo necesita que elijas una reserva." };
      }
      /* La pertenencia se revisa antes que el estado: así ni siquiera se filtra
         en qué estado está una reserva ajena. */
      if (autor && canal.origen === "ALUMNO" && reserva.integrantes.indexOf(autor.id) === -1) {
        return { ok: false, error: "SIN_PERMISO",
          mensaje: "Solo puedes abrir un hilo sobre una reserva en la que participas." };
      }
      if (canal.estadoReserva && canal.estadoReserva.indexOf(reserva.estado) === -1) {
        return { ok: false, error: "REFERENCIA_REQUERIDA",
          mensaje: "Solo se puede reportar material defectuoso durante la reserva. " + reserva.codigo + " está en estado " + reserva.estado + "." };
      }
      if (canal.destino === "ENCARGADO") {
        if (!reserva.encargadoId) {
          return { ok: false, error: "DESTINATARIO_NO_RESUELTO",
            mensaje: "Esa reserva no tiene encargado asignado. El bot lo deriva según sus reglas." };
        }
        return { ok: true, canal: canal, destinatarioId: reserva.encargadoId, referencia: { tipo: "RESERVA", id: reserva.id } };
      }
      const admin = D.usuarios.find(u => u.rol === "ADMIN" && u.activo);
      if (!admin) return { ok: false, error: "DESTINATARIO_NO_RESUELTO", mensaje: "No hay administrador de turno." };
      return { ok: true, canal: canal, destinatarioId: admin.id, referencia: { tipo: "RESERVA", id: reserva.id } };
    }

    const sae = D.usuarios.find(u => u.rol === "SAE" && u.activo);
    if (!sae) return { ok: false, error: "DESTINATARIO_NO_RESUELTO", mensaje: "No hay gestor SAE disponible." };
    return { ok: true, canal: canal, destinatarioId: sae.id, referencia: null };
  }

  /* ---------- Operaciones sobre hilos ---------- */
  function hilos() { return leer().conversaciones; }

  function hilosDe(usuarioId) {
    return hilos()
      .filter(c => c.participantes.indexOf(usuarioId) !== -1)
      .sort((a, b) => ultimoTs(b).localeCompare(ultimoTs(a)));
  }

  function hilosDeCanal(codigo) {
    return hilos().filter(c => c.canal === codigo).sort((a, b) => ultimoTs(b).localeCompare(ultimoTs(a)));
  }

  function hilo(id) { return hilos().find(c => c.id === Number(id)) || null; }

  /* El más reciente, no el último del arreglo: las conversaciones de ejemplo
     no vienen en orden, y marcar un hilo como visto con una fecha vieja
     dejaba mensajes sin leer para siempre. */
  function ultimoTs(c) {
    return c.mensajes.reduce((max, m) => String(m.ts) > max ? String(m.ts) : max, "") || c.abiertaEn;
  }

  function abiertosDe(usuarioId) {
    return hilosDe(usuarioId).filter(c => c.estado === "ABIERTA" && c.nivel === "GUIADO" && c.abiertaPor === usuarioId);
  }

  /* Abre un hilo guiado. Devuelve { ok, hilo } o { ok:false, error, mensaje }. */
  function abrirHiloGuiado(autor, motivoCodigo, texto, contexto) {
    const permiso = puedeAbrir(autor.rol, (MOTIVOS[motivoCodigo] ? porCodigo(MOTIVOS[motivoCodigo].canal).destino : ""));
    if (!permiso.ok) return permiso;

    if (!texto || !texto.trim()) {
      return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "Escribe de qué se trata antes de enviar." };
    }
    if (abiertosDe(autor.id).length >= LIMITE_HILOS) {
      return { ok: false, error: "LIMITE_HILOS",
        mensaje: "Ya tienes " + LIMITE_HILOS + " hilos abiertos. Cierra alguno o espera a que lo cierren para abrir otro." };
    }
    const limite = topeMensajes(autor.id);
    if (!limite.ok) return limite;

    const destino = resolverDestinatario(motivoCodigo, contexto, autor);
    if (!destino.ok) return destino;

    const est = leer();
    const nuevo = {
      id: est.siguienteId++,
      canal: destino.canal.codigo,
      nivel: "GUIADO",
      estado: "ABIERTA",
      participantes: [autor.id, destino.destinatarioId],
      referencia: destino.referencia,
      motivo: motivoCodigo,
      abiertaPor: autor.id,
      abiertaEn: ahora(),
      mensajes: [{ emisor: autor.id, texto: texto.trim(), ts: ahora() }]
    };
    est.conversaciones.push(nuevo);
    guardar();
    if (window.UTPLabsBot) {
      window.UTPLabsBot.registrarEvento("HILO_ABIERTO_" + motivoCodigo, destino.destinatarioId, nuevo.id);
    }
    return { ok: true, hilo: nuevo };
  }

  /* Cuenta los mensajes del usuario en la ventana y aplica el tope. */
  function topeMensajes(usuarioId) {
    const desde = Date.now() - VENTANA_MENSAJES_MIN * 60000;
    let n = 0;
    hilos().forEach(c => c.mensajes.forEach(m => {
      if (m.emisor === usuarioId && new Date(m.ts).getTime() >= desde) n++;
    }));
    if (n >= LIMITE_MENSAJES) {
      return { ok: false, error: "DEMASIADOS_MENSAJES",
        mensaje: "Llegaste al tope de " + LIMITE_MENSAJES + " mensajes cada " + VENTANA_MENSAJES_MIN + " minutos. Espera un rato." };
    }
    return { ok: true };
  }

  /* Un mensaje del personal puede ir atado a un expediente —el reporte de
     daño que coordinación le manda al SAE— y marcado como prioritario. El
     alumno no marca nada: lo que escribe llega como cualquier respuesta. */
  function nuevoMensaje(autor, texto, extra) {
    const m = { emisor: autor.id, texto: texto.trim(), ts: ahora() };
    if (extra && autor.rol !== "ALUMNO") {
      if (extra.prioritario) m.prioritario = true;
      if (extra.referencia) m.referencia = extra.referencia;
    }
    return m;
  }

  function responder(hiloId, autor, texto, extra) {
    const c = hilo(hiloId);
    if (!c) return { ok: false, error: "SIN_PERMISO", mensaje: "Ese hilo no existe." };
    if (c.participantes.indexOf(autor.id) === -1) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "No participas en ese hilo." };
    }
    if (c.estado === "CERRADA") {
      return { ok: false, error: "HILO_CERRADO", mensaje: "El hilo está cerrado. Quedó de solo lectura." };
    }
    if (!texto || !texto.trim()) {
      return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "Escribe algo antes de enviar." };
    }
    if (autor.rol === "ALUMNO") {
      const limite = topeMensajes(autor.id);
      if (!limite.ok) return limite;
    }
    c.mensajes.push(nuevoMensaje(autor, texto, extra));
    guardar();
    /* Si escribe el personal y del otro lado hay un alumno, le llega también
       por correo (comun/correo.js). Lo que escribe el alumno no sale por correo. */
    if (window.UTPLabsCorreo) window.UTPLabsCorreo.hiloRespuesta(c, autor, c.mensajes[c.mensajes.length - 1]);
    return { ok: true, hilo: c };
  }

  /* ¿Puede este usuario cerrar este hilo? Un guiado lo cierra quien lo
     atiende; un dirigido, solo si su canal lo permite (`cierraOrigen`) y lo
     cierra el rol que lo abre. El alumno no cierra ninguno. */
  function puedeCerrar(c, autor) {
    if (!c || c.estado !== "ABIERTA" || c.participantes.indexOf(autor.id) === -1) return false;
    if (c.nivel === "GUIADO") return c.abiertaPor !== autor.id;
    const canal = porCodigo(c.canal);
    return c.nivel === "DIRIGIDO" && !!canal && !!canal.cierraOrigen && autor.rol === canal.origen;
  }

  /* Cerrar un hilo con resultado. El alumno no puede: solo quien atiende. */
  function cerrar(hiloId, autor, resultado) {
    const c = hilo(hiloId);
    if (!c) return { ok: false, error: "SIN_PERMISO", mensaje: "Ese hilo no existe." };
    const canal = porCodigo(c.canal);
    const dirigidoCerrable = c.nivel === "DIRIGIDO" && canal && canal.cierraOrigen;
    if (c.nivel !== "GUIADO" && !dirigidoCerrable) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Solo se cierran los hilos guiados. Los abiertos no se cierran nunca." };
    }
    if (dirigidoCerrable && autor.rol !== canal.origen) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Este hilo lo cierra el encargado del aula." };
    }
    if (c.nivel === "GUIADO" && c.abiertaPor === autor.id) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "El hilo lo cierra quien lo atiende, no quien lo abrió." };
    }
    if (c.participantes.indexOf(autor.id) === -1) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "No participas en ese hilo." };
    }
    c.estado = "CERRADA";
    c.resultado = resultado === "NO_PROCEDE" ? "NO_PROCEDE" : "RESUELTO";
    c.cerradaPor = autor.id;
    c.cerradaEn = ahora();
    c.mensajes.push({ emisor: "SISTEMA", texto: "Hilo cerrado con resultado " + c.resultado + ".", ts: ahora(), automatico: true });
    guardar();
    /* Solo el cierre que decide una persona. `cerrarPorReferencia()` no avisa
       por correo: lo cierra un cobro pagado o exonerado, y ese ya tiene el suyo. */
    if (window.UTPLabsCorreo) window.UTPLabsCorreo.hiloCerrado(c, autor);
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("HILO_CERRADO", c.abiertaPor, c.id);
    return { ok: true, hilo: c };
  }

  /* Cerrar un hilo porque su expediente se cerró, no porque alguien lo haya
     decidido en la pantalla.

     Es el caso del cobro por daño: `Stack y modelo de datos.md` dice que con
     el reporte en PAGADO o EXONERADO la conversación pasa a CERRADA y los
     POST responden HILO_CERRADO. Eso no pasaba: `cerrarCobro()` escribía
     «el hilo queda de solo lectura» y el hilo se quedaba ABIERTA, así que en
     la mensajería del SAE un cobro exonerado seguía figurando como abierto y
     el alumno todavía podía responder —el hueco que el LEEME dejaba anotado
     como pendiente del backend—.

     No pasa por `cerrar()` a propósito: ese exige un hilo guiado (o dirigido
     con `cierraOrigen`) y un autor que lo cierre con un resultado. Acá no hay
     autor, hay un estado, y por eso tampoco se escribe `cerradaPor`. */
  function cerrarPorReferencia(hiloId, resultado) {
    const c = hilo(hiloId);
    if (!c) return { ok: false, error: "SIN_PERMISO", mensaje: "Ese hilo no existe." };
    if (c.estado === "CERRADA") return { ok: true, hilo: c, yaEstaba: true };
    c.estado = "CERRADA";
    c.resultado = resultado === "NO_PROCEDE" ? "NO_PROCEDE" : "RESUELTO";
    c.cerradaEn = ahora();
    guardar();
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("HILO_CERRADO", c.abiertaPor, c.id);
    return { ok: true, hilo: c };
  }

  /* Hilo de acceso, el único que se abre sin sesión.
     Responde siempre lo mismo, exista o no el par código/correo, para que
     no sirva de oráculo de códigos. Por dentro solo abre si coincide. */
  /* `texto` es lo que el alumno escribió en el formulario del login. La
     pantalla lo pedía desde el bloque 1 y esta función lo descartaba: el
     hilo llegaba al SAE con la frase genérica y sin lo único que el alumno
     había podido contar. Ahora entra como su primer mensaje. */
  function pedirAyudaAcceso(codigo, correo, texto) {
    const D = window.UTPLabsDatos;
    const RESPUESTA = "Si el código y el correo corresponden a una cuenta, el SAE va a recibir tu pedido y te va a escribir a ese correo. Revisa también la carpeta de no deseados.";
    const alumno = D.usuarios.find(u =>
      u.rol === "ALUMNO" &&
      u.codigo.toUpperCase() === String(codigo || "").trim().toUpperCase() &&
      u.correo.toLowerCase() === String(correo || "").trim().toLowerCase());

    if (alumno) {
      const sae = D.usuarios.find(u => u.rol === "SAE" && u.activo);
      const est = leer();
      const suyo = String(texto || "").trim();
      const mensajes = [{ emisor: alumno.id, texto: "No puedo entrar a mi cuenta. Pido que me restablezcan el acceso.", ts: ahora() }];
      if (suyo) mensajes.push({ emisor: alumno.id, texto: suyo, ts: ahora() });
      est.conversaciones.push({
        id: est.siguienteId++, canal: "ALUMNO_SAE_ACCESO", nivel: "GUIADO", estado: "ABIERTA",
        participantes: [alumno.id, sae.id], referencia: null, motivo: "ACCESO",
        abiertaPor: alumno.id, abiertaEn: ahora(),
        mensajes: mensajes
      });
      guardar();
      if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("HILO_ABIERTO_ACCESO", sae.id, null);
    }
    return { ok: true, mensaje: RESPUESTA };
  }

  /* Le abre al alumno el hilo de cobro. Solo el SAE. */
  function abrirCobro(autor, alumnoId, reporteId, texto) {
    if (autor.rol !== "SAE") {
      return { ok: false, error: "CANAL_NO_PERMITIDO", mensaje: "El hilo de cobro solo lo abre el SAE." };
    }
    const est = leer();
    const nuevo = {
      id: est.siguienteId++, canal: "SAE_ALUMNO_COBRO", nivel: "DIRIGIDO", estado: "ABIERTA",
      participantes: [autor.id, Number(alumnoId)],
      referencia: { tipo: "REPORTE_DANO", id: Number(reporteId) }, motivo: null,
      abiertaPor: autor.id, abiertaEn: ahora(),
      mensajes: [{ emisor: autor.id, texto: texto, ts: ahora(), prioritario: true }]
    };
    est.conversaciones.push(nuevo);
    guardar();
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("MONTO_A_PAGAR", Number(alumnoId), nuevo.id);
    return { ok: true, hilo: nuevo };
  }

  /* Le abre al alumno el hilo por un elemento dañado de su reserva.
     `autor` es el encargado de esa reserva, o coordinación en su nombre
     (`abreEnSuNombre`): en los dos casos el hilo es entre el encargado y el
     alumno, y el primer mensaje es el aviso que escribe el sistema. Si el
     alumno ya tiene un hilo abierto por esa reserva, el aviso se suma a ese
     y no se abre otro. Es `POST /api/mensajeria/conversaciones` con el canal
     ENCARGADO_ALUMNO_DANO. */
  function abrirHiloDano(autor, reservaId, alumnoId, texto) {
    const D = window.UTPLabsDatos;
    const canal = porCodigo("ENCARGADO_ALUMNO_DANO");
    const r = D.reservas.find(x => x.id === Number(reservaId));
    if (!r) return { ok: false, error: "REFERENCIA_REQUERIDA", mensaje: "El hilo de un elemento dañado necesita su reserva." };

    const enSuNombre = (canal.abreEnSuNombre || []).indexOf(autor.rol) !== -1;
    if (autor.rol !== canal.origen && !enSuNombre) {
      return { ok: false, error: "CANAL_NO_PERMITIDO", mensaje: "Este hilo lo abre el encargado del aula, o coordinación por él." };
    }
    if (autor.rol === "ENCARGADO" && r.encargadoId !== autor.id) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Solo el encargado de " + r.codigo + " le puede escribir al grupo." };
    }
    if (!r.encargadoId) {
      return { ok: false, error: "DESTINATARIO_NO_RESUELTO", mensaje: r.codigo + " no tiene encargado: no hay quién converse con el alumno." };
    }
    if (r.integrantes.indexOf(Number(alumnoId)) === -1) {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Ese alumno no es del grupo de " + r.codigo + "." };
    }
    if (!texto || !texto.trim()) {
      return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "El aviso al alumno no puede ir vacío." };
    }

    const aviso = { emisor: "SISTEMA", texto: texto.trim(), ts: ahora(), prioritario: true, automatico: true };
    const existente = hilosDeCanal(canal.codigo).find(c => c.estado === "ABIERTA" &&
      c.referencia && c.referencia.id === r.id && c.participantes.indexOf(Number(alumnoId)) !== -1);
    if (existente) {
      existente.mensajes.push(aviso);
      guardar();
      return { ok: true, hilo: existente, existia: true };
    }

    const est = leer();
    const nuevo = {
      id: est.siguienteId++, canal: canal.codigo, nivel: "DIRIGIDO", estado: "ABIERTA",
      participantes: [r.encargadoId, Number(alumnoId)],
      referencia: { tipo: "RESERVA", id: r.id }, motivo: null,
      abiertaPor: autor.id, abiertaEn: ahora(),
      mensajes: [aviso]
    };
    est.conversaciones.push(nuevo);
    guardar();
    if (window.UTPLabsBot) window.UTPLabsBot.registrarEvento("ELEMENTO_DANADO", Number(alumnoId), nuevo.id);
    return { ok: true, hilo: nuevo, existia: false };
  }

  /* La conversación abierta entre dos personas en un canal. */
  function conversacionEntre(codigoCanal, idA, idB) {
    return hilosDeCanal(codigoCanal).find(c => c.estado === "ABIERTA" &&
      c.participantes.indexOf(Number(idA)) !== -1 && c.participantes.indexOf(Number(idB)) !== -1) || null;
  }

  /* Abre una conversación en un canal ABIERTO entre dos personas del
     personal. Agregado el 16/09 para el chat flotante: los canales abiertos
     existen siempre y cualquiera de los dos escribe primero, pero la
     conversación entre dos personas concretas nace con el primer mensaje, y
     este archivo no tenía cómo crearla. Es `POST /api/mensajeria/conversaciones`
     del contrato. Si ya existe, el mensaje va a esa. */
  function abrirConversacion(autor, codigoCanal, contraparteId, texto, extra) {
    const D = window.UTPLabsDatos;
    const canal = porCodigo(codigoCanal);
    const otro = D.usuarios.find(u => u.id === Number(contraparteId));
    if (!canal || canal.nivel !== "ABIERTO" || !otro) {
      return { ok: false, error: "CANAL_NO_PERMITIDO", mensaje: "Esa conversación no existe." };
    }
    const roles = [canal.origen, canal.destino];
    if (roles.indexOf(autor.rol) === -1 || roles.indexOf(otro.rol) === -1 || autor.rol === otro.rol) {
      return { ok: false, error: "CANAL_NO_PERMITIDO",
        mensaje: "El canal " + canal.titulo.toLowerCase() + " no une a " + autor.rol + " con " + otro.rol + "." };
    }
    const permiso = puedeAbrir(autor.rol, otro.rol);
    if (!permiso.ok) return permiso;
    if (!texto || !texto.trim()) {
      return { ok: false, error: "COMENTARIO_OBLIGATORIO", mensaje: "Escribe algo antes de enviar." };
    }
    const existente = conversacionEntre(codigoCanal, autor.id, otro.id);
    if (existente) return responder(existente.id, autor, texto, extra);

    const est = leer();
    const nueva = {
      id: est.siguienteId++, canal: codigoCanal, nivel: "ABIERTO", estado: "ABIERTA",
      participantes: [autor.id, otro.id], referencia: null, motivo: null,
      abiertaPor: autor.id, abiertaEn: ahora(),
      mensajes: [nuevoMensaje(autor, texto, extra)]
    };
    est.conversaciones.push(nueva);
    guardar();
    return { ok: true, hilo: nueva };
  }

  /* Mensaje escrito por el bot en un canal que ya existe.
     No puede abrir canales: si el canal está cerrado, el bot tampoco.
     `participantes` [idA, idB] lo manda a la conversación de esas dos
     personas —y si todavía no existe, la crea, porque el canal abierto sí
     existe—. Sin ese dato va a la primera conversación abierta del canal,
     que es lo que hacía antes del 16/09 y dejaba el aviso de un encargado
     en el hilo de otro. */
  function mensajeAutomatico(codigoCanal, texto, referencia, participantes) {
    const canal = porCodigo(codigoCanal);
    if (!canal) return { ok: false, error: "CANAL_NO_PERMITIDO", mensaje: "Ese canal no existe." };
    let c;
    if (participantes && participantes.length === 2) {
      c = conversacionEntre(codigoCanal, participantes[0], participantes[1]);
      if (!c && canal.nivel === "ABIERTO") {
        const est = leer();
        c = { id: est.siguienteId++, canal: codigoCanal, nivel: "ABIERTO", estado: "ABIERTA",
          participantes: [Number(participantes[0]), Number(participantes[1])], referencia: null, motivo: null,
          abiertaPor: "SISTEMA", abiertaEn: ahora(), mensajes: [] };
        est.conversaciones.push(c);
      }
    } else {
      c = hilosDeCanal(codigoCanal).find(x => x.estado === "ABIERTA");
    }
    if (!c) return { ok: false, error: "CANAL_NO_PERMITIDO", mensaje: "No hay conversación abierta en ese canal." };
    c.mensajes.push({ emisor: "SISTEMA", texto: texto, ts: ahora(), prioritario: true, automatico: true, referencia: referencia || null });
    guardar();
    return { ok: true, hilo: c };
  }

  window.UTPLabsCanales = {
    CANALES: CANALES, CERRADOS: CERRADOS, MOTIVOS: MOTIVOS,
    LIMITE_HILOS: LIMITE_HILOS, LIMITE_MENSAJES: LIMITE_MENSAJES, VENTANA_MENSAJES_MIN: VENTANA_MENSAJES_MIN,
    buscarCanal: buscarCanal, canalesEntre: canalesEntre, porCodigo: porCodigo, puedeAbrir: puedeAbrir, puedeEscribir: puedeEscribir,
    canalesDe: canalesDe, motivosDe: motivosDe, resolverDestinatario: resolverDestinatario,
    hilos: hilos, hilosDe: hilosDe, hilosDeCanal: hilosDeCanal, hilo: hilo, ultimoTs: ultimoTs,
    abiertosDe: abiertosDe, abrirHiloGuiado: abrirHiloGuiado, responder: responder, cerrar: cerrar, puedeCerrar: puedeCerrar,
    cerrarPorReferencia: cerrarPorReferencia,
    conversacionEntre: conversacionEntre, abrirConversacion: abrirConversacion,
    pedirAyudaAcceso: pedirAyudaAcceso, abrirCobro: abrirCobro, abrirHiloDano: abrirHiloDano, mensajeAutomatico: mensajeAutomatico,
    reiniciar: reiniciar
  };
})();
