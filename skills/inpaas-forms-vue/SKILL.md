---
name: inpaas-forms-vue
description: Build and maintain Vue 3 screens and reusable components on inPaaS with the OneCRM look — SFC forms (`*.vue` keys) rendered by the `vue.js.main` module (`/api/vue/render/sfc|form/{key}`), host pages opened from the platform menu through a trampoline form, the OneCRM UI library (`one-*` components, `one-theme`, `one-icons`, `one-ui.mjs` with toast/confirm), module aliases, the `vue-hooks`/`vue-http`/`vue-events` modules and backend extensions (`__template`, `__style`, `__script`, `__strategy`). Use whenever a request creates or changes a Vue form, component or screen, a Vue host page, the alias map, a hook/HTTP/event integration, or an extension of an existing Vue form, or asks how a Vue screen is loaded or rendered. Not for traditional XML-designed forms (inpaas-form-design) or product form strategies (inpaas-form-strategy).
---

# inPaaS Forms Vue (OneCRM UI)

Vue screens are platform forms whose fragments hold Vue code, served by the
`vue.js.main` module instead of the standard form renderer (whose Handlebars
erases `{{ }}`). Screens run inside the platform (menu → trampoline → host): they
draw only the content area, never a sidebar or top bar.

- Pipeline, contracts, encoding and verified pitfalls: `references/architecture.md`.
- Library catalog (props, slots, events) and host template: `references/components.md`.
- Validator: `scripts/check-sfc.js` — run it before every publish.

## Where things live

| Piece | Key | Notes |
| --- | --- | --- |
| Generic, reusable components | module `vue.js.main` (id 76): forms `vue.js.main.forms.one-{name}.vue` | Registered in `vue.js.main.vue-aliases.mjs`. |
| Theme / icons | forms `vue.js.main.forms.one-theme` (CSS) and `vue.js.main.forms.one-icons` (JS) | `onecrm-theme.css` + section 8 (Vue extensions); `window.OneIcons`. |
| Installer | source `vue.js.main.one-ui.mjs` (type 13, `/app/js/…`) | `loadOneUI(loaderOptions)` loads every `one-*` alias in parallel; `$toast`, `$confirm`, `window.OneUI`. |
| Reference host | form `vue.js.main.forms.one-gallery` | Model for new hosts (pinned CDNs, no Tailwind) and live catalog: `/api/vue/render/form/vue.js.main.forms.one-gallery`. |
| Screen-specific code | the project's own module | Host form, trampoline, project components (e.g. a survey card). |

## Rules

1. **Screen = trampoline + host + components.** The menu points to a traditional
   form whose HTML only does `window.location.replace('/api/vue/render/form/{hostKey}')`.
2. **Host HTML:** `${…}` is Handlebars (only `${_v}` for cache busting) and `{{ }}`
   is Vue — never write `${` elsewhere. The root template is in-DOM: kebab-case
   tags, explicit closing tags, attributes in kebab-case (`:max-visible-tags`),
   no components directly inside `<table>/<tr>/<select>`. `<template #slot>` is fine here.
3. **SFC files (kit extractor + Jsoup):**
   - exactly one `<template>` and one `</template>` in the whole file — not even in
     comments. Consequence: no nested `<template>` (no named slots, no
     `<template v-if/v-for>`). Use `v-slot="x"` on the component tag for the
     default slot, wrapper elements, or computed lists;
   - no `&&`, `<`, `>` in template expressions — move them to computed/methods;
   - no self-closing components (`<one-icon></one-icon>`, not `<one-icon />`);
   - `/* @vue-imports */` before `export default` and `/* @vue-mixins */` as the first
     line inside it; Options API only (no `script setup`), one optional `<style>`.
4. **Latin-1 only** in every source and form (the platform stores Latin-1 and turns
   other characters into `?`): no `…`, `—`, `→`, emoji. Use `&hellip;`/`&mdash;` in
   templates and `String.fromCharCode(0x2014)` in JS — editing tools convert `—`
   escapes into the literal character.
5. **Styles:** shared look comes from `.one-*` classes in `one-theme`; add reusable
   CSS there (section 8), not in components. A component's `<style>` is emitted
   `scoped`; put `/* @vue-style-global */` in it to get a global style. Light mode only.
   No Tailwind/Flowbite in OneCRM screens. Pin exact CDN versions in hosts.
6. **Component API:** `v-model` = `modelValue`/`update:modelValue`; declare
   `props` with types and `emits`; variants through `variant`/`size`/`theme` props
   mapped to theme classes; options accept objects (`label-key`/`value-key`) or
   plain values; form controls take `label`, `help`, `error`, `required` via `one-field`.
7. **Data access through `vue-http`** with an action name
   (`http.action('survey.list').get(url)`) so hooks `http.survey.list.before|after|error`
   apply. `one-combo` takes an async `load(text)` function for this. Never `confirm()`/
   `alert()`: use `this.$confirm({...})` and `this.$toast(text, { theme })`.
8. **Extension points:** stable `slot-key="…"` on regions others may extend.
9. **Publishing:** create the record first (forms: `POST /api/studio/modules/{id}/forms`
   `{key,name,module,type:'v1'}`; sources: `POST /api/studio/sources` `{type,key,name,module}`,
   frontend ES module = type 13), in the active module, only when asked. The kit
   watcher publishes on *change*, not on *create*: after writing a new file call
   `POST /__platform/publish?path={relative path}` on the kit server. Never overwrite
   local files with a fresh download.

## Workflow

1. Read `vue-aliases.mjs` and `references/components.md` — reuse before creating.
2. New generic component: create form `vue.js.main.forms.one-{name}.vue`, write
   `forms-vue/{key}/One{Name}.vue`, run `scripts/check-sfc.js`, publish, add the
   alias, document it in `components.md` and in the gallery.
3. New screen: copy the gallery host (HTML/CSS/JS), keep its `<head>`, replace the
   body content, create the trampoline form and the menu entry. Screen-specific
   SFCs get aliases added in the host (`aliases['survey-builder'] = '/api/vue/render/sfc/…'`)
   before `createOptions`, not in the shared `vue-aliases.mjs`; load them with
   `loader.loadModule(loaderOptions.pathResolve({ refPath: location.href, relPath: name }), loaderOptions)`
   and register with `app.component`. The host can load `vue-http` the same way.
   Menu entry (same as `?m=dashboard`): `POST /api/studio/modules/{id}/menu` with
   `{ id: null, key, module, parent: null, label, name: label, icon, type: 'S', sequence,
   formType: 'L', form: null, link: '/forms/{trampolineKey}', policyId: null }` —
   `name` is required; the page opens at `/?m={key}`.
4. Verify: `GET /api/vue/render/sfc/{key}` returns the SFC; open the host and check
   the console. `/app/js` is not proxied by the kit server — test through the
   platform URL or a local proxy that adds the same Basic auth.
