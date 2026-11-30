# Catálogo de Form Design (plataforma 2.7.67-dev)

Gerado de `scripts/catalog.js`, extraído de `FormFieldType`, `CoreProperties`, `HTMLRendererLocator` e dos enums de filtro. Não editar à mão: altere `catalog.js` e gere de novo.

## Tipos de field

Use sempre a **constante** em `type`. A descrição do Studio (ex.: `COMBOBOX-FK`) é desserializada como nula e falha ao salvar.

| type (constante) | Descrição Studio | Grupo | Renderer |
| --- | --- | --- | --- |
| `TEXT` | TEXT | INPUT | Input |
| `COMBOBOX` | COMBOBOX | INPUT | Select |
| `CHECKBOX` | CHECKBOX | INPUT | Checkbox |
| `TEXTAREA` | TEXTAREA | INPUT | TextArea |
| `OPTIONBOX` | OPTIONBOX | INPUT | Radio |
| `LABEL` | LABEL | ELEMENT | Label |
| `PASSWORD` | PASSWORD | INPUT | Input |
| `BUTTON` | BUTTON | ELEMENT | Button |
| `IMAGE` | IMAGE | ELEMENT | DefaultElement |
| `HIDDEN` | HIDDEN | INPUT | Hidden |
| `IFRAME` | IFRAME | ELEMENT | IFrame |
| `FILE` | FILE | INPUT | InputFileUpload |
| `COMBOBOX_FK` | COMBOBOX-FK | INPUT | Select |
| `DIV` | DIV | CONTAINER | DefaultElement |
| `TAB` | TAB | ELEMENT | TabWidget |
| `MULTISELECT` | MULTISELECT | INPUT | Select |
| `COMMENT` | COMMENT | INPUT | DefaultElement |
| `HR` | HR | ELEMENT | DefaultElement |
| `WIDGET` | WIDGET | CONTAINER | Widget |
| `DATATABLE` | DATATABLE | ELEMENT | Table |
| `DATATABLE_COLUMN` | DATATABLE-COLUMN | CONTAINER | TableColumn |
| `FORMFILTER` | FORMFILTER | ELEMENT | Select |
| `TAB_ITEM` | TAB-ITEM | CONTAINER | Tab |
| `CHART_PIE` | CHART-PIE | CHART | ChartPie |
| `CHART_COLUMN` | CHART-COLUMN | CHART | ChartColumn |
| `CHART_GAUGE` | CHART-GAUGE | CHART | ChartGauge |
| `HTMLEDITOR` | HTML-EDITOR | INPUT | HtmlEditor |
| `CHART_FUNNEL` | CHART-FUNNEL | CHART | Checkbox |
| `FILELIST` | FILE-LIST | INPUT | FileList |
| `A` | A | ELEMENT | A |
| `P` | P | ELEMENT | P |
| `SPAN` | SPAN | ELEMENT | Span |
| `SCRIPT` | SCRIPT | — | DefaultElement |
| `UL` | UL | ELEMENT | DefaultElement |
| `PRE` | PRE | ELEMENT | DefaultElement |
| `FORM_INCLUDE` | FORMINCLUDE | ELEMENT | FormInclude |

Grupo INPUT e CHART recebem o atributo HTML `name` = name do field. `WIDGET` sempre renderiza `role="app-widget"` e usa `title` como título (`.widget-title`), adicionando `widget-box` ao `class`.

## Propriedades core

Toda propriedade vira atributo HTML, salvo as marcadas "não" em HTML (usadas pelo renderer). Propriedades fora do catálogo também são renderizadas literalmente (use `data-*`). **Label**: o valor é uma chave traduzida. **Booleana**: só é renderizada quando o valor é `Y`, `S` ou `true`; use `Y`/`N`.

| Propriedade | Label | HTML | Booleana | Tipos |
| --- | --- | --- | --- | --- |
| `id` |  | sim |  | todos |
| `maxlength` |  | sim |  | TEXT, TEXTAREA |
| `minlength` |  | sim |  | TEXT, TEXTAREA, PASSWORD |
| `class` |  | sim |  | todos |
| `style` |  | sim |  | todos |
| `text` | sim | não |  | TEXTAREA, BUTTON, LABEL, DIV, DATATABLE_COLUMN, CHECKBOX, FILELIST, FILE, SPAN, A, P, SCRIPT |
| `placeholder` | sim | sim |  | TEXT, TEXTAREA, PASSWORD |
| `title` | sim | sim |  | todos |
| `help` | sim | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST, LABEL |
| `value` |  | sim |  | BUTTON |
| `required` |  | sim | sim | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `data-msg-required` |  | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `readonly` |  | sim | sim | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `disabled` |  | sim | sim | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `for` |  | sim |  | LABEL |
| `draggable` |  | sim | sim | DIV, LABEL |
| `src` |  | sim |  | IFRAME, IMAGE, SCRIPT |
| `multiple` |  | sim | sim | COMBOBOX, COMBOBOX_FK |
| `allowresize` |  | sim | sim | DATATABLE |
| `allowexport` |  | sim | sim | DATATABLE |
| `pageresults` |  | sim |  | DATATABLE |
| `showsummary` |  | sim | sim | DATATABLE |
| `allowhideshowcols` |  | sim | sim | DATATABLE |
| `autofocus` |  | sim | sim | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `tabindex` |  | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `accesskey` |  | sim |  | BUTTON |
| `query-key` |  | não |  | CHART_PIE, CHART_COLUMN, CHART_GAUGE, CHART_FUNNEL, TEXT, COMBOBOX_FK, DATATABLE |
| `select-edit` |  | não | sim | CHART_PIE, CHART_COLUMN, CHART_GAUGE, CHART_FUNNEL, TEXT, COMBOBOX_FK, DATATABLE |
| `options-edit-form` |  | sim |  | COMBOBOX_FK |
| `options-list-form` |  | sim |  | COMBOBOX_FK |
| `sortable` |  | sim | sim | DATATABLE_COLUMN |
| `widget-expand` |  | sim | sim | WIDGET |
| `widget-close` |  | sim | sim | WIDGET |
| `chart-detail` |  | não |  | CHART_PIE, CHART_COLUMN, CHART_GAUGE, CHART_FUNNEL |
| `chart-colorrange` |  | não |  | CHART_PIE, CHART_COLUMN, CHART_GAUGE, CHART_FUNNEL |
| `chart-trendpoints` |  | não |  | CHART_PIE, CHART_COLUMN, CHART_GAUGE, CHART_FUNNEL |
| `inline-editor` |  | sim | sim | HTMLEDITOR |
| `role` |  | sim |  | todos |
| `form-target` |  | sim |  | BUTTON, DIV |
| `form-toggle` |  | sim |  | BUTTON, DIV |
| `data-target` |  | sim |  | todos |
| `lazy-load` |  | não | sim | DATATABLE |
| `file-storage` |  | sim |  | FILE, FILELIST |
| `href` |  | sim |  | A |
| `target` |  | sim |  | A |
| `data-notification-target` |  | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `data-ng-app` |  | sim |  | DIV |
| `data-ng-controller` |  | sim |  | DIV |
| `data-ng-model` |  | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `data-ng-readonly` |  | sim |  | TEXT, COMBOBOX, CHECKBOX, TEXTAREA, OPTIONBOX, PASSWORD, HIDDEN, FILE, COMBOBOX_FK, MULTISELECT, COMMENT, HTMLEDITOR, FILELIST |
| `data-ng-disabled` |  | sim |  | BUTTON |
| `data-ng-bind` |  | sim |  | SPAN, P, LABEL, PRE, BUTTON |
| `data-ng-class` |  | sim |  | todos |
| `data-ng-repeat` |  | sim |  | DIV |
| `data-ng-include` |  | sim |  | DIV, UL |
| `data-ng-options` |  | sim |  | COMBOBOX |
| `data-ng-click` |  | sim |  | BUTTON |
| `data-ng-src` |  | sim |  | IMAGE, IFRAME |
| `type` |  | sim |  | SCRIPT |
| `data-editor-lang` |  | sim |  | PRE |
| `data-form-id` |  | sim |  | FORM_INCLUDE |
| `data-min-date` |  | sim |  | TEXT |
| `data-max-date` |  | sim |  | TEXT |
| `data-sortindex` |  | sim |  | DATATABLE_COLUMN |

## Field formats core

`fieldformat.currency`, `fieldformat.date`, `fieldformat.datetime`, `fieldformat.decimal`, `fieldformat.email`, `fieldformat.fulldatetime`, `fieldformat.integer`, `fieldformat.time`. Ambientes podem ter formatos adicionais (ex.: `fieldformat.number.cep`).

## Filtros fixos

- `logic`: AND, OR
- `condition`: EQUAL, GREATER_THAN, GREATER_OR_EQUAL_TO, LESS_THAN, LESS_OR_EQUAL_TO, STARTS_WITH, CONTAINS, ENDS_WITH, NOT_EQUAL_TO, IS_NULL, IS_NOT_NULL, FULLTEXT, NOT_CONTAINS, BETWEEN
- `orderBy`: ASC, DESC

## XML de field

Atributos: `name`, `type`, `visible`, `fixed`, `left`, `top`, `width`, `height`, `entity`, `entity-field`, `format`. Filhos: `<children>`, `<properties>`, `<dependency>`, `<hardcode>`, `<query>` e `<children><field>`. `<hardcode>` contém `<option value="" label=""/>`; `<dependency>` contém `<depends-on field-name=""/>`.
