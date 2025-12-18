# Rendering-Pipeline (Plan)

## Ziel
- Deterministische PDF-Ausgabe aus Scene JSON (Text/Bild/Vektor), druckfähig (Anschnitt).
- Fonts aus lokalem Verzeichnis (`FONTS_PATH`).
- Unterstützt Bilder (PNG/JPG/WebP), Formen, Text, Linien.

## Optionen
1) HTML/CSS + Headless Chromium (Puppeteer)
   - Pros: Layout/Fonts einfach, CSS @font-face, SVG-Bilder nativ.
   - Cons: Größerer Footprint, pot. weniger deterministisch (Headless-Rendering).
2) Pure Node-PDF (pdfkit) plus Canvas/Vektor-Mapping
   - Pros: Keine Headless-Dependency, deterministisch, kleiner Footprint.
   - Cons: Mehr Mapping-Aufwand (Text-Layout, Wrapping, DPI-Checks).
3) SVG → PDF (resvg + pdf writer)
   - Pros: Hohe Qualität, vektorisiert.
   - Cons: Weitere Native Dependencies (je nach Toolchain).

## Minimaler Plan (Node-pdfkit)
- Worker-Service (oder Hintergrund-Task) empfängt `render_job.id`, lädt `project_version.scene_json`.
- Scene-Parser:
  - Canvas: width/height/unit (mm → pt: 1mm = 2.83465pt).
  - Objects:
    - text: x,y,fontFamily,fontSize,color,rotation,alignment,maxWidth
    - image: x,y,width,height,uri, fit/cover
    - rect/line/path: x,y,width,height/stroke/pathData,color,strokeWidth
  - Anschnitt: bleed_mm (aus Template), optional safe-area-Rahmen.
- Fonts: @ startup alle Fonts aus `FONTS_PATH` registrieren (`doc.registerFont(name, filePath)`).
- Bilder: Datei-Streams (lokale Uploads); optional Warnung bei zu niedriger DPI.
- PDF:
  - Set page size aus Canvas (mm→pt) + bleed.
  - Safe area optional darstellen für Preview; finaler Druck ohne Hilfslinien.
  - Text: handle alignment, maxWidth (text wrapping via pdfkit).
  - Images: drawImage mit scaling (fit/cover).
  - Linien/Shapes: pdfkit primitives.

## API/Worker-Flow
- `/projects/:projectId/versions/:versionNo/render` → legt Job an (Status queued).
- Worker loop (separater Prozess/cron):
  - Claim nächsten Job mit status=queued (transaktional, setzt auf processing).
  - Rendere PDF, speichere unter `renderings/job-<id>.pdf`.
  - Setze status=succeeded, pdf_uri setzen.
  - Wenn Shopware-Mapping vorhanden, update `shopware_mappings.pdf_uri` und sende Webhook.
  - Fehler → status=failed, error speichern.

## Implementiert (Stand)
- Worker (`npm run render:worker`) verarbeitet queued Jobs → processing → succeeded/failed.
- Renderer nutzt pdfkit, lädt Fonts aus `FONTS_PATH`, rendert einfache Scene-Objekte:
  - text (x/y, fontFamily, fontSize, color, rotation, maxWidth)
  - text align (left/center/right/justify), opacity, fontStyle (normal/bold/italic/bolditalic, versucht `Font-Bold/Italic/BoldItalic` Fallback Helvetica)
  - rect (fill/stroke, strokeColor, strokeWidth, fillOpacity/strokeOpacity, radius, globalOpacity)
  - line (stroke, strokeColor, strokeWidth, strokeOpacity, globalOpacity)
  - ellipse (fill/stroke, strokeColor, strokeWidth, fillOpacity/strokeOpacity, globalOpacity)
  - image (lokale Pfade, nur wenn im Storage-Basis-Verzeichnis), optional `uploadId` (holt Pfad aus uploads.uri), `minDpi` prüft DPI gegen Upload-Pixelmaße und Zielgröße (mm), `globalOpacity`, optional `clipRect` (x/y/width/height in Canvas-Einheiten), rotation (über Scene-Objekt rotation)
- Page-Size aus Scene.canvas (mm→pt, default A4).
- Bei Erfolg: pdf_uri gesetzt, Shopware-Mapping aktualisiert, Outbound-Webhook (optional, wenn URL/Secret gesetzt).
- Bei Fehler: status=failed, error-Text gekürzt gespeichert.

## Nächste konkrete Schritte
1) DPI-Check für Bilder (falls width_px/height_px bekannt aus uploads).
2) Mehr Objekte/Features: rounded rect, stroke/fill getrennt, opacity, alignments, clipping.
3) Tests: unit für Scene→PDF, Integration für Job-Flow.
