package mx.cuenfis.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/**
 * Lector propio de texto: reconoce el texto de la foto de un ticket o factura con ML Kit, dentro del
 * teléfono (el modelo viene incluido en la app). No usa internet, no usa IA y no necesita permisos:
 * la foto llega desde la web ya elegida por el usuario, como base64.
 */
@CapacitorPlugin(name = "LectorTexto")
public class LectorTextoPlugin extends Plugin {
    @PluginMethod
    public void leer(PluginCall call) {
        String b64 = call.getString("imagen");
        if (b64 == null || b64.isEmpty()) { call.reject("Falta la imagen"); return; }
        int coma = b64.indexOf(',');
        if (coma >= 0) b64 = b64.substring(coma + 1);
        Bitmap bmp;
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            call.reject("No se pudo abrir la imagen"); return;
        }
        if (bmp == null) { call.reject("No se pudo abrir la imagen"); return; }

        final TextRecognizer lector = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        lector.process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener((Text t) -> {
                JSObject r = new JSObject();
                r.put("texto", t.getText());
                JSArray lineas = new JSArray();
                for (Text.TextBlock b : t.getTextBlocks()) {
                    for (Text.Line l : b.getLines()) {
                        JSObject o = new JSObject();
                        o.put("texto", l.getText());
                        if (l.getBoundingBox() != null) {
                            o.put("x", l.getBoundingBox().left);
                            o.put("y", l.getBoundingBox().top);
                            o.put("alto", l.getBoundingBox().height());
                        }
                        lineas.put(o);
                    }
                }
                r.put("lineas", lineas);
                lector.close();
                call.resolve(r);
            })
            .addOnFailureListener((Exception e) -> {
                lector.close();
                call.reject("No se pudo leer el texto de la imagen", e);
            });
    }
}
