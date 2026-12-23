/* UTPLabs · Datos de demostración
   No hay backend todavía. Este archivo hace las veces de la base: PostgreSQL
   (usuarios, laboratorios, reservas, materiales, compras, daños) y Mongo
   (conversaciones y mensajes). La forma de cada objeto sigue el modelo de
   `docs/Stack y modelo de datos.md`, así que migrar a la API real es cambiar
   de dónde salen los datos y no cómo se dibujan. */

(function () {
  "use strict";

  /* ---------- Fechas relativas, para que la demo no venza ---------- */
  const HOY = new Date();
  HOY.setHours(0, 0, 0, 0);

  /* `dia(offset)` es el día de hoy más el desplazamiento, **saltando los
     domingos**, porque los laboratorios abren de lunes a sábado.

     Sin el salto, una de cada siete veces que se abría la demo caía una
     reserva en domingo: el 26/09, que fue sábado, RES-000102 quedó el domingo
     27 a las 15:00 y coordinación la veía en Solicitudes como aprobable, con
     dos encargados libres. El calendario del alumno no la dejaba crear, pero
     la semilla no pasa por el calendario.

     El salto es del día, no de la hora, y se mueve alejándose de hoy: una
     fecha futura pasa al lunes y una pasada al sábado. Así dos registros con
     el mismo desplazamiento siguen cayendo en el mismo día —la reserva y lo
     que ocurrió dentro de ella, el reporte, la bitácora—, que es lo que
     mantiene la demo contándose sola.

     El desplazamiento 0 no se mueve nunca: es hoy, y hoy es el día que es. */
  function dia(offset, hora, minuto) {
    const d = new Date(HOY);
    const n = Number(offset) || 0;
    d.setDate(d.getDate() + n);
    if (n !== 0 && d.getDay() === 0) d.setDate(d.getDate() + (n > 0 ? 1 : -1));
    d.setHours(hora || 0, minuto || 0, 0, 0);
    return d;
  }

  /* El plazo de descargo y el vencimiento de un enlace se cuentan en horas
     corridas y no en días de atención: al alumno se le vencen también el
     domingo. Se derivan de su fecha de origen para que el salto de `dia()` no
     los estire ni los acorte. */
  const HORA_MS = 3600000;
  function horasDespues(fecha, horas) { return new Date(fecha.getTime() + horas * HORA_MS); }
  function diasDespues(fecha, dias) { return horasDespues(fecha, dias * 24); }

  /* Una sola sede. El proyecto se acotó a Lima Centro: con dos sedes había
     que filtrar por sede en todas partes y el filtro no decidía nada, porque
     nadie reserva un laboratorio en la sede a la que no va. */
  const sedes = [
    { id: 1, nombre: "Lima Centro" }
  ];

  /* Los tramos salen de la tabla de `Estructura del sistema.md`.
     BLOQUE_FIJO: 5 + 90 + 25 = 120
     POR_HORAS:   5 + 40 + 15 = 60  ó  5 + 100 + 15 = 120

     `prestaElementos`: si al reservar el grupo elige qué elementos va a
     tomar del aula. Sigue el mismo criterio que la modalidad: los de bloque
     fijo trabajan con instrumentos e insumos que el encargado entrega y
     revisa pieza por pieza; en Cómputo y Redes se trabaja en los puestos
     y los programas instalados, y no hay nada que pedir. */
  const tiposLaboratorio = [
    { id: 1, codigo: "QUI", nombre: "Química", modalidad: "BLOQUE_FIJO", bloques: [120], apertura: 5, cierre: 25, prestaElementos: true },
    { id: 2, codigo: "FIS", nombre: "Física", modalidad: "BLOQUE_FIJO", bloques: [120], apertura: 5, cierre: 25, prestaElementos: true },
    { id: 3, codigo: "MED", nombre: "Medicina", modalidad: "BLOQUE_FIJO", bloques: [120], apertura: 5, cierre: 25, prestaElementos: true },
    { id: 4, codigo: "CIR", nombre: "Circuitos y Sistemas", modalidad: "BLOQUE_FIJO", bloques: [120], apertura: 5, cierre: 25, prestaElementos: true },
    { id: 5, codigo: "COM", nombre: "Cómputo", modalidad: "POR_HORAS", bloques: [60, 120], apertura: 5, cierre: 15, prestaElementos: false },
    { id: 6, codigo: "RED", nombre: "Redes", modalidad: "POR_HORAS", bloques: [60, 120], apertura: 5, cierre: 15, prestaElementos: false }
  ];

  /* ---------- Carreras ----------
     Las de pregrado presencial de la UTP (utp.edu.pe, facultades de
     Ingeniería, Medicina, Salud, Psicología, Negocios, Economía,
     Comunicaciones y Derecho), con los tipos de laboratorio que cada una
     usa. Es lo que decide qué puede reservar un alumno: uno de Psicología no
     ve el laboratorio de Redes ni lo puede pedir por el chat, y no puede
     entrar en el grupo de una reserva de Redes.

     El criterio sale de los cursos de cada plan: Física la llevan todas las
     ingenierías y Medicina Humana (Biofísica); Química, las ingenierías de
     procesos y las de salud; Medicina, las de salud, Psicología
     (Psicofisiología) e Ingeniería Biomédica; Circuitos, las de electrónica,
     potencia, telecomunicaciones y afines; Cómputo, todas las que llevan
     programación o software de su especialidad; y Redes, Sistemas,
     Software, Ciberseguridad, Telecomunicaciones y Electrónica. Derecho no
     usa laboratorios.

     `laboratorios` son ids de `tiposLaboratorio`: 1 Química, 2 Física,
     3 Medicina, 4 Circuitos y Sistemas, 5 Cómputo, 6 Redes. La carrera del
     alumno sale del padrón de matrícula, que es el dato de la universidad. */
  const carreras = [
    { codigo: "ING_SIS", nombre: "Ingeniería de Sistemas e Informática", facultad: "Ingeniería", laboratorios: [2, 4, 5, 6] },
    { codigo: "ING_SOF", nombre: "Ingeniería de Software", facultad: "Ingeniería", laboratorios: [2, 5, 6] },
    { codigo: "ING_CIB", nombre: "Ingeniería de Ciberseguridad", facultad: "Ingeniería", laboratorios: [2, 4, 5, 6] },
    { codigo: "ING_TEL", nombre: "Ingeniería de Telecomunicaciones", facultad: "Ingeniería", laboratorios: [2, 4, 5, 6] },
    { codigo: "ING_ELE", nombre: "Ingeniería Electrónica", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5, 6] },
    { codigo: "ING_POT", nombre: "Ingeniería Eléctrica y de Potencia", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5] },
    { codigo: "ING_MCT", nombre: "Ingeniería Mecatrónica", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5] },
    { codigo: "ING_MEC", nombre: "Ingeniería Mecánica", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5] },
    { codigo: "ING_BIO", nombre: "Ingeniería Biomédica", facultad: "Ingeniería", laboratorios: [1, 2, 3, 4, 5] },
    { codigo: "ING_AER", nombre: "Ingeniería Aeronáutica", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5] },
    { codigo: "ING_AUT", nombre: "Ingeniería Automotriz", facultad: "Ingeniería", laboratorios: [1, 2, 4, 5] },
    { codigo: "ING_IND", nombre: "Ingeniería Industrial", facultad: "Ingeniería", laboratorios: [1, 2, 5] },
    { codigo: "ING_CIV", nombre: "Ingeniería Civil", facultad: "Ingeniería", laboratorios: [1, 2, 5] },
    { codigo: "ING_AMB", nombre: "Ingeniería Ambiental", facultad: "Ingeniería", laboratorios: [1, 2, 5] },
    { codigo: "ING_MIN", nombre: "Ingeniería de Minas", facultad: "Ingeniería", laboratorios: [1, 2, 5] },
    { codigo: "ING_SEG", nombre: "Ingeniería de Seguridad Industrial y Minera", facultad: "Ingeniería", laboratorios: [1, 2, 5] },
    { codigo: "ING_EMP", nombre: "Ingeniería Empresarial", facultad: "Ingeniería", laboratorios: [2, 5] },
    { codigo: "ARQ", nombre: "Arquitectura", facultad: "Ingeniería", laboratorios: [2, 5] },
    { codigo: "MED", nombre: "Medicina Humana", facultad: "Medicina", laboratorios: [1, 2, 3] },
    { codigo: "ENF", nombre: "Enfermería", facultad: "Ciencias de la Salud", laboratorios: [1, 3] },
    { codigo: "NUT", nombre: "Nutrición y Dietética", facultad: "Ciencias de la Salud", laboratorios: [1, 3] },
    { codigo: "OBS", nombre: "Obstetricia", facultad: "Ciencias de la Salud", laboratorios: [1, 3] },
    { codigo: "TFR", nombre: "Tecnología Médica en Terapia Física y Rehabilitación", facultad: "Ciencias de la Salud", laboratorios: [1, 2, 3] },
    { codigo: "FAR", nombre: "Farmacia y Bioquímica", facultad: "Ciencias de la Salud", laboratorios: [1, 3] },
    { codigo: "ODO", nombre: "Odontología", facultad: "Ciencias de la Salud", laboratorios: [1, 3] },
    { codigo: "PSI", nombre: "Psicología", facultad: "Psicología", laboratorios: [3] },
    { codigo: "ADM", nombre: "Administración de Empresas", facultad: "Negocios", laboratorios: [5] },
    { codigo: "CON", nombre: "Contabilidad", facultad: "Negocios", laboratorios: [5] },
    { codigo: "MKT", nombre: "Administración y Marketing", facultad: "Negocios", laboratorios: [5] },
    { codigo: "NEG", nombre: "Administración de Negocios Internacionales", facultad: "Negocios", laboratorios: [5] },
    { codigo: "ECO", nombre: "Economía", facultad: "Economía", laboratorios: [5] },
    { codigo: "COM", nombre: "Ciencias de la Comunicación", facultad: "Comunicaciones", laboratorios: [5] },
    { codigo: "DGP", nombre: "Diseño Gráfico Profesional", facultad: "Comunicaciones", laboratorios: [5] },
    { codigo: "DER", nombre: "Derecho", facultad: "Derecho", laboratorios: [] }
  ];

  const laboratorios = [
    { id: 1, sedeId: 1, tipoId: 1, aula: "A-201", nombre: "Laboratorio de Química I", capacidad: 24, apertura: "07:00", cierre: "21:00", estado: "DISPONIBLE", img: "Quimica.jpeg" },
    { id: 2, sedeId: 1, tipoId: 1, aula: "A-202", nombre: "Laboratorio de Química II", capacidad: 20, apertura: "07:00", cierre: "19:00", estado: "EN_MANTENIMIENTO", img: "Quimica.jpeg" },
    { id: 3, sedeId: 1, tipoId: 2, aula: "B-105", nombre: "Laboratorio de Física", capacidad: 22, apertura: "07:00", cierre: "21:00", estado: "DISPONIBLE", img: "Fisica.jpg" },
    { id: 4, sedeId: 1, tipoId: 3, aula: "M-310", nombre: "Simulación Clínica", capacidad: 16, apertura: "08:00", cierre: "20:00", estado: "DISPONIBLE", img: "Medicina.jpg" },
    { id: 5, sedeId: 1, tipoId: 4, aula: "C-402", nombre: "Circuitos y Sistemas", capacidad: 18, apertura: "07:00", cierre: "21:00", estado: "DISPONIBLE", img: "Circuitos-y-Sistemas.png" },
    { id: 6, sedeId: 1, tipoId: 5, aula: "D-101", nombre: "Cómputo I", capacidad: 30, apertura: "07:00", cierre: "22:00", estado: "DISPONIBLE", img: "Computo.jpg" },
    { id: 7, sedeId: 1, tipoId: 5, aula: "D-102", nombre: "Cómputo II", capacidad: 28, apertura: "07:00", cierre: "22:00", estado: "DISPONIBLE", img: "Computo-2.jpg" },
    { id: 8, sedeId: 1, tipoId: 6, aula: "E-208", nombre: "Redes y Telecomunicaciones", capacidad: 20, apertura: "08:00", cierre: "20:00", estado: "EN_DESUSO", img: "Redes-academia.jpg" }
  ];

  const ciclo = { id: 1, codigo: "2026-2", inicio: dia(-36), fin: dia(75), estado: "ABIERTO" };

  // Las cuentas simuladas usan identificadores aleatorios del navegador.
  function claveTemporal() {
    return Array.from(window.crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join("-");
  }
  const usuarios = [
    { id: 1, codigo: "U99000000", clave: claveTemporal(), nombres: "Persona 01", apellidos: "Demo 01", correo: "u99000000@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 2, codigo: "U99000002", clave: claveTemporal(), nombres: "Persona 02", apellidos: "Demo 02", correo: "u99000002@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 3, codigo: "U99000003", clave: claveTemporal(), nombres: "Persona 03", apellidos: "Demo 03", correo: "u99000003@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 4, codigo: "U99000004", clave: claveTemporal(), nombres: "Persona 04", apellidos: "Demo 04", correo: "u99000004@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 5, codigo: "U99000005", clave: claveTemporal(), nombres: "Persona 48", apellidos: "Demo 05", correo: "u99000005@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: false },
    { id: 6, codigo: "U99000006", clave: null, nombres: "Persona 06", apellidos: "Demo 06", correo: "u99000006@alumno.example.org", rol: "ALUMNO", activo: false, matriculado: true },
    /* Con cuatro alumnos válidos no se podía armar ningún grupo más sin romper la
       regla de los 3 días: todos ya tenían una reserva de cada tipo esa semana.
       Estos nueve existen para que el encargado tenga un día que supervisar. */
    { id: 50, codigo: "U99000007", clave: claveTemporal(), nombres: "Persona 54", apellidos: "Demo 07", correo: "u99000007@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 51, codigo: "U99000008", clave: claveTemporal(), nombres: "Persona 08", apellidos: "Demo 08", correo: "u99000008@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 52, codigo: "U99000009", clave: claveTemporal(), nombres: "Persona 09", apellidos: "Demo 09", correo: "u99000009@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 53, codigo: "U99000010", clave: claveTemporal(), nombres: "Persona 10", apellidos: "Demo 10", correo: "u99000010@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 54, codigo: "U99000011", clave: claveTemporal(), nombres: "Persona 11", apellidos: "Demo 11", correo: "u99000011@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 55, codigo: "U99000012", clave: claveTemporal(), nombres: "Persona 61", apellidos: "Demo 12", correo: "u99000012@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 56, codigo: "U99000013", clave: claveTemporal(), nombres: "Persona 58", apellidos: "Demo 13", correo: "u99000013@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 57, codigo: "U99000014", clave: claveTemporal(), nombres: "Persona 18", apellidos: "Demo 14", correo: "u99000014@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 58, codigo: "U99000015", clave: claveTemporal(), nombres: "Persona 22", apellidos: "Demo 15", correo: "u99000015@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    /* Los dos casos del 26/09, que existen para poder mostrar que tener
       cuenta no es lo mismo que ser alumno:

       U99000018 se matriculó hace poco y el padrón todavía la da EN_PROCESO.
       Entra al portal —su cuenta es legítima— pero no puede reservar hasta
       que la matrícula termine de sincronizar.

       U99000019 es la alumna fantasma: el SAE le creó la cuenta a mano y no
       figura en el padrón. No entra, y coordinación la ve en su lista de
       asignaciones por revisar. */
    { id: 59, codigo: "U99000018", clave: claveTemporal(), nombres: "Persona 16", apellidos: "Demo 16", correo: "u99000018@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 60, codigo: "U99000019", clave: claveTemporal(), nombres: "Persona 17", apellidos: "Demo 17", correo: "u99000019@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true, carrera: "ING_CIB" },
    /* Alumnos ficticios para la demostración local. */
    { id: 71, codigo: "U99000065", clave: claveTemporal(), nombres: "Persona 18", apellidos: "Demo 18", correo: "u99000065@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 72, codigo: "U99000066", clave: claveTemporal(), nombres: "Persona 65", apellidos: "Demo 19", correo: "u99000066@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 73, codigo: "U99000067", clave: claveTemporal(), nombres: "Persona 20", apellidos: "Demo 20", correo: "u99000067@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true },
    { id: 10, codigo: "E0001", clave: claveTemporal(), nombres: "Persona 21", apellidos: "Demo 21", correo: "cuenta2845@personal.example.org", rol: "ENCARGADO", activo: true },
    { id: 11, codigo: "E0002", clave: claveTemporal(), nombres: "Persona 22", apellidos: "Demo 22", correo: "cuenta3070@personal.example.org", rol: "ENCARGADO", activo: true },
    { id: 12, codigo: "E0003", clave: claveTemporal(), nombres: "Persona 23", apellidos: "Demo 23", correo: "cuenta2762@personal.example.org", rol: "ENCARGADO", activo: false },
    { id: 20, codigo: "C0001", clave: claveTemporal(), nombres: "Persona 24", apellidos: "Demo 24", correo: "cuenta3092@personal.example.org", rol: "COORDINADOR", activo: true },
    { id: 30, codigo: "S0001", clave: claveTemporal(), nombres: "Persona 25", apellidos: "Demo 25", correo: "cuenta3069@personal.example.org", rol: "SAE", activo: true },
    { id: 40, codigo: "A0001", clave: claveTemporal(), nombres: "Persona 26", apellidos: "Demo 26", correo: "cuenta2621@personal.example.org", rol: "ADMIN", activo: true }
  ];

  const productos = [
    { id: 1, sku: "QUI-BUR-25", nombre: "Bureta graduada 25 ml", seccion: "Química", tipoId: 1, venta: false, reposicion: 48.0 },
    { id: 2, sku: "QUI-MAT-50", nombre: "Matraz Erlenmeyer 250 ml", seccion: "Química", tipoId: 1, venta: false, reposicion: 32.0 },
    { id: 3, sku: "FIS-OSC-01", nombre: "Osciloscopio digital 100 MHz", seccion: "Física", tipoId: 2, venta: false, reposicion: 1890.0 },
    { id: 4, sku: "CIR-MUL-02", nombre: "Multímetro de banco", seccion: "Circuitos", tipoId: 4, venta: false, reposicion: 420.0 },
    { id: 5, sku: "COM-TEC-01", nombre: "Teclado mecánico", seccion: "Cómputo", tipoId: 5, venta: false, reposicion: 120.0 },
    { id: 6, sku: "MED-EST-01", nombre: "Estetoscopio de entrenamiento", seccion: "Medicina", tipoId: 3, venta: false, reposicion: 260.0 },
    { id: 7, sku: "VEN-MAN-01", nombre: "Mandil de laboratorio", seccion: "Venta", venta: true, precio: 38.0, reposicion: 38.0, stock: 40 },
    { id: 8, sku: "VEN-GUA-01", nombre: "Guantes de nitrilo (caja x50)", seccion: "Venta", venta: true, precio: 22.5, reposicion: 22.5, stock: 65 },
    { id: 9, sku: "VEN-LEN-01", nombre: "Lentes de seguridad", seccion: "Venta", venta: true, precio: 15.0, reposicion: 15.0, stock: 30 },
    { id: 10, sku: "VEN-MAS-01", nombre: "Mascarilla N95", seccion: "Venta", venta: true, precio: 6.5, reposicion: 6.5, stock: 120 },
    { id: 11, sku: "QUI-PIP-10", nombre: "Pipeta volumétrica 10 ml", seccion: "Química", tipoId: 1, venta: false, reposicion: 18.0 },
    { id: 12, sku: "CIR-PRO-01", nombre: "Protoboard de 830 puntos", seccion: "Circuitos", tipoId: 4, venta: false, reposicion: 35.0 },
    { id: 13, sku: "COM-MOU-01", nombre: "Mouse óptico", seccion: "Cómputo", tipoId: 5, venta: false, reposicion: 45.0 },
    { id: 14, sku: "MED-TEN-01", nombre: "Tensiómetro digital", seccion: "Medicina", tipoId: 3, venta: false, reposicion: 180.0 }
  ];

  const materiales = [
    { id: 101, codigo: "MAT-0101", productoId: 1, laboratorioId: 1, estado: "BUEN_ESTADO", visible: true, reservado: true },
    { id: 102, codigo: "MAT-0102", productoId: 1, laboratorioId: 1, estado: "GASTADO", visible: true, reservado: true },
    { id: 103, codigo: "MAT-0103", productoId: 2, laboratorioId: 1, estado: "BUEN_ESTADO", visible: true, reservado: true },
    { id: 104, codigo: "MAT-0104", productoId: 2, laboratorioId: 1, estado: "BUEN_ESTADO", visible: false, reservado: false },
    { id: 105, codigo: "MAT-0105", productoId: 3, laboratorioId: 3, estado: "BUEN_ESTADO", visible: true, reservado: true },
    { id: 106, codigo: "MAT-0106", productoId: 4, laboratorioId: 5, estado: "ROTO", visible: true, reservado: true },
    { id: 107, codigo: "MAT-0107", productoId: 5, laboratorioId: 6, estado: "BUEN_ESTADO", visible: true, reservado: true },
    { id: 108, codigo: "MAT-0108", productoId: 5, laboratorioId: 6, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 109, codigo: "MAT-0109", productoId: 6, laboratorioId: 4, estado: "BUEN_ESTADO", visible: true, reservado: true },
    { id: 110, codigo: "MAT-0110", productoId: 1, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 111, codigo: "MAT-0111", productoId: 4, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 112, codigo: "MAT-0112", productoId: 3, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    /* Almacén de repuestos y bajas: lo que Logística ve y las aulas no. */
    { id: 113, codigo: "MAT-0113", productoId: 5, laboratorioId: null, estado: "DE_BAJA", visible: true, reservado: false,
      baja: { motivo: "Obsoleto", comentario: "Teclas sin respuesta después de la limpieza.", por: 40, en: dia(-12, 15, 0).toISOString(), laboratorioId: 6 } },
    { id: 114, codigo: "MAT-0114", productoId: 1, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 115, codigo: "MAT-0115", productoId: 2, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 116, codigo: "MAT-0116", productoId: 11, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 117, codigo: "MAT-0117", productoId: 11, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 118, codigo: "MAT-0118", productoId: 12, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 119, codigo: "MAT-0119", productoId: 12, laboratorioId: null, estado: "GASTADO", visible: true, reservado: false },
    { id: 120, codigo: "MAT-0120", productoId: 13, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 121, codigo: "MAT-0121", productoId: 6, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 122, codigo: "MAT-0122", productoId: 14, laboratorioId: null, estado: "BUEN_ESTADO", visible: true, reservado: false },
    { id: 123, codigo: "MAT-0123", productoId: 3, laboratorioId: null, estado: "DE_BAJA", visible: true, reservado: false,
      baja: { motivo: "Roto sin reparación posible", comentario: "Pantalla quemada: la reparación costaba más que uno nuevo.", por: 20, en: dia(-25, 11, 30).toISOString(), laboratorioId: 3 } },
    /* La bureta que rompió el grupo de RES-000113 y que terminó en el
       reporte 2, el que nadie respondió y acabó en sanción. Sigue en el
       aula porque todavía no se reemplazó. */
    { id: 124, codigo: "MAT-0124", productoId: 1, laboratorioId: 1, estado: "ROTO", visible: true, reservado: true }
  ];

  /* ---------- Los elementos que pide un grupo ----------
     `elementos` es la tabla `reserva_elemento`: qué tomó el grupo del aula,
     cuántos y cómo va. PEDIDO al reservar, ENTREGADO cuando el encargado lo
     da al abrir, y al recibirlo DEVUELTO, DANADO_PARCIAL o ROTO. Solo en los
     tipos que prestan elementos: en Cómputo y Redes la lista va vacía. */
  function pedido(lineas, estado) {
    return lineas.map(function (x) { return { equipamientoId: x[0], cantidad: x[1], estado: estado || "PEDIDO" }; });
  }

  /* ---------- Reservas: una por cada camino del Bizagi ---------- */
  const reservas = [
    { id: 1, codigo: "RES-000101", laboratorioId: 1, anfitrionId: 1, encargadoId: 10,
      inicio: dia(0, 9, 0), fin: dia(0, 11, 0), estado: "EN_CURSO", canal: "WEB",
      integrantes: [1, 2, 3], asistencia: { 1: true, 2: true, 3: false }, iniciada: true,
      /* Buretas, matraces, un pH-metro y una balanza, ya entregados: la sala
         está en curso y el encargado los recibe en la supervisión final. */
      elementos: pedido([[6, 3], [7, 3], [4, 1], [2, 1]], "ENTREGADO") },
    { id: 2, codigo: "RES-000102", laboratorioId: 6, anfitrionId: 2, encargadoId: null,
      inicio: dia(1, 15, 0), fin: dia(1, 16, 0), estado: "EN_ESPERA", canal: "CHATBOT",
      integrantes: [2, 3, 4], asistencia: {}, elementos: [] },
    { id: 3, codigo: "RES-000103", laboratorioId: 3, anfitrionId: 1, encargadoId: 11,
      inicio: dia(2, 10, 0), fin: dia(2, 12, 0), estado: "APROBADA", canal: "WEB",
      integrantes: [1, 3, 4], asistencia: {},
      elementos: pedido([[11, 2], [12, 2], [14, 3]]) },
    /* El multímetro que se rompió: el encargado lo recibió roto, le abrió el
       hilo a la anfitriona y coordinación ya lo reportó al SAE (reporte 1). */
    { id: 4, codigo: "RES-000104", laboratorioId: 5, anfitrionId: 1, encargadoId: 10,
      inicio: dia(-2, 15, 0), fin: dia(-2, 17, 0), estado: "CUMPLIDA", canal: "WEB",
      integrantes: [1, 2, 4], asistencia: { 1: true, 2: true, 4: true },
      elementos: [
        { equipamientoId: 28, cantidad: 2, estado: "ROTO", afectados: 1, responsableId: 1,
          comentario: "Se cayó de la mesa al mover el protoboard: la carcasa se partió y ya no da lectura.",
          recibidoPor: 10, recibidoEn: dia(-2, 16, 40).toISOString(), hiloId: 9,
          revision: { por: 20, en: dia(-2, 17, 2).toISOString(), decision: "REPORTADO_SAE" } },
        { equipamientoId: 33, cantidad: 3, estado: "DEVUELTO", recibidoPor: 10, recibidoEn: dia(-2, 16, 40).toISOString() }
      ] },
    { id: 5, codigo: "RES-000105", laboratorioId: 7, anfitrionId: 3, encargadoId: 11,
      inicio: dia(-1, 8, 0), fin: dia(-1, 9, 0), estado: "CANCELADA", canal: "WEB",
      integrantes: [3, 4, 2], asistencia: {}, elementos: [],
      cancelacion: { origen: "INASISTENCIA", motivo: "El grupo no llegó en los 10 minutos", comentario: "Cancelada por el sistema." } },
    /* A las 10:00 y no a las 9:00: M-310 abre a las 08:00 y los martes tiene
       Semiología de 08:00 a 10:00, así que el bloque de las 9 pisaba una hora
       de clase. Una reserva aprobada encima de una clase fija es justo lo que
       el sistema rechaza —y el coordinador la tiene en su buzón, a la vista—.
       El bloque 10:00 a 12:00 es el siguiente del aula: empieza cuando acaba
       la clase y termina cuando empieza el mantenimiento diario. */
    { id: 6, codigo: "RES-000106", laboratorioId: 4, anfitrionId: 4, encargadoId: 11,
      inicio: dia(3, 10, 0), fin: dia(3, 12, 0), estado: "APROBADA", canal: "WEB",
      integrantes: [4, 2, 3], asistencia: {},
      elementos: pedido([[25, 3], [26, 3]]),
      cancelacion: { origen: "ENCARGADO", motivo: "Falla de equipos o instalaciones", comentario: "Dos simuladores fuera de servicio, no alcanza para el grupo.", revision: null, por: 11 } },
    { id: 7, codigo: "RES-000107", laboratorioId: 1, anfitrionId: 3, encargadoId: null,
      inicio: dia(-3, 16, 0), fin: dia(-3, 18, 0), estado: "RECHAZADA", canal: "WEB",
      integrantes: [3, 1, 4], asistencia: {},
      elementos: pedido([[6, 2], [8, 2]]),
      motivoRechazo: "Falta de encargado disponible", comentarioRechazo: "Los dos encargados del turno ya tenían aula asignada." },
    /* La práctica en la que se rompió la bureta MAT-0124. De acá sale el
       reporte 2: se le notificó a Persona 14, dejó pasar el plazo sin
       decir nada y terminó con una sanción que le cierra el acceso. Es el
       camino completo del punto 5, ya recorrido, para poder mostrarlo sin
       tener que esperar cinco días. */
    { id: 13, codigo: "RES-000113", laboratorioId: 1, anfitrionId: 57, encargadoId: 11,
      inicio: dia(-12, 9, 0), fin: dia(-12, 11, 0), estado: "CUMPLIDA", canal: "WEB",
      integrantes: [57, 50, 53], asistencia: { 57: true, 50: true, 53: true }, iniciada: true,
      elementos: pedido([[6, 2], [7, 2]], "DEVUELTO") }
  ];

  const compras = [
    { id: 1, boleta: "BOL-00051", reservaId: 1, alumnoId: 1, estado: "ACEPTADA", retirada: false,
      resueltaEn: dia(-4, 18, 25).toISOString(), metodo: "Yape",
      detalle: [{ productoId: 7, cantidad: 3, precio: 38.0 }, { productoId: 9, cantidad: 3, precio: 15.0 }] },
    { id: 2, boleta: "BOL-00052", reservaId: 4, alumnoId: 1, estado: "ACEPTADA", retirada: true,
      retiradaEn: dia(-2, 14, 50).toISOString(), retiradaPor: 10,
      resueltaEn: dia(-3, 20, 5).toISOString(), metodo: "Tarjeta",
      detalle: [{ productoId: 8, cantidad: 1, precio: 22.5 }] },
    /* Se pagó, la reserva se rechazó y la boleta se anuló: en caja es una
       venta y su devolución. */
    { id: 3, boleta: "BOL-00049", reservaId: 7, alumnoId: 3, estado: "ANULADA", retirada: false,
      resueltaEn: dia(-5, 11, 40).toISOString(), anuladaEn: dia(-4, 10, 0).toISOString(), metodo: "Plin",
      detalle: [{ productoId: 7, cantidad: 3, precio: 38.0 }] },
    /* Una compra que la universidad rechazó: sin boleta, con el motivo que
       le llegó a la alumna en su notificación. */
    { id: 5, boleta: null, reservaId: 3, alumnoId: 1, estado: "RECHAZADA", retirada: false,
      motivoRechazo: "Fondos insuficientes", comentarioRechazo: "",
      resueltaEn: dia(-1, 16, 20).toISOString(), metodo: "Tarjeta",
      detalle: [{ productoId: 7, cantidad: 3, precio: 38.0 }, { productoId: 8, cantidad: 1, precio: 22.5 }] }
  ];

  /* ---------- Reportes de daño, con su plazo y su sanción ----------
     El reporte ya guardaba qué se rompió y cuánto vale. Lo que se le sumó
     el 26/09 son las fechas que hacen falta para poder sancionar sin que
     sea arbitrario:

       incidenteEn    cuándo ocurrió el daño (la fecha de la práctica).
       creadoEn       cuándo lo reportó coordinación.
       notificadoEn   cuándo el SAE se lo dijo al alumno. Antes de esto el
                      alumno no sabe nada, así que el plazo no puede correr.
       plazoVence     hasta cuándo tiene para responder. Sale de notificadoEn
                      más los días de `utplabs.dano.plazo-descargo`.
       descargo       lo que respondió, cuándo, y si llegó dentro del plazo.
       sancion        el procedimiento, que solo se puede iniciar con el
                      plazo vencido y sin descargo.

     Un reporte pagado o exonerado cierra el asunto. Lo que abre la sanción
     es el silencio, no la deuda. */
  const reportesDano = [
    /* El multímetro de Persona 01: notificado hace poco, con el plazo corriendo.
       Ella ya respondió en el hilo y su descargo llegó a tiempo, así que no
       hay sanción que iniciar: lo que queda es el cobro. */
    { id: 1, reservaId: 4, alumnoId: 1, reportadoPor: 20, estado: "NOTIFICADO", total: 420.0,
      incidenteEn: dia(-2, 16, 40).toISOString(),
      creadoEn: dia(-2, 17, 2).toISOString(), evidencias: 0,
      notificadoPor: 30, notificadoEn: dia(-1, 9, 30).toISOString(),
      plazoVence: diasDespues(dia(-1, 9, 30), 5).toISOString(),
      descargo: { texto: "El multímetro ya estaba con la carcasa rajada cuando lo recibimos. Al mover el protoboard se resbaló de la mesa y terminó de partirse. Tengo una foto del inicio de la práctica.",
        en: dia(-1, 10, 15).toISOString(), dentroDePlazo: true },
      sancion: null,
      detalle: [{ materialId: 106, tipo: "ROTO_TOTAL", monto: 420.0, comentario: "Multímetro de banco con la carcasa partida y sin lectura." }] },
    /* La bureta de Persona 18: se le notificó, dejó vencer el plazo sin decir
       nada y el SAE inició la sanción. La sanción le dejó una deuda que le
       cierra el acceso a los laboratorios. */
    { id: 2, reservaId: 13, alumnoId: 57, reportadoPor: 20, estado: "NOTIFICADO", total: 48.0,
      incidenteEn: dia(-12, 10, 50).toISOString(),
      creadoEn: dia(-12, 11, 20).toISOString(), evidencias: 0,
      notificadoPor: 30, notificadoEn: dia(-11, 9, 0).toISOString(),
      plazoVence: diasDespues(dia(-11, 9, 0), 5).toISOString(),
      descargo: null,
      sancion: { estado: "APLICADA", tipo: "Suspensión del acceso a laboratorios",
        iniciadaPor: 30, iniciadaEn: dia(-5, 10, 0).toISOString(),
        aplicadaPor: 30, aplicadaEn: dia(-5, 10, 0).toISOString(),
        comentario: "Se le notificó y dejó pasar los cinco días de plazo sin responder. Queda suspendido hasta que pague la reposición en caja.",
        deudaId: 2 },
      detalle: [{ materialId: 124, tipo: "ROTO_TOTAL", monto: 48.0, comentario: "Bureta graduada de 25 ml quebrada en la llave de paso: no sirve para titular." }] }
  ];

  /* ---------- Deudas de los alumnos ----------
     El documento dejaba abierta la pregunta de si una deuda sin pagar
     impide reservar (pendiente 6 del README). Acá queda resuelta, y la
     respuesta no es sí ni no: **la deuda existe siempre y el bloqueo lo
     decide coordinación**, deuda por deuda.

     Es a propósito. Un matraz de 32 soles que se rompió sin culpa de nadie
     no puede dejar a un alumno sin sus prácticas del ciclo; una sanción por
     no responder, sí. La deuda es el hecho y `bloqueaAcceso` es la
     decisión, con quién la tomó y por qué.

       origen   REPORTE_DANO  sale de un reporte notificado y sin pagar.
                SANCION       sale de un procedimiento de sanción.
                OTRO          la registra coordinación a mano.
       estado   PENDIENTE | PAGADA | EXONERADA
     Una deuda que se paga o se exonera deja de bloquear, aunque nadie
     vuelva a tocar el interruptor. */
  const deudas = [
    { id: 1, alumnoId: 1, origen: "REPORTE_DANO", reporteId: 1, concepto: "Multímetro de banco MAT-0106 roto en RES-000104",
      monto: 420.0, estado: "PENDIENTE", bloqueaAcceso: false,
      creadaEn: dia(-1, 9, 30).toISOString(), creadaPor: 30,
      motivoBloqueo: null, bloqueadaPor: null, bloqueadaEn: null,
      nota: "El monto está en discusión: la alumna presentó su descargo dentro del plazo." },
    { id: 2, alumnoId: 57, origen: "SANCION", reporteId: 2, concepto: "Sanción por no responder al reporte de daño N.º 2 (bureta MAT-0124)",
      monto: 48.0, estado: "PENDIENTE", bloqueaAcceso: true,
      creadaEn: dia(-5, 10, 0).toISOString(), creadaPor: 30,
      motivoBloqueo: "Dejó vencer el plazo de descargo sin responder y la sanción quedó aplicada.",
      bloqueadaPor: 20, bloqueadaEn: dia(-5, 10, 30).toISOString(), nota: null }
  ];

  /* ---------- Movimientos del almacén (la historia antes de la demo) ----------
     Cuadran con los materiales y las compras de arriba: las bajas de
     MAT-0113 y MAT-0123, la boleta BOL-00052 retirada, el pedido de mandiles
     que ya llegó y el del osciloscopio que todavía no. */
  const movimientos = [
    { id: 1, tipo: "INGRESO", productoId: 3, materialId: 112, cantidad: 1, laboratorioId: null, realizadoPor: 20,
      comentario: "Compra de inicio de ciclo, orden 2026-081.", realizadoEn: dia(-41, 10, 0).toISOString() },
    { id: 2, tipo: "INGRESO", productoId: 1, materialId: 110, cantidad: 1, laboratorioId: null, realizadoPor: 20,
      comentario: "Compra de inicio de ciclo, orden 2026-081.", realizadoEn: dia(-41, 10, 1).toISOString() },
    { id: 3, tipo: "INGRESO", productoId: 4, materialId: 111, cantidad: 1, laboratorioId: null, realizadoPor: 20,
      comentario: "Compra de inicio de ciclo, orden 2026-081.", realizadoEn: dia(-41, 10, 2).toISOString() },
    { id: 4, tipo: "ASIGNACION", productoId: 2, materialId: 104, cantidad: 1, laboratorioOrigenId: null, laboratorioId: 1,
      realizadoPor: 20, comentario: "Segundo matraz para A-201.", realizadoEn: dia(-35, 9, 0).toISOString() },
    { id: 5, tipo: "BAJA", productoId: 3, materialId: 123, cantidad: 1, laboratorioId: 3, motivo: "Roto sin reparación posible",
      comentario: "Pantalla quemada: la reparación costaba más que uno nuevo.", realizadoPor: 20, realizadoEn: dia(-25, 11, 30).toISOString() },
    { id: 6, tipo: "INGRESO", productoId: 11, materialId: 116, cantidad: 1, laboratorioId: null, realizadoPor: 40,
      comentario: "Donación del área de Química General.", realizadoEn: dia(-20, 10, 0).toISOString() },
    { id: 7, tipo: "INGRESO", productoId: 11, materialId: 117, cantidad: 1, laboratorioId: null, realizadoPor: 40,
      comentario: "Donación del área de Química General.", realizadoEn: dia(-20, 10, 1).toISOString() },
    { id: 8, tipo: "BAJA", productoId: 5, materialId: 113, cantidad: 1, laboratorioId: 6, motivo: "Obsoleto",
      comentario: "Teclas sin respuesta después de la limpieza.", realizadoPor: 40, realizadoEn: dia(-12, 15, 0).toISOString() },
    { id: 9, tipo: "PEDIDO_UTP", productoId: 7, cantidad: 20, realizadoPor: 10,
      comentario: "Los mandiles se acaban en semana de prácticas.", realizadoEn: dia(-6, 11, 0).toISOString() },
    { id: 10, tipo: "REPOSICION_UTP", productoId: 7, cantidad: 20, pedidoId: 9, laboratorioId: null, realizadoPor: 20,
      comentario: "Llegaron completos.", realizadoEn: dia(-4, 9, 30).toISOString() },
    { id: 11, tipo: "RETIRO_VENTA", productoId: 8, cantidad: 1, compraId: 2, reservaId: 4, laboratorioId: 5, realizadoPor: 10,
      realizadoEn: dia(-2, 14, 50).toISOString() },
    { id: 12, tipo: "PEDIDO_UTP", productoId: 3, cantidad: 1, realizadoPor: 10,
      comentario: "Para tener uno de reserva en B-105 si la revisión confirma la falla.", realizadoEn: dia(-1, 16, 0).toISOString() }
  ];


  /* ---------- La historia de la caja del SAE ----------
     Un mes de prácticas ya cumplidas, para que la caja tenga de qué hablar
     el día que se abre la demo: cada una con su compra, pagada por el
     portal de la universidad y retirada del almacén por el encargado, y tres
     daños ya cerrados (uno pagado en dos abonos, otro de un solo pago y
     otro exonerado), más dos deudas de otros servicios, una pagada y otra
     a medias. Todo pasó hace más de cuatro días, así que nada de esto choca
     con la regla de los tres días de las reservas nuevas.

     Nada se inventa en la caja: sale de estas compras, reportes y deudas,
     igual que en la demo. Lo único propio de la caja son los egresos
     escritos a mano y la corrección de ejemplo. */
  (function historiaDeCaja() {
    function practica(id, labId, encargadoId, anfitrionId, integrantes, offset, hora, elementos) {
      const asistencia = {};
      integrantes.forEach(function (x) { asistencia[x] = true; });
      const inicio = dia(offset, hora, 0);
      const r = { id: id, codigo: "RES-000" + (100 + id), laboratorioId: labId, anfitrionId: anfitrionId, encargadoId: encargadoId,
        inicio: inicio, fin: horasDespues(inicio, 2), estado: "CUMPLIDA", canal: "WEB",
        integrantes: integrantes, asistencia: asistencia, iniciada: true,
        finalizadaEn: horasDespues(inicio, 2).toISOString(), finalizadaPor: encargadoId,
        elementos: elementos };
      reservas.push(r);
      return r;
    }
    /* Un elemento que volvió dañado y terminó en reporte. */
    function danado(equipamientoId, cantidad, responsableId, comentario, r, encargadoId) {
      return { equipamientoId: equipamientoId, cantidad: cantidad, estado: "DANADO_PARCIAL", afectados: 1,
        responsableId: responsableId, comentario: comentario, recibidoPor: encargadoId,
        recibidoEn: horasDespues(r.inicio, 1.8).toISOString(),
        revision: { por: 20, en: horasDespues(r.inicio, 2.3).toISOString(), decision: "REPORTADO_SAE" } };
    }

    const p20 = practica(20, 1, 10, 2, [2, 50, 51], -33, 16, pedido([[6, 2], [7, 2]], "DEVUELTO"));
    const p21 = practica(21, 3, 11, 50, [50, 52, 53], -29, 10, pedido([[14, 2]], "DEVUELTO"));
    p21.elementos.push(danado(11, 1, 52, "La perilla de la base de tiempo se partió al girarla.", p21, 11));
    const p22 = practica(22, 4, 10, 54, [54, 55, 56], -26, 15, pedido([[26, 3]], "DEVUELTO"));
    p22.elementos.push(danado(25, 3, 55, "El diafragma del estetoscopio quedó rajado.", p22, 10));
    const p23 = practica(23, 5, 10, 3, [3, 4, 2], -22, 9, pedido([[33, 3], [34, 3]], "DEVUELTO"));
    const p24 = practica(24, 1, 11, 56, [56, 57, 58], -19, 16, pedido([[7, 3]], "DEVUELTO"));
    p24.elementos.push(danado(6, 2, 58, "La llave de paso de la bureta quedó trabada.", p24, 11));
    const p25 = practica(25, 3, 10, 51, [51, 54, 2], -15, 10, pedido([[12, 1], [13, 1]], "DEVUELTO"));
    const p26 = practica(26, 4, 11, 52, [52, 53, 50], -12, 15, pedido([[21, 1], [26, 3]], "DEVUELTO"));
    const p27 = practica(27, 5, 10, 55, [55, 56, 3], -9, 16, pedido([[28, 2], [33, 3]], "DEVUELTO"));
    const p28 = practica(28, 1, 10, 4, [4, 51, 53], -7, 10, pedido([[8, 3]], "DEVUELTO"));
    const p29 = practica(29, 3, 11, 50, [50, 55, 58], -5, 16, pedido([[15, 1], [18, 3]], "DEVUELTO"));

    /* Una que el anfitrión canceló el día antes: su boleta se anuló y la
       caja le devolvió la plata. */
    const c30 = dia(-6, 15, 0);
    reservas.push({ id: 30, codigo: "RES-000130", laboratorioId: 5, anfitrionId: 53, encargadoId: 10,
      inicio: c30, fin: horasDespues(c30, 2), estado: "CANCELADA", canal: "WEB",
      integrantes: [53, 54, 52], asistencia: {}, elementos: pedido([[28, 2], [33, 3]]),
      cancelacion: { origen: "ALUMNO", motivo: "Cancelada por el anfitrión", comentario: "", por: 53,
        ts: dia(-7, 9, 5).toISOString(), revision: null } });

    /* Las compras: [id, práctica, boleta, alumno, medio, cuándo se pagó, líneas]. */
    const MAN = 7, GUA = 8, LEN = 9, MAS = 10;
    const precio = { 7: 38.0, 8: 22.5, 9: 15.0, 10: 6.5 };
    function lineas(l) { return l.map(function (x) { return { productoId: x[0], cantidad: x[1], precio: precio[x[0]] }; }); }
    [
      [20, p20, "BOL-00038", 2, "Yape", dia(-35, 19, 10), [[MAN, 3], [LEN, 3]]],
      [21, p21, "BOL-00039", 50, "Tarjeta", dia(-30, 20, 45), [[GUA, 1], [LEN, 2]]],
      [22, p22, "BOL-00040", 54, "Plin", dia(-27, 18, 5), [[MAS, 3], [GUA, 1]]],
      [23, p23, "BOL-00041", 3, "Tarjeta", dia(-23, 21, 30), [[LEN, 3]]],
      [24, p24, "BOL-00042", 56, "Yape", dia(-20, 9, 15), [[MAN, 2], [GUA, 1]]],
      [25, p25, "BOL-00043", 51, "Transferencia", dia(-16, 20, 0), [[MAN, 3], [LEN, 3], [MAS, 3]]],
      [26, p26, "BOL-00044", 52, "Yape", dia(-13, 19, 40), [[MAS, 3], [GUA, 2]]],
      [27, p27, "BOL-00045", 55, "Tarjeta", dia(-10, 22, 10), [[LEN, 3], [GUA, 1]]],
      [28, p28, "BOL-00047", 4, "Plin", dia(-8, 18, 30), [[MAN, 1]]],
      [29, p29, "BOL-00048", 50, "Yape", dia(-6, 20, 20), [[GUA, 1], [MAS, 3]]]
    ].forEach(function (c) {
      const r = c[1];
      const retiradaEn = new Date(r.inicio.getTime() - 10 * 60000).toISOString();
      const compra = { id: c[0], boleta: c[2], reservaId: r.id, alumnoId: c[3], estado: "ACEPTADA",
        retirada: true, retiradaEn: retiradaEn, retiradaPor: r.encargadoId,
        resueltaEn: c[5].toISOString(), metodo: c[4], detalle: lineas(c[6]) };
      compras.push(compra);
      /* El retiro del almacén es lo que descontó el stock. */
      compra.detalle.forEach(function (x) {
        movimientos.push({ id: movimientos.reduce(function (m, mv) { return Math.max(m, mv.id); }, 0) + 1,
          tipo: "RETIRO_VENTA", productoId: x.productoId, cantidad: x.cantidad, compraId: compra.id,
          reservaId: r.id, laboratorioId: r.laboratorioId, realizadoPor: r.encargadoId, realizadoEn: retiradaEn });
      });
    });
    compras.push({ id: 30, boleta: "BOL-00046", reservaId: 30, alumnoId: 53, estado: "ANULADA", retirada: false,
      resueltaEn: dia(-8, 17, 0).toISOString(), anuladaEn: dia(-7, 9, 5).toISOString(), metodo: "Tarjeta",
      detalle: lineas([[MAN, 3]]) });

    /* Los tres daños cerrados. */
    function reporte(id, r, alumnoId, materialId, monto, comentario, notificado, descargo) {
      const notificadoEn = dia(notificado[0], notificado[1], notificado[2]);
      return { id: id, reservaId: r.id, alumnoId: alumnoId, reportadoPor: 20, total: monto,
        incidenteEn: horasDespues(r.inicio, 1.5).toISOString(), creadoEn: horasDespues(r.inicio, 2.3).toISOString(), evidencias: 0,
        notificadoPor: 30, notificadoEn: notificadoEn.toISOString(),
        plazoVence: diasDespues(notificadoEn, 5).toISOString(),
        descargo: { texto: descargo, en: horasDespues(notificadoEn, 3).toISOString(), dentroDePlazo: true },
        sancion: null,
        detalle: [{ materialId: materialId, tipo: "DANO_PARCIAL", monto: monto, comentario: comentario }] };
    }
    /* Persona 09 pidió pagar en dos partes: un abono por Yape (que se registró
       como Plin y se corrigió) y el resto en efectivo, semanas después. */
    const r3 = Object.assign(reporte(3, p21, 52, 105, 85.0,
      "Perilla de la base de tiempo partida: se cambió la perilla y se recalibró el equipo.", [-28, 9, 40],
      "Reconozco el daño. ¿Lo puedo pagar en dos partes?"), {
      estado: "PAGADO",
      pagos: [
        { monto: 40.0, metodo: "Plin", comprobante: "Op. 50318842", en: dia(-26, 11, 20).toISOString(), por: 30 },
        { monto: 45.0, metodo: "Efectivo", comprobante: "Recibo 2026-03981", en: dia(-3, 10, 5).toISOString(), por: 30 }
      ],
      cerradoEn: dia(-3, 10, 5).toISOString(), cerradoPor: 30, metodoPago: "Efectivo",
      cierreComentario: "Pagado en caja en 2 abonos. Último comprobante: Recibo 2026-03981."
    });
    /* Persona 61 pagó todo de una vez, y el SAE lo marcó desde el cobro. */
    const r4 = Object.assign(reporte(4, p22, 55, 109, 60.0,
      "Diafragma rajado: se reemplazó el diafragma.", [-25, 9, 15],
      "Fue sin querer, al guardarlo en el estuche. Lo pago esta semana."), {
      estado: "PAGADO", cerradoEn: dia(-23, 15, 30).toISOString(), cerradoPor: 30, metodoPago: "Tarjeta",
      cierreComentario: "Voucher POS 004417 de caja central."
    });
    /* A Persona 22 se le exoneró: la bureta ya figuraba como gastada. */
    const r5 = Object.assign(reporte(5, p24, 58, 102, 20.0,
      "Llave de paso trabada: se lubricó y se ajustó.", [-18, 10, 0],
      "La llave ya estaba dura cuando la recibimos y se lo dijimos al encargado al empezar."), {
      estado: "EXONERADO", cerradoEn: dia(-16, 9, 50).toISOString(), cerradoPor: 30,
      cierreComentario: "La bureta MAT-0102 ya figuraba como gastada antes de la práctica: no corresponde cobrarle."
    });
    reportesDano.push(r3, r4, r5);

    /* Las deudas de esos tres reportes, cerradas como sus cobros, y dos de
       otros servicios que registró coordinación. */
    function deudaDeDano(id, rep, estado) {
      return { id: id, alumnoId: rep.alumnoId, origen: "REPORTE_DANO", reporteId: rep.id,
        concepto: "Daño registrado en RES-000" + (100 + rep.reservaId) + " · reporte N.º " + rep.id,
        monto: rep.total, abonado: estado === "PAGADA" ? rep.total : 0, estado: estado, bloqueaAcceso: false,
        creadaEn: rep.notificadoEn, creadaPor: 30, motivoBloqueo: null, bloqueadaPor: null, bloqueadaEn: null, nota: null,
        cerradaEn: rep.cerradoEn, cerradaPor: 30 };
    }
    deudas.push(deudaDeDano(3, r3, "PAGADA"), deudaDeDano(4, r4, "PAGADA"), deudaDeDano(5, r5, "EXONERADA"));
    deudas.push({ id: 6, alumnoId: 51, origen: "OTRO", reporteId: null,
      concepto: "Reposición del candado del casillero de laboratorio", monto: 25.0, abonado: 25.0,
      estado: "PAGADA", bloqueaAcceso: false, creadaEn: dia(-21, 10, 0).toISOString(), creadaPor: 20,
      motivoBloqueo: null, bloqueadaPor: null, bloqueadaEn: null, nota: null,
      pagos: [{ monto: 25.0, metodo: "Efectivo", comprobante: "Recibo 2026-04012", en: dia(-20, 16, 30).toISOString(), por: 30 }],
      cerradaEn: dia(-20, 16, 30).toISOString(), cerradaPor: 30, metodoPago: "Efectivo",
      cierreComentario: "Pagado en caja. Último comprobante: Recibo 2026-04012." });
    deudas.push({ id: 7, alumnoId: 54, origen: "OTRO", reporteId: null,
      concepto: "Kit de disección del ciclo 2026-1 que no se devolvió", monto: 120.0, abonado: 60.0,
      estado: "PENDIENTE", bloqueaAcceso: false, creadaEn: dia(-14, 9, 0).toISOString(), creadaPor: 20,
      motivoBloqueo: null, bloqueadaPor: null, bloqueadaEn: null, nota: "Acordó pagarlo en dos partes.",
      /* La primera mitad la pagó hoy temprano: así la caja del día no abre en cero. */
      pagos: [{ monto: 60.0, metodo: "Transferencia", comprobante: "Op. BCP 778120",
        en: new Date(Math.min(Date.now() - 20 * 60000, dia(0, 9, 40).getTime())).toISOString(), por: 30 }] });
  })();

  /* Los egresos que el SAE escribió a mano y la corrección del primer abono
     de Persona 09: la historia previa de lo que en la demo se guarda aparte. */
  const egresosCaja = [
    { id: 1, tipo: "DEVOLUCION", concepto: "Cobro duplicado de lentes de seguridad en la boleta BOL-00038",
      monto: 15.0, metodo: "Yape", comprobante: "Op. 61204471", alumnoId: 2, en: dia(-31, 10, 30).toISOString(), por: 30 },
    { id: 2, tipo: "GASTO", concepto: "Perilla de repuesto para el osciloscopio MAT-0105",
      monto: 18.0, metodo: "Efectivo", comprobante: "Boleta 001-2231", alumnoId: null, en: dia(-27, 12, 0).toISOString(), por: 30 }
  ];
  const correccionesCaja = [
    { id: 1, movimientoId: "DAN-0003-1", campo: "metodo", anterior: "Plin", nuevo: "Yape",
      motivo: "La alumna pagó por Yape; al registrar el abono se eligió Plin por error.", por: 30, en: dia(-26, 11, 35).toISOString() }
  ];

  /* ---------- Motivos (tabla `motivo`, con el ámbito nuevo) ---------- */
  const motivos = {
    RECHAZO: ["Falta de encargado disponible", "Laboratorio en mantenimiento o cerrado",
      "Horario ocupado por una clase o evento", "El grupo no cumple los requisitos",
      "Materiales insuficientes", "Sin revisión a tiempo", "Otro"],
    CANCELACION: ["Laboratorio no apto para la práctica", "Falla de equipos o instalaciones",
      "Falta de materiales", "Emergencia o evacuación", "Comportamiento inadecuado del grupo", "Otro"],
    CIERRE: ["Mantenimiento programado", "Percance o daño mayor", "Obra o remodelación", "Otro"],
    BAJA: ["Roto sin reparación posible", "Obsoleto", "Perdido", "Vencido o deteriorado", "Otro"],
    /* Por qué la universidad no aceptó una compra. Los elige quien simula
       la respuesta del portal de pagos, y le llegan al alumno tal cual. */
    RECHAZO_COMPRA: ["Fondos insuficientes", "Tarjeta vencida o bloqueada", "El banco no autorizó el pago",
      "Datos de pago incorrectos", "Se venció el tiempo para pagar", "Otro"],
    /* Qué sanción se aplica cuando el plazo de descargo vence sin respuesta.
       La suspensión es la única que le cierra el acceso al laboratorio; las
       otras dos quedan en el historial del alumno sin frenarlo. */
    SANCION: ["Suspensión del acceso a laboratorios", "Amonestación escrita",
      "Reposición obligatoria del material", "Otro"],
    /* Por qué coordinación decide que una deuda cierre el acceso, o deje de
       cerrarlo. Va escrito porque es la decisión que el alumno va a leer en
       su portal cuando no pueda reservar. */
    DEUDA: ["Sanción aplicada por no responder", "Daño reincidente sobre el mismo material",
      "Monto alto sin acuerdo de pago", "Deuda vencida del ciclo anterior", "Otro"]
  };

  /* ---------- Notificaciones (campana del alumno) ---------- */
  /* `referencia` es a qué lleva la notificación al tocarla: una conversación
     se abre en Mensajes y una compra se abre en su ventana, con la boleta o
     con el motivo del rechazo. Es `referencia_tipo` y `referencia_id` del
     modelo. Sin referencia, la campana decide por el texto. */
  const notificaciones = [
    { id: 1, usuarioId: 1, asunto: "Monto por daño a pagar", mensaje: "El SAE te notificó S/ 420.00 por el multímetro MAT-0106 de la reserva RES-000104.", ts: dia(-1, 9, 30), leida: false,
      referencia: { tipo: "CONVERSACION", id: 3 } },
    { id: 2, usuarioId: 1, asunto: "Reserva aprobada", mensaje: "RES-000103, Laboratorio de Física B-105. Se adjuntó el .ics al correo.", ts: dia(-1, 16, 10), leida: false },
    { id: 3, usuarioId: 1, asunto: "Compra aceptada · BOL-00051", mensaje: "Tu compra para RES-000101 fue aceptada. Toca para ver la boleta que le muestras al encargado.", ts: dia(-2, 11, 0), leida: true,
      referencia: { tipo: "COMPRA", id: 1 } },
    { id: 6, usuarioId: 1, asunto: "Compra rechazada", mensaje: "La universidad no aceptó tu compra para RES-000103. Toca para ver el motivo.", ts: dia(-1, 16, 20), leida: false,
      referencia: { tipo: "COMPRA", id: 5 } },
    { id: 7, usuarioId: 1, asunto: "Elemento dañado en RES-000104", mensaje: "El encargado registró un multímetro de banco roto durante tu reserva. Toca para ver el hilo con el detalle.", ts: dia(-2, 16, 41), leida: true,
      referencia: { tipo: "CONVERSACION", id: 9 } },
    { id: 4, usuarioId: 3, asunto: "Reserva cancelada por inasistencia", mensaje: "RES-000105 se canceló: el grupo no se presentó en los 10 minutos de tolerancia.", ts: dia(-1, 8, 11), leida: false },
    { id: 5, usuarioId: 3, asunto: "Reserva rechazada", mensaje: "RES-000107 fue rechazada. Motivo: falta de encargado disponible.", ts: dia(-3, 12, 0), leida: true }
  ];

  /* ---------- Incidencias ---------- */
  const incidencias = [
    { id: 1, tipo: "MATERIAL_DEFECTUOSO", destino: "ENCARGADO", reservaId: 1, materialId: 102,
      reportadaPor: 1, descripcion: "La bureta MAT-0102 llegó con la escala borrada.", estado: "EN_ATENCION", ts: dia(0, 9, 20) },
    /* `hiloId` ata la incidencia a la conversación que la originó. Sin eso,
       el administrador veía dos: esta y la que su bandeja creaba sola al leer
       el hilo. Una falla reportada es una sola cosa, se mire desde donde se
       mire. */
    { id: 2, tipo: "FALLA_SISTEMA", destino: "ADMIN", reservaId: 3, materialId: null, hiloId: 5,
      reportadaPor: 1, descripcion: "El contador de la retención se quedó en 00:00 y no dejó enviar la solicitud.", estado: "RESUELTA", ts: dia(-1, 20, 5) }
  ];

  /* ---------- Acceso: intentos fallidos, bloqueos y alta ----------
     Campos de la tabla `usuario` que hasta el bloque 10 no miraba nadie.
     Los mira el SAE: su apartado Cuentas es el que da de alta, restablece
     el acceso y desbloquea.

     `bloqueadoHasta` se ancla a la hora de la carga, igual que el día del
     encargado. Cinco intentos fallidos bloquean quince minutos, así que una
     cuenta "bloqueada desde ayer" sería mentira: U99000004 abre la demo
     bloqueada y, si nadie la toca, se desbloquea sola a los quince minutos.
     Al recargar vuelve a estar bloqueada, salvo que el SAE la haya
     desbloqueado: eso sí queda guardado. */
  usuarios.forEach(function (u) {
    u.intentosFallidos = 0;
    u.bloqueadoHasta = null;
    u.creadoEn = dia(u.rol === "ALUMNO" ? -36 : -210, 8, 30).toISOString();
    u.creadoPor = u.rol === "ADMIN" ? null : u.rol === "SAE" ? 40 : 30;
    u.claveCambiadaEn = u.clave ? dia(-30, 9, 0).toISOString() : null;

    /* ---------- De dónde salió el rol ----------
       La tabla `usuario` guardaba quién creó la cuenta, pero no cómo se le
       dio el rol, y son dos preguntas distintas. Un alumno que entró con la
       carga del padrón tiene su rol respaldado por la universidad; uno al
       que el SAE se lo asignó a mano, no, y hay que poder distinguirlos sin
       preguntarle a nadie.

         origen    PADRON  salió de la carga del padrón del ciclo.
                   MANUAL  lo asignó una persona, de a una cuenta.
         validada  si alguien con autoridad ya lo revisó. Las del padrón
                   nacen validadas; las manuales, no.

       Para el personal, MANUAL es lo normal y no es un problema: no hay
       padrón de encargados. El caso que hay que mirar es un ALUMNO con rol
       manual sin validar. */
    const manual = u.rol !== "ALUMNO";
    u.asignacionRol = {
      origen: manual ? "MANUAL" : "PADRON",
      por: u.creadoPor,
      en: u.creadoEn,
      validada: true,
      validadaPor: manual ? u.creadoPor : null,
      validadaEn: manual ? u.creadoEn : null,
      motivo: manual ? "Alta de personal" : "Carga del padrón del ciclo " + "2026-2"
    };
  });
  /* La alumna fantasma: rol de alumna puesto a mano por el SAE, sin
     respaldo del padrón y sin que nadie lo haya validado. Es lo que
     coordinación tiene que encontrar y corregir. */
  (function () {
    const f = usuarios.find(function (u) { return u.codigo === "U99000019"; });
    f.creadoEn = dia(-2, 10, 40).toISOString();
    f.creadoPor = 30;
    f.asignacionRol = {
      origen: "MANUAL", por: 30, en: f.creadoEn, validada: false,
      validadaPor: null, validadaEn: null,
      motivo: "La alumna dijo que su matrícula no aparecía y pidió entrar para su práctica del viernes."
    };
    /* La de la matrícula en trámite sí la creó el padrón, pero el padrón
       todavía no la confirma. El rol está bien; lo que falta es la
       matrícula. La fecha del rol es la misma que la de la cuenta: las dos
       salieron de la misma carga del padrón, y verlas distintas haría pensar
       que alguien le tocó el rol después. */
    const p = usuarios.find(function (u) { return u.codigo === "U99000018"; });
    p.creadoEn = dia(-4, 9, 15).toISOString();
    p.asignacionRol.en = p.creadoEn;
  })();
  (function () {
    const b = usuarios.find(function (u) { return u.codigo === "U99000004"; });
    b.intentosFallidos = 5;
    b.bloqueadoHasta = new Date(Date.now() + 15 * 60000).toISOString();
  })();

  /* ---------- Permisos ----------
     Las tablas `permiso` y `rol_permiso`. Cada rol trae los suyos por
     defecto, y el SAE o el administrador pueden concederle o quitarle uno a
     una persona concreta; eso va a `usuario_permiso` y la demo lo guarda.

     `soloAdmin` es la línea que el SAE no cruza. Son los permisos que solo
     tiene el administrador, y la pantalla del SAE los muestra bloqueados con
     el motivo escrito al lado, no escondidos: esconderlos haría creer que no
     existen. */
  const permisos = [
    { codigo: "RESERVA_CREAR", grupo: "Reservas", descripcion: "Reservar un laboratorio en grupo" },
    { codigo: "RESERVA_APROBAR", grupo: "Reservas", descripcion: "Aprobar o rechazar solicitudes y asignar encargado" },
    { codigo: "RESERVA_CANCELAR", grupo: "Reservas", descripcion: "Cancelar una reserva aprobada o en curso" },
    { codigo: "ASISTENCIA_PASAR", grupo: "Reservas", descripcion: "Pasar lista e iniciar la sala" },

    { codigo: "LAB_GESTIONAR", grupo: "Laboratorios", descripcion: "Cerrar, reabrir y registrar laboratorios" },
    { codigo: "CICLO_GESTIONAR", grupo: "Laboratorios", descripcion: "Cerrar el ciclo y abrir el siguiente" },
    { codigo: "INVENTARIO_VER", grupo: "Laboratorios", descripcion: "Ver el inventario y los almacenes" },
    { codigo: "INVENTARIO_EDITAR", grupo: "Laboratorios", descripcion: "Dar de alta, mover y dar de baja objetos" },
    { codigo: "ALMACEN_PEDIR", grupo: "Laboratorios", descripcion: "Pedir reposición al Almacén UTP" },

    { codigo: "DANO_REPORTAR", grupo: "Daños y cobros", descripcion: "Reportar un daño al SAE" },
    { codigo: "COBRO_GESTIONAR", grupo: "Daños y cobros", descripcion: "Notificar el cobro, marcarlo pagado o exonerarlo" },

    { codigo: "CUENTA_CREAR", grupo: "Cuentas y acceso", descripcion: "Crear cuentas de coordinación y de encargados" },
    { codigo: "CUENTA_IMPORTAR", grupo: "Cuentas y acceso", descripcion: "Cargar a los alumnos matriculados del ciclo" },
    { codigo: "CUENTA_RESTABLECER", grupo: "Cuentas y acceso", descripcion: "Mandar el enlace de acceso y desbloquear cuentas" },
    { codigo: "CUENTA_QUITAR_ROL", grupo: "Cuentas y acceso", descripcion: "Quitarle el rol a una cuenta del personal" },
    { codigo: "PERMISOS_EDITAR", grupo: "Cuentas y acceso", descripcion: "Conceder o quitar permisos a una persona" },
    { codigo: "CUENTA_ADMIN", grupo: "Cuentas y acceso", descripcion: "Crear y modificar cuentas de administrador", soloAdmin: true },

    { codigo: "MENSAJERIA_TODA", grupo: "Sistema", descripcion: "Leer todas las conversaciones del sistema", soloAdmin: true },
    { codigo: "IA_CONFIGURAR", grupo: "Sistema", descripcion: "Configurar el chatbot de inteligencia artificial", soloAdmin: true },
    { codigo: "BOT_CONFIGURAR", grupo: "Sistema", descripcion: "Configurar y pausar el bot de automatización", soloAdmin: true },
    { codigo: "REGISTROS_VER", grupo: "Sistema", descripcion: "Ver la bitácora y los registros en tiempo real", soloAdmin: true }
  ];

  const rolPermiso = {
    ALUMNO: ["RESERVA_CREAR"],
    ENCARGADO: ["RESERVA_CANCELAR", "ASISTENCIA_PASAR", "INVENTARIO_VER", "ALMACEN_PEDIR"],
    COORDINADOR: ["RESERVA_APROBAR", "RESERVA_CANCELAR", "LAB_GESTIONAR", "CICLO_GESTIONAR",
      "INVENTARIO_VER", "INVENTARIO_EDITAR", "ALMACEN_PEDIR", "DANO_REPORTAR"],
    SAE: ["COBRO_GESTIONAR", "CUENTA_CREAR", "CUENTA_IMPORTAR", "CUENTA_RESTABLECER",
      "CUENTA_QUITAR_ROL", "PERMISOS_EDITAR"],
    ADMIN: permisos.map(function (p) { return p.codigo; })
  };

  /* ---------- Sesiones abiertas ----------
     La tabla `sesion`, que es lo que el SAE ve en su Inicio. Se anclan a la
     hora de la carga para que siempre haya gente conectada, y la pantalla
     les suma las sesiones de verdad de este navegador: si en otra pestaña
     hay un portal abierto, el SAE lo ve aparecer.

     Van dos casos que la pantalla tiene que dejar fuera: una sesión ya
     cerrada y una de alumno. El apartado dice "usuarios que no son
     alumnos", y eso se filtra, no se omite al sembrar. */
  function haceMin(min) { return new Date(Date.now() - min * 60000).toISOString(); }

  const sesiones = [
    { id: "ses-1", usuarioId: 20, portal: "coordinador", ip: "192.0.2.18", agente: "Chrome 141 · Windows 11",
      iniciadaEn: haceMin(214), ultimaActividad: haceMin(3), cerradaEn: null },
    { id: "ses-2", usuarioId: 20, portal: "logistica", ip: "192.0.2.18", agente: "Chrome 141 · Windows 11",
      iniciadaEn: haceMin(48), ultimaActividad: haceMin(11), cerradaEn: null },
    { id: "ses-3", usuarioId: 10, portal: "supervisor", ip: "192.0.2.51", agente: "Edge 141 · Windows 11",
      iniciadaEn: haceMin(133), ultimaActividad: haceMin(1), cerradaEn: null },
    { id: "ses-4", usuarioId: 11, portal: "asistencia", ip: "192.0.2.63", agente: "Safari 18 · iPad",
      iniciadaEn: haceMin(26), ultimaActividad: haceMin(6), cerradaEn: null },
    { id: "ses-5", usuarioId: 40, portal: "admin", ip: "192.0.2.7", agente: "Firefox 135 · Ubuntu",
      iniciadaEn: haceMin(305), ultimaActividad: haceMin(9), cerradaEn: null },
    { id: "ses-6", usuarioId: 12, portal: "supervisor", ip: "192.0.2.44", agente: "Chrome 140 · Windows 10",
      iniciadaEn: haceMin(520), ultimaActividad: haceMin(455), cerradaEn: haceMin(452) },
    { id: "ses-7", usuarioId: 1, portal: "alumno", ip: "192.0.2.90", agente: "Chrome 141 · Android",
      iniciadaEn: haceMin(37), ultimaActividad: haceMin(2), cerradaEn: null }
  ];

  /* ---------- Enlaces de un solo uso ----------
     La tabla `token_cuenta`. El SAE nunca ve ni escribe una contraseña: lo
     único que manda es uno de estos. Activación, 72 horas; restablecimiento,
     30 minutos. Acá va solo lo que la pantalla necesita mostrar —a quién, de
     qué tipo, cuándo se mandó y cuándo vence—, nunca el token: en la base
     tampoco está, solo su SHA-256.

     U99000006 tiene el de activación que nunca usó, y por eso su cuenta
     sigue sin activar desde el bloque 1. */
  /* `token` no existiría en el sistema real: en la base solo está su
     SHA-256 y el token de verdad viaja únicamente dentro del correo. Acá se
     guarda porque en el prototipo no hay correo, y sin él no habría forma de
     recorrer la pantalla de activación. Está marcado para que el día que
     exista la API se borre este campo y nada más. */
  const enlaces = [
    /* Vencido a propósito: es la captura del enlace que ya no sirve. Las 72
       horas de la activación se cuentan corridas, así que salen de la fecha de
       envío y no de otro desplazamiento de `dia()`. */
    { id: 1, usuarioId: 6, tipo: "ACTIVACION", enviadoPor: 30, enviadoEn: dia(-34, 9, 15).toISOString(),
      expiraEn: horasDespues(dia(-34, 9, 15), 72).toISOString(), usadoEn: null, token: "demo-act-u99000006" }
  ];

  /* ---------- Padrón de matrícula del ciclo ----------
     La "base de alumnos" de la que habla el documento: el padrón que la
     universidad publica cada ciclo. No es de UTPLabs —viene de fuera, como
     el Almacén UTP—, y por eso está aparte de `usuarios`: la importación del
     SAE lo lee y crea o actualiza las cuentas que hagan falta.

     Trae los quince alumnos que ya existen más tres que todavía no tienen
     cuenta, así que la primera importación de la demo crea tres y deja las
     demás como estaban. U99000005 figura RETIRADA, que es de dónde sale su
     `matriculado: false` y su rechazo al entrar.

     **Es también el registro que valida que una persona sea alumna de la
     universidad**, y ahí está el punto del 26/09. Tener una cuenta en
     UTPLabs no prueba nada: la cuenta la puede haber creado el SAE a mano.
     Lo que prueba que alguien es alumno es figurar acá, y por eso el estado
     tiene tres valores y no dos:

       MATRICULADO  el padrón lo confirma: es alumno del ciclo.
       EN_PROCESO   la matrícula está en trámite o no terminó de sincronizar
                    entre el sistema de la universidad y UTPLabs. Entra al
                    portal, pero todavía no puede reservar.
       RETIRADO     se retiró del ciclo.

     Y el caso que no tiene fila: el **alumno fantasma**. Alguien con cuenta
     y con rol de alumno en UTPLabs que no figura en el padrón. No es un
     dato que falte: es la señal de que esa cuenta se creó por fuera del
     proceso y hay que revisarla. */
  const padron = [
    { codigo: "U99000000", nombres: "Persona 01", apellidos: "Demo 01", estado: "MATRICULADO", carrera: "ING_ELE" },
    { codigo: "U99000002", nombres: "Persona 02", apellidos: "Demo 02", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000003", nombres: "Persona 03", apellidos: "Demo 03", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000004", nombres: "Persona 04", apellidos: "Demo 04", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000005", nombres: "Persona 48", apellidos: "Demo 05", estado: "RETIRADO", carrera: "PSI" },
    { codigo: "U99000006", nombres: "Persona 06", apellidos: "Demo 06", estado: "MATRICULADO", carrera: "CON" },
    { codigo: "U99000007", nombres: "Persona 54", apellidos: "Demo 07", estado: "MATRICULADO", carrera: "MED" },
    { codigo: "U99000008", nombres: "Persona 08", apellidos: "Demo 08", estado: "MATRICULADO", carrera: "TFR" },
    { codigo: "U99000009", nombres: "Persona 09", apellidos: "Demo 09", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000010", nombres: "Persona 10", apellidos: "Demo 10", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000011", nombres: "Persona 11", apellidos: "Demo 11", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000012", nombres: "Persona 61", apellidos: "Demo 12", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000013", nombres: "Persona 58", apellidos: "Demo 13", estado: "MATRICULADO", carrera: "ING_BIO" },
    { codigo: "U99000014", nombres: "Persona 18", apellidos: "Demo 14", estado: "MATRICULADO", carrera: "ENF" },
    { codigo: "U99000015", nombres: "Persona 22", apellidos: "Demo 15", estado: "MATRICULADO", carrera: "ING_IND" },
    { codigo: "U99000016", nombres: "Persona 27", apellidos: "Demo 27", estado: "MATRICULADO", carrera: "NUT" },
    { codigo: "U99000017", nombres: "Persona 28", apellidos: "Demo 28", estado: "MATRICULADO", carrera: "ING_CIV" },
    /* Matrícula recién hecha que todavía no terminó de sincronizar. Tiene
       cuenta en UTPLabs y entra, pero no puede reservar hasta que el padrón
       la confirme: es el retraso de matrícula del que habla el requisito. */
    { codigo: "U99000018", nombres: "Persona 16", apellidos: "Demo 16", estado: "EN_PROCESO", carrera: "PSI" },
    { codigo: "U99000065", nombres: "Persona 18", apellidos: "Demo 18", estado: "MATRICULADO", carrera: "ING_SOF" },
    { codigo: "U99000066", nombres: "Persona 65", apellidos: "Demo 19", estado: "MATRICULADO", carrera: "ING_SIS" },
    { codigo: "U99000067", nombres: "Persona 20", apellidos: "Demo 20", estado: "MATRICULADO", carrera: "ING_SIS" }
    /* U99000019 no está acá a propósito: tiene cuenta de alumna creada a
       mano por el SAE y no figura en el padrón. Es la alumna fantasma. */
  ];

  /* ---------- Más alumnos, de todas las carreras (26/10/2026) ----------
     Cuarenta y cinco alumnos matriculados en el ciclo, repartidos en las
     facultades de la UTP, para probar el filtro por carrera: cada uno ve y
     reserva solo los laboratorios de su carrera. Entran con su código y la
     clave de prueba de los alumnos; van al padrón (con su carrera) y a las
     cuentas, como si los hubiera traído la carga del padrón. */
  const ALUMNOS_POR_CARRERA = [
    ["U99000022", "Persona 29", "Demo 29", "MED"],
    ["U99000025", "Persona 30", "Demo 30", "MED"],
    ["U99000041", "Persona 31", "Demo 31", "MED"],
    ["U99000027", "Persona 32", "Demo 32", "ENF"],
    ["U99000043", "Persona 33", "Demo 33", "ENF"],
    ["U99000039", "Persona 34", "Demo 34", "NUT"],
    ["U99000049", "Persona 35", "Demo 35", "OBS"],
    ["U99000045", "Persona 36", "Demo 36", "TFR"],
    ["U99000051", "Persona 37", "Demo 37", "FAR"],
    ["U99000053", "Persona 38", "Demo 38", "ODO"],
    ["U99000029", "Persona 39", "Demo 39", "PSI"],
    ["U99000055", "Persona 40", "Demo 40", "PSI"],
    ["U99000032", "Persona 41", "Demo 41", "ING_SIS"],
    ["U99000058", "Persona 42", "Demo 42", "ING_SIS"],
    ["U99000034", "Persona 43", "Demo 43", "ING_SOF"],
    ["U99000060", "Persona 44", "Demo 44", "ING_SOF"],
    ["U99000037", "Persona 45", "Demo 45", "ING_CIB"],
    ["U99000047", "Persona 46", "Demo 46", "ING_CIB"],
    ["U99000020", "Persona 47", "Demo 47", "ING_TEL"],
    ["U99000040", "Persona 48", "Demo 48", "ING_TEL"],
    ["U99000023", "Persona 49", "Demo 49", "ING_ELE"],
    ["U99000035", "Persona 50", "Demo 50", "ING_POT"],
    ["U99000026", "Persona 51", "Demo 51", "ING_MCT"],
    ["U99000052", "Persona 52", "Demo 52", "ING_MCT"],
    ["U99000038", "Persona 53", "Demo 53", "ING_MEC"],
    ["U99000021", "Persona 54", "Demo 54", "ING_IND"],
    ["U99000057", "Persona 55", "Demo 55", "ING_IND"],
    ["U99000033", "Persona 56", "Demo 56", "ING_CIV"],
    ["U99000061", "Persona 57", "Demo 57", "ING_CIV"],
    ["U99000036", "Persona 58", "Demo 58", "ING_AMB"],
    ["U99000024", "Persona 59", "Demo 59", "ING_MIN"],
    ["U99000054", "Persona 60", "Demo 60", "ING_SEG"],
    ["U99000042", "Persona 61", "Demo 61", "ING_AER"],
    ["U99000050", "Persona 62", "Demo 62", "ING_AUT"],
    ["U99000062", "Persona 63", "Demo 63", "ING_EMP"],
    ["U99000028", "Persona 64", "Demo 64", "ARQ"],
    ["U99000044", "Persona 65", "Demo 65", "ADM"],
    ["U99000048", "Persona 66", "Demo 66", "CON"],
    ["U99000031", "Persona 67", "Demo 67", "MKT"],
    ["U99000063", "Persona 68", "Demo 68", "NEG"],
    ["U99000056", "Persona 69", "Demo 69", "ECO"],
    ["U99000030", "Persona 70", "Demo 70", "COM"],
    ["U99000064", "Persona 71", "Demo 71", "DGP"],
    ["U99000046", "Persona 72", "Demo 72", "DER"],
    ["U99000059", "Persona 73", "Demo 73", "DER"]
  ];
  ALUMNOS_POR_CARRERA.forEach(function (a, i) {
    usuarios.push({ id: 74 + i, codigo: a[0], clave: claveTemporal(), nombres: a[1], apellidos: a[2],
      correo: a[0].toLowerCase() + "@alumno.example.org", rol: "ALUMNO", activo: true, matriculado: true });
    padron.push({ codigo: a[0], nombres: a[1], apellidos: a[2], estado: "MATRICULADO", carrera: a[3] });
  });


  /* ---------- Configuración del chatbot de IA ----------
     El chatbot que conversa con el alumno en Inicio y en Laboratorios, no el
     bot de automatización: son dos cosas distintas y por eso se configuran
     en portales distintos.

     La clave del servicio no está acá ni en ninguna otra parte del cliente.
     Vive en el servidor, en un archivo que solo lee root, y la pantalla de
     administración lo dice en vez de mostrar un campo tapado con puntitos,
     que haría creer que el secreto viaja hasta el navegador.

     Desde la versión 4 el chatbot conversa con Gemini de verdad (servicio
     utplabs-ia del servidor) y todas estas funciones existen: el asistente
     las llama desde el chat y cada una se puede apagar acá. */
  const funcionesIA = [
    { codigo: "BUSCAR_LABS", nombre: "Buscar laboratorios",
      detalle: "Ver tipos, aulas, equipamiento y programas, y llevar al alumno al laboratorio." },
    { codigo: "VER_DISPONIBILIDAD", nombre: "Ver la disponibilidad de un bloque",
      detalle: "Consultar qué días y bloques están libres en un aula para el grupo." },
    { codigo: "RETENER_HORARIO", nombre: "Retener un horario",
      detalle: "Separar el bloque 7 minutos mientras el alumno confirma la reserva en el chat." },
    { codigo: "ENVIAR_SOLICITUD", nombre: "Enviar la solicitud de reserva",
      detalle: "Validar compañeros, pedir elementos y proponer la reserva para que el alumno la confirme." },
    { codigo: "VER_RESERVAS", nombre: "Ver las reservas del alumno",
      detalle: "Listar sus reservas y llevarlo al panel de una." },
    { codigo: "CANCELAR_RESERVA", nombre: "Cancelar una reserva",
      detalle: "Cancelar una reserva del alumno desde la conversación, con su confirmación." },
    { codigo: "COMPRAR_PRODUCTOS", nombre: "Comprar artículos de uso personal",
      detalle: "Elegir productos y cantidades para una reserva y abrir el pago de la universidad." }
  ];

  /* La migración marca la versión que trajo la IA de verdad: si el navegador
     tenía guardada una configuración anterior, `UI.configIA()` agrega esta
     como versión nueva una sola vez (ver `leerIA()` en ui.js). */
  const configIA4 = {
    version: 4,
    migracion: "gemini-real",
    activo: true,
    modelo: "gemini-flash-latest",
    temperatura: 1,
    limiteMensajesDia: 60,
    bienvenida: "Hola. Puedo buscarte un laboratorio, reservarlo contigo y ayudarte a comprar lo que necesites.",
    instruccion: "Eres el asistente de UTPLabs, el sistema de reserva de laboratorios de la UTP. " +
      "Ayudas a los alumnos a encontrar un laboratorio, reservarlo y comprar lo de uso personal. Reglas: grupo de 3 a 6 " +
      "integrantes matriculados, una reserva por tipo de laboratorio cada tres días, y la duración del bloque la fija " +
      "el tipo de laboratorio, no el alumno. No inventes aulas, horarios ni precios: usa solo lo que devuelvan las " +
      "funciones. Si no sabes algo, dilo y deriva al apartado que corresponda. No pidas nunca datos de pago ni " +
      "contraseñas. Responde en español, en dos o tres frases.",
    funciones: ["BUSCAR_LABS", "VER_DISPONIBILIDAD", "RETENER_HORARIO", "ENVIAR_SOLICITUD", "VER_RESERVAS",
      "CANCELAR_RESERVA", "COMPRAR_PRODUCTOS"],
    editadaPor: 40,
    editadaEn: dia(0, 9, 0).toISOString(),
    nota: "Conectado a Gemini de verdad, con reserva, compra y cancelación desde el chat. Temperatura en 1: es la que recomienda Gemini 3."
  };

  /* Versión 5: el mismo día. gemini-flash-latest apuntaba a Gemini 3.8 Flash,
     que estaba saturado (tardaba más de 40 s o Google contestaba «high
     demand»); gemini-3.6-flash contestaba en 1 a 2 segundos. */
  const configIA = Object.assign({}, configIA4, {
    version: 5,
    migracion: "gemini-3.6",
    modelo: "gemini-3.6-flash",
    editadaEn: dia(0, 11, 30).toISOString(),
    nota: "Gemini 3.8 Flash (gemini-flash-latest) estaba saturado: se pasó a gemini-3.6-flash, que contesta en 1 a 2 s."
  });

  /* El historial de versiones, de la más nueva a la más vieja. La vigente es
     la primera, y es la misma que `configIA`: se guarda repetida a propósito
     para que volver a una anterior sea copiar una fila, y no reconstruirla. */
  const versionesIA = [
    Object.assign({}, configIA),
    Object.assign({}, configIA4),
    { version: 3, activo: true, modelo: "gemini-2.0-flash", temperatura: 0.4, limiteMensajesDia: 30,
      bienvenida: "Hola. Dime qué práctica tienes y te busco el laboratorio.",
      instruccion: "Eres el asistente de UTPLabs, el sistema de reserva de laboratorios de la UTP. " +
        "Ayudas a los alumnos a encontrar un laboratorio y a entender las reglas de la reserva: grupo de 3 a 6 " +
        "integrantes matriculados, una reserva por tipo de laboratorio cada tres días, y la duración del bloque la fija " +
        "el tipo de laboratorio, no el alumno. No inventes aulas, horarios ni precios: usa solo lo que devuelvan las " +
        "funciones. Si no sabes algo, dilo y deriva al apartado que corresponda. No pidas nunca datos de pago ni " +
        "contraseñas. Responde en español, en dos o tres frases.",
      funciones: ["BUSCAR_LABS", "VER_DISPONIBILIDAD", "VER_RESERVAS"],
      editadaPor: 40, editadaEn: dia(-9, 16, 20).toISOString(),
      nota: "Se bajó la temperatura a 0.4: con 0.8 se inventaba aulas." },
    { version: 2, activo: true, modelo: "gemini-2.0-flash", temperatura: 0.8, limiteMensajesDia: 30,
      bienvenida: "¡Hola! Soy tu asistente de laboratorios. ¿En qué te ayudo?",
      instruccion: "Eres el asistente de UTPLabs. Ayudas a los alumnos a reservar laboratorios y a resolver sus dudas.",
      funciones: ["BUSCAR_LABS", "VER_DISPONIBILIDAD", "VER_RESERVAS"],
      editadaPor: 40, editadaEn: dia(-22, 10, 5).toISOString(),
      nota: "Primera versión con funciones. Se habilitó la consulta de disponibilidad." },
    { version: 1, activo: false, modelo: "gemini-1.5-flash", temperatura: 0.7, limiteMensajesDia: 20,
      bienvenida: "Hola, ¿en qué te ayudo?",
      instruccion: "Eres un asistente de laboratorios universitarios.",
      funciones: [],
      editadaPor: 40, editadaEn: dia(-30, 9, 0).toISOString(),
      nota: "Versión de prueba, apagada. Sin funciones: solo respondía texto." }
  ];

  /* ---------- Servicios del sistema ----------
     Los nodos del diagrama de estado del administrador que no se pueden
     deducir de otra cosa. Los que sí —el correo, que sale de la cola del
     bot, y el servicio de IA, que sale de si el chatbot está encendido— no
     están acá: se calculan, para que el diagrama no mienta cuando alguien
     apaga algo en otra pantalla.

     `latencia` y `desde` son lo que reportaría la tarea SALUD_PORTALES cada
     treinta segundos. */
  const servicios = [
    { codigo: "BACKEND", nombre: "Backend", capa: "BACKEND", detalle: "Spring Boot · servicio simulado",
      estado: "OPERATIVO", latencia: 42, desde: dia(-14, 3, 10).toISOString() },
    { codigo: "POSTGRES", nombre: "PostgreSQL", capa: "DATOS", detalle: "Usuarios, reservas, laboratorios, materiales y compras",
      estado: "OPERATIVO", latencia: 6, desde: dia(-14, 3, 8).toISOString() },
    { codigo: "MONGO", nombre: "MongoDB", capa: "DATOS", detalle: "Conversaciones, mensajes, bitácora y chats de IA",
      estado: "OPERATIVO", latencia: 11, desde: dia(-14, 3, 8).toISOString() }
  ];

  /* ---------- Bitácora del sistema ----------
     La colección `bitacora` de Mongo: lo que el administrador mira en
     Registros. Estas son las de antes de la demo; las que se hagan ahora se
     suman, y por eso `UI.registrar()` existe.

     `nivel` es INFO, AVISO o ERROR, y `tipo` es lo que la pantalla filtra:
     SESION, CAMBIO, LECTURA, ERROR o AVISO. El texto de `detalle` puede
     venir de un usuario, así que en la pantalla entra por `textContent` y
     nunca por `innerHTML`. */
  const bitacora = [
    { id: 1, ts: dia(0, 7, 2).toISOString(), portal: "supervisor", tipo: "SESION", evento: "INICIO_SESION",
      actorId: 10, ip: "192.0.2.51", recurso: null, detalle: "Sesión iniciada desde Edge 141 en Windows 11.", nivel: "INFO" },
    { id: 2, ts: dia(0, 7, 40).toISOString(), portal: "alumno", tipo: "AVISO", evento: "AYUDA_ACCESO",
      actorId: 4, ip: "192.0.2.90", recurso: null, detalle: "Pedido de acceso abierto desde el login, sin sesión.", nivel: "AVISO" },
    { id: 3, ts: dia(0, 7, 38).toISOString(), portal: "alumno", tipo: "SESION", evento: "SESION_RECHAZADA",
      actorId: 4, ip: "192.0.2.90", recurso: null, detalle: "Cuenta bloqueada por 5 intentos fallidos. Se bloquea 15 minutos.", nivel: "AVISO" },
    { id: 4, ts: dia(0, 9, 20).toISOString(), portal: "alumno", tipo: "CAMBIO", evento: "HILO_ABIERTO",
      actorId: 1, ip: "192.0.2.77", recurso: "conversacion/4", detalle: "Material defectuoso reportado en RES-000101.", nivel: "INFO" },
    { id: 5, ts: dia(-1, 8, 11).toISOString(), portal: "asistencia", tipo: "CAMBIO", evento: "RESERVA_CANCELADA",
      actorId: null, ip: "servidor", recurso: "reserva/5", detalle: "RES-000105 cancelada por inasistencia: sin anfitrión a los 10 minutos.", nivel: "AVISO" },
    { id: 6, ts: dia(-1, 15, 35).toISOString(), portal: "coordinador", tipo: "AVISO", evento: "AVISO_ESCALADO",
      actorId: null, ip: "servidor", recurso: "reserva/2", detalle: "RES-000102 sin leer por 30 minutos: el aviso se escaló al administrador.", nivel: "AVISO" },
    { id: 7, ts: dia(-1, 16, 10).toISOString(), portal: "coordinador", tipo: "CAMBIO", evento: "RESERVA_APROBADA",
      actorId: 20, ip: "192.0.2.18", recurso: "reserva/3", detalle: "RES-000103 aprobada y asignada a Persona Demo 22.", nivel: "INFO" },
    { id: 8, ts: dia(-1, 17, 40).toISOString(), portal: "supervisor", tipo: "CAMBIO", evento: "RESERVA_CANCELADA",
      actorId: 11, ip: "192.0.2.63", recurso: "reserva/6", detalle: "RES-000106 cancelada: falla de equipos o instalaciones.", nivel: "AVISO" },
    { id: 9, ts: dia(-1, 20, 5).toISOString(), portal: "alumno", tipo: "ERROR", evento: "FALLA_REPORTADA",
      actorId: 1, ip: "192.0.2.77", recurso: "incidencia/2", detalle: "El contador de la retención se quedó en 00:00 y no dejó enviar la solicitud.", nivel: "ERROR" },
    { id: 10, ts: dia(-1, 21, 0).toISOString(), portal: "admin", tipo: "CAMBIO", evento: "INCIDENCIA_RESUELTA",
      actorId: 40, ip: "192.0.2.7", recurso: "incidencia/2", detalle: "Reloj del servidor corregido. Hilo cerrado con resultado RESUELTO.", nivel: "INFO" },
    { id: 11, ts: dia(-2, 16, 20).toISOString(), portal: "supervisor", tipo: "CAMBIO", evento: "MATERIAL_CAMBIADO",
      actorId: 10, ip: "192.0.2.51", recurso: "material/106", detalle: "MAT-0106 de BUEN_ESTADO a ROTO: carcasa partida, no da lectura.", nivel: "AVISO" },
    { id: 12, ts: dia(-2, 17, 2).toISOString(), portal: "coordinador", tipo: "CAMBIO", evento: "REPORTE_DANO",
      actorId: 20, ip: "192.0.2.18", recurso: "reporte/1", detalle: "Reporte de daño N.º 1 enviado al SAE: S/ 420.00, responsable U99000000.", nivel: "INFO" },
    { id: 13, ts: dia(-4, 8, 0).toISOString(), portal: "automatizacion", tipo: "ERROR", evento: "CORREO_CUARENTENA",
      actorId: null, ip: "servidor", recurso: "cola/3", detalle: "Enlace de activación a u99000006@alumno.example.org: buzón lleno, quinto intento. Pasó a cuarentena.", nivel: "ERROR" },
    { id: 14, ts: dia(-9, 16, 20).toISOString(), portal: "admin", tipo: "CAMBIO", evento: "IA_CONFIGURADA",
      actorId: 40, ip: "192.0.2.7", recurso: "ia/3", detalle: "Configuración del chatbot guardada en la versión 3: temperatura de 0.8 a 0.4.", nivel: "INFO" }
  ];

  /* ---------- Clases fijas del ciclo ----------
     Un laboratorio no solo se ocupa con reservas de alumnos: la mayor parte
     de su semana ya está tomada por las clases del plan de estudios, que se
     repiten en el mismo día y a la misma hora durante todo el ciclo. Son las
     que en el minicalendario pintan de rojo un bloque sin que haya ninguna
     reserva de por medio.

     La sección es el número con el que la universidad identifica al grupo
     del curso: cinco dígitos entre 20001 y 29999. Van escritos y no
     generados al azar en cada carga a propósito: la misma clase tiene que
     mostrar la misma sección en el portal del alumno, en el del encargado y
     en el del coordinador.

     `dia` sigue la convención de JavaScript: 1 es lunes y 6 es sábado. Los
     domingos no hay atención.

     Las del aula A-201 van todas a primera hora a propósito: en esa aula
     corre la reserva en curso de la demo, que se ancla a la hora real, y
     una clase a media tarde la dejaba sin lugar justo en horas de
     exposición.

     Ninguna pisa el mantenimiento diario de su aula (ver `mantenimientos`,
     acá abajo). Física I de los lunes en B-105 iba de 14:00 a 16:00 y se
     corrió a 15:00 por eso. */
  const clases = [
    { id: 1,  laboratorioId: 1, seccion: 24187, curso: "Química General", docente: "Mg. Elena Ticona Ramos", dia: 1, inicio: "07:00", fin: "09:00" },
    { id: 2,  laboratorioId: 1, seccion: 26042, curso: "Química Orgánica", docente: "Dr. Iván Sandoval Meza", dia: 6, inicio: "07:00", fin: "09:00" },
    { id: 3,  laboratorioId: 1, seccion: 21735, curso: "Química General", docente: "Mg. Elena Ticona Ramos", dia: 2, inicio: "07:00", fin: "09:00" },
    { id: 4,  laboratorioId: 2, seccion: 23458, curso: "Química Analítica", docente: "Mg. Rocío Paredes Yupanqui", dia: 2, inicio: "09:00", fin: "11:00" },
    { id: 5,  laboratorioId: 3, seccion: 23610, curso: "Física I", docente: "Ing. Persona 28 Demo 07", dia: 1, inicio: "15:00", fin: "17:00" },
    { id: 6,  laboratorioId: 3, seccion: 28471, curso: "Física II", docente: "Ing. Persona 28 Demo 07", dia: 4, inicio: "10:00", fin: "12:00" },
    { id: 7,  laboratorioId: 3, seccion: 25120, curso: "Física I", docente: "Mg. Ana Ripas Chambi", dia: 6, inicio: "08:00", fin: "10:00" },
    { id: 8,  laboratorioId: 4, seccion: 25903, curso: "Semiología", docente: "Dra. Pilar Aguirre Nolasco", dia: 2, inicio: "08:00", fin: "10:00" },
    { id: 9,  laboratorioId: 4, seccion: 22468, curso: "Enfermería Clínica", docente: "Lic. José Huarcaya Pinto", dia: 5, inicio: "15:00", fin: "17:00" },
    { id: 10, laboratorioId: 5, seccion: 27316, curso: "Circuitos Eléctricos", docente: "Ing. Carlos Juárez Bedoya", dia: 3, inicio: "07:00", fin: "09:00" },
    { id: 11, laboratorioId: 5, seccion: 20954, curso: "Sistemas Digitales", docente: "Ing. Carlos Juárez Bedoya", dia: 5, inicio: "09:00", fin: "11:00" },
    { id: 12, laboratorioId: 6, seccion: 29127, curso: "Programación I", docente: "Ing. Verónica Maldonado Roca", dia: 1, inicio: "10:00", fin: "12:00" },
    { id: 13, laboratorioId: 6, seccion: 23845, curso: "Estructura de Datos", docente: "Mg. Persona 08 Arangüena Peralta", dia: 2, inicio: "16:00", fin: "18:00" },
    { id: 14, laboratorioId: 6, seccion: 26580, curso: "Base de Datos", docente: "Mg. Persona 08 Arangüena Peralta", dia: 4, inicio: "08:00", fin: "10:00" },
    { id: 15, laboratorioId: 6, seccion: 21492, curso: "Desarrollo Web", docente: "Ing. Verónica Maldonado Roca", dia: 6, inicio: "09:00", fin: "11:00" },
    { id: 16, laboratorioId: 7, seccion: 28039, curso: "Algoritmos", docente: "Ing. Persona 18 Falcón Iturbe", dia: 3, inicio: "11:00", fin: "13:00" },
    { id: 17, laboratorioId: 7, seccion: 24703, curso: "Inteligencia Artificial", docente: "Dr. Iván Sandoval Meza", dia: 5, inicio: "18:00", fin: "20:00" },
    { id: 18, laboratorioId: 8, seccion: 28063, curso: "Redes y Comunicaciones I", docente: "Ing. Teresa Coaquira Nina", dia: 2, inicio: "14:00", fin: "16:00" }
  ];

  /* ---------- Mantenimiento diario de cada aula ----------
     Todas las aulas cierran dos horas al día para limpieza y revisión de
     equipos, de lunes a sábado. Va a la hora de almuerzo, que es la hora
     punta: es cuando menos grupos reservan, así que es la que menos cuesta
     cerrar.

     Cae de 12:00 a 14:00 o de 13:00 a 15:00, la que calce con los bloques
     del aula. Los bloques se cuentan desde la hora de apertura, de dos en
     dos horas: un aula que abre a las 07:00 tiene bloques de 11:00 a 13:00
     y de 13:00 a 15:00, y un mantenimiento de 12:00 a 14:00 le cerraría los
     dos. Así se pierde un solo bloque de dos horas y no dos.

     En el modelo es `bloqueo_horario` con `dia_semana` NULL: todos los días
     de atención. Un aula que coordinación registra en la demo no tiene fila
     acá y toma la misma regla desde `UI.mantenimientoDe()`. */
  const mantenimientos = [
    { id: 1, laboratorioId: 1, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 2, laboratorioId: 2, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 3, laboratorioId: 3, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 4, laboratorioId: 4, inicio: "12:00", fin: "14:00", motivo: "Mantenimiento diario" },
    { id: 5, laboratorioId: 5, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 6, laboratorioId: 6, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 7, laboratorioId: 7, inicio: "13:00", fin: "15:00", motivo: "Mantenimiento diario" },
    { id: 8, laboratorioId: 8, inicio: "12:00", fin: "14:00", motivo: "Mantenimiento diario" }
  ];

  /* ---------- Equipamiento por tipo de laboratorio ----------
     No es el inventario: el inventario son los `materiales`, que llevan
     etiqueta, dueño y estado porque al que rompa uno se le cobra. Esto es
     el catálogo de lo que el alumno se va a encontrar en el aula, que es
     otra pregunta y se responde antes de reservar.

     En los laboratorios de cómputo y de redes lo que importa no son los
     objetos sino los programas instalados, así que la misma tabla lleva una
     categoría: EQUIPO, INSUMO o SOFTWARE.

     Es también la lista de la que el grupo elige qué va a tomar al
     reservar, en los tipos que prestan elementos. No todo se pide: lo que
     lleva `fijo` es parte del aula y se usa sin pedirlo —la campana, la
     ducha de emergencia, las camillas—, y lo que no tiene cantidad, como los
     reactivos, lo reparte el encargado según la guía de la práctica. */
  const equipamiento = [
    /* Química */
    { id: 1,  tipoId: 1, categoria: "EQUIPO", nombre: "Campana extractora de gases", detalle: "Dos puestos de trabajo", cantidad: 2, fijo: true },
    { id: 2,  tipoId: 1, categoria: "EQUIPO", nombre: "Balanza analítica 0,1 mg", detalle: "Con mesa antivibratoria", cantidad: 4 },
    { id: 3,  tipoId: 1, categoria: "EQUIPO", nombre: "Agitador magnético con calefacción", detalle: "Hasta 300 °C", cantidad: 6 },
    { id: 4,  tipoId: 1, categoria: "EQUIPO", nombre: "pH-metro de mesa", detalle: "Calibrado cada semana", cantidad: 4 },
    { id: 5,  tipoId: 1, categoria: "EQUIPO", nombre: "Mechero Bunsen", detalle: "Con válvula de seguridad", cantidad: 12 },
    { id: 6,  tipoId: 1, categoria: "INSUMO", nombre: "Bureta graduada de 25 ml", detalle: "Con soporte universal y nuez", cantidad: 12 },
    { id: 7,  tipoId: 1, categoria: "INSUMO", nombre: "Matraz Erlenmeyer de 250 ml", detalle: "Vidrio borosilicato", cantidad: 24 },
    { id: 8,  tipoId: 1, categoria: "INSUMO", nombre: "Pipeta volumétrica de 10 ml", detalle: "Con propipeta", cantidad: 24 },
    { id: 9,  tipoId: 1, categoria: "INSUMO", nombre: "Reactivos de la práctica", detalle: "Los entrega el encargado según la guía", cantidad: null },
    { id: 10, tipoId: 1, categoria: "EQUIPO", nombre: "Ducha de emergencia y lavaojos", detalle: "Revisión mensual", cantidad: 1, fijo: true },

    /* Física */
    { id: 11, tipoId: 2, categoria: "EQUIPO", nombre: "Osciloscopio digital de 100 MHz", detalle: "Dos canales", cantidad: 8 },
    { id: 12, tipoId: 2, categoria: "EQUIPO", nombre: "Generador de funciones", detalle: "Hasta 5 MHz", cantidad: 8 },
    { id: 13, tipoId: 2, categoria: "EQUIPO", nombre: "Fuente de poder DC regulable", detalle: "0 a 30 V", cantidad: 8 },
    { id: 14, tipoId: 2, categoria: "EQUIPO", nombre: "Multímetro digital", detalle: "De mano", cantidad: 16 },
    { id: 15, tipoId: 2, categoria: "EQUIPO", nombre: "Riel de aire con fotocompuertas", detalle: "Para cinemática", cantidad: 4 },
    { id: 16, tipoId: 2, categoria: "EQUIPO", nombre: "Banco óptico con láser de diodo", detalle: "Lentes y rendijas incluidas", cantidad: 4 },
    { id: 17, tipoId: 2, categoria: "INSUMO", nombre: "Juego de masas y dinómetros", detalle: "De 10 g a 1 kg", cantidad: 8 },
    { id: 18, tipoId: 2, categoria: "INSUMO", nombre: "Cronómetro digital", detalle: "Centésimas de segundo", cantidad: 12 },

    /* Medicina */
    { id: 19, tipoId: 3, categoria: "EQUIPO", nombre: "Maniquí de simulación adulto", detalle: "Cuerpo completo", cantidad: 6 },
    { id: 20, tipoId: 3, categoria: "EQUIPO", nombre: "Maniquí de RCP con retroalimentación", detalle: "Mide profundidad y ritmo", cantidad: 6 },
    { id: 21, tipoId: 3, categoria: "EQUIPO", nombre: "Simulador de brazo para venopunción", detalle: "Con sistema de retorno venoso", cantidad: 8 },
    { id: 22, tipoId: 3, categoria: "EQUIPO", nombre: "Monitor de signos vitales simulado", detalle: "Controlado desde la consola", cantidad: 6 },
    { id: 23, tipoId: 3, categoria: "EQUIPO", nombre: "Camilla clínica regulable", detalle: "Con barandas", cantidad: 6, fijo: true },
    { id: 24, tipoId: 3, categoria: "EQUIPO", nombre: "Carro de paro equipado", detalle: "De entrenamiento, sin fármacos reales", cantidad: 1 },
    { id: 25, tipoId: 3, categoria: "INSUMO", nombre: "Estetoscopio de entrenamiento", detalle: "Doble campana", cantidad: 16 },
    { id: 26, tipoId: 3, categoria: "INSUMO", nombre: "Tensiómetro aneroide", detalle: "Con brazalete adulto", cantidad: 16 },

    /* Circuitos y Sistemas */
    { id: 27, tipoId: 4, categoria: "EQUIPO", nombre: "Osciloscopio de cuatro canales", detalle: "200 MHz", cantidad: 6 },
    { id: 28, tipoId: 4, categoria: "EQUIPO", nombre: "Multímetro de banco", detalle: "Cuatro dígitos y medio", cantidad: 12 },
    { id: 29, tipoId: 4, categoria: "EQUIPO", nombre: "Fuente triple regulada", detalle: "Dos canales variables y uno fijo", cantidad: 12 },
    { id: 30, tipoId: 4, categoria: "EQUIPO", nombre: "Estación de soldadura", detalle: "Con extractor de humo", cantidad: 6 },
    { id: 31, tipoId: 4, categoria: "EQUIPO", nombre: "Placa FPGA de prácticas", detalle: "Con cable de programación", cantidad: 12 },
    { id: 32, tipoId: 4, categoria: "EQUIPO", nombre: "Microcontrolador de prácticas", detalle: "Con sensores básicos", cantidad: 24 },
    { id: 33, tipoId: 4, categoria: "INSUMO", nombre: "Protoboard de 830 puntos", detalle: "Con juego de cables", cantidad: 24 },
    { id: 34, tipoId: 4, categoria: "INSUMO", nombre: "Kit de componentes pasivos", detalle: "Resistencias, capacitores y diodos", cantidad: 24 },

    /* Cómputo */
    { id: 35, tipoId: 5, categoria: "EQUIPO", nombre: "Computadora de escritorio", detalle: "Core i5, 16 GB de RAM, SSD de 512 GB", cantidad: 30 },
    { id: 36, tipoId: 5, categoria: "EQUIPO", nombre: "Monitor de 24 pulgadas", detalle: "Uno por puesto", cantidad: 30 },
    { id: 37, tipoId: 5, categoria: "EQUIPO", nombre: "Proyector y pizarra", detalle: "Para la exposición del grupo", cantidad: 1 },
    { id: 38, tipoId: 5, categoria: "SOFTWARE", nombre: "Visual Studio Code", detalle: "Con extensiones de Python, Java y Git", cantidad: null },
    { id: 39, tipoId: 5, categoria: "SOFTWARE", nombre: "IntelliJ IDEA Community", detalle: "Con el JDK 21 configurado", cantidad: null },
    { id: 40, tipoId: 5, categoria: "SOFTWARE", nombre: "Python 3.12 y Jupyter", detalle: "Con NumPy, pandas y Matplotlib", cantidad: null },
    { id: 41, tipoId: 5, categoria: "SOFTWARE", nombre: "PostgreSQL 16 y pgAdmin", detalle: "Servidor local por puesto", cantidad: null },
    { id: 42, tipoId: 5, categoria: "SOFTWARE", nombre: "MySQL Workbench", detalle: "Con el servidor de prácticas", cantidad: null },
    { id: 43, tipoId: 5, categoria: "SOFTWARE", nombre: "Git y GitHub Desktop", detalle: "Sesión personal, se cierra al salir", cantidad: null },
    { id: 44, tipoId: 5, categoria: "SOFTWARE", nombre: "Docker Desktop", detalle: "Requiere permiso del encargado", cantidad: null },
    { id: 45, tipoId: 5, categoria: "SOFTWARE", nombre: "Bizagi Modeler y draw.io", detalle: "Para modelado de procesos", cantidad: null },
    { id: 46, tipoId: 5, categoria: "SOFTWARE", nombre: "Microsoft Office", detalle: "Con la cuenta institucional", cantidad: null },

    /* Redes */
    { id: 47, tipoId: 6, categoria: "EQUIPO", nombre: "Router de laboratorio", detalle: "Con cable de consola", cantidad: 10 },
    { id: 48, tipoId: 6, categoria: "EQUIPO", nombre: "Switch administrable", detalle: "24 puertos", cantidad: 10 },
    { id: 49, tipoId: 6, categoria: "EQUIPO", nombre: "Patch panel y rack de prácticas", detalle: "Para cableado estructurado", cantidad: 5 },
    { id: 50, tipoId: 6, categoria: "EQUIPO", nombre: "Certificador de cable de red", detalle: "Con juego de ponchadoras", cantidad: 5 },
    { id: 51, tipoId: 6, categoria: "EQUIPO", nombre: "Computadora de escritorio", detalle: "Con dos tarjetas de red", cantidad: 20 },
    { id: 52, tipoId: 6, categoria: "SOFTWARE", nombre: "Cisco Packet Tracer", detalle: "Con las topologías del curso", cantidad: null },
    { id: 53, tipoId: 6, categoria: "SOFTWARE", nombre: "GNS3", detalle: "Con imágenes de laboratorio", cantidad: null },
    { id: 54, tipoId: 6, categoria: "SOFTWARE", nombre: "Wireshark", detalle: "Captura solo en la red de prácticas", cantidad: null },
    { id: 55, tipoId: 6, categoria: "SOFTWARE", nombre: "PuTTY y OpenSSH", detalle: "Para acceso por consola", cantidad: null },
    { id: 56, tipoId: 6, categoria: "SOFTWARE", nombre: "VirtualBox", detalle: "Con máquinas Linux preparadas", cantidad: null }
  ];

  /* ---------- El día del encargado, anclado a la hora real ----------
     Las fechas de la demo son relativas al día, pero las horas eran fijas: a
     las cuatro de la tarde, la reserva "en curso" de las nueve había
     terminado hacía cinco horas y el encargado no tenía nada que
     supervisar. Así que la reserva en curso (RES-000101) se corre a la hora
     real, y alrededor se arma el resto del día de Persona 21.

     Nada de esto pisa una clase, el mantenimiento diario ni otra reserva, ni
     pone al encargado en dos aulas a la vez: cada bloque se prueba antes de
     ubicarlo y, si no entra, se corre de hora en hora o no se agrega.
     Abierta de noche, fuera del horario de atención, la reserva en curso se
     queda en sus 09:00; y también entre las 13:00 y las 15:00, porque A-201
     está en mantenimiento y ningún bloque de dos horas que esté corriendo a
     esa hora cabe sin pisarlo. */
  (function anclarDiaDelEncargado() {
    const ahora = new Date();
    const HORA = 3600000;
    const OCUPAN = ["EN_ESPERA", "APROBADA", "EN_CURSO", "CUMPLIDA"];

    function minutos(hhmm) { const x = hhmm.split(":"); return Number(x[0]) * 60 + Number(x[1]); }
    function lab(id) { return laboratorios.find(l => l.id === id); }

    function libre(labId, encargadoId, inicio, fin, ignorarId) {
      const l = lab(labId);
      const a = inicio.getHours() * 60 + inicio.getMinutes();
      const b = a + (fin - inicio) / 60000;
      if (inicio.getDay() === 0 || a < minutos(l.apertura) || b > minutos(l.cierre)) return false;
      if (clases.some(c => c.laboratorioId === labId && c.dia === inicio.getDay() &&
          minutos(c.inicio) < b && minutos(c.fin) > a)) return false;
      if (mantenimientos.some(m => m.laboratorioId === labId &&
          minutos(m.inicio) < b && minutos(m.fin) > a)) return false;
      return !reservas.some(r => r.id !== ignorarId && OCUPAN.indexOf(r.estado) !== -1 &&
        (r.laboratorioId === labId || r.encargadoId === encargadoId) &&
        r.inicio < fin && r.fin > inicio);
    }

    /* Prueba el inicio pedido y, si no entra, lo corre de hora en hora. */
    function ubicar(labId, encargadoId, inicio, minutosBloque, intentos) {
      for (let i = 0; i < intentos; i++) {
        const a = new Date(inicio.getTime() + i * HORA);
        const b = new Date(a.getTime() + minutosBloque * 60000);
        if (libre(labId, encargadoId, a, b)) return { inicio: a, fin: b };
      }
      return null;
    }

    function agregar(datos, labId, inicio, minutosBloque, intentos, condicion) {
      const hueco = ubicar(labId, datos.encargadoId, inicio, minutosBloque, intentos);
      if (!hueco || (condicion && !condicion(hueco))) return null;
      const r = Object.assign({ laboratorioId: labId, canal: "WEB", asistencia: {} }, datos, hueco);
      reservas.push(r);
      return r;
    }

    /* 1. La reserva en curso, a la hora real: empezando en la hora en punto
          o una hora antes, lo que no choque con una clase. */
    const enCurso = reservas.find(r => r.id === 1);
    const enPunto = new Date(ahora); enPunto.setMinutes(0, 0, 0);
    [enPunto, new Date(enPunto.getTime() - HORA)].some(function (inicio) {
      const fin = new Date(inicio.getTime() + 2 * HORA);
      if (ahora < inicio || ahora >= fin || !libre(1, 10, inicio, fin, 1)) return false;
      enCurso.inicio = inicio;
      enCurso.fin = fin;
      return true;
    });

    const base = enCurso.inicio;

    /* Lo que el grupo pidió se lo entregó el encargado al terminar la
       apertura, a los cinco minutos del inicio. */
    enCurso.elementos.forEach(function (e) {
      e.entregadoPor = 10;
      e.entregadoEn = new Date(base.getTime() + 5 * 60000).toISOString();
    });

    /* Si la demo se abre fuera del horario de atención —de noche, o un
       domingo— no hay ninguna hora válida donde poner la reserva en curso, y
       arriba se queda en sus 09:00. Dejarla EN_CURSO ahí era mentir: a las
       21:38 el encargado, coordinación y el alumno veían «En curso» una
       práctica que había terminado once horas antes.

       Lo coherente es que sea una práctica que ya ocurrió hoy: se cierra como
       cumplida, con sus elementos recibidos en la supervisión final. El
       encargado abre su portal y ve la de mañana, que es lo que le toca. */
    if (ahora >= enCurso.fin) {
      const finalIso = enCurso.fin.toISOString();
      enCurso.estado = "CUMPLIDA";
      enCurso.finalizadaEn = finalIso;
      enCurso.finalizadaPor = 10;
      enCurso.elementos.forEach(function (e) {
        e.estado = "DEVUELTO";
        e.recibidoPor = 10;
        e.recibidoEn = new Date(enCurso.fin.getTime() - 5 * 60000).toISOString();
      });
    }

    /* 2. Una ya cumplida, antes, en Física. */
    agregar({ id: 8, codigo: "RES-000108", anfitrionId: 50, encargadoId: 10, estado: "CUMPLIDA",
      integrantes: [50, 51, 52], asistencia: { 50: true, 51: true, 52: true }, iniciada: true,
      elementos: pedido([[15, 1], [18, 3]], "DEVUELTO") },
      3, new Date(base.getTime() - 3 * HORA), 120, 2, h => h.fin <= ahora);

    /* 3. Dos por empezar, después: Circuitos, con compra, y Cómputo. */
    const circuitos = agregar({ id: 9, codigo: "RES-000109", anfitrionId: 53, encargadoId: 10, estado: "APROBADA",
      integrantes: [53, 54, 55], elementos: pedido([[28, 2], [33, 3], [34, 3]]) },
      5, new Date(enCurso.fin.getTime() + HORA), 120, 3, h => h.inicio > ahora);
    if (circuitos) {
      compras.push({ id: 4, boleta: "BOL-00053", reservaId: 9, alumnoId: 53, estado: "ACEPTADA", retirada: false,
        resueltaEn: new Date(Math.min(ahora.getTime() - 95 * 60000, circuitos.inicio.getTime() - 60 * 60000)).toISOString(), metodo: "Yape",
        detalle: [{ productoId: 8, cantidad: 1, precio: 22.5 }, { productoId: 9, cantidad: 3, precio: 15.0 }] });
    }
    agregar({ id: 10, codigo: "RES-000110", anfitrionId: 56, encargadoId: 10, estado: "APROBADA",
      integrantes: [56, 57, 58], elementos: [] }, 6, new Date(enCurso.fin.getTime() + 4 * HORA), 60, 3, h => h.inicio > ahora);

    /* 4. La de la tolerancia, para Persona 22 (E0002). Empieza tres minutos
          antes de abrir la demo y sin nadie marcado, así el contador de los 10
          minutos de asistencia se ve corriendo. La de Persona 21 ya tiene la sala
          iniciada y no sirve para eso. Si choca con algo, se prueba otra aula.
          Abierta entre las 12:00 y las 14:00 no entra en ninguna: las tres
          pisan el mantenimiento de almuerzo de su aula. */
    const haceTres = new Date(ahora.getTime() - 3 * 60000); haceTres.setSeconds(0, 0);
    [
      { labId: 4, integrantes: [52, 55, 58], minutos: 120 },   /* Medicina, M-310 */
      { labId: 7, integrantes: [52, 53, 55], minutos: 120 },   /* Cómputo, D-102 */
      { labId: 7, integrantes: [52, 53, 55], minutos: 60 }     /* Cómputo de una hora, para la noche */
    ].some(function (o) {
      return !!agregar({ id: 12, codigo: "RES-000112", anfitrionId: o.integrantes[0], encargadoId: 11, estado: "APROBADA",
        integrantes: o.integrantes, elementos: o.labId === 4 ? pedido([[22, 1], [26, 3]]) : [] }, o.labId, haceTres, o.minutos, 1);
    });

    /* 5. Y mañana, en Medicina, para que "la siguiente" exista aunque el día
          ya se haya terminado. Si mañana es domingo, pasado. */
    [dia(1, 10, 0), dia(2, 10, 0)].some(function (inicio) {
      return !!agregar({ id: 11, codigo: "RES-000111", anfitrionId: 51, encargadoId: 10, estado: "APROBADA",
        integrantes: [51, 54, 57], elementos: pedido([[20, 2], [25, 3]]) }, 4, inicio, 120, 4);
    });
  })();

  window.UTPLabsDatos = {
    HOY: HOY, dia: dia,
    sedes: sedes,
    tiposLaboratorio: tiposLaboratorio,
    laboratorios: laboratorios,
    ciclo: ciclo,
    usuarios: usuarios,
    productos: productos,
    materiales: materiales,
    reservas: reservas,
    clases: clases,
    mantenimientos: mantenimientos,
    equipamiento: equipamiento,
    compras: compras,
    movimientos: movimientos,
    reportesDano: reportesDano,
    deudas: deudas,
    egresosCaja: egresosCaja,
    correccionesCaja: correccionesCaja,
    motivos: motivos,
    notificaciones: notificaciones,
    incidencias: incidencias,
    permisos: permisos,
    rolPermiso: rolPermiso,
    sesiones: sesiones,
    enlaces: enlaces,
    padron: padron,
    carreras: carreras,
    funcionesIA: funcionesIA,
    configIA: configIA,
    versionesIA: versionesIA,
    servicios: servicios,
    bitacora: bitacora
  };
})();
