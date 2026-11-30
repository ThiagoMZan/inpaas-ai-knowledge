/*
 * CasoLegadoFichaBusinessDelegate
 * omni.garden.main.pattern.forms.cst_person_casolegado.ficha
 *
 * Ficha de Atendimento - Legado (RQ02, item 5): consulta somente leitura do caso legado
 * e de suas manifestações, apresentada pelo HTML Mustache do form
 * omni.garden.main.forms.cst_person_casolegado.ficha.
 * Aberta por /forms/{form}/{ID_CST_PERSON_CASOLEGADO}?viewmode.
 */
(function () {

  var DynaFormBusinessDelegate = Java.extend(Java.type('br.com.inpaas.forms.businessdelegate.DynaFormBusinessDelegate'));
  var ArrayList = Java.type('java.util.ArrayList');
  var TO = Java.type('br.com.inpaas.fw.model.TO');
  var l10n = require('inpaas.core.l10n');
  var daoFactory = require('inpaas.core.entity.dao');

  function recordId(data) {
    var id = data.get('id_cst_person_casolegado');
    if (id === null || id === undefined || id === '') id = data.get('ID_CST_PERSON_CASOLEGADO');
    return id === null || id === undefined || id === '' ? null : id;
  }

  function dateTime(value) {
    return value ? l10n.getFormatter('fieldformat.fulldatetime').format(value) : '';
  }

  // Textos legados podem trazer <br>: normalizar para quebra de linha e renderizar escapado.
  function text(value) {
    return value ? String(value).replace(/<br\s*\/?\s*>/gi, '\n') : '';
  }

  function loadCase(id) {
    var record = daoFactory.getDao('CST_PERSON_CASOLEGADO')
      .filter('id_cst_person_casolegado').equalsTo(id)
      .findFirst();
    if (!record) return null;

    var person = daoFactory.getDao('CRM_PERSON')
      .filter('id_person').equalsTo(record.id_person)
      .findFirst();

    var view = new TO();
    view.put('id', record.id_cst_person_casolegado);
    view.put('code', record.ds_integrationcode);
    view.put('opening', dateTime(record.dt_opening));
    view.put('description', text(record.ds_description));
    view.put('status', record.ds_status);
    view.put('person', person ? person.ds_person : '');
    view.put('cpf', person ? person.ds_docnumber2 : '');
    return view;
  }

  // Manifestações em ordem cronológica (desempate pelo código).
  function loadManifestations(id) {
    var rows = daoFactory.getDao('CST_PERSON_CASOLEGADO_MANIFESTACAO')
      .filter('id_cst_person_casolegado').equalsTo(id)
      .sort({ 'DT_MANIFESTATION': 'ASC', 'ID_CST_PERSON_CASOLEGADO_MANIFESTACAO': 'ASC' })
      .find();

    var list = new ArrayList();
    for (var i = 0; i < rows.size(); i++) {
      var row = rows.get(i);
      var item = new TO();
      item.put('moment', dateTime(row.dt_manifestation));
      item.put('user', row.ds_user);
      item.put('status', row.ds_status);
      item.put('text', text(row.tx_manifestation));
      list.add(item);
    }
    return list;
  }

  var instance = new DynaFormBusinessDelegate(scriptContext, form) {

    beforeRender: function (renderContext, data) {
      if (renderContext.getFormField() || !data) return data;

      var id = recordId(data);
      var legacyCase = id ? loadCase(id) : null;
      var manifestations = legacyCase ? loadManifestations(id) : new ArrayList();

      data.put('found', legacyCase !== null);
      data.put('legacycase', legacyCase || new TO());
      data.put('manifestations', manifestations);
      data.put('hasManifestations', manifestations.size() > 0);
      return data;
    }

  };

  return instance;

})();
