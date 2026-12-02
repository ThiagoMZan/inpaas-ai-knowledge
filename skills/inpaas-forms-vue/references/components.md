# OneCRM UI for Vue — catalog

Created 2026-11-27 in module `vue.js.main` (id 76) and tested on the platform
(gallery: `/api/vue/render/form/vue.js.main.forms.one-gallery`).

Visual source: `onecrm-theme.css` ("Identidade Visual", measured on onecrm-dev
2026-10-26), copied from `one-laboratorio/telas/` into form
`vue.js.main.forms.one-theme`, plus section 8 (classes for the Vue components:
popover, combo, dialog, toast, empty, checkbox, grid, counters, table states).
Deliberate deviation from onecrm-dev (2026-12-02): `--one-text-sm` (interface
text: buttons, fields, tabs, table, alerts) is 13px instead of 14px, and the
`.one-app`/`.one-body` base uses it (13px / 20px) instead of 16px. Titles,
indicators and control heights are unchanged.
Icons: `one-laboratorio/telas/icons.js` → form `vue.js.main.forms.one-icons`
(`window.OneIcons`; names such as `adicionar`, `editar`, `remover`, `buscar`,
`fechar`, `confirmar`, `mais_opcoes`, `seta_*`, `sucesso`, `aviso`, `erro`,
`informacao`, `canal_whatsapp`, `relatorio`).

All components: Options API, `v-model` = `modelValue`, `theme` ∈ primary | success
| danger | warning | info | accent | secondary | inverse. Form controls wrap
`one-field` and take `label`, `help`, `error`, `required`, `id`.

## Host

```html
<head>
  <!-- fonts Inter + Roboto Mono (Google Fonts) -->
  <link rel="stylesheet" href="/includes/vue.js.main.forms.one-theme/css/vue.js.main.forms.one-theme.css?_v=${_v}">
  <script src="https://cdn.jsdelivr.net/npm/axios@1.19.0/dist/axios.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/vue@3.5.46/dist/vue.global.prod.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/vue-router@4.6.5/dist/vue-router.global.prod.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/vue3-sfc-loader@0.9.5/dist/vue3-sfc-loader.js"></script>
  <script src="/includes/vue.js.main.forms.one-icons/js/vue.js.main.forms.one-icons.js?_v=${_v}"></script>
</head>
<body class="one-app"><div id="app" v-cloak><one-page title="…">…</one-page></div>
  <script src="/includes/{hostKey}/js/{hostKey}.js?_v=${_v}" type="module"></script></body>
```

```js
// /app/js is cached for 2h: import with the page's _v (never static imports in the host)
const v = new URL(import.meta.url).searchParams.get('_v') || String(Date.now());
const at = key => import('/app/js/' + key + '?_v=' + encodeURIComponent(v));
const [loaderModule, ui, aliasModule] = await Promise.all([
  at('vue.js.main.vue-sfc-loader-options.mjs'), at('vue.js.main.one-ui.mjs'), at('vue.js.main.vue-aliases.mjs')]);
const aliases = ui.withVersion(aliasModule.default, v);
const loaderOptions = loaderModule.createOptions(Vue, window.VueRouter, { moduleAliases: aliases });
const OneUI = await ui.loadOneUI(loaderOptions, { aliases }); // { only: ['one-button', …] } optional
Vue.createApp({ … }).use(OneUI).mount('#app');
// this.$toast('Salvo.', { theme: 'success', title, timeout }); await this.$confirm({ title, message, confirmText, theme: 'danger' })
```

## Components (all done)

| Component | Props (main) | Slots / events |
| --- | --- | --- |
| `one-icon` | `name`, `size`=16, `stroke`, `label` | — |
| `one-button` | `variant` solid\|outline\|subtle\|text\|icon, `size` md\|sm\|xs, `theme`, `icon`, `icon-right`, `loading`, `disabled`, `block`, `label` (aria for icon), `type` | default; `click` |
| `one-badge` | `theme`=secondary, `variant` status\|subtle\|soft, `dot`, `icon`, `label` | default |
| `one-tag` | `label` | default |
| `one-card` | `title`, `subtitle`, `hover`, `clickable` | `header`, `actions` (click does not bubble), default, `footer`; `click` |
| `one-page` | `title`, `description` | `actions`, `description`, `header` (below the title, e.g. tabs), default (body) |
| `one-field` | `label`, `help`, `error`, `required`, `maxlength`+`count`, `control-id` | default `{ id, invalid, describedby }` |
| `one-input` | `type` (search adds the icon and fills the toolbar), `placeholder`, `icon`, `size`, `maxlength`, `counter`, `min/max/step`, `readonly` | `change`, `blur`, `enter`; method `focus()` |
| `one-textarea` | `rows`, `maxlength` (shows counter), `placeholder` | `change`, `blur` |
| `one-select` | `options`, `label-key`, `value-key`, `placeholder`, `clearable`, `filter` (fixed width in toolbar), `size` | `change(raw)` |
| `one-combo` | `options` or `load(text)` (async), `multiple`, `searchable`, `clearable`, `filter`, `label-key`, `value-key`, `description-key`, `max-visible-tags`, `placeholder`, `search-placeholder`, `empty-text`, `debounce` | `change`, `open`, `close`; keyboard, accent-insensitive search |
| `one-switch` | `label`, `help`, `boxed` | `change` |
| `one-checkbox` | boolean `v-model`, or array `v-model` + `value`; `label`, `description` | default; `change` |
| `one-radio-group` | `options`, `variant` list\|cards, `inline`, keys | `change(raw)` |
| `one-date` | `min`, `max` (value `AAAA-MM-DD` or null) | `change` |
| `one-date-range` | `v-model` `{ start, end }`, `min`, `max` | `change` |
| `one-tabs` | `tabs` `[{ id, label, icon, count, countTheme, badge, disabled }]`, `flush` | `change(tab)`; arrow keys |
| `one-segmented` | `options`, `theme` | `change` |
| `one-toolbar` | `count` | default, `count` |
| `one-counter` | `value`, `label`, `theme`, `link-text`, `clickable`, `active` | `click`, `link`; group in `.one-counters` |
| `one-stat` | `label`, `value`, `hint`, `icon`, `theme` | default (hint) |
| `one-drawer` | `v-model:open`, `title`, `subtitle`, `size` lg\|md, `close-on-overlay` | `title`, `header`, default, `meta`, `footer`; `close` |
| `one-dialog` | `v-model:open`, `title`, `message`, `confirm-text`, `cancel-text`, `theme`, `size`, `loading` | default, `footer`; `confirm`, `cancel` |
| `one-toast` | `items` | `close(id)` — used by OneUI; call `$toast` instead |
| `one-menu` | `items` `[{ label, icon, theme, disabled, action }]` or `{ divider: true }`, `icon`, `label`, `align` end\|start | default (custom trigger); `select(item)` |
| `one-alert` | `theme`=info, `title`, `text`, `icon`, `dismissible` | default; `dismiss` |
| `one-empty` | `icon`, `title`, `description` | default, `actions` |
| `one-progress` | `value`, `max`, `theme`, `size` sm, `label` | — |
| `one-avatar` | `name` (initials), `theme`, `square`, `size` | — |
| `one-table` | `columns` `[{ key, label, sortable, align, width, class, format }]`, `rows`, `row-key`, `v-model:sort`, `local-sort`, `expandable`, `clickable`, `selected-key`, `loading`, `empty-text` | `cell-{key}` `{ row, value }`, `expanded` `{ row }`, `empty`, `footer`; `row-click(row)`, `expand` |
| `one-pagination` | `v-model` (page), `total`, `page-size`, `siblings` | `change` |

Layout helpers in the theme: `.one-grid` (auto-fill cards, `--one-grid-min`),
`.one-counters`, `.one-form`, `.one-overline`, `.one-section-title`.

## Survey screen (first consumer, project module)

The gallery's "Exemplo: pesquisas" tab is the reference: `one-page` + actions,
clickable `one-counter` per status, `one-toolbar` (search, channel `one-combo`,
sort `one-select`), `one-alert` for pending Meta review, `.one-grid` of cards
(`one-card` + `one-badge` + `one-menu` + `one-progress` + `one-avatar`), `one-empty`,
create/edit in `one-drawer`, confirmations with `$confirm`, feedback with `$toast`.
The survey card itself belongs to the project module, not to `vue.js.main`.

Status → badge theme: Rascunho `secondary`, Em análise `info`, Publicada
`success`, Rejeitada `danger`, Encerrada `secondary`.
