# Operación de Cuenfis: qué corre solo y qué hacer cuando falla

Todo lo que corre sin que nadie lo mire tiene un vigilante. El flujo **Salud de Cuenfis**
(`.github/workflows/salud.yml`, `scripts/salud.mjs`) corre todos los días a las 8:30 a. m. (Ciudad de México)
y después de cada fusión a `main`. Si algo falla, abre un aviso en Issues con la etiqueta `salud`, lo actualiza
mientras siga fallando y lo cierra solo cuando se arregla. La corrida también queda en rojo, y GitHub manda correo.

## Lo que corre solo

| Qué | Dónde | Cada cuándo | Si falla, se nota en |
|---|---|---|---|
| Indicadores de Banxico (CETES, inflación, FIX) | pg_cron → función `indicadores-banxico` | diario 7:05 a. m. | Salud: «indicadores no se actualizan» |
| Noticias automáticas | pg_cron → función `noticias-rss` | cada 4 h | Salud: «noticias dejaron de actualizarse» |
| Vigilante de reglas fiscales (DOF) | GitHub Actions `vigilar-reglas.yml` | lunes, y diario dic–feb | Salud: «un flujo de GitHub está fallando» |
| Publicar la app | GitHub Actions `publicar.yml` | cada fusión a main | Salud: flujos y «la app publicada no responde» |
| APK | GitHub Actions `android.yml` | cada fusión a main | Salud: flujos |

## Reglas para no repetir fallas

1. **La rama principal del repositorio debe ser `main`.** GitHub corre las tareas programadas con el código
   de la rama principal: si es otra, corren código viejo aunque el arreglo ya esté fusionado.
2. **Toda tarea programada nueva se agrega a `scripts/salud.mjs`** (a `FLUJOS` si es de GitHub, o con una revisión
   de frescura si escribe en Supabase). Una tarea sin vigilante falla en silencio.
3. **Servicios de terceros** (Banxico, SAT, DOF): cuando no contestan es aviso amarillo, no rojo. Si cambian su
   dirección o su certificado (como el DOF con `www`), el aviso aparece al día siguiente.
4. **Cada diciembre** Salud recuerda preparar las reglas fiscales del año siguiente; desde el 16 de enero es falla
   si la app sigue con reglas provisionales.
5. **Secretos que vencen o se cambian** (`BANXICO_TOKEN`, `ANTHROPIC_API_KEY`): no se pueden revisar sin gastar,
   así que Salud vigila su efecto (indicadores y noticias frescos).

## Correr la revisión a mano

Actions › Salud de Cuenfis › Run workflow. O en una terminal: `SOLO_REPORTE=1 node scripts/salud.mjs`.
