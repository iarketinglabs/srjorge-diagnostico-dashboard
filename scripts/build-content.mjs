#!/usr/bin/env node
/**
 * Lê a árvore de documentos do diagnóstico e o arquivo de configuração do
 * painel (roadmap, pagamentos e status) e gera um único content.json, que
 * encrypt-content.mjs cifra. Roadmap e status não ficam no código: vêm do
 * arquivo --config, que deve ficar fora deste repositório.
 *
 * Usage: node scripts/build-content.mjs --src "<executions/src/diagnostico>" --config "<config.json>" [--out src/content/content.json]
 */
import fs from "node:fs";
import path from "node:path";

const STATUSES = ["done", "in-progress", "pending"];

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { src: null, config: null, out: "src/content/content.json" };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--src") out.src = args[++i];
    if (args[i] === "--config") out.config = args[++i];
    if (args[i] === "--out") out.out = args[++i];
  }
  if (!out.src || !out.config) {
    console.error("Usage: node scripts/build-content.mjs --src <diagnostico dir> --config <config.json> [--out <file>]");
    process.exit(1);
  }
  return out;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function slugify(p) {
  return p.replace(/\\/g, "/");
}

function extractTitle(body, fallback) {
  const m = body.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

function extractStatus(body) {
  // Looks for a top-of-file "**Status:** ..." line, or inline factual/hipótese/pendente tags.
  const m = body.match(/\*\*Status:\*\*\s*(.+)/);
  if (m) return m[1].trim();
  return null;
}

function countTags(body) {
  const factual = (body.match(/\bfactual\b/gi) || []).length;
  const hipotese = (body.match(/\bhip[oó]tese\b/gi) || []).length;
  const pendente = (body.match(/\bpendente\b/gi) || []).length;
  return { factual, hipotese, pendente };
}

function loadConfig(configPath) {
  const abs = path.resolve(configPath);
  if (!fs.existsSync(abs)) fail(`Config not found: ${abs}`);
  const config = JSON.parse(fs.readFileSync(abs, "utf-8"));
  if (!Array.isArray(config.roadmap) || config.roadmap.length === 0) {
    fail(`${abs}: "roadmap" precisa ser uma lista não vazia.`);
  }
  if (!config.statusSnapshot || typeof config.statusSnapshot !== "object") {
    fail(`${abs}: "statusSnapshot" é obrigatório.`);
  }
  const checkStatus = (value, where) => {
    if (!STATUSES.includes(value)) fail(`${where}: status "${value}" inválido (use done, in-progress ou pending).`);
  };
  for (const stage of config.roadmap) {
    checkStatus(stage.estadoAtual, `roadmap ${stage.id}`);
    for (const item of stage.detalhes ?? []) checkStatus(item.status, `roadmap ${stage.id}`);
  }
  const stageIds = new Set(config.roadmap.map((s) => s.id));
  for (const payment of config.pagamentos ?? []) {
    checkStatus(payment.status, "pagamentos");
    if (!stageIds.has(payment.etapa)) fail(`pagamentos: etapa "${payment.etapa}" não existe no roadmap.`);
  }
  return {
    roadmap: config.roadmap,
    statusSnapshot: config.statusSnapshot,
    pagamentos: config.pagamentos ?? [],
  };
}

// Auxiliary docs kept out of the dashboard UI, by file name.
const HIDDEN_DOC = /^(readme|lacunas?|roteiros?-coletas?|perguntas-pendentes?)([-_.].*)?.md$|^formulario-(perguntas-lideranca|autoavaliacao-maturidade-ia).md$|^apresentacao-executiva-(alinhamento|final).md$/i;

// Documents of internal use stay out of the dashboard. The mark has to appear
// in the first lines of the file: "Visibilidade: interna" or "Não enviar à cliente".
const INTERNAL_MARK = /visibilidade:?\*{0,2}:?\s*interna|n[ãa]o enviar [àa] cliente/i;

function isPublishedDoc(abs, name) {
  if (!name.endsWith(".md") || HIDDEN_DOC.test(name)) return false;
  const head = fs.readFileSync(abs, "utf-8").split(/\r?\n/).slice(0, 12).join("\n");
  return !INTERNAL_MARK.test(head);
}

function walk(dir, relBase) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const node = { name: path.basename(dir), path: slugify(relBase), type: "folder", children: [] };
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = path.join(relBase, entry.name);
    if (entry.isDirectory()) {
      const child = walk(abs, rel);
      node.children.push(child);
    } else if (entry.isFile() && isPublishedDoc(abs, entry.name)) {
      node.children.push({ name: entry.name, path: slugify(rel), type: "file" });
    }
  }
  return node;
}

function collectFiles(dir, relBase, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = path.join(relBase, entry.name);
    if (entry.isDirectory()) {
      collectFiles(abs, rel, out);
    } else if (entry.isFile() && isPublishedDoc(abs, entry.name)) {
      const body = fs.readFileSync(abs, "utf-8");
      const title = extractTitle(body, entry.name.replace(/\.md$/, ""));
      const status = extractStatus(body);
      const tags = countTags(body);
      out.push({ path: slugify(rel), name: entry.name, title, status, tags, body });
    }
  }
}

const { src, config: configPath, out } = parseArgs();
const clientConfig = loadConfig(configPath);

const srcAbs = path.resolve(src);
if (!fs.existsSync(srcAbs)) fail(`Source dir not found: ${srcAbs}`);

const tree = walk(srcAbs, "");
const files = [];
collectFiles(srcAbs, "", files);

const content = {
  generatedAt: new Date().toISOString(),
  roadmap: clientConfig.roadmap,
  statusSnapshot: clientConfig.statusSnapshot,
  pagamentos: clientConfig.pagamentos,
  docs: { tree, files },
};

const outAbs = path.resolve(out);
fs.mkdirSync(path.dirname(outAbs), { recursive: true });
fs.writeFileSync(outAbs, JSON.stringify(content, null, 2), "utf-8");
console.log(`Wrote ${files.length} docs to ${outAbs}`);
