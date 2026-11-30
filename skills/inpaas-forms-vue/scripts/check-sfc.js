#!/usr/bin/env node
/*
 * Valida SFCs (forms-vue/{key}/*.vue) e fontes de host antes de publicar no inPaaS.
 *
 *   node check-sfc.js [pasta forms-vue] [arquivos extras...]
 *
 * Regras (ver references/architecture.md):
 *   - um único <template> e um único </template> no arquivo inteiro, inclusive em
 *     comentários: o extrator do kit usa regex não gulosa e falha ou corta o bloco;
 *   - um <script>, no máximo um <style>;
 *   - marcadores /* @vue-imports *\/ e /* @vue-mixins *\/ no script;
 *   - nada de &&, < ou > em interpolações e diretivas do template (o Jsoup do
 *     renderizador escapa; use computed/métodos);
 *   - nenhum componente auto-fechado (<one-x />): o template passa pelo parser HTML;
 *   - script válido;
 *   - somente caracteres Latin-1 (até U+00FF): a plataforma grava em Latin-1 e troca
 *     o resto por "?". Use &hellip; no template e String.fromCharCode no JS (as
 *     ferramentas de edição convertem escapes \u no caractere literal).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[2] || 'forms-vue';
const extras = process.argv.slice(3);
let problems = 0;

function nonLatin1(text) {
  for (const ch of text) {
    if (ch.codePointAt(0) > 0xff) {
      return ch;
    }
  }

  return null;
}

function report(name, issues) {
  if (issues.length) {
    problems += issues.length;
    console.log('x', name);
    issues.forEach(function (issue) { console.log('   -', issue); });
  } else {
    console.log('ok', name);
  }
}

function checkSfc(file) {
  const sfc = fs.readFileSync(file, 'utf8');
  const issues = [];
  const count = function (re) { return (sfc.match(re) || []).length; };

  if (count(/<template\b/gi) !== 1 || count(/<\/template\s*>/gi) !== 1) {
    issues.push('mais de um <template> no arquivo (inclusive em comentários ou slots nomeados)');
  }

  if (count(/<script\b/gi) !== 1) issues.push('quantidade de <script> diferente de 1');
  if (count(/<style\b/gi) > 1) issues.push('mais de um <style>');

  const template = (sfc.match(/<template>([\s\S]*?)<\/template>/i) || [])[1] || '';
  const script = (sfc.match(/<script>([\s\S]*?)<\/script>/i) || [])[1] || '';

  if (script.indexOf('/* @vue-imports */') < 0) issues.push('sem marcador /* @vue-imports */');
  if (script.indexOf('/* @vue-mixins */') < 0) issues.push('sem marcador /* @vue-mixins */');

  for (const m of template.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    if (/&&|<|>/.test(m[1])) issues.push('operador &&, < ou > em interpolação: ' + m[0].trim());
  }

  for (const m of template.matchAll(/\s[:@#][\w.:-]*="([^"]*)"|\sv-[\w.:-]+="([^"]*)"/g)) {
    const value = (m[1] || m[2] || '').replace(/=>/g, '');

    if (/&&|<|>/.test(value)) issues.push('operador &&, < ou > em diretiva: ' + m[0].trim().slice(0, 80));
  }

  for (const m of template.matchAll(/<([a-z][\w-]*-[\w-]*|teleport|slot)\b[^>]*\/>/gi)) {
    issues.push('componente auto-fechado: <' + m[1] + ' />');
  }

  try {
    new vm.Script(script.replace(/export\s+default/, 'var __component =').replace(/^\s*import .*$/gm, ''));
  } catch (error) {
    issues.push('script inválido: ' + error.message);
  }

  const bad = nonLatin1(sfc);
  if (bad) issues.push('caractere fora do Latin-1: ' + JSON.stringify(bad) + ' (U+' + bad.codePointAt(0).toString(16) + ')');

  report(path.relative(process.cwd(), file), issues);
}

if (fs.existsSync(root)) {
  fs.readdirSync(root).filter(function (dir) { return /\.vue$/.test(dir); }).forEach(function (dir) {
    fs.readdirSync(path.join(root, dir)).filter(function (f) { return f.endsWith('.vue'); }).forEach(function (f) {
      checkSfc(path.join(root, dir, f));
    });
  });
}

extras.forEach(function (file) {
  const bad = nonLatin1(fs.readFileSync(file, 'utf8'));
  report(file, bad ? ['caractere fora do Latin-1: ' + JSON.stringify(bad)] : []);
});

console.log(problems ? problems + ' problema(s).' : 'Tudo certo.');
process.exitCode = problems ? 1 : 0;
