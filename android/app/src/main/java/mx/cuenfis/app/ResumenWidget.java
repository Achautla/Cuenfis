package mx.cuenfis.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

/**
 * Widget "Mi dinero": disponible real, gastos del mes, la fecha más próxima y botones para registrar.
 * No calcula nada: muestra el último resumen que mandó la app (WidgetPlugin.actualizar).
 */
public class ResumenWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, vistas(c));
    }

    /** Abre la app con una acción (null: solo abrirla). */
    static PendingIntent abrir(Context c, String accion) {
        Intent i = new Intent(c, MainActivity.class);
        // Una acción distinta por botón: si no, Android reutiliza el mismo PendingIntent para todos
        i.setAction("mx.cuenfis.app.ACCION." + (accion == null ? "abrir" : accion));
        if (accion != null) i.putExtra(WidgetPlugin.EXTRA, accion);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int codigo = accion == null ? 0 : accion.hashCode();
        return PendingIntent.getActivity(c, codigo, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void botones(Context c, RemoteViews v) {
        v.setOnClickPendingIntent(R.id.w_gasto, abrir(c, "gasto"));
        v.setOnClickPendingIntent(R.id.w_ingreso, abrir(c, "ingreso"));
        v.setOnClickPendingIntent(R.id.w_ticket, abrir(c, "ticket"));
    }

    static RemoteViews vistas(Context c) {
        SharedPreferences p = c.getSharedPreferences(WidgetPlugin.PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_resumen);
        boolean listo = p.getBoolean("listo", false);
        if (!listo) {
            v.setTextViewText(R.id.w_etiqueta, "Cuenfis");
            v.setTextViewText(R.id.w_disponible, "Abre la app");
            v.setTextViewText(R.id.w_detalle, "para ver aquí tu disponible");
            v.setViewVisibility(R.id.w_proximo, View.GONE);
            v.setTextViewText(R.id.w_actualizado, "");
        } else {
            v.setTextViewText(R.id.w_etiqueta, p.getString("etiqueta", "Disponible real"));
            v.setTextViewText(R.id.w_disponible, p.getString("disponible", ""));
            v.setTextViewText(R.id.w_detalle, p.getString("detalle", ""));
            String prox = p.getString("proximo", "");
            v.setTextViewText(R.id.w_proximo, prox);
            v.setViewVisibility(R.id.w_proximo, prox.isEmpty() ? View.GONE : View.VISIBLE);
            v.setTextViewText(R.id.w_actualizado, p.getString("actualizado", ""));
        }
        v.setOnClickPendingIntent(R.id.w_cabeza, abrir(c, null));
        botones(c, v);
        return v;
    }

    /** Redibuja todos los widgets de Cuenfis que el usuario tenga en su pantalla. */
    static void refrescar(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, ResumenWidget.class));
        for (int id : ids) m.updateAppWidget(id, vistas(c));
    }
}
