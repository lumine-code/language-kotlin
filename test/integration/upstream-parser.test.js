const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Kotlin multi-dollar interpolation", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-kotlin");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.kotlin"));
  });

  afterEach(() => editor?.destroy());

  it("parses and scopes the interpolation delimiters without marking single dollars", async () => {
    editor.setText('val name = "Ada"\nval value = $$"$literal $$name $${name}"\n');
    await editor.languageMode.ready;
    const root = editor.languageMode.tree.rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("interpolation_identifier_start")[0].text, "$$");
    assert.equal(root.descendantsOfType("interpolation_expression_start")[0].text, "$${");
    for (const needle of ["$$name", "$${name}"]) {
      const index = editor.getText().indexOf(needle);
      const point = editor.getBuffer().positionForCharacterIndex(index);
      assert.ok(
        editor
          .scopeDescriptorForBufferPosition(point)
          .getScopesArray()
          .includes("punctuation.definition.template-expression.begin.kotlin"),
      );
    }
    assert.ok(
      !editor
        .scopeDescriptorForBufferPosition([1, 15])
        .getScopesArray()
        .includes("punctuation.definition.template-expression.begin.kotlin"),
    );
  });
});

describe("Kotlin updated parser semantics", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-kotlin");
    editor = await lumine.workspace.open("updated.kt");
  });

  afterEach(() => editor?.destroy());

  async function parse(source) {
    editor.setText(source);
    assert.equal(await editor.whenGrammarSettled(), true);
    return editor.languageMode.tree.rootNode;
  }

  it("parses context parameters and explicit backing fields with contextual keyword scopes", async () => {
    const root = await parse(
      "context(ctx: Logger)\nfun message() {}\nclass Values {\nval numbers: List<Int> field: MutableList<Int> = mutableListOf()\n}\n",
    );
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("context_receiver").length, 1);
    assert.equal(root.descendantsOfType("backing_field").length, 1);
    for (const [row, word] of [
      [0, "context"],
      [3, "field"],
    ]) {
      assert.ok(
        editor
          .scopeDescriptorForBufferPosition([row, editor.lineTextForBufferRow(row).indexOf(word)])
          .getScopesArray()
          .includes("keyword.control.kotlin"),
      );
    }
  });

  it("accepts guarded else and multiple when conditions", async () => {
    const root = await parse(
      "fun choose(x: Int) = when (x) {\n1, 2 if x > 0 -> 3\nelse if x == 0 -> 4\nelse -> 5\n}\n",
    );
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("guard_condition").length, 2);
  });

  it("keeps decorated next-line lambdas attached and soft-keyword calls separate", async () => {
    const root = await parse(
      "fun work() {\nitems.filter()\nlabel@ { true }\nwhere()\ncatch()\nfinally()\n}\n",
    );
    assert.equal(root.hasError, false);
    const statements = root.descendantsOfType("statements")[0];
    assert.equal(statements.namedChildren.length, 4);
    assert.ok(statements.namedChildren[0].text.includes("label@"));
    assert.deepEqual(
      statements.namedChildren.slice(1).map((node) => node.text),
      ["where()", "catch()", "finally()"],
    );
  });

  it("preserves NUL in quoted identifiers and nested comments and ends comments at bare CR", async () => {
    const source =
      "val `a\0b` = 1\n/* outer /* inner */ \0 end */\nfun work() {\n// comment\rval next = 2\n}\n";
    const root = await parse(source);
    assert.equal(root.hasError, false);
    assert.equal(
      root.descendantsOfType("simple_identifier").some((node) => node.text === "`a\0b`"),
      true,
    );
    assert.equal(
      root.descendantsOfType("multiline_comment")[0].text,
      "/* outer /* inner */ \0 end */",
    );
    assert.equal(root.descendantsOfType("property_declaration").length, 2);
  });

  it("retains annotations on statements and nullable callable-reference receivers", async () => {
    const root = await parse(
      'val member = String?::length\nfun work() {\n@Suppress("test")\nvalue = next()\n}\n',
    );
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("annotated_expression").length, 1);
    assert.equal(root.descendantsOfType("callable_reference")[0].text, "String?::length");
  });

  it("accepts annotation, parameter, object and literal forms handled by Kotlin's parser", async () => {
    const sources = [
      "val callback: @Ann (Int) -> Unit = TODO()",
      '@file:JvmMultifileClass @file:JvmName("Sample")\npackage sample\n',
      "@Ann([]) class Sample(@param:Ann value: Int)",
      "class Sample<out out, abstract T>",
      "object Sample<T>(value: Int) {}",
      "class Sample\nprivate constructor(val value: Int) {}",
      "fun sample(value, val other: Int) {}\nval callback = fun <T>() {}",
      "fun sample() {; label@ val value: dynamic.Type = TODO() }",
      "class Sample { val value: Int; get() = 1 }",
      "val hexadecimal = 0x\nval binary = 0b2\nval decimal = 1_\nval long = 1l",
    ];
    for (const source of sources) {
      const root = await parse(source);
      assert.equal(root.hasError, false, source);
    }
  });

  it("keeps a dollar prefix above 255 exact instead of interpolating a shorter run", async () => {
    const source = "val text = " + "$".repeat(256) + '"' + "$".repeat(255) + '{value}"';
    const root = await parse(source);
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("interpolation_expression_start").length, 0);
  });

  it("recovers from excessive nested string templates without terminating the parser", async () => {
    const root = await parse("val value = " + '"${'.repeat(513) + "0" + '}"'.repeat(513));
    assert.equal(root.hasError, true);
    assert.equal((await parse("val recovered = 1")).hasError, false);
  });
});
