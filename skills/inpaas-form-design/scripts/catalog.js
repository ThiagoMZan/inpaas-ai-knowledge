'use strict';

/*
 * Catálogo de Form Design extraído da plataforma 2.7.67-dev:
 * - FormFieldType (inpaas-model/.../forms/model/FormFieldType.java)
 * - CoreProperties (inpaas-model/.../forms/model/CoreProperties.java)
 * - HTMLRendererLocator (inpaas-core/.../forms/html/render/HTMLRendererLocator.java)
 * - Logic, Conditional, Order.OrderBy (filtros fixos)
 * - field formats core (fieldformat.*)
 * Ao atualizar a versão da plataforma, conferir estes arquivos.
 */

// constant: [id, descrição exibida no Studio, grupo, renderer]
const TYPES = {
  TEXT: [1, 'TEXT', 'INPUT', 'Input'],
  COMBOBOX: [2, 'COMBOBOX', 'INPUT', 'Select'],
  CHECKBOX: [3, 'CHECKBOX', 'INPUT', 'Checkbox'],
  TEXTAREA: [4, 'TEXTAREA', 'INPUT', 'TextArea'],
  OPTIONBOX: [5, 'OPTIONBOX', 'INPUT', 'Radio'],
  LABEL: [6, 'LABEL', 'ELEMENT', 'Label'],
  PASSWORD: [7, 'PASSWORD', 'INPUT', 'Input'],
  BUTTON: [8, 'BUTTON', 'ELEMENT', 'Button'],
  IMAGE: [9, 'IMAGE', 'ELEMENT', 'DefaultElement'],
  HIDDEN: [10, 'HIDDEN', 'INPUT', 'Hidden'],
  IFRAME: [15, 'IFRAME', 'ELEMENT', 'IFrame'],
  FILE: [16, 'FILE', 'INPUT', 'InputFileUpload'],
  COMBOBOX_FK: [17, 'COMBOBOX-FK', 'INPUT', 'Select'],
  DIV: [18, 'DIV', 'CONTAINER', 'DefaultElement'],
  TAB: [21, 'TAB', 'ELEMENT', 'TabWidget'],
  MULTISELECT: [22, 'MULTISELECT', 'INPUT', 'Select'],
  COMMENT: [23, 'COMMENT', 'INPUT', 'DefaultElement'],
  HR: [25, 'HR', 'ELEMENT', 'DefaultElement'],
  WIDGET: [28, 'WIDGET', 'CONTAINER', 'Widget'],
  DATATABLE: [29, 'DATATABLE', 'ELEMENT', 'Table'],
  DATATABLE_COLUMN: [30, 'DATATABLE-COLUMN', 'CONTAINER', 'TableColumn'],
  FORMFILTER: [32, 'FORMFILTER', 'ELEMENT', 'Select'],
  TAB_ITEM: [33, 'TAB-ITEM', 'CONTAINER', 'Tab'],
  CHART_PIE: [34, 'CHART-PIE', 'CHART', 'ChartPie'],
  CHART_COLUMN: [35, 'CHART-COLUMN', 'CHART', 'ChartColumn'],
  CHART_GAUGE: [36, 'CHART-GAUGE', 'CHART', 'ChartGauge'],
  HTMLEDITOR: [37, 'HTML-EDITOR', 'INPUT', 'HtmlEditor'],
  CHART_FUNNEL: [38, 'CHART-FUNNEL', 'CHART', 'Checkbox'],
  FILELIST: [39, 'FILE-LIST', 'INPUT', 'FileList'],
  A: [40, 'A', 'ELEMENT', 'A'],
  P: [41, 'P', 'ELEMENT', 'P'],
  SPAN: [42, 'SPAN', 'ELEMENT', 'Span'],
  SCRIPT: [43, 'SCRIPT', null, 'DefaultElement'],
  UL: [44, 'UL', 'ELEMENT', 'DefaultElement'],
  PRE: [45, 'PRE', 'ELEMENT', 'DefaultElement'],
  FORM_INCLUDE: [46, 'FORMINCLUDE', 'ELEMENT', 'FormInclude']
};

const ALL = Object.keys(TYPES);
const group = name => ALL.filter(type => TYPES[type][2] === name);
const INPUT = group('INPUT');
const CHART = group('CHART');

// name: [traduzida como label, renderizada como atributo HTML, valor booleano (Y/S/true), tipos]
const PROPERTIES = {
  'id': [false, true, false, ALL],
  'maxlength': [false, true, false, ['TEXT', 'TEXTAREA']],
  'minlength': [false, true, false, ['TEXT', 'TEXTAREA', 'PASSWORD']],
  'class': [false, true, false, ALL],
  'style': [false, true, false, ALL],
  'text': [true, false, false, ['TEXTAREA', 'BUTTON', 'LABEL', 'DIV', 'DATATABLE_COLUMN', 'CHECKBOX', 'FILELIST', 'FILE', 'SPAN', 'A', 'P', 'SCRIPT']],
  'placeholder': [true, true, false, ['TEXT', 'TEXTAREA', 'PASSWORD']],
  'title': [true, true, false, ALL],
  'help': [true, true, false, INPUT.concat(['LABEL'])],
  'value': [false, true, false, ['BUTTON']],
  'required': [false, true, true, INPUT],
  'data-msg-required': [false, true, false, INPUT],
  'readonly': [false, true, true, INPUT],
  'disabled': [false, true, true, INPUT],
  'for': [false, true, false, ['LABEL']],
  'draggable': [false, true, true, ['DIV', 'LABEL']],
  'src': [false, true, false, ['IFRAME', 'IMAGE', 'SCRIPT']],
  'multiple': [false, true, true, ['COMBOBOX', 'COMBOBOX_FK']],
  'allowresize': [false, true, true, ['DATATABLE']],
  'allowexport': [false, true, true, ['DATATABLE']],
  'pageresults': [false, true, false, ['DATATABLE']],
  'showsummary': [false, true, true, ['DATATABLE']],
  'allowhideshowcols': [false, true, true, ['DATATABLE']],
  'autofocus': [false, true, true, INPUT],
  'tabindex': [false, true, false, INPUT],
  'accesskey': [false, true, false, ['BUTTON']],
  'query-key': [false, false, false, CHART.concat(['TEXT', 'COMBOBOX_FK', 'DATATABLE'])],
  'select-edit': [false, false, true, CHART.concat(['TEXT', 'COMBOBOX_FK', 'DATATABLE'])],
  'options-edit-form': [false, true, false, ['COMBOBOX_FK']],
  'options-list-form': [false, true, false, ['COMBOBOX_FK']],
  'sortable': [false, true, true, ['DATATABLE_COLUMN']],
  'widget-expand': [false, true, true, ['WIDGET']],
  'widget-close': [false, true, true, ['WIDGET']],
  'chart-detail': [false, false, false, CHART],
  'chart-colorrange': [false, false, false, CHART],
  'chart-trendpoints': [false, false, false, CHART],
  'inline-editor': [false, true, true, ['HTMLEDITOR']],
  'role': [false, true, false, ALL],
  'form-target': [false, true, false, ['BUTTON', 'DIV']],
  'form-toggle': [false, true, false, ['BUTTON', 'DIV']],
  'data-target': [false, true, false, ALL],
  'lazy-load': [false, false, true, ['DATATABLE']],
  'file-storage': [false, true, false, ['FILE', 'FILELIST']],
  'href': [false, true, false, ['A']],
  'target': [false, true, false, ['A']],
  'data-notification-target': [false, true, false, INPUT],
  'data-ng-app': [false, true, false, ['DIV']],
  'data-ng-controller': [false, true, false, ['DIV']],
  'data-ng-model': [false, true, false, INPUT],
  'data-ng-readonly': [false, true, false, INPUT],
  'data-ng-disabled': [false, true, false, ['BUTTON']],
  'data-ng-bind': [false, true, false, ['SPAN', 'P', 'LABEL', 'PRE', 'BUTTON']],
  'data-ng-class': [false, true, false, ALL],
  'data-ng-repeat': [false, true, false, ['DIV']],
  'data-ng-include': [false, true, false, ['DIV', 'UL']],
  'data-ng-options': [false, true, false, ['COMBOBOX']],
  'data-ng-click': [false, true, false, ['BUTTON']],
  'data-ng-src': [false, true, false, ['IMAGE', 'IFRAME']],
  'type': [false, true, false, ['SCRIPT']],
  'data-editor-lang': [false, true, false, ['PRE']],
  'data-form-id': [false, true, false, ['FORM_INCLUDE']],
  'data-min-date': [false, true, false, ['TEXT']],
  'data-max-date': [false, true, false, ['TEXT']],
  'data-sortindex': [false, true, false, ['DATATABLE_COLUMN']]
};

const BOOLEAN_TRUE = ['Y', 'S', 'true'];
const FILTER_LOGIC = ['AND', 'OR'];
const FILTER_CONDITIONS = ['EQUAL', 'GREATER_THAN', 'GREATER_OR_EQUAL_TO', 'LESS_THAN', 'LESS_OR_EQUAL_TO', 'STARTS_WITH', 'CONTAINS', 'ENDS_WITH', 'NOT_EQUAL_TO', 'IS_NULL', 'IS_NOT_NULL', 'FULLTEXT', 'NOT_CONTAINS', 'BETWEEN'];
const ORDER_BY = ['ASC', 'DESC'];
const FIELD_FORMATS = ['fieldformat.currency', 'fieldformat.date', 'fieldformat.datetime', 'fieldformat.decimal', 'fieldformat.email', 'fieldformat.fulldatetime', 'fieldformat.integer', 'fieldformat.time'];

// Atributos e filhos aceitos pelo JAXB de FormField.
const FIELD_ATTRIBUTES = ['name', 'type', 'visible', 'fixed', 'left', 'top', 'width', 'height', 'entity', 'entity-field', 'format'];
const FIELD_CHILDREN = ['children', 'properties', 'dependency', 'hardcode', 'query'];

module.exports = {
  TYPES, PROPERTIES, BOOLEAN_TRUE, FILTER_LOGIC, FILTER_CONDITIONS, ORDER_BY, FIELD_FORMATS,
  FIELD_ATTRIBUTES, FIELD_CHILDREN
};
