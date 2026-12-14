import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const buildScript = path.join(scriptDir, "build-content.mjs");

function flattenTree(node) {
  return [node.path, ...(node.children ?? []).flatMap(flattenTree)];
}

function writeConfig(dir) {
  const configFile = path.join(dir, "config.json");
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      roadmap: [
        {
          id: "etapa-1",
          numero: 1,
          nome: "Teste",
          semanas: "10/12 a 31/12",
          estadoAtual: "in-progress",
          resumo: "Resumo de teste.",
          entregavel: "Entregável de teste",
          detalhes: [{ status: "pending", text: "18/12 · Item de teste" }],
        },
      ],
      statusSnapshot: {
        atualizadoEm: "2026-12-14",
        faseGateAtual: "Teste",
        resumo: "Resumo",
        proximosPassos: [],
        bloqueios: [],
      },
      pagamentos: [{ etapa: "etapa-1", status: "done", parcela: "1ª parcela", valor: "€ 1.160", nota: "Paga" }],
    }),
    "utf8",
  );
  return configFile;
}

test("keeps validation-ineligible documents available to the knowledge graph", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "srjorge-dashboard-content-"));
  const sourceDir = path.join(tempDir, "diagnostico");
  const outputFile = path.join(tempDir, "content.json");

  try {
    fs.mkdirSync(path.join(sourceDir, "AIOS", "nested"), { recursive: true });
    fs.mkdirSync(path.join(sourceDir, "Operacoes"), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, "indice-entregaveis.md"), "# Indice", "utf8");
    fs.writeFileSync(path.join(sourceDir, "Operacoes", "matriz-evidencias.md"), "# Matriz", "utf8");
    fs.writeFileSync(path.join(sourceDir, "registro-atualizacoes.md"), "# Registro", "utf8");
    fs.writeFileSync(path.join(sourceDir, "AIOS", "roadmap.md"), "# Roadmap", "utf8");
    fs.writeFileSync(path.join(sourceDir, "AIOS", "nested", "detalhe.md"), "# Detalhe", "utf8");
    fs.writeFileSync(path.join(sourceDir, "Operacoes", "processo.md"), "# Processo", "utf8");

    const result = spawnSync(
      process.execPath,
      [buildScript, "--src", sourceDir, "--config", writeConfig(tempDir), "--out", outputFile],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr);
    const content = JSON.parse(fs.readFileSync(outputFile, "utf8"));
    const filePaths = content.docs.files.map((file) => file.path);
    const treePaths = flattenTree(content.docs.tree);

    assert.deepEqual(filePaths, [
      "AIOS/nested/detalhe.md",
      "AIOS/roadmap.md",
      "indice-entregaveis.md",
      "Operacoes/matriz-evidencias.md",
      "Operacoes/processo.md",
      "registro-atualizacoes.md",
    ]);
    assert.equal(treePaths.some((entry) => entry === "AIOS"), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("hides the executive presentation source and its HTML companions from the dashboard", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "srjorge-dashboard-content-"));
  const sourceDir = path.join(tempDir, "diagnostico");
  const outputFile = path.join(tempDir, "content.json");

  try {
    fs.mkdirSync(path.join(sourceDir, "Entregaveis", "ApresentacaoExecutiva", "html"), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, "Entregaveis", "ApresentacaoExecutiva", "apresentacao-executiva-final.md"), "# Apresentação", "utf8");
    fs.writeFileSync(path.join(sourceDir, "Entregaveis", "ApresentacaoExecutiva", "html", "apresentacao-executiva.html"), "<html></html>", "utf8");
    fs.writeFileSync(path.join(sourceDir, "Entregaveis", "ApresentacaoExecutiva", "README.md"), "# Leia-me", "utf8");
    fs.writeFileSync(path.join(sourceDir, "Entregaveis", "outro-entregavel.md"), "# Outro", "utf8");

    const result = spawnSync(
      process.execPath,
      [buildScript, "--src", sourceDir, "--config", writeConfig(tempDir), "--out", outputFile],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr);
    const content = JSON.parse(fs.readFileSync(outputFile, "utf8"));
    const filePaths = content.docs.files.map((file) => file.path);
    const treePaths = flattenTree(content.docs.tree);

    assert.deepEqual(filePaths, ["Entregaveis/outro-entregavel.md"]);
    assert.equal(treePaths.some((entry) => entry.endsWith("apresentacao-executiva-final.md")), false);
    assert.equal(treePaths.some((entry) => entry.endsWith(".html")), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("hides documents marked as internal in their first lines and carries roadmap and payments from the config", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "srjorge-dashboard-content-"));
  const sourceDir = path.join(tempDir, "diagnostico");
  const outputFile = path.join(tempDir, "content.json");

  try {
    fs.mkdirSync(path.join(sourceDir, "Operacoes"), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, "Operacoes", "publico.md"), "# Público", "utf8");
    fs.writeFileSync(
      path.join(sourceDir, "Operacoes", "interno-visibilidade.md"),
      "# Interno\n\n**Visibilidade:** interna. Oculto.",
      "utf8",
    );
    fs.writeFileSync(
      path.join(sourceDir, "Operacoes", "interno-nao-enviar.md"),
      "# Interno 2\n\n**Uso:** interno. Não enviar à cliente.",
      "utf8",
    );
    // A marca depois da 12ª linha não oculta o documento.
    fs.writeFileSync(
      path.join(sourceDir, "Operacoes", "marca-tardia.md"),
      `# Tardio\n${"\n".repeat(14)}Visibilidade: interna`,
      "utf8",
    );

    const configFile = writeConfig(tempDir);
    const result = spawnSync(
      process.execPath,
      [buildScript, "--src", sourceDir, "--config", configFile, "--out", outputFile],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr);
    const content = JSON.parse(fs.readFileSync(outputFile, "utf8"));
    const filePaths = content.docs.files.map((file) => file.path).sort();
    const config = JSON.parse(fs.readFileSync(configFile, "utf8"));

    assert.deepEqual(filePaths, ["Operacoes/marca-tardia.md", "Operacoes/publico.md"]);
    assert.deepEqual(content.roadmap, config.roadmap);
    assert.deepEqual(content.pagamentos, config.pagamentos);
    assert.equal(content.statusSnapshot.faseGateAtual, "Teste");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("rejects a config with an invalid status", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "srjorge-dashboard-content-"));
  const sourceDir = path.join(tempDir, "diagnostico");
  const configFile = path.join(tempDir, "config.json");
  const outputFile = path.join(tempDir, "content.json");

  try {
    fs.mkdirSync(sourceDir, { recursive: true });
    const config = JSON.parse(fs.readFileSync(writeConfig(tempDir), "utf8"));
    config.pagamentos = [{ status: "feito", parcela: "x", valor: "y", nota: "z" }];
    fs.writeFileSync(configFile, JSON.stringify(config), "utf8");

    const result = spawnSync(
      process.execPath,
      [buildScript, "--src", sourceDir, "--config", configFile, "--out", outputFile],
      { encoding: "utf8" },
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /status "feito" inválido/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("rejects a payment linked to a stage that does not exist", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "srjorge-dashboard-content-"));
  const sourceDir = path.join(tempDir, "diagnostico");
  const configFile = path.join(tempDir, "config.json");
  const outputFile = path.join(tempDir, "content.json");

  try {
    fs.mkdirSync(sourceDir, { recursive: true });
    const config = JSON.parse(fs.readFileSync(writeConfig(tempDir), "utf8"));
    config.pagamentos = [{ etapa: "etapa-9", status: "pending", parcela: "x", valor: "y", nota: "z" }];
    fs.writeFileSync(configFile, JSON.stringify(config), "utf8");

    const result = spawnSync(
      process.execPath,
      [buildScript, "--src", sourceDir, "--config", configFile, "--out", outputFile],
      { encoding: "utf8" },
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /etapa "etapa-9" não existe/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
