-- Bóveda fiscal: el bucket privado también acepta XML (constancias y CFDI de retenciones).
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'text/xml', 'application/xml']
 where id = 'acuses';
