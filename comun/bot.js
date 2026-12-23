/* UTPLabs · Bot de automatización
   ------------------------------------------------------------------
   Esto NO es el chatbot de IA. El chatbot conversa con el alumno y usa
   Gemini; vive en el portal del alumno y se configura en admin.

   Este bot es el carril "Sistema UTPLabs (automático)" del Bizagi hecho
   software: las dieciséis tareas que el diagrama muestra corriendo solas,
   más las reglas que deciden a quién le llega cada aviso. No usa modelo
   de lenguaje y no decide nada que no esté escrito en una regla.

   Se configura en automatizacion.labs.example.org, solo el administrador. */

(function () {
  "use strict";

  const CLAVE = "utplabs_bot";
  let memoria = null;

  /* ---------- Las tareas, tal cual el carril del diagrama ----------
     `bizagi` es el nombre exacto de la tarea dibujada. `critica: true`
     significa que apagarla rompe una regla del negocio, no un aviso:
     esas no tienen interruptor. */
  function tareasIniciales() {
    return [
      { codigo: "PUBLICAR_CICLO", grupo: "Acceso y ciclo", bizagi: "Publicar la disponibilidad del ciclo", disparador: "EVENTO", critica: false, activa: true },
      { codigo: "ENLACE_ACTIVACION", grupo: "Acceso y ciclo", bizagi: "Enviar el enlace de activación a cada alumno", disparador: "EVENTO", critica: false, activa: true },
      { codigo: "AVISO_INVENTARIO", grupo: "Acceso y ciclo", bizagi: "Avisar a encargados que el inventario actualizado está listo", disparador: "EVENTO", critica: false, activa: true },
      { codigo: "VALIDAR_CREDENCIALES", grupo: "Acceso y ciclo", bizagi: "Validar las credenciales y el límite de intentos", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "VERIFICAR_MATRICULA", grupo: "Acceso y ciclo", bizagi: "Verificar la matrícula en el ciclo vigente", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "MOSTRAR_RECHAZO", grupo: "Acceso y ciclo", bizagi: "Mostrar el rechazo en pantalla", disparador: "EVENTO", critica: false, activa: true },

      { codigo: "VALIDAR_REGLAS", grupo: "Reserva", bizagi: "Validar ciclo, rango de 2 semanas y regla de 3 días", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "RETENER_HORARIO", grupo: "Reserva", bizagi: "Retener el horario de 5 a 7 minutos", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "LIBERAR_HORARIO", grupo: "Reserva", bizagi: "Liberar el horario retenido", disparador: "RELOJ", cada: "30 s", critica: true, activa: true },
      { codigo: "AVISO_VENCIMIENTO", grupo: "Reserva", bizagi: "Avisar al grupo que venció el tiempo", disparador: "EVENTO", critica: false, activa: true },
      { codigo: "RESERVA_EN_ESPERA", grupo: "Reserva", bizagi: "Registrar la reserva EN ESPERA y avisar al coordinador", disparador: "EVENTO", critica: false, activa: true },
      { codigo: "RECHAZO_SIN_REVISION", grupo: "Reserva", bizagi: null, nota: "Rechazo automático de la solicitud sin revisar a su hora (descrito en la estructura, no dibujado)", disparador: "RELOJ", cada: "1 min", critica: true, activa: true },
      { codigo: "AVISO_APROBADA", grupo: "Reserva", bizagi: "Dejar APROBADA y notificar al grupo y al encargado", disparador: "EVENTO", critica: false, activa: true },

      { codigo: "CANCELAR_INASISTENCIA", grupo: "Día de la reserva", bizagi: "Cancelar por inasistencia y avisar al grupo y al coordinador", disparador: "RELOJ", cada: "1 min", critica: true, activa: true },
      { codigo: "CERRAR_CUMPLIDA", grupo: "Día de la reserva", bizagi: "Cerrar la reserva como CUMPLIDA", disparador: "EVENTO", critica: true, activa: true },

      { codigo: "EMITIR_BOLETA", grupo: "Dinero y materiales", bizagi: "Emitir la boleta y asociarla a la reserva", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "ANULAR_BOLETA", grupo: "Dinero y materiales", bizagi: null, nota: "Anular la boleta de una reserva rechazada o cancelada (sale del evento de fin «se anula la compra»)", disparador: "EVENTO", critica: true, activa: true },
      { codigo: "AVISO_MATERIAL", grupo: "Dinero y materiales", bizagi: "Enviar el aviso automático al coordinador por chat", disparador: "EVENTO", critica: false, activa: true },

      { codigo: "REINTENTO_CORREO", grupo: "Sistema", bizagi: null, nota: "Proceso programado del rol 2", disparador: "RELOJ", cada: "5 min", critica: false, activa: true },
      { codigo: "SALUD_PORTALES", grupo: "Sistema", bizagi: null, nota: "Proceso programado del rol 2", disparador: "RELOJ", cada: "30 s", critica: false, activa: true },

      /* ---------- Acceso, deudas y plazos (26/09) ----------
         Cuatro tareas que no están dibujadas en el Bizagi y no se pueden
         inventar como si lo estuvieran: el diagrama no tiene deudas ni
         plazos de descargo. Se declaran con su `nota` diciendo de dónde
         salen, igual que RECHAZO_SIN_REVISION y ANULAR_BOLETA, que tampoco
         están dibujadas.

         Las dos primeras son críticas porque son reglas del negocio y no
         avisos: si DEUDA_DE_REPORTE no corre, un alumno queda debiendo sin
         que el sistema lo sepa; si VENCER_PLAZO_DESCARGO no corre, un plazo
         no vence nunca y la sanción no se puede iniciar. Apagarlas haría que
         el sistema contradiga su propio proceso. */
      { codigo: "DEUDA_DE_REPORTE", grupo: "Acceso y deudas", bizagi: null,
        nota: "Abrir la deuda del alumno cuando el SAE le notifica el cobro, y cerrarla cuando lo marca pagado o exonerado",
        disparador: "RELOJ", cada: "1 min", critica: true, activa: true },
      { codigo: "VENCER_PLAZO_DESCARGO", grupo: "Acceso y deudas", bizagi: null,
        nota: "Dar por vencido el plazo de descargo del alumno y habilitar el procedimiento de sanción",
        disparador: "RELOJ", cada: "1 min", critica: true, activa: true },
      { codigo: "AVISO_PLAZO_DESCARGO", grupo: "Acceso y deudas", bizagi: null,
        nota: "Recordarle al alumno que le queda un día de plazo para responder",
        disparador: "RELOJ", cada: "1 h", critica: false, activa: true },
      { codigo: "AVISO_ACCESO_RESTRINGIDO", grupo: "Acceso y deudas", bizagi: null,
        nota: "Avisar al alumno que una deuda o una sanción le cerró el acceso a los laboratorios",
        disparador: "EVENTO", critica: false, activa: true },
      { codigo: "SANCION_APLICADA", grupo: "Acceso y deudas", bizagi: null,
        nota: "Avisar la sanción al alumno y a coordinación cuando el plazo vence sin descargo",
        disparador: "EVENTO", critica: false, activa: true },
      { codigo: "ROL_ALUMNO_SIN_VALIDAR", grupo: "Acceso y deudas", bizagi: null,
        nota: "Avisar a coordinación que el SAE asignó un rol de alumno por fuera del padrón",
        disparador: "EVENTO", critica: false, activa: true }
    ].map(completarTarea);
  }

  /* ---------- Lo que la consola necesita de cada tarea ----------
     Horario, reintentos, última corrida, resultado y cuánto tardó. No están
     escritos uno por uno arriba porque salen de lo que la tarea es: una que
     manda chat respeta el horario de atención —la misma ventana que usa la
     regla HORARIO—, una que manda correo reintenta cinco veces, y las del
     reloj corren a toda hora.

     `ultimaCorrida` se ancla a la hora de la carga: una tarea que corre cada
     30 segundos y dice que corrió por última vez anteayer no sería una tarea,
     sería un error. */
  const HORARIO_ATENCION = "07:00 a 22:00";
  const SIEMPRE = "A toda hora";
  /* Las que le escriben a una persona por chat esperan al horario; las que
     mueven datos o mandan correo, no. */
  const TAREAS_CON_HORARIO = ["AVISO_INVENTARIO", "RESERVA_EN_ESPERA", "AVISO_MATERIAL", "AVISO_APROBADA",
    "ROL_ALUMNO_SIN_VALIDAR"];
  const TAREAS_CON_CORREO = ["ENLACE_ACTIVACION", "AVISO_APROBADA", "AVISO_VENCIMIENTO", "PUBLICAR_CICLO",
    "EMITIR_BOLETA", "REINTENTO_CORREO", "CANCELAR_INASISTENCIA",
    /* Estas tres salen también por correo porque son plazos y sanciones: si
       el alumno no abre el portal, el plazo le corre igual, y eso no puede
       depender de que entre a mirar la campana. */
    "AVISO_PLAZO_DESCARGO", "SANCION_APLICADA", "AVISO_ACCESO_RESTRINGIDO"];

  /* Minutos desde la última corrida. Las del reloj corrieron recién; las de
     evento, cuando pasó su evento. Es una tabla corta y explícita para que la
     demo cuente algo coherente y no números al azar. */
  const ULTIMA_CORRIDA_MIN = {
    SALUD_PORTALES: 0, LIBERAR_HORARIO: 0, CANCELAR_INASISTENCIA: 1, RECHAZO_SIN_REVISION: 1,
    DEUDA_DE_REPORTE: 1, VENCER_PLAZO_DESCARGO: 1,
    REINTENTO_CORREO: 3, VALIDAR_CREDENCIALES: 6, VERIFICAR_MATRICULA: 6, MOSTRAR_RECHAZO: 38,
    AVISO_PLAZO_DESCARGO: 45, VALIDAR_REGLAS: 52, RETENER_HORARIO: 52, AVISO_MATERIAL: 74,
    RESERVA_EN_ESPERA: 195, CERRAR_CUMPLIDA: 240, AVISO_APROBADA: 1180, EMITIR_BOLETA: 1180,
    AVISO_VENCIMIENTO: 1495, ROL_ALUMNO_SIN_VALIDAR: 2760, ANULAR_BOLETA: 2850,
    AVISO_ACCESO_RESTRINGIDO: 7200, SANCION_APLICADA: 7200,
    ENLACE_ACTIVACION: 5760, AVISO_INVENTARIO: 5760, PUBLICAR_CICLO: 51840
  };
  /* Cuánto tarda cada una, en milisegundos. REINTENTO_CORREO es la más lenta
     a propósito: abre conexión SMTP y espera, y el tablero tiene que poder
     señalar a una. */
  const DURACION_MS = {
    SALUD_PORTALES: 180, LIBERAR_HORARIO: 95, CANCELAR_INASISTENCIA: 320, RECHAZO_SIN_REVISION: 260,
    DEUDA_DE_REPORTE: 150, VENCER_PLAZO_DESCARGO: 190, AVISO_PLAZO_DESCARGO: 560,
    AVISO_ACCESO_RESTRINGIDO: 480, SANCION_APLICADA: 830, ROL_ALUMNO_SIN_VALIDAR: 410,
    REINTENTO_CORREO: 4260, VALIDAR_CREDENCIALES: 45, VERIFICAR_MATRICULA: 60, MOSTRAR_RECHAZO: 30,
    VALIDAR_REGLAS: 140, RETENER_HORARIO: 110, AVISO_MATERIAL: 640, RESERVA_EN_ESPERA: 580,
    CERRAR_CUMPLIDA: 210, AVISO_APROBADA: 1840, EMITIR_BOLETA: 390, AVISO_VENCIMIENTO: 720,
    ANULAR_BOLETA: 280, ENLACE_ACTIVACION: 1520, AVISO_INVENTARIO: 910, PUBLICAR_CICLO: 2100
  };
  /* La única que viene fallando: el encargado al que le escribe está
     inactivo. Es la misma historia que cuenta la regla de suplencia. */
  const RESULTADO_INICIAL = { AVISO_INVENTARIO: "FALLIDO" };

  function completarTarea(t) {
    const min = ULTIMA_CORRIDA_MIN[t.codigo];
    t.horario = TAREAS_CON_HORARIO.indexOf(t.codigo) !== -1 ? HORARIO_ATENCION : SIEMPRE;
    t.reintentos = TAREAS_CON_CORREO.indexOf(t.codigo) !== -1 ? 5 : t.disparador === "RELOJ" ? 1 : 3;
    t.duracion = DURACION_MS[t.codigo] || 200;
    t.ultimaCorrida = min === undefined ? null : new Date(Date.now() - min * 60000).toISOString();
    t.ultimoResultado = min === undefined ? null : (RESULTADO_INICIAL[t.codigo] || "OK");
    return t;
  }

  /* ---------- Reglas de redirección ----------
     Se evalúan en orden y la primera que calza manda.

     `origenRol` y `destinoRol` no son adorno: son lo que hace que
     `validarDestinoRegla()` pueda rechazar una regla que mande un aviso por
     un canal que la mensajería tiene cerrado. Sin esos dos campos, la acción
     era una frase en español y nadie podía comprobarla. Las que no redirigen
     a nadie —horario y agrupación— los llevan en null.

     `version`, `editadaPor` y `editadaEn` son el versionado que pide el
     documento: cada guardado deja además una fila en `reglaVersiones`. */
  function reglasIniciales() {
    return [
      { id: 1, orden: 1, nombre: "Escalar al administrador el buzón sin leer", tipo: "ESCALAMIENTO",
        evento: "RESERVA_EN_ESPERA", condicion: "mensaje prioritario al COORDINADOR sin leer por más de 30 min",
        accion: "repetir el aviso al ADMIN", origenRol: "COORDINADOR", destinoRol: "ADMIN",
        activa: true, disparos: 3, version: 1,
        nota: "Criterio nuestro, no está en el Bizagi. El diagrama deja que la solicitud se auto-rechace sin que nadie se entere." },
      { id: 2, orden: 2, nombre: "Suplencia por encargado inactivo", tipo: "SUPLENCIA",
        evento: "*", condicion: "el destinatario ENCARGADO está inactivo o bloqueado",
        accion: "mandar al COORDINADOR", origenRol: "ENCARGADO", destinoRol: "COORDINADOR",
        activa: true, disparos: 1, version: 1,
        nota: "E0003 Persona 23 está inactivo: sus avisos caen acá." },
      { id: 3, orden: 3, nombre: "Fuera del horario de atención solo correo", tipo: "HORARIO",
        evento: "*", condicion: "hora fuera de 07:00 a 22:00",
        accion: "retener el chat y mandar solo el correo", origenRol: null, destinoRol: null,
        activa: true, disparos: 12, version: 1 },
      { id: 4, orden: 4, nombre: "Agrupar cancelaciones por cierre de laboratorio", tipo: "AGRUPACION",
        evento: "LABORATORIO_CERRADO", condicion: "más de 5 avisos iguales al mismo destinatario en 10 min",
        accion: "un solo mensaje con la lista", origenRol: null, destinoRol: null,
        activa: true, disparos: 2, version: 1,
        nota: "Cerrar un aula cancela veinte reservas de golpe." },
      { id: 5, orden: 5, nombre: "Copiar al administrador los reportes de daño", tipo: "COPIA",
        evento: "REPORTE_DANO", condicion: "siempre", accion: "agregar al ADMIN como copia",
        origenRol: "COORDINADOR", destinoRol: "ADMIN", activa: true, disparos: 1, version: 1 },
      { id: 6, orden: 6, nombre: "Copiar al administrador los cierres de laboratorio", tipo: "COPIA",
        evento: "LABORATORIO_CERRADO", condicion: "siempre", accion: "agregar al ADMIN como copia",
        origenRol: "COORDINADOR", destinoRol: "ADMIN", activa: false, disparos: 0, version: 1 }
    ];
  }

  /* ---------- Plantillas ---------- */
  function plantillasIniciales() {
    return [
      { evento: "AVISO_APROBADA", canal: "CORREO", version: 3, asunto: "Tu reserva {{codigo}} fue aprobada",
        cuerpo: "Hola {{alumno}}:\n\nTu reserva {{codigo}} quedó APROBADA.\nAula: {{aula}} ({{tipo}})\nFecha: {{inicio}} a {{fin}}\nEncargado: {{encargado}}\n\nAdjuntamos el archivo .ics para tu calendario.\n\n{{firma}}" },
      { evento: "RESERVA_EN_ESPERA", canal: "CHAT", version: 2, asunto: null,
        cuerpo: "Solicitud {{codigo}} en espera. {{aula}}, {{inicio}}. Anfitrión: {{alumno}}. Revísala antes de su hora o se rechaza sola." },
      { evento: "CANCELAR_INASISTENCIA", canal: "CAMPANA", version: 1, asunto: "Reserva cancelada por inasistencia",
        cuerpo: "{{codigo}} se canceló: el grupo no se presentó en los 10 minutos de tolerancia." },
      { evento: "AVISO_MATERIAL", canal: "CHAT", version: 4, asunto: null,
        cuerpo: "Material {{material}} ({{producto}}, {{aula}}) pasó de {{estadoAnterior}} a {{estadoNuevo}}. Comentario: {{comentario}}" },
      { evento: "MONTO_A_PAGAR", canal: "CORREO", version: 2, asunto: "Monto a pagar por daño · {{codigo}}",
        cuerpo: "Hola {{alumno}}:\n\nPor la reserva {{codigo}} del aula {{aula}} se registró un daño.\nMaterial: {{material}}\nTipo: {{tipoDano}}\nMonto: S/ {{monto}}\n\nEl detalle y las fotos están en tu portal, apartado Mensajes.\n\n{{firma}}" },
      { evento: "ENLACE_ACTIVACION", canal: "CORREO", version: 1, asunto: "Activa tu cuenta de UTPLabs",
        cuerpo: "Hola {{alumno}}:\n\nTu cuenta de UTPLabs ya está creada. Entra al siguiente enlace para crear tu contraseña. Vence en 72 horas.\n\n{{enlace}}\n\n{{firma}}" },
      /* Las tres del 26/09. Los plazos y las sanciones salen también por
         correo: el plazo le corre al alumno aunque no abra el portal. */
      { evento: "AVISO_PLAZO_DESCARGO", canal: "CORREO", version: 1,
        asunto: "Te queda un día para responder · reporte {{codigo}}",
        cuerpo: "Hola {{alumno}}:\n\nEl plazo para presentar tu descargo por el daño registrado en {{codigo}} vence el {{plazo}}.\n\nMaterial: {{material}}\nMonto: S/ {{monto}}\n\nSi no respondes antes de esa fecha, el SAE puede iniciar un procedimiento de sanción. Puedes responder desde tu portal, en Mensajes.\n\n{{firma}}" },
      { evento: "SANCION_APLICADA", canal: "CORREO", version: 1,
        asunto: "Sanción aplicada · reporte {{codigo}}",
        cuerpo: "Hola {{alumno}}:\n\nSe te notificó el daño registrado en {{codigo}} y el plazo de {{dias}} días venció el {{plazo}} sin que presentaras tu descargo, así que se aplicó una sanción.\n\nMaterial: {{material}}\nMonto: S/ {{monto}}\nMotivo: {{comentario}}\n\nSi crees que hay un error, coordinación puede revisarla.\n\n{{firma}}" },
      { evento: "AVISO_ACCESO_RESTRINGIDO", canal: "CORREO", version: 1,
        asunto: "No puedes reservar laboratorios",
        cuerpo: "Hola {{alumno}}:\n\nTienes una deuda pendiente de S/ {{monto}} y coordinación decidió que te cierra el acceso a los laboratorios. No vas a poder pedir reservas nuevas ni entrar en el grupo de otro hasta que se resuelva.\n\nMotivo: {{comentario}}\n\nSe levanta al pagar en caja de la universidad o si el SAE la exonera. El detalle está en tu portal.\n\n{{firma}}" }
    ];
  }

  function identidadInicial() {
    return {
      nombre: "UTPLabs Bot",
      firma: "UTPLabs Bot · mensaje automático, no responder a este correo.",
      avatar: "fa-robot"
    };
  }

  /* ---------- Estado persistido ---------- */
  function leer() {
    if (memoria) return memoria;
    try {
      const crudo = localStorage.getItem(CLAVE);
      if (crudo) { memoria = JSON.parse(crudo); return memoria; }
    } catch (e) { /* en memoria */ }
    memoria = nuevoEstado();
    guardar();
    return memoria;
  }

  function nuevoEstado() {
    const D = window.UTPLabsDatos;
    const h = (off, hh, mm) => D.dia(off, hh, mm).toISOString();
    const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
    return {
      activo: true, pausadoEn: null, pausadoPor: null,
      tareas: tareasIniciales(), reglas: reglasIniciales(),
      plantillas: plantillasIniciales(), identidad: identidadInicial(),
      cola: [
        { id: 1, evento: "MONTO_A_PAGAR", canal: "CORREO", destinatario: "u99000000@alumno.example.org", estado: "ENVIADO", intento: 1, ts: h(-1, 9, 30) },
        { id: 2, evento: "AVISO_APROBADA", canal: "CORREO", destinatario: "u99000003@alumno.example.org", estado: "PENDIENTE", intento: 0, ts: h(0, 7, 5) },
        { id: 3, evento: "ENLACE_ACTIVACION", canal: "CORREO", destinatario: "u99000006@alumno.example.org", estado: "CUARENTENA", intento: 5, error: "Buzón lleno (rebote 5 de 5)", ts: h(-4, 8, 0) },
        { id: 4, evento: "RESERVA_EN_ESPERA", canal: "CHAT", destinatario: "cuenta3092@personal.example.org", estado: "ENVIADO", intento: 1, ts: h(-1, 15, 2) },
        { id: 5, evento: "AVISO_INVENTARIO", canal: "CORREO", destinatario: "cuenta2762@personal.example.org", estado: "FALLIDO", intento: 2, error: "Cuenta inactiva", ts: h(-3, 9, 0) }
      ],
      plantillaVersiones: [],
      reglaVersiones: [],
      bitacora: [
        /* Lo de la última hora, anclado a la hora de la carga. Sin esto, el
           tablero abría con «0 corridas en la última hora» y no se podía
           mostrar para qué sirve la pantalla. Son las tareas del reloj, que
           son justamente las que corren todo el tiempo. */
        { id: 101, tarea: "SALUD_PORTALES", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Ocho portales respondieron. Backend 42 ms.", ts: hace(0) },
        { id: 102, tarea: "LIBERAR_HORARIO", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Sin retenciones vencidas que liberar.", ts: hace(1) },
        { id: 103, tarea: "CANCELAR_INASISTENCIA", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Ninguna reserva pasó la tolerancia.", ts: hace(1) },
        { id: 104, tarea: "REINTENTO_CORREO", regla: null, destinatario: "u99000006@alumno.example.org", final: "u99000006@alumno.example.org",
          resultado: "FALLIDO", detalle: "Buzón lleno. Es el quinto intento: pasa a cuarentena.", ts: hace(3) },
        { id: 105, tarea: "SALUD_PORTALES", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Ocho portales respondieron. Backend 39 ms.", ts: hace(4) },
        { id: 106, tarea: "VALIDAR_CREDENCIALES", regla: null, destinatario: "U99000004", final: "U99000004",
          resultado: "OMITIDO", detalle: "Cuenta bloqueada por intentos fallidos: no se evalúa la contraseña.", ts: hace(6) },
        { id: 107, tarea: "RECHAZO_SIN_REVISION", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Ninguna solicitud llegó a su hora sin revisar.", ts: hace(11) },
        { id: 108, tarea: "MOSTRAR_RECHAZO", regla: null, destinatario: "U99000005", final: "U99000005",
          resultado: "OK", detalle: "Matrícula no vigente: se mostró en pantalla y salió el correo.", ts: hace(38) },
        { id: 109, tarea: "REINTENTO_CORREO", regla: null, destinatario: "cuenta2762@personal.example.org", final: "cuenta2762@personal.example.org",
          resultado: "FALLIDO", detalle: "Cuenta inactiva. Segundo intento.", ts: hace(48) },
        { id: 110, tarea: "VALIDAR_REGLAS", regla: null, destinatario: "—", final: "—", resultado: "OK",
          detalle: "Ciclo, rango de dos semanas y regla de tres días: todo en orden.", ts: hace(52) },
        { id: 111, tarea: "AVISO_MATERIAL", regla: null, destinatario: "Persona 24", final: "Persona 24",
          resultado: "OK", detalle: "MAT-0102 sigue reportado como defectuoso.", ts: hace(74) },

        { id: 1, tarea: "RESERVA_EN_ESPERA", regla: 1, destinatario: "Persona 24", final: "Persona 26 (ADMIN)", resultado: "REDIRIGIDO", detalle: "Sin leer 30 min, escalado al administrador.", ts: h(-1, 15, 35) },
        { id: 2, tarea: "AVISO_MATERIAL", regla: null, destinatario: "Persona 24", final: "Persona 24", resultado: "OK", detalle: "MAT-0106 de BUEN_ESTADO a ROTO.", ts: h(-2, 16, 20) },
        { id: 3, tarea: "AVISO_INVENTARIO", regla: 2, destinatario: "Persona 23", final: "Persona 24", resultado: "REDIRIGIDO", detalle: "Encargado inactivo, suplencia al coordinador.", ts: h(-3, 9, 0) },
        { id: 4, tarea: "CANCELAR_INASISTENCIA", regla: null, destinatario: "Grupo RES-000105", final: "Grupo RES-000105", resultado: "OK", detalle: "Sin anfitrión a los 10 minutos.", ts: h(-1, 8, 11) },
        { id: 5, tarea: "AVISO_APROBADA", regla: 3, destinatario: "Grupo RES-000103", final: "Grupo RES-000103", resultado: "OMITIDO", detalle: "23:40, fuera del horario: el chat esperó y salió solo el correo.", ts: h(-2, 23, 40) },
        { id: 6, tarea: "ENLACE_ACTIVACION", regla: null, destinatario: "Persona 06", final: "Persona 06", resultado: "FALLIDO", detalle: "Buzón lleno, quinto intento. Pasó a cuarentena.", ts: h(-4, 8, 0) }
      ],
      siguienteBitacora: 112, siguienteCola: 6
    };
  }

  function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(memoria)); } catch (e) {} }
  function reiniciar() { memoria = nuevoEstado(); guardar(); }

  /* ---------- Operaciones ---------- */
  function estado() { return leer(); }

  function pausar(usuario, motivo) {
    const e = leer();
    e.activo = false;
    e.pausadoEn = new Date().toISOString();
    e.pausadoPor = usuario ? usuario.nombres + " " + usuario.apellidos : "—";
    e.motivoPausa = motivo || null;
    guardar();
    return { ok: true };
  }

  function reanudar() {
    const e = leer();
    e.activo = true;
    e.pausadoEn = null;
    e.pausadoPor = null;
    guardar();
    return { ok: true };
  }

  /* Cuánto lleva pausado, en minutos. La franja de alerta sale pasada la hora. */
  function minutosPausado() {
    const e = leer();
    if (e.activo || !e.pausadoEn) return 0;
    return Math.floor((Date.now() - new Date(e.pausadoEn).getTime()) / 60000);
  }

  function tarea(codigo) { return leer().tareas.find(t => t.codigo === codigo) || null; }

  /* Apagar una tarea crítica no se puede: es una regla del negocio
     dibujada en el Bizagi, no un aviso. */
  function alternarTarea(codigo) {
    const t = tarea(codigo);
    if (!t) return { ok: false, error: "SIN_PERMISO", mensaje: "Esa tarea no existe." };
    if (t.critica && t.activa) {
      return { ok: false, error: "TAREA_CRITICA",
        mensaje: "«" + t.bizagi + "» es una tarea crítica. Apagarla dejaría al sistema contradiciendo su propio proceso." };
    }
    t.activa = !t.activa;
    guardar();
    apuntar(codigo, null, "—", "—", t.activa ? "OK" : "OMITIDO",
      t.activa ? "Tarea reactivada desde el portal." : "Tarea apagada desde el portal.");
    return { ok: true, tarea: t };
  }

  function correrTarea(codigo) {
    const t = tarea(codigo);
    if (!t) return { ok: false, error: "SIN_PERMISO", mensaje: "Esa tarea no existe." };
    if (!t.activa) return { ok: false, error: "SIN_PERMISO", mensaje: "La tarea está apagada." };
    t.ultimaCorrida = new Date().toISOString();
    t.ultimoResultado = "OK";
    guardar();
    apuntar(codigo, null, "—", "—", "OK", "Corrida forzada a mano desde el portal.");
    return { ok: true };
  }

  function reglas() { return leer().reglas.slice().sort((a, b) => a.orden - b.orden); }

  function alternarRegla(id) {
    const r = leer().reglas.find(x => x.id === Number(id));
    if (!r) return { ok: false, mensaje: "Esa regla no existe." };
    r.activa = !r.activa;
    guardar();
    return { ok: true, regla: r };
  }

  function moverRegla(id, delta) {
    const lista = reglas();
    const i = lista.findIndex(r => r.id === Number(id));
    const j = i + delta;
    if (i < 0 || j < 0 || j >= lista.length) return { ok: false };
    const a = lista[i].orden;
    lista[i].orden = lista[j].orden;
    lista[j].orden = a;
    guardar();
    return { ok: true };
  }

  /* Una regla no puede apuntar a un canal que la mensajería tiene cerrado.
     Se comprueba al guardar, no cuando ya sea tarde. */
  function validarDestinoRegla(rolOrigen, rolDestino) {
    if (!window.UTPLabsCanales) return { ok: true };
    const canal = window.UTPLabsCanales.buscarCanal(rolOrigen, rolDestino);
    if (!canal) {
      return { ok: false, error: "CANAL_NO_PERMITIDO",
        mensaje: "No se puede guardar: la mensajería no tiene canal entre " + rolOrigen + " y " + rolDestino + ", así que el bot tampoco lo puede abrir." };
    }
    return { ok: true, canal: canal };
  }

  /* ---------- Bitácora y cola ---------- */
  function apuntar(tareaCodigo, reglaId, destinatario, final, resultado, detalle) {
    const e = leer();
    e.bitacora.unshift({
      id: e.siguienteBitacora++, tarea: tareaCodigo, regla: reglaId,
      destinatario: destinatario, final: final, resultado: resultado,
      detalle: detalle, ts: new Date().toISOString()
    });
    if (e.bitacora.length > 200) e.bitacora.length = 200;
    guardar();
  }

  function bitacora() { return leer().bitacora; }
  function cola() { return leer().cola; }

  /* Cinco intentos y a cuarentena. El reintento manual gasta uno de esos
     cinco como cualquier otro: si el buzón está lleno, apretar el botón una
     sexta vez no lo vacía, y lo que hay que revisar es la dirección. */
  function reintentar(id) {
    const f = leer().cola.find(x => x.id === Number(id));
    if (!f) return { ok: false, error: "REFERENCIA_REQUERIDA", mensaje: "Ese envío no existe." };
    if (f.real) {
      return { ok: false, error: "SIN_PERMISO",
        mensaje: "Ese correo es real: lo reintenta el servidor solo, a los 1, 5, 15 y 60 minutos." };
    }
    if (f.estado === "ENVIADO") {
      return { ok: false, error: "SIN_PERMISO", mensaje: "Ese envío ya salió: no hay nada que reintentar." };
    }
    if (f.estado === "CUARENTENA") {
      return { ok: false, error: "SIN_PERMISO",
        mensaje: "Gastó los " + MAX_INTENTOS_CORREO + " intentos y está en cuarentena. " +
          "Revisa la dirección y sácalo de cuarentena, o descártalo." };
    }
    f.intento++;
    /* Un envío que falló por algo del otro lado —buzón lleno, cuenta
       inactiva— vuelve a fallar: reintentar no vacía el buzón de nadie. Los
       que solo estaban esperando su turno, en cambio, salen. Si el reintento
       siempre saliera bien, la cuarentena no llegaría nunca y esta pantalla
       estaría contando un cuento. */
    if (f.error) {
      if (f.intento >= MAX_INTENTOS_CORREO) {
        f.estado = "CUARENTENA";
        guardar();
        apuntar(f.evento, null, f.destinatario, f.destinatario, "FALLIDO",
          "Intento " + f.intento + " de " + MAX_INTENTOS_CORREO + ": " + f.error + ". Pasa a cuarentena.");
        return { ok: true, envio: f, cuarentena: true, fallo: true };
      }
      f.estado = "FALLIDO";
      guardar();
      apuntar(f.evento, null, f.destinatario, f.destinatario, "FALLIDO",
        "Reintento manual, intento " + f.intento + " de " + MAX_INTENTOS_CORREO + ": " + f.error + ".");
      return { ok: true, envio: f, fallo: true };
    }
    f.estado = "ENVIADO";
    guardar();
    apuntar(f.evento, null, f.destinatario, f.destinatario, "OK",
      "Reintento manual desde la cola, intento " + f.intento + ".");
    return { ok: true, envio: f };
  }

  function descartar(id) {
    const e = leer();
    e.cola = e.cola.filter(x => x.id !== Number(id));
    guardar();
    return { ok: true };
  }

  /* Un evento del sistema pasa por acá antes de salir. Devuelve qué hizo,
     que es lo que se ve en la bitácora del portal. */
  function registrarEvento(codigoEvento, destinatarioId, referenciaId) {
    const e = leer();
    const D = window.UTPLabsDatos;
    const persona = D.usuarios.find(u => u.id === Number(destinatarioId));
    const nombre = persona ? persona.nombres + " " + persona.apellidos : "—";

    if (!e.activo) {
      apuntar(codigoEvento, null, nombre, nombre, "OMITIDO", "El bot está pausado: el aviso quedó en cola.");
      e.cola.push({ id: e.siguienteCola++, evento: codigoEvento, canal: "CHAT", destinatario: nombre, estado: "PENDIENTE", intento: 0, ts: new Date().toISOString() });
      guardar();
      return { resultado: "OMITIDO" };
    }

    /* Suplencia: si el destinatario está inactivo, va al coordinador. */
    const suplencia = e.reglas.find(r => r.tipo === "SUPLENCIA" && r.activa);
    if (suplencia && persona && persona.activo === false) {
      const coord = D.usuarios.find(u => u.rol === "COORDINADOR" && u.activo);
      const finalNombre = coord ? coord.nombres + " " + coord.apellidos : "—";
      suplencia.disparos++;
      apuntar(codigoEvento, suplencia.id, nombre, finalNombre, "REDIRIGIDO", "Destinatario inactivo, suplencia al coordinador.");
      guardar();
      return { resultado: "REDIRIGIDO", destinatario: finalNombre };
    }

    /* Horario: fuera de 07:00 a 22:00 el chat espera. */
    const horario = e.reglas.find(r => r.tipo === "HORARIO" && r.activa);
    const hora = new Date().getHours();
    if (horario && (hora < 7 || hora >= 22)) {
      horario.disparos++;
      apuntar(codigoEvento, horario.id, nombre, nombre, "OMITIDO", "Fuera del horario: el chat esperó y salió solo el correo.");
      guardar();
      return { resultado: "OMITIDO", destinatario: nombre };
    }

    apuntar(codigoEvento, null, nombre, nombre, "OK", referenciaId ? "Referencia #" + referenciaId : "Aviso enviado.");
    return { resultado: "OK", destinatario: nombre };
  }

  /* Regla de copia: si hay una activa para el evento, anota el disparo y
     devuelve al administrador que recibe la copia. Quien llama la manda por
     el canal que ya existe con él: el bot no abre canales. */
  function copiaAlAdmin(codigoEvento, referenciaId) {
    const e = leer();
    const regla = e.reglas.find(r => r.tipo === "COPIA" && r.evento === codigoEvento && r.activa);
    if (!regla || !e.activo) return null;
    const admin = window.UTPLabsDatos.usuarios.find(u => u.rol === "ADMIN" && u.activo);
    if (!admin) return null;
    regla.disparos++;
    const nombre = admin.nombres + " " + admin.apellidos;
    apuntar(codigoEvento, regla.id, nombre, nombre, "OK", "Copia al administrador" + (referenciaId ? " · referencia #" + referenciaId : "") + ".");
    return admin;
  }

  /* Ensayo: recorre el mismo camino pero no manda nada. */
  function ensayo(codigoEvento, usuarioPruebaId) {
    const D = window.UTPLabsDatos;
    const e = leer();
    const persona = D.usuarios.find(u => u.id === Number(usuarioPruebaId));
    const nombre = persona ? persona.nombres + " " + persona.apellidos : "—";
    const plantilla = e.plantillas.find(p => p.evento === codigoEvento);

    let reglaAplicada = null;
    if (persona && persona.activo === false) reglaAplicada = e.reglas.find(r => r.tipo === "SUPLENCIA" && r.activa);
    const hora = new Date().getHours();
    if (!reglaAplicada && (hora < 7 || hora >= 22)) reglaAplicada = e.reglas.find(r => r.tipo === "HORARIO" && r.activa);

    let destinoFinal = nombre;
    if (reglaAplicada && reglaAplicada.tipo === "SUPLENCIA") {
      const coord = D.usuarios.find(u => u.rol === "COORDINADOR" && u.activo);
      destinoFinal = coord ? coord.nombres + " " + coord.apellidos : "—";
    }

    apuntar(codigoEvento, reglaAplicada ? reglaAplicada.id : null, nombre, destinoFinal, "ENSAYO", "Ensayo en seco: no se envió nada.");

    return {
      ok: true, evento: codigoEvento, destinatario: nombre, destinoFinal: destinoFinal,
      regla: reglaAplicada, plantilla: plantilla || null,
      texto: plantilla ? rellenar(plantilla.cuerpo, persona, e.identidad) : "(no hay plantilla para este evento)",
      asunto: plantilla ? rellenar(plantilla.asunto || "", persona, e.identidad) : ""
    };
  }

  function rellenar(texto, persona, identidad) {
    const D = window.UTPLabsDatos;
    const r = D.reservas[0];
    const lab = D.laboratorios.find(l => l.id === r.laboratorioId);
    return String(texto || "")
      .replace(/\{\{alumno\}\}/g, persona ? persona.nombres + " " + persona.apellidos : "{{alumno}}")
      .replace(/\{\{codigo\}\}/g, r.codigo)
      .replace(/\{\{aula\}\}/g, lab.aula)
      .replace(/\{\{tipo\}\}/g, "Química")
      .replace(/\{\{inicio\}\}/g, r.inicio.toLocaleString("es-PE"))
      .replace(/\{\{fin\}\}/g, r.fin.toLocaleString("es-PE"))
      .replace(/\{\{encargado\}\}/g, "Persona Demo 21")
      .replace(/\{\{material\}\}/g, "MAT-0106")
      .replace(/\{\{producto\}\}/g, "Multímetro de banco")
      .replace(/\{\{estadoAnterior\}\}/g, "BUEN_ESTADO")
      .replace(/\{\{estadoNuevo\}\}/g, "ROTO")
      .replace(/\{\{comentario\}\}/g, "carcasa partida, no da lectura")
      .replace(/\{\{tipoDano\}\}/g, "Roto completamente")
      .replace(/\{\{monto\}\}/g, "420.00")
      .replace(/\{\{enlace\}\}/g, "https://alumno.labs.example.org/activar?t=…")
      /* Las dos del plazo de descargo. `plazo` sale del reporte de ejemplo,
         no de una fecha inventada, para que la vista previa muestre lo que
         de verdad saldría. */
      .replace(/\{\{plazo\}\}/g, (function () {
        const rep = (D.reportesDano || [])[0];
        const vence = rep && rep.plazoVence ? new Date(rep.plazoVence) : null;
        return vence ? vence.toLocaleDateString("es-PE", { day: "numeric", month: "long" }) : "la fecha del plazo";
      })())
      .replace(/\{\{dias\}\}/g, "5")
      .replace(/\{\{firma\}\}/g, identidad.firma);
  }

  /* ---------- Lo que la consola necesita ----------
     Bloque 13. Hasta acá `bot.js` sabía correr el bot; le faltaba dejarse
     configurar. Todo lo que sigue son las operaciones del portal
     `automatizacion`: crear y editar reglas, versionar plantillas, cambiar la
     identidad y sacar los números del tablero.

     La contraseña la pide la pantalla, como en Logística y en el SAE; acá se
     valida lo que validaría el servicio. */

  const TIPOS_REGLA = ["ESCALAMIENTO", "SUPLENCIA", "HORARIO", "AGRUPACION", "COPIA"];
  /* Las que redirigen un aviso de un rol a otro tienen que pasar por la
     matriz de canales. Horario y agrupación no mueven el destinatario: solo
     cambian cuándo o cómo sale, así que no hay canal que comprobar. */
  const TIPOS_QUE_REDIRIGEN = ["ESCALAMIENTO", "SUPLENCIA", "COPIA"];
  const MAX_INTENTOS_CORREO = 5;

  function mal(error, mensaje) { return { ok: false, error: error, mensaje: mensaje }; }
  function ahora() { return new Date().toISOString(); }
  function quienEs(u) { return u ? u.nombres + " " + u.apellidos : "—"; }

  /* ---------- Tablero ----------
     Los números salen de la bitácora y de la cola, no de contadores
     aparte: si el tablero dijera una cosa y la bitácora otra, la bitácora
     tendría razón y el tablero sobraría. */
  function resumenTablero() {
    const e = leer();
    const desde = Date.now() - 3600000;
    const ultimaHora = e.bitacora.filter(b => new Date(b.ts).getTime() >= desde);
    const cuenta = (r) => ultimaHora.filter(b => b.resultado === r).length;

    const activas = e.tareas.filter(t => t.activa);
    const masLenta = e.tareas.slice().sort((a, b) => (b.duracion || 0) - (a.duracion || 0))[0] || null;
    /* La que hace más rato que no corre, sin contar las que nunca corrieron
       ni las de evento: una tarea de evento puede pasar semanas quieta sin
       que eso signifique nada. */
    const dormida = e.tareas
      .filter(t => t.activa && t.disparador === "RELOJ" && t.ultimaCorrida)
      .sort((a, b) => new Date(a.ultimaCorrida) - new Date(b.ultimaCorrida))[0] || null;

    return {
      activo: e.activo,
      pausadoEn: e.pausadoEn, pausadoPor: e.pausadoPor, motivoPausa: e.motivoPausa,
      minutosPausado: minutosPausado(),
      corridasUltimaHora: ultimaHora.length,
      bien: cuenta("OK"), fallidas: cuenta("FALLIDO"),
      redirigidas: cuenta("REDIRIGIDO"), omitidas: cuenta("OMITIDO"),
      agrupadas: cuenta("AGRUPADO"), ensayos: cuenta("ENSAYO"),
      tareasActivas: activas.length, tareasTotal: e.tareas.length,
      criticas: e.tareas.filter(t => t.critica).length,
      apagadas: e.tareas.filter(t => !t.activa),
      enCola: e.cola.filter(x => x.estado === "PENDIENTE").length,
      fallidosCola: e.cola.filter(x => x.estado === "FALLIDO").length,
      cuarentena: e.cola.filter(x => x.estado === "CUARENTENA").length,
      masLenta: masLenta, dormida: dormida,
      reglasActivas: e.reglas.filter(r => r.activa).length, reglasTotal: e.reglas.length
    };
  }

  /* ---------- Reglas: crear y editar ----------
     Validar el canal es lo que convierte a `CANAL_NO_PERMITIDO` en algo de
     verdad. Se comprueba al guardar, que es cuando todavía se puede
     arreglar, y no cuando el aviso ya no salió. */
  function validarRegla(datos, idExistente) {
    const nombre = String(datos.nombre || "").trim();
    if (nombre.length < 5) return mal("COMENTARIO_OBLIGATORIO", "Ponle un nombre a la regla: es lo que se lee en la lista.");
    if (TIPOS_REGLA.indexOf(datos.tipo) === -1) return mal("MOTIVO_REQUERIDO", "Elige el tipo de regla.");
    const condicion = String(datos.condicion || "").trim();
    if (condicion.length < 5) return mal("COMENTARIO_OBLIGATORIO", "Escribe la condición: cuándo tiene que aplicarse.");
    const accion = String(datos.accion || "").trim();
    if (accion.length < 5) return mal("COMENTARIO_OBLIGATORIO", "Escribe la acción: qué hace la regla cuando calza.");

    const redirige = TIPOS_QUE_REDIRIGEN.indexOf(datos.tipo) !== -1;
    if (redirige) {
      if (!datos.origenRol || !datos.destinoRol) {
        return mal("REFERENCIA_REQUERIDA", "Una regla de " + datos.tipo.toLowerCase() +
          " mueve el aviso de un rol a otro: elige los dos.");
      }
      if (datos.origenRol === datos.destinoRol) {
        return mal("CANAL_NO_PERMITIDO", "El origen y el destino no pueden ser el mismo rol.");
      }
      const canal = validarDestinoRegla(datos.origenRol, datos.destinoRol);
      if (!canal.ok) return canal;
    }
    const e = leer();
    const repetida = e.reglas.find(r => r.id !== Number(idExistente) &&
      r.nombre.toLowerCase() === nombre.toLowerCase());
    if (repetida) return mal("CODIGO_DUPLICADO", "Ya hay una regla con ese nombre.");
    return { ok: true };
  }

  function anotarVersionRegla(regla, usuario, nota) {
    const e = leer();
    e.reglaVersiones.unshift({
      reglaId: regla.id, version: regla.version, en: ahora(), por: quienEs(usuario), nota: nota,
      datos: { nombre: regla.nombre, tipo: regla.tipo, evento: regla.evento, condicion: regla.condicion,
        accion: regla.accion, origenRol: regla.origenRol, destinoRol: regla.destinoRol, activa: regla.activa }
    });
    if (e.reglaVersiones.length > 120) e.reglaVersiones.length = 120;
  }

  function guardarRegla(datos, usuario) {
    const v = validarRegla(datos, datos.id);
    if (!v.ok) return v;
    const e = leer();
    const redirige = TIPOS_QUE_REDIRIGEN.indexOf(datos.tipo) !== -1;
    const campos = {
      nombre: String(datos.nombre).trim(), tipo: datos.tipo,
      evento: String(datos.evento || "*").trim() || "*",
      condicion: String(datos.condicion).trim(), accion: String(datos.accion).trim(),
      origenRol: redirige ? datos.origenRol : null,
      destinoRol: redirige ? datos.destinoRol : null,
      nota: String(datos.nota || "").trim() || null
    };

    let regla = datos.id ? e.reglas.find(r => r.id === Number(datos.id)) : null;
    if (datos.id && !regla) return mal("REFERENCIA_REQUERIDA", "Esa regla no existe.");

    if (regla) {
      Object.assign(regla, campos, { version: (Number(regla.version) || 1) + 1 });
      anotarVersionRegla(regla, usuario, "Editada.");
    } else {
      regla = Object.assign({
        id: e.reglas.reduce((m, r) => Math.max(m, r.id), 0) + 1,
        orden: e.reglas.reduce((m, r) => Math.max(m, r.orden), 0) + 1,
        activa: true, disparos: 0, version: 1
      }, campos);
      e.reglas.push(regla);
      anotarVersionRegla(regla, usuario, "Creada.");
    }
    guardar();
    apuntar(regla.evento, regla.id, "—", "—", "OK",
      (datos.id ? "Regla editada" : "Regla creada") + ": «" + regla.nombre + "», versión " + regla.version + ".");
    return { ok: true, regla: regla };
  }

  function borrarRegla(id, usuario) {
    const e = leer();
    const regla = e.reglas.find(r => r.id === Number(id));
    if (!regla) return mal("REFERENCIA_REQUERIDA", "Esa regla no existe.");
    e.reglas = e.reglas.filter(r => r.id !== Number(id));
    e.reglas.sort((a, b) => a.orden - b.orden).forEach((r, i) => { r.orden = i + 1; });
    guardar();
    apuntar(regla.evento, null, "—", "—", "OMITIDO", "Regla borrada: «" + regla.nombre + "».");
    return { ok: true, regla: regla };
  }

  function versionesDeRegla(id) {
    return leer().reglaVersiones.filter(v => v.reglaId === Number(id));
  }

  /* ---------- Plantillas ----------
     Versionadas igual que la configuración de la IA: guardar no pisa,
     agrega; volver atrás tampoco borra, agrega otra vez. */
  function plantillas() { return leer().plantillas; }
  function plantilla(evento) { return leer().plantillas.find(p => p.evento === evento) || null; }

  function guardarPlantilla(evento, datos, usuario) {
    const e = leer();
    const p = e.plantillas.find(x => x.evento === evento);
    if (!p) return mal("REFERENCIA_REQUERIDA", "No hay plantilla para ese evento.");
    const cuerpo = String(datos.cuerpo || "").trim();
    if (cuerpo.length < 15) return mal("COMENTARIO_OBLIGATORIO", "El cuerpo del mensaje no puede quedar casi vacío.");
    if (cuerpo.length > 2000) return mal("DATO_INVALIDO", "El cuerpo no puede pasar de 2000 caracteres.");
    const asunto = String(datos.asunto || "").trim();
    if (p.canal === "CORREO" && asunto.length < 5) {
      return mal("COMENTARIO_OBLIGATORIO", "Un correo sin asunto llega como spam: escríbele uno.");
    }
    const nota = String(datos.nota || "").trim();
    if (!nota) return mal("COMENTARIO_OBLIGATORIO", "Escribe qué cambiaste: es lo que se lee en el historial.");

    /* Las variables que no existen son el error más fácil de cometer acá:
       se escribe {{aula}} donde la plantilla de ese evento no tiene aula y
       el alumno recibe el texto crudo. */
    const desconocidas = (cuerpo + " " + asunto).match(/\{\{\s*([a-zA-Z]+)\s*\}\}/g) || [];
    const malas = desconocidas
      .map(x => x.replace(/[{}\s]/g, ""))
      .filter(x => VARIABLES_PLANTILLA.indexOf(x) === -1)
      .filter((x, i, a) => a.indexOf(x) === i);
    if (malas.length) {
      return mal("DATO_INVALIDO", "Estas variables no existen y saldrían tal cual en el mensaje: " +
        malas.map(x => "{{" + x + "}}").join(", ") + ".");
    }

    e.plantillaVersiones.unshift({
      evento: evento, version: p.version, canal: p.canal, asunto: p.asunto, cuerpo: p.cuerpo,
      en: ahora(), por: quienEs(usuario), nota: "Reemplazada por la versión " + (p.version + 1) + "."
    });
    p.version = (Number(p.version) || 1) + 1;
    p.asunto = p.canal === "CORREO" ? asunto : null;
    p.cuerpo = cuerpo;
    p.editadaPor = quienEs(usuario);
    p.editadaEn = ahora();
    p.nota = nota;
    guardar();
    apuntar(evento, null, "—", "—", "OK", "Plantilla guardada en la versión " + p.version + ". " + nota);
    return { ok: true, plantilla: p };
  }

  function versionesDePlantilla(evento) {
    return leer().plantillaVersiones.filter(v => v.evento === evento);
  }

  function restaurarPlantilla(evento, version, usuario) {
    const e = leer();
    const p = e.plantillas.find(x => x.evento === evento);
    if (!p) return mal("REFERENCIA_REQUERIDA", "No hay plantilla para ese evento.");
    const vieja = e.plantillaVersiones.find(v => v.evento === evento && Number(v.version) === Number(version));
    if (!vieja) return mal("REFERENCIA_REQUERIDA", "Esa versión no existe.");

    e.plantillaVersiones.unshift({
      evento: evento, version: p.version, canal: p.canal, asunto: p.asunto, cuerpo: p.cuerpo,
      en: ahora(), por: quienEs(usuario), nota: "Reemplazada al volver a la versión " + version + "."
    });
    p.version = p.version + 1;
    p.asunto = vieja.asunto;
    p.cuerpo = vieja.cuerpo;
    p.editadaPor = quienEs(usuario);
    p.editadaEn = ahora();
    p.nota = "Vuelta a la versión " + version + ".";
    guardar();
    apuntar(evento, null, "—", "—", "OK", "Se volvió a la versión " + version + " de la plantilla, guardada como la " + p.version + ".");
    return { ok: true, plantilla: p, desde: Number(version) };
  }

  /* Las variables que `rellenar()` sabe reemplazar. Si la lista de la
     pantalla y esta se separan, el editor ofrecería variables que el
     reemplazo no conoce, así que sale de acá. */
  const VARIABLES_PLANTILLA = ["alumno", "codigo", "aula", "tipo", "inicio", "fin", "encargado",
    "material", "producto", "estadoAnterior", "estadoNuevo", "comentario", "tipoDano", "monto",
    "enlace", "firma",
    /* 26/09: las dos del plazo de descargo. Van acá y no solo en
       `rellenar()` porque esta lista es la que ofrece el editor: una variable
       que el editor no ofrece no la va a usar nadie, y una que ofrece sin que
       `rellenar()` la conozca saldría cruda en el mensaje. */
    "plazo", "dias"];

  /* ---------- Identidad ---------- */
  const AVATARES = ["fa-robot", "fa-gear", "fa-bolt", "fa-flask", "fa-tower-broadcast", "fa-satellite-dish"];

  function guardarIdentidad(datos, usuario) {
    const nombre = String(datos.nombre || "").trim();
    if (nombre.length < 3) return mal("COMENTARIO_OBLIGATORIO", "El bot necesita un nombre: es con el que firma cada mensaje.");
    if (nombre.length > 40) return mal("DATO_INVALIDO", "El nombre no puede pasar de 40 caracteres.");
    const firma = String(datos.firma || "").trim();
    if (firma.length < 10) return mal("COMENTARIO_OBLIGATORIO", "La firma va al pie de cada correo: escríbela completa.");
    if (firma.length > 200) return mal("DATO_INVALIDO", "La firma no puede pasar de 200 caracteres.");
    if (AVATARES.indexOf(datos.avatar) === -1) return mal("DATO_INVALIDO", "Ese avatar no está en la lista.");

    const e = leer();
    const antes = e.identidad.nombre;
    e.identidad = { nombre: nombre, firma: firma, avatar: datos.avatar };
    guardar();
    apuntar("IDENTIDAD", null, "—", "—", "OK",
      antes === nombre ? "Identidad del bot actualizada." : "El bot pasó a llamarse «" + nombre + "».");
    return { ok: true, identidad: e.identidad };
  }

  /* ---------- Cola ----------
     El reintento manual no es mágico: si ya se gastaron los cinco intentos,
     el envío queda en cuarentena y lo que hay que revisar es la dirección,
     no volver a apretar el botón. */
  function liberarDeCuarentena(id, usuario) {
    const f = leer().cola.find(x => x.id === Number(id));
    if (!f) return mal("REFERENCIA_REQUERIDA", "Ese envío no existe.");
    if (f.estado !== "CUARENTENA") return mal("SIN_PERMISO", "Ese envío no está en cuarentena.");
    f.estado = "PENDIENTE";
    f.intento = 0;
    f.error = null;
    guardar();
    apuntar(f.evento, null, f.destinatario, f.destinatario, "OK",
      "Sacado de cuarentena por " + quienEs(usuario) + ": vuelve a la cola con los intentos en cero.");
    return { ok: true, envio: f };
  }

  /* ---------- Correos de verdad ----------
     Lo que aceptó el servicio de correo del servidor (comun/correo.js). Van
     a la misma cola que los avisos simulados, con `real` y el id del envío en
     el servidor, porque es la misma idea —salir, fallar, reintentar, quedar en
     cuarentena— y el administrador la mira en un solo lugar. La diferencia es
     quién manda: el estado de estos lo dice el servidor, no esta simulación. */
  function estadoDeCola(s) {
    return s.estado === "CANCELADO" ? "FALLIDO" : s.estado;
  }

  function anotarCorreo(x) {
    const e = leer();
    const ya = e.cola.find(f => f.real && f.envioId === x.envioId);
    if (ya) return ya;
    const f = { id: e.siguienteCola++, evento: x.evento, canal: "CORREO", destinatario: x.destinatario,
      estado: estadoDeCola(x), intento: 0, ts: new Date().toISOString(), real: true, envioId: x.envioId };
    e.cola.push(f);
    guardar();
    apuntar(x.evento, null, x.destinatario, x.destinatario, "OK",
      "Correo real aceptado por el servidor: sale de notificaciones@notificaciones.example.org.");
    return f;
  }

  /* `lista` es lo que devuelve /demo-mensajes/envios. Devuelve si cambió algo. */
  function actualizarCorreos(lista) {
    const e = leer();
    let cambio = false;
    (lista || []).forEach(function (s) {
      const f = e.cola.find(x => x.real && x.envioId === s.id);
      if (!f) return;
      const estadoNuevo = estadoDeCola(s);
      const intento = s.estado === "ENVIADO" ? s.intentos + 1 : s.intentos;
      const error = s.estado === "CANCELADO" ? (s.error || "Cancelado en el servidor.") : (s.error || null);
      if (f.estado !== estadoNuevo || f.intento !== intento || (f.error || null) !== error) {
        if (f.estado !== estadoNuevo) {
          apuntar(f.evento, null, f.destinatario, f.destinatario, estadoNuevo === "ENVIADO" ? "OK" : "FALLIDO",
            estadoNuevo === "ENVIADO" ? "Correo real entregado a simulación local." : "Correo real: " + (error || estadoNuevo) + ".");
        }
        f.estado = estadoNuevo;
        f.intento = intento;
        f.error = error;
        cambio = true;
      }
    });
    if (cambio) guardar();
    return cambio;
  }

  window.UTPLabsBot = {
    anotarCorreo: anotarCorreo, actualizarCorreos: actualizarCorreos,
    estado: estado, pausar: pausar, reanudar: reanudar, minutosPausado: minutosPausado,
    tarea: tarea, alternarTarea: alternarTarea, correrTarea: correrTarea,
    reglas: reglas, alternarRegla: alternarRegla, moverRegla: moverRegla, validarDestinoRegla: validarDestinoRegla,
    bitacora: bitacora, cola: cola, reintentar: reintentar, descartar: descartar,
    registrarEvento: registrarEvento, copiaAlAdmin: copiaAlAdmin, ensayo: ensayo, rellenar: rellenar,
    apuntar: apuntar, reiniciar: reiniciar,
    /* Bloque 13: lo que necesita la consola. */
    resumenTablero: resumenTablero,
    guardarRegla: guardarRegla, borrarRegla: borrarRegla, versionesDeRegla: versionesDeRegla,
    TIPOS_REGLA: TIPOS_REGLA, TIPOS_QUE_REDIRIGEN: TIPOS_QUE_REDIRIGEN,
    plantillas: plantillas, plantilla: plantilla, guardarPlantilla: guardarPlantilla,
    versionesDePlantilla: versionesDePlantilla, restaurarPlantilla: restaurarPlantilla,
    VARIABLES_PLANTILLA: VARIABLES_PLANTILLA,
    guardarIdentidad: guardarIdentidad, AVATARES: AVATARES,
    liberarDeCuarentena: liberarDeCuarentena, MAX_INTENTOS_CORREO: MAX_INTENTOS_CORREO
  };
})();
