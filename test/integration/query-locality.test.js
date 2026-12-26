const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { Point } = require("lumine");

describe("Kotlin highlight query locality", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-kotlin");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.kotlin"));
  });

  afterEach(() => editor?.destroy());

  async function setUp(text) {
    editor.setText(text);
    await editor.languageMode.ready;
    await editor.languageMode.atTransactionEnd();
  }

  async function capturesForRows(startRow, endRow) {
    const queryCaptures = (await editor.getGrammar().getQuery("highlightsQuery")).captures(
      editor.languageMode.tree.rootNode,
      {
        startPosition: new Point(startRow, 0),
        endPosition: new Point(endRow, 0),
      },
    );
    return queryCaptures;
  }

  function scopesAt(row, text, occurrence = 0) {
    const line = editor.lineTextForBufferRow(row);
    let column = -1;
    for (let i = 0; i <= occurrence; i++) column = line.indexOf(text, column + 1);
    assert.notEqual(column, -1);
    return editor.scopeDescriptorForBufferPosition([row, column]).getScopesArray();
  }

  it("keeps Regex string classification local inside 6000 arguments", async () => {
    const query = fs.readFileSync(
      path.join(__dirname, "../..", "grammars", "kotlin-highlights.scm"),
      "utf8",
    );
    assert.doesNotMatch(
      query,
      /\(call_expression[\s\S]{0,240}\(value_arguments[\s\S]{0,160}@string\.quoted\.double\.regex\.kotlin/,
    );
    assert.doesNotMatch(
      query,
      /\(navigation_expression[\s\S]{0,160}@string\.quoted\.double\.regex\.kotlin/,
    );
    assert.ok(query.includes('(#is? test.textAt "parent.lastNamedChild.firstNamedChild toRegex")'));

    await setUp(`val a = "a".toRegex()
val notInvoked = "plain".toRegex
val b = Regex("b")
val c = Regex . fromLiteral("c")
val d = Regex
  .fromLiteral("d")`);
    for (const row of [0, 2, 3, 5]) {
      const column = editor.lineTextForBufferRow(row).indexOf('"') + 1;
      assert.ok(
        editor
          .scopeDescriptorForBufferPosition([row, column])
          .getScopesArray()
          .includes("string.quoted.double.regex.kotlin"),
      );
    }
    const plainColumn = editor.lineTextForBufferRow(1).indexOf('"') + 1;
    assert.ok(
      !editor
        .scopeDescriptorForBufferPosition([1, plainColumn])
        .getScopesArray()
        .includes("string.quoted.double.regex.kotlin"),
    );

    const lines = ["val regex = Regex(", '  "pattern",'];
    for (let i = 1; i < 6000; i++) lines.push(`  value_${i}${i === 5999 ? "" : ","}`);
    lines.push(")");
    await setUp(lines.join("\r\n"));
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    assert.ok((await capturesForRows(2998, 3004)).length <= 96);
  });

  it("keeps navigation and lambda captures local inside 6000-row parents", async () => {
    const query = fs.readFileSync(
      path.join(__dirname, "../..", "grammars", "kotlin-highlights.scm"),
      "utf8",
    );
    assert.doesNotMatch(query, /^\(_\s+\(navigation_suffix/m);
    assert.doesNotMatch(query, /^\(lambda_literal\s+\(lambda_parameters/m);
    assert.doesNotMatch(query, /^\(call_expression\s+\(navigation_expression/m);

    await setUp("val value = root.property.method()");
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 17])
        .getScopesArray()
        .includes("variable.other.member.kotlin"),
    );
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 26])
        .getScopesArray()
        .includes("entity.name.function.kotlin"),
    );

    const navigationLines = ["val value = root"];
    for (let i = 0; i < 6000; i++) navigationLines.push(`  .property${i}`);
    navigationLines.push("  .method()");
    await setUp(navigationLines.join("\r\n"));
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    assert.ok((await capturesForRows(2998, 3004)).length <= 96);

    const lambdaLines = ["val value = {"];
    for (let i = 0; i < 6000; i++) {
      lambdaLines.push(`  argument${i}${i === 5999 ? "" : ","}`);
    }
    lambdaLines.push("  -> argument0", "}");
    await setUp(lambdaLines.join("\r\n"));
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    assert.ok((await capturesForRows(2998, 3004)).length <= 96);
  });

  it("keeps paired interpolation delimiters local inside a 6000-row raw string", async () => {
    const query = fs.readFileSync(
      path.join(__dirname, "../..", "grammars", "kotlin-highlights.scm"),
      "utf8",
    );
    assert.doesNotMatch(query, /\(string_literal\s+"(?:\$|\$\{|\})"/);
    assert.ok(query.includes("(interpolation_identifier_start)"));
    assert.ok(query.includes("(interpolation_expression_start)"));
    assert.ok(query.includes("(interpolation_expression_end)"));

    await setUp(
      ['val a = "$name ${value}"', 'val b = "${value}"', 'val c = "${one}${two}"'].join("\n"),
    );
    assert.ok(
      scopesAt(0, "$", 0).includes("punctuation.definition.template-expression.begin.kotlin"),
    );
    assert.ok(
      scopesAt(0, "${").includes("punctuation.definition.template-expression.begin.kotlin"),
    );
    assert.ok(scopesAt(0, "}").includes("punctuation.definition.template-expression.end.kotlin"));
    assert.ok(
      scopesAt(1, "${").includes("punctuation.definition.template-expression.begin.kotlin"),
    );
    assert.ok(scopesAt(1, "}").includes("punctuation.definition.template-expression.end.kotlin"));
    assert.ok(!scopesAt(1, "}").includes("punctuation.definition.block.end.bracket.curly.kotlin"));

    const lines = ['val value = """'];
    for (let i = 0; i < 6000; i++) lines.push(`line \${value_${i}}`);
    lines.push('"""');
    await setUp(lines.join("\r\n"));
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    assert.ok((await capturesForRows(2998, 3004)).length <= 96);
  });
});
