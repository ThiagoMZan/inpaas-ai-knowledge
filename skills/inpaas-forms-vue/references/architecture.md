# Vue on inPaaS — rendering pipeline

Read from the `omni-projetos-v2` environment on 2026-11-27 (module
`vue.js.main`, id 76). Sources: `vue.js.main.vue`, `vue.js.main.render`,
`vue.js.main.vue-sfc-loader-options.mjs`, `vue.js.main.vue-aliases.mjs`,
`vue.js.main.vue-hooks.mjs`, `vue.js.main.vue-http.mjs`,
`vue.js.main.vue-events.mjs`; example screen `omni.dashboard.main.forms.menu` →
`omni.dashboard.main.forms.main`.

## Request flow

```text
menu (?m=…) ─► /forms/{trampoline}              traditional form, only a redirect script
           └─► /api/vue/render/form/{hostKey}   renderForm: Handlebars ${ } over the host HTML
                 page loads CDN libs (Vue 3, vue-router, vue3-sfc-loader, axios, mitt)
                 └─► /includes/{hostKey}/js/{hostKey}.js?_v=…   (type="module")
                       import { createOptions } from '/app/js/vue.js.main.vue-sfc-loader-options.mjs'
                       loadModule(pathResolve('one-button')) ─► alias ─► /api/vue/render/sfc/{key}
                       Vue.createApp({ components }).mount('#app')   (root template = page DOM)
```

## Endpoints (source `vue.js.main.vue`, REST name `vue`)

| Route | Function | Output |
| --- | --- | --- |
| `GET /api/vue/render/form/{formKey}` | `renderForm` | Form HTML through Handlebars with delimiters `${` `}`; data `_v` (random UUID) and `_form_key`. No extensions applied. |
| `GET /api/vue/render/sfc/{formKey}` | `renderSFC` | `<template>…</template><script>…</script><style scoped>…</style>` built from `FORMULARIO.TX_HTML/TX_JAVASCRIPT/TX_CSS` plus extensions. |

## renderSFC extensions (`CORE_PATTERN`, by key convention)

| Key | Pattern type | Effect |
| --- | --- | --- |
| `{formKey}.__template.root.{replace\|append\|prepend}[.sfx]` | 12 | Applied to the whole template. |
| `{formKey}.__template.slot.{slotKey}.{replace\|append\|prepend\|before\|after}[.sfx]` | 12 | Applied to the first element with `slot-key="{slotKey}"`. |
| `{formKey}.__style*` | 14 | Appended after the base CSS. |
| `{formKey}.__script*` | 13 | `import ExtensionN from "/app/js/{key}"` + `mixins: [Extension1…]`. The script must be an ES module with `export default {…}` (a mixin). |
| `{formKey}.__strategy*` | any (Nashorn) | `require(key).onRenderTemplate(template)` returns the new template string. |

Order of template modifications: `root` first, `replace` before other actions,
then by suffix (`after` in reverse so the final order follows the suffix).
Imports go to `/* @vue-imports */` or before `export default`; mixins go to
`/* @vue-mixins */` or as the first property of the exported object.

## Renderer changes (2026-11-27, `vue.js.main.render`)

- Mixins: with no marker and an existing `mixins: [` in the component, the
  extensions are inserted at the start of that array (before, a second `mixins`
  key was added and silently overridden).
- `/* @vue-style-global */` in the component CSS emits `<style>`; otherwise
  `<style scoped>` (the platform does not store the kit's `styleScoped`).
- Extension keys are filtered after the `LIKE`: only the exact key or the key
  followed by `.` (`{key}.__script`, `{key}.__script.010`), so `_` wildcards and
  `__scripts-x` no longer match.

## Known pitfalls (verified)

1. **Kit SFC extractor** (`splitSfc`) uses a non-greedy regex per block: any
   other `<template` in the file — nested `<template #slot>`, `<template v-if>`, or
   text in a comment — makes the publish fail ("múltiplos blocos") or cuts the
   block. Same for `<script`/`<style`.
2. **Latin-1 storage:** pattern/form text is stored Latin-1; characters above
   U+00FF (`—`, `…`, `→`, combining marks) come back as `?` from `/app/js`,
   `/includes` and the renderer. Accented Portuguese letters are fine. Editing
   tools also turn `\uXXXX` escapes into the literal character, so build such
   characters with `String.fromCharCode` (e.g. the accent-stripping regex in
   `one-combo`).
3. **Jsoup always reparses the SFC template** (HTML parser, `preserveCase`), even
   with no extension: every `&&` comes out as `&amp;&amp;`. Keep `&&`, `<`, `>`
   out of template expressions (computed/methods instead).
4. **Fragments use Jsoup's XML parser**: they must be well-formed (`<input/>`,
   `<br/>`); an unclosed void tag swallows the following siblings.
5. **Kit watcher publishes on change only**: a newly created file in `forms/`,
   `forms-vue/` or `source/` is not published until it changes again. Use
   `POST /__platform/publish?path=…` on the kit server (any type: source, form,
   SFC) right after creating it.
6. **`/app/js` is not proxied by the kit server** (only `/api`, `/forms`,
   `/includes`, `/eai`, `/static`, `/web`). The platform accepts the same Basic
   auth on `/app/js` and `/includes`, so a local test proxy can forward them.
7. **`/app/js` is cached by the browser for 2 hours** (`Cache-Control: public,
   max-age=7200`, no ETag/Last-Modified): a module published now may not reach a
   browser that loaded it before (seen: stale `vue-aliases.mjs` → `one-icon` fetched
   as a relative URL → 500). `/app/js/{key}?_v=…` is accepted, so hosts import
   every `/app/js` module dynamically with the page's `_v`, and
   `OneUI.withVersion(aliases, v)` adds `?_v=` to `/app/js` alias URLs (gallery host
   is the model). A static `import … from '/app/js/…'` inside a module still hits the
   cache; that is why the host passes the fresh aliases to `createOptions` and `loadOneUI`.
   `createOptions().getFile` returns `type` from the URL pathname (2026-12-02):
   without it vue3-sfc-loader reads the extension as `.mjs?_v=…` and cannot load
   versioned `.mjs` modules (e.g. `vue-http` through the loader).
   A local test proxy must forward the request body and `Content-Type`; otherwise
   `/api/eai-services` receives empty parameters.
8. **Renderer has no cache:** each SFC costs one Nashorn call, `CORE_PATTERN` queries and a
   Jsoup parse. `one-ui.mjs` loads components in parallel.
9. **Standard `/forms/{key}`** blanks `{{ }}` (Handlebars) — that is why the
   trampoline exists.
10. The first example host (`omni.dashboard.main.forms.main`) uses unpinned CDNs
   and Tailwind; new hosts follow `vue.js.main.forms.one-gallery` (pinned:
   vue 3.5.46, vue-router 4.6.5, vue3-sfc-loader 0.9.5, axios 1.19.0).

## Hooks contract (`vue-hooks`)

- Registry is global (`window.__vueHooksRegistry`), shared by every loader.
- `add(name, key, handler, order=0)` replaces a previous handler with the same
  key; handlers run by ascending `order`.
- `run(name, ctx)` → handlers may return a new context; `ctx.stopPropagation()`
  stops the chain.
- `execute(names, ctx, action)`: `{name}.before` in the given order (any
  `ctx.preventDefault(reason)` aborts and returns `{executed:false, prevented:true}`),
  then `action`, then `.after` in reverse order; on throw, `.error` in reverse
  order; `ctx.handleError(result)` turns the error into a handled result,
  otherwise it is rethrown.
- `vue-http` calls `execute(['http', 'http.' + action], {action, config, response, error}, axiosCall)`
  and returns `execution.result` (the axios response), also when prevented.
- `vue-events` is per loaded module instance: `on(name, fn)`, `off`, `emit(name, payload)`.
