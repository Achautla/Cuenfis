package mx.cuenfis.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Puente entre la app y los widgets y atajos de la pantalla de inicio.
 * - actualizar(): la app manda el resumen ya calculado (texto listo para mostrar) y se redibujan los widgets.
 * - pendiente(): la acción con la que se abrió la app (gasto, ingreso, ticket) desde un widget o atajo.
 * - evento "accion": la misma acción cuando la app ya estaba abierta.
 * Los datos se quedan en el teléfono (SharedPreferences privadas de la app).
 */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {
    static final String PREFS = "cuenfis_widget";
    static final String EXTRA = "cuenfis_accion";
    static final String[] CAMPOS = {"disponible", "etiqueta", "detalle", "proximo", "actualizado"};

    private String pendiente;

    /** Lee la acción del intent y la borra, para que no se repita si Android vuelve a crear la pantalla. */
    static String accionDe(Intent intent) {
        if (intent == null) return null;
        String a = intent.getStringExtra(EXTRA);
        if (a != null) intent.removeExtra(EXTRA);
        return a;
    }

    @Override
    public void load() {
        if (getActivity() != null) pendiente = accionDe(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String a = accionDe(intent);
        if (a == null) return;
        JSObject o = new JSObject();
        o.put("accion", a);
        notifyListeners("accion", o, true);
    }

    @PluginMethod
    public void pendiente(PluginCall call) {
        JSObject r = new JSObject();
        r.put("accion", pendiente);
        pendiente = null;
        call.resolve(r);
    }

    @PluginMethod
    public void actualizar(PluginCall call) {
        Context c = getContext();
        SharedPreferences.Editor ed = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        for (String k : CAMPOS) ed.putString(k, call.getString(k, ""));
        ed.putBoolean("oculto", Boolean.TRUE.equals(call.getBoolean("oculto", false)));
        ed.putBoolean("listo", Boolean.TRUE.equals(call.getBoolean("listo", false)));
        ed.apply();
        ResumenWidget.refrescar(c);
        call.resolve();
    }
}
