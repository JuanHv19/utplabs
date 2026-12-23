# UTPLabs · Reserva de laboratorios

Prototipo académico de la Universidad Tecnológica del Perú. El alumno busca un horario y solicita una reserva grupal. Coordinación revisa la solicitud y asigna un encargado, quien registra la asistencia y revisa los materiales de la sesión.

**Mi participación**  
Participé como supervisor de calidad (QA). Mi responsabilidad dentro del equipo fue revisar los flujos del sistema, documentar las pruebas y preparar guías de uso.

## Probar la reserva

Desde la carpeta de `index.html`, inicia un servidor local con Python 3.

```powershell
py -m http.server 8100 --bind 127.0.0.1
```

En macOS o Linux sustituye `py` por `python3`. También puedes usar Live Server en VS Code. Abre [la portada](http://127.0.0.1:8100/) y usa el mismo navegador y puerto para todos los roles.

Pulsa **Probar con cuenta de demostración** en la pantalla de acceso. Cada portal selecciona una cuenta ficticia con una clave temporal generada en el navegador.

| Portal | Qué revisar |
| --- | --- |
| [Alumno](alumno/index.html) | Calendario, grupo y solicitudes |
| [Coordinación](coordinador/index.html) | Solicitudes y asignación de encargados |
| [Encargado](supervisor/index.html) | Sesiones, asistencia y materiales |
| [Atención al estudiante](sae/index.html) | Consultas e incidencias |
| [Administración](admin/index.html) | Cuentas y permisos |
| [Automatización](automatizacion/index.html) | Eventos y reglas del bot |

Para cambiar de portal añade su carpeta a la dirección local, por ejemplo `/coordinador/`. Asistencia se abre desde el portal del encargado. Logística comparte sesión con coordinación o administración.

## Alcance y pruebas

El Front-End usa HTML, CSS y JavaScript. Los [datos de ejemplo](comun/datos.js) se cargan en el navegador. El estado se conserva con Web Storage. Para empezar de nuevo, usa **Reiniciar datos de la demo** en la portada.

Las cuentas solo sirven para la simulación local. Usa datos ficticios. El prototipo no requiere acceso universitario ni procesa pagos. Las integraciones externas de correo e IA necesitan servicios adicionales que no se incluyen.

Con Node.js 20 o superior, ejecuta `node tests/portales.cjs` para comprobar los seis accesos de ejemplo sin abrir el navegador.

## Trabajo en equipo

El equipo del Proyecto Integrador de Ingeniería de Sistemas distribuyó las tareas entre desarrollo, datos, coordinación y control de calidad.
