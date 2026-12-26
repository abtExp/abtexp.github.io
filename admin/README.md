# component.factory: local portfolio admin

A localhost-only builder for the portfolio in `docs/`. You fill in details in a
form. The **component factory** turns them into the same markup the site already
uses and **injects** it into `docs/index.html` at the right place. Then you push,
and GitHub Pages serves the update.

It lives outside `docs/`, so GitHub Pages never publishes it.

```
admin/
├── server.js          local server (zero dependencies, binds to 127.0.0.1)
├── content.json       ← source of truth for all editable content
├── lib/
│   ├── schema.js      field definitions → drives the form, defaults, validation
│   ├── components.js  the component factory: content → HTML, one renderer per region
│   ├── styles.js      reads docs/style/style.css: allowed variants + the style guard
│   ├── build.js       injects rendered regions into docs/index.html (also a CLI)
│   └── markup.js      escaping, *highlight* syntax, indentation helpers
└── public/            the admin UI (vanilla JS)
```

## Run it

```bash
cd admin
npm start              # or: node admin/server.js   (from the repo root)
# → http://localhost:4321      (PORT=5000 npm start for another port)
```

Requires Node 18+. There is nothing to `npm install`. (Replacing the portrait photo
downloads a segmentation model in the browser the first time; see below.)

## Workflow

1. **Pick a section** in the left rail, or use **Quick add → Work experience / Project**.
2. **Fill in the details.** The preview on the right re-renders with your unsaved
   edits, scrolls to the component you're editing and highlights it. While you edit
   back-of-card text, the experience card flips to show it.
3. **Save** (`⌘/Ctrl + S`, optional) writes `admin/content.json` and regenerates
   `docs/index.html` on disk. Nothing is committed.
4. **Preview & publish** opens the review screen. Nothing reaches the website until
   you commit from here:
   - **The whole website with your changes**, full width and fully interactive
     (demos, theme toggle, navigation). It is the exact page that will be
     committed, served with your site's real CSS and JS.
   - **Before | Side by side | After.** *Before* is the site as of the last commit
     (its own HTML, CSS and JS from `git HEAD`). Side by side scrolls both together,
     section by section.
   - **Desktop / tablet / mobile.** Each pane renders at a real device width
     (desktop = 1440px) and is scaled down to fit, so you see the real layout.
   - **Changes list.** Every added, edited, removed or reordered component, with
     the old → new text. Click one to jump to it on the page. Changed components are
     outlined (new = solid green, edited = dashed amber, removed = dashed red on
     *Before*). The outlines exist only in the review panes, never in `docs/`.
   - **Source diff** shows exactly what changes in `docs/index.html`.
   - **Open full site** opens the draft at `http://localhost:4321/draft/` in its own
     tab, loader and all, exactly as visitors will see it. `/head/` is the
     last-committed site.
   - **Commit** or **Commit & push.** This saves first if needed, then commits
     `docs/` + `admin/content.json` (nothing else) with a suggested message.
     GitHub Pages rebuilds when the branch it serves is updated. If you develop on
     a feature branch, merge it into the Pages branch as usual.

No server? Edit `admin/content.json` by hand and run `npm run build`.

## Changing the hero portrait

**Hero → Animated portrait → Replace photo…** (or drop a photo onto it). Any photo
works: JPEG, PNG or WebP, ideally a clear, front-facing head-and-shoulders shot.

1. **Background removal and part detection run in your browser.** They use
   MediaPipe's multiclass selfie segmenter, which finds your hair, face, clothes
   and glasses. The library and model download on first use (about 20 MB, then
   cached) from `cdn.jsdelivr.net` and `storage.googleapis.com`. Your photo never
   leaves your machine. A PNG that already has a transparent background keeps its
   own cutout.
2. The cutout is cropped to you and saved as
   `docs/resources/images/portrait-<hash>.png`. It's staged in `admin/.uploads/`
   until you save.
3. **The four detection boxes** (hair, glasses, face, shirt) are placed
   automatically. Drag a box to move it, or drag its corners to resize it. The box
   labels and confidences are edited under **Detection boxes**.
4. **The build regenerates every effect** from the cutout, in
   `docs/src/js/portrait-data.js`:
   - the detection scene's image,
   - about 3,900 colour-sampled points,
   - the 5 k-means colour clusters, with centroids placed where your cluster labels
     already sit,
   - the text portrait (drawn by the site from the image at runtime).

   The site's CSS and JS don't change.
5. Preview it like any other edit: in the editor, or full-site in **Preview &
   publish**, Before vs After. The commit includes the new image and the
   regenerated data. Saving a newer photo removes the previous generated image.

Offline, the model can't load. A photo on a plain backdrop still works with a
simple background remover (the boxes are then estimated from your outline). If
your outline can't be separated from the background, the admin says so and leaves
the portrait unchanged.

## What's editable

| Section | What you can change |
|---|---|
| Site & SEO | `<title>`, meta description, Open Graph / Twitter text, share image |
| Hero | name, role, tagline, location/status, CTA + resume, social links, portrait cluster labels |
| About | headline, body, domain cards (colour, icon, mini visual) |
| Experience | roles: company, role, dates, icon, colour, badge, pulsing dot, tags, back-of-card headline + highlights. Cards alternate right/left automatically. |
| Work / Projects | project cards: colour, half/full width, domain line, headline, tags, **live demo**, **card visual**. P.01… numbering is automatic. |
| Skills | model-card domain pills, skill rows (core/other), status line |
| Contact | terminal `contact.json` lines, channel links |
| Ticker | the top ML-log strip |
| Footer | sign-off quote, copyright |

### Live demos for projects

Each project's **Demo** setting decides what its "See live demo" button does:

- **Hugging Face Space:** your real app (Gradio, Streamlit or Docker) opens inside
  the demo window. Enter it as `owner/name` or paste its `huggingface.co/spaces/…`
  link.
  - The editor checks it as you type: whether it exists, is public, and is running,
    sleeping or broken.
  - Gradio apps follow the site's light/dark theme.
  - Free Spaces sleep when idle. Visitors then see a "waking up" message with a
    clock, and the app appears as soon as it's running.
- **Small model running in the visitor's browser** (optional; Spaces are the main
  option): pick a task and a small Hugging Face model
  with ONNX weights (Transformers.js-compatible, e.g. from `Xenova/` or
  `onnx-community/`). It downloads to the visitor's browser once, is cached, and
  runs there, with no server and no cold start. The task decides the demo screen:
  - *image* tasks (object detection, classification): example image, upload, drag
    and drop, or live camera, with boxes drawn on the image;
  - *audio* tasks (speech recognition, audio classification): record up to 15 s,
    upload, or play the example;
  - *text* tasks (generation, text-to-text, summarization, classification,
    entities): an editable prompt with streamed output.

  The editor checks that the model is public, has weights for the chosen
  **Precision**, and how big the download is (counting only the files that
  actually load): a warning over 100 MB, an error over 300 MB. Anything bigger
  belongs in a Space. **Example input** runs automatically when the demo opens. For images and
  audio, put the file in `docs/` (e.g. `docs/resources/demo/street.jpg`, entered as
  `resources/demo/street.jpg`) so it loads from your own site.
- **Built-in animation:** one of the six interactive demos that ship in `app.js`.
- **Embedded URL:** any page that allows iframes, opened inside the demo window.
- **External link:** the same button, but it opens a new tab. Use it for sites that
  refuse to be framed.

For Spaces and models, **If the live demo is unavailable** can offer one of the
built-in animations ("show simulation") when the Space is paused or broken, or the
model can't load. Otherwise visitors get a short message and a link.

**Try this demo in the preview** opens the project's demo inside the editor's
preview, with your unsaved edits. Before you commit, the review screen checks every
live demo again and flags any that won't work for visitors.

How it runs on the site: every option uses the same `demo-pill` button. Live demos
load `docs/src/js/live-demos.js` only when someone opens one. It fetches
Transformers.js from `cdn.jsdelivr.net` and models from `huggingface.co` only for
in-browser models. The demo screens reuse the site's existing demo styles, so no
CSS is added. The checks in the editor use Hugging Face's public API and send no
token.

### Card visuals

Only visuals the site already has: the animated presets (crowd, diarization,
plate, VAD), a **code snippet** in the P.04 style (highlighting is automatic), or an
**icon pipeline** in the P.06 style (up to 5 steps, the number the stylesheet animates).

## Style rules: the builder never changes the look

- **No CSS of its own.** The builder never writes to `docs/style/`, and generated
  markup never contains `<style>`, stylesheet links or inline `style=""`.
- **New components copy their type.** A new role, project, card, channel or pill uses
  exactly the markup and classes of the existing ones.
- **Only existing variants.** Colour choices are read from `style.css` per component
  type. A colour only appears when all the classes it needs are defined there:

  | Component | Colours available today | Needs |
  |---|---|---|
  | Experience card | mint, coral, violet, amber | `.etl-<c>`, `.etl-iw-<c>`, `.etl-back-<c>` |
  | About card | coral, violet, amber | `.ac-<c>` |
  | Project card | mint, coral, violet, amber, azure, teal | `.pc-<c>` |
  | Contact channel | mint, coral, violet, azure | `.ch-<c>` |
  | Skill pill | mint, coral, amber, azure | `.mcp-cv / -nlp / -audio / -mlops` |

  If you add a variant to `style.css` yourself, it appears in the admin automatically.
- **Style guard.** Every build checks each class in the generated markup against
  `style.css`. A build that would need an undefined class or an inline style fails
  and writes nothing, and `--force` doesn't bypass this check.

### Text syntax

- `*text*` renders as the serif-italic highlight (mint in titles, the card colour in cards).
- In the About headline, a new line becomes `<br>`.
- In the Work title/lede, `{Count}` / `{count}` becomes the number of projects as a word ("Six").
- `\*` gives a literal asterisk.

## How injection works

`docs/index.html` contains marker pairs:

```html
<!-- @factory:experience — generated by admin/, edit with the builder -->
   …generated markup…
<!-- /@factory:experience -->
```

The builder owns everything **between** markers and rewrites it on every build.
Everything **outside** them (the animated portrait, loader, demo templates,
scripts, CSS) stays hand-written and is never touched. So you can still edit the
rest of `index.html` freely.

If you hand-edit markup *inside* a region, the next build detects it, saves a copy
to `admin/.backups/` (git-ignored) and warns you.

### Adding a new kind of component

1. Add its fields to a section in `lib/schema.js`. The form appears automatically.
2. Write a renderer in `lib/components.js` and register a region in `REGIONS`.
3. Put an empty `<!-- @factory:name -->` / `<!-- /@factory:name -->` pair where it
   belongs in `docs/index.html`.
4. Reuse classes from `docs/style/style.css`. The style guard rejects any class
   that isn't defined there. If the component really needs a new look, add it to
   `style.css` yourself first.

## Safety

- The server listens on `127.0.0.1` only. It rejects foreign `Host` headers and API
  writes without its own `X-Factory` header, so other websites can't drive it.
- All text is HTML-escaped, and `javascript:` URLs are dropped.
- The admin preview adds a temporary green outline around the component you're
  editing. That exists only in the preview page and is never written to `docs/`.
- Committing only ever stages `docs/` and `admin/content.json`, and only from the
  review screen, after you've seen the whole site with the changes.
