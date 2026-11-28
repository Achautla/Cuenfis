package mx.cuenfis.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** Widget "Registro rápido": solo botones (gasto, ingreso, ticket), sin cifras a la vista. */
public class RapidoWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rapido);
        ResumenWidget.botones(c, v);
        for (int id : ids) m.updateAppWidget(id, v);
    }
}
