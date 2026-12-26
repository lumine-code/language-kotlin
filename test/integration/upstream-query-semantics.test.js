const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Kotlin upstream query semantics", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-regex");
    await lumine.packages.activatePackage("language-kotlin");
    editor = await lumine.workspace.open("queries.kt");
  });

  afterEach(() => editor.destroy());

  it("classifies imports, aliases, constants, nullable types and callable references", async () => {
    editor.setText(
      "import sample.Widget as Renamed\nimport sample.convert as transform\ntypealias Optional = String?\nval MAX_SIZE = 10\nval ref = ::convert\n",
    );
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    const scopes = (row, text) =>
      editor
        .scopeDescriptorForBufferPosition([row, editor.lineTextForBufferRow(row).indexOf(text)])
        .getScopesArray();
    assert.ok(scopes(0, "Widget").includes("support.type.kotlin"));
    assert.ok(scopes(0, "Renamed").includes("entity.name.type.alias.kotlin"));
    assert.ok(scopes(1, "convert").includes("entity.name.function.kotlin"));
    assert.ok(scopes(1, "transform").includes("entity.name.function.kotlin"));
    assert.ok(scopes(2, "Optional").includes("entity.name.type.alias.kotlin"));
    assert.ok(scopes(2, "?").includes("punctuation.definition.nullable.kotlin"));
    assert.ok(scopes(3, "MAX_SIZE").includes("constant.other.kotlin"));
    assert.ok(scopes(4, "convert").includes("entity.name.function.kotlin"));
  });

  it("injects regex syntax only in constructors and toRegex, leaving literal text and interpolation alone", async () => {
    editor.setText(
      'val regex = Regex("[a-z]+")\nval converted = "[0-9]+".toRegex()\nval literal = Regex.fromLiteral("[a-z]+")\nval value = Regex("[a-z]+${name}")\n',
    );
    assert.equal(await editor.whenGrammarSettled(), true);
    const scopes = (row, text) =>
      editor
        .scopeDescriptorForBufferPosition([row, editor.lineTextForBufferRow(row).indexOf(text)])
        .getScopesArray();
    assert.ok(scopes(0, "a-z").includes("source.regexp"));
    assert.ok(scopes(1, "0-9").includes("source.regexp"));
    assert.ok(!scopes(2, "a-z").includes("source.regexp"));
    assert.ok(!scopes(3, "name").includes("source.regexp"));
  });

  it("folds an unindented function body", async () => {
    editor.setText("fun greet() {\nprintln(1)\nprintln(2)\n}\n");
    assert.equal(await editor.whenGrammarSettled(), true);
    await editor.foldBufferRow(0);
    assert.equal(editor.isFoldedAtBufferRow(0), true);
    assert.equal(editor.isFoldedAtBufferRow(1), true);
  });

  it("selects a named pattern argument without treating another named string as regex", async () => {
    editor.setText(
      'val named = Regex(options = emptySet(), pattern = "[a-z]+")\nval other = Regex("[0-9]+", extra = "literal")\n',
    );
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    const scopes = (row, text) =>
      editor
        .scopeDescriptorForBufferPosition([row, editor.lineTextForBufferRow(row).indexOf(text)])
        .getScopesArray();
    assert.ok(scopes(0, "a-z").includes("source.regexp"));
    assert.ok(scopes(1, "0-9").includes("source.regexp"));
    assert.ok(!scopes(1, "literal").includes("source.regexp"));
  });

  it("distinguishes KDoc from ordinary block comments", async () => {
    editor.setText("/** API documentation */\nfun greet() {}\n/* ordinary block */\n");
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 5])
        .getScopesArray()
        .includes("comment.block.documentation.kotlin"),
    );
    assert.ok(
      !editor
        .scopeDescriptorForBufferPosition([2, 5])
        .getScopesArray()
        .includes("comment.block.documentation.kotlin"),
    );
  });

  it("keeps one regex content range within a call containing 6000 arguments", async () => {
    const lines = ["val expression = Regex(", '"[a-z]+",'];
    for (let index = 0; index < 6000; index++) lines.push(`argument${index},`);
    lines.push(")");
    editor.setText(lines.join("\n"));
    assert.equal(await editor.whenGrammarSettled(), true);
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    const layers = editor.languageMode
      .getAllLanguageLayers()
      .filter((layer) => layer.grammar.scopeName === "source.regexp");
    assert.equal(layers.length, 1);
    assert.ok(
      editor.scopeDescriptorForBufferPosition([1, 2]).getScopesArray().includes("source.regexp"),
    );
    assert.ok(
      !editor
        .scopeDescriptorForBufferPosition([3000, 2])
        .getScopesArray()
        .includes("source.regexp"),
    );
    const matches = (await editor.getGrammar().getQuery("injectionsQuery")).matches(
      editor.languageMode.tree.rootNode,
    );
    const contents = matches
      .flatMap((match) => match.captures)
      .filter((capture) => capture.name === "injection.content");
    assert.equal(contents.length, 1);
    assert.equal(contents[0].node.text, "[a-z]+");
  });
});
